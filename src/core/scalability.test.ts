import { EventEmitter } from 'events';
import fs from 'fs';
import { createRequire } from 'module';
import os from 'os';
import path from 'path';
import { Readable } from 'stream';
import { describe, expect, it } from 'vitest';
import { addProduct, adminIssueCredentials, adminProvisionStore, connectDarkStoreChannel, switchTenant } from './retailStore';
import { createEmptyNexBillState } from './seedData';

const req = createRequire(import.meta.url);
const persistence = req('../../server/store-persistence.cjs');
const supabaseBridge = req('../../server/supabase-bridge.cjs');
const { createStoreApiApp } = req('../../server/store-api.cjs');

interface LocalDispatchResponse {
  status: number;
  headers: Record<string, string>;
  bodyText: string;
  json: <T = unknown>() => T;
}

function dispatchLocalRequest(
  server: EventEmitter,
  opts: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: string;
  },
): Promise<LocalDispatchResponse> {
  return new Promise((resolve) => {
    const reqStream = Readable.from(
      opts.body !== undefined ? [Buffer.from(opts.body, 'utf8')] : [],
    ) as Readable & {
      method: string;
      url: string;
      headers: Record<string, string>;
      socket: { remoteAddress: string };
    };
    const normalizedHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(opts.headers || {})) {
      normalizedHeaders[k.toLowerCase()] = v;
    }
    reqStream.method = opts.method;
    reqStream.url = opts.url;
    reqStream.headers = normalizedHeaders;
    reqStream.socket = { remoteAddress: '127.0.0.1' };

    const resEmitter = new EventEmitter() as EventEmitter & {
      statusCode: number;
      setHeader: (name: string, value: string) => void;
      getHeader: (name: string) => string | undefined;
      writeHead: (code: number, hdrs?: Record<string, string>) => unknown;
      write: (chunk: string | Buffer) => boolean;
      end: (chunk?: string | Buffer) => unknown;
    };

    const outHeaders: Record<string, string> = {};
    const chunks: Buffer[] = [];
    let settled = false;

    resEmitter.statusCode = 200;
    resEmitter.setHeader = (name: string, value: string) => {
      outHeaders[name.toLowerCase()] = String(value);
    };
    resEmitter.getHeader = (name: string) => outHeaders[name.toLowerCase()];
    resEmitter.writeHead = (code: number, hdrs?: Record<string, string>) => {
      resEmitter.statusCode = code;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) {
          outHeaders[k.toLowerCase()] = String(v);
        }
      }
      return resEmitter;
    };
    resEmitter.write = (chunk: string | Buffer) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8'));
      return true;
    };
    resEmitter.end = (chunk?: string | Buffer) => {
      if (chunk !== undefined) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8'));
      }
      if (!settled) {
        settled = true;
        const bodyText = Buffer.concat(chunks).toString('utf8');
        resEmitter.emit('finish');
        resolve({
          status: resEmitter.statusCode,
          headers: outHeaders,
          bodyText,
          json: <T = unknown>() => JSON.parse(bodyText) as T,
        });
      }
      return resEmitter;
    };

    server.emit('request', reqStream, resEmitter);
  });
}

describe('NexBill Cloud Resilience, Crash Recovery & High-Concurrency Scalability', () => {
  it('recovers cleanly from primary corruption + partial crash tail using .bak.json and WAL replay', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexbill-wal-test-'));
    const storePath = path.join(tmpDir, 'nexbill-store.json');
    try {
      let base = createEmptyNexBillState();
      const s1 = adminProvisionStore(base, {
        businessName: 'Crash Safe Mart',
        legalName: 'Crash Safe Pvt Ltd',
        gstin: '29CRASH1234K1Z5',
        city: 'Hyderabad',
        plan: 'MULTI_BRANCH_SAAS',
        managerApprovalPin: '4321',
        branchName: 'Jubilee Hills',
        branchCode: 'JBL1',
        branchAddress: 'Road No 36',
        activeCounters: 4,
      });
      base = s1.state;
      const emp = adminIssueCredentials(base, {
        tenantId: s1.tenant!.id,
        branchId: s1.branch!.id,
        name: 'Crash Tester',
        role: 'OWNER',
        email: 'owner@crashsafe.test',
        password: 'Password123',
        shiftPin: '1111',
        maxDiscountPct: 20,
        openingFloatPaise: 100000,
      });
      base = emp.state;

      // Write twice so primary + .bak.json both exist with checksum
      persistence.writeStoreScopedAtomic(storePath, base, 'admin');
      persistence.writeStoreScopedAtomic(storePath, base, 'retail', s1.tenant!.id);

      // Append 3 un-checkpointed bills into WAL, plus a truncated torn crash line
      for (let i = 1; i <= 3; i += 1) {
        const walPatch = {
          ...base,
          activeTenantId: s1.tenant!.id,
          invoices: [
            {
              id: `inv_wal_${i}`,
              tenantId: s1.tenant!.id,
              branchId: s1.branch!.id,
              counterId: 'CTR-01',
              invoiceNumber: `INV-WAL-000${i}`,
              idempotencyKey: `idem_wal_${i}`,
              cashierId: emp.employee!.id,
              cashierName: 'Crash Tester',
              lines: [],
              taxableTotalPaise: 10000,
              cgstTotalPaise: 250,
              sgstTotalPaise: 250,
              grandTotalPaise: 10500 * i,
              payment: {
                method: 'CASH',
                status: 'VERIFIED',
                amountPaise: 10500 * i,
                providerRef: `CASH-WAL-${i}`,
                cashTenderedPaise: 50000,
                changeReturnedPaise: 50000 - 10500 * i,
                verifiedAt: new Date().toISOString(),
              },
              status: 'COMPLETED',
              createdOffline: false,
              createdAt: new Date(Date.now() + i * 100).toISOString(),
            },
          ],
        };
        await persistence.appendWalRecordAsync(storePath, walPatch, 'retail', s1.tenant!.id);
      }

      // Inject simulated power-loss truncated JSON tail in WAL AND corrupt primary JSON
      fs.appendFileSync(persistence.getWalFilePath(storePath), '{"seq":999,"torn_crash":', 'utf8');
      fs.writeFileSync(storePath, '{"corrupted_power_loss": true', 'utf8');

      // Recover automatically via .bak.json + verified WAL replay
      const recovered = persistence.readStoreSafe(storePath);
      expect(recovered).toBeTruthy();
      expect(recovered.tenants).toHaveLength(1);
      expect(recovered.invoices).toHaveLength(3);
      expect(recovered.invoices.map((x: { id: string }) => x.id).sort()).toEqual([
        'inv_wal_1',
        'inv_wal_2',
        'inv_wal_3',
      ]);
      // Torn WAL file must be cleaned up after replay repair
      expect(fs.existsSync(persistence.getWalFilePath(storePath))).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('opens circuit breaker after repeated cloud failures to prevent cascading stalls', async () => {
    supabaseBridge.resetCloudCircuitBreaker();
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      return new Response(JSON.stringify({ error: 'Service unavailable' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const cfg = { url: 'https://nexbill-circuit-test.supabase.co', anonKey: 'test-key' };

    try {
      const sampleState = persistence.migrateStateSecretsNode(createEmptyNexBillState());
      const r1 = await supabaseBridge.pushSupabaseSnapshot(cfg, sampleState);
      expect(r1).toBe(false);
      expect(supabaseBridge.getCloudSyncTelemetry().circuitState).toBe('CLOSED');

      const r2 = await supabaseBridge.pushSupabaseSnapshot(cfg, sampleState);
      expect(r2).toBe(false);
      const tel = supabaseBridge.getCloudSyncTelemetry();
      expect(tel.circuitState).toBe('OPEN');
      expect(tel.nextRetryInSec).toBeGreaterThan(0);

      const callsAtTrip = fetchCalls;
      // Subsequent calls short-circuit immediately without hitting failing endpoint
      const r3 = await supabaseBridge.pushSupabaseSnapshot(cfg, sampleState);
      expect(r3).toBe(false);
      expect(fetchCalls).toBe(callsAtTrip);
    } finally {
      globalThis.fetch = originalFetch;
      supabaseBridge.resetCloudCircuitBreaker();
    }
  });

  it('handles 3,000+ concurrent reads and 250 parallel writes with zero busy (429) or 5xx errors', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexbill-burst-test-'));
    const storePath = path.join(tmpDir, 'nexbill-store.json');

    let seed = createEmptyNexBillState();
    const s1 = adminProvisionStore(seed, {
      businessName: 'Mega Supermart Burst',
      legalName: 'Mega Supermart Pvt Ltd',
      gstin: '29MEGA1234K1Z5',
      city: 'Bengaluru',
      plan: 'MULTI_BRANCH_SAAS',
      managerApprovalPin: '9999',
      branchName: 'Indiranagar',
      branchCode: 'IND1',
      branchAddress: '100ft Rd',
      activeCounters: 12,
    });
    seed = s1.state;
    const emp = adminIssueCredentials(seed, {
      tenantId: s1.tenant!.id,
      branchId: s1.branch!.id,
      name: 'Burst Cashier',
      role: 'OWNER',
      email: 'burst@mega.test',
      password: 'Password123',
      shiftPin: '1234',
      maxDiscountPct: 25,
      openingFloatPaise: 500000,
    });
    seed = emp.state;
    persistence.writeStoreScopedAtomic(storePath, seed, 'admin');

    const { server, flushDiskCheckpointNow } = createStoreApiApp({
      storeFilePath: storePath,
      enableCloudSync: false,
    });

    try {
      const loginRes = await dispatchLocalRequest(server, {
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'PORTAL',
          email: 'burst@mega.test',
          password: 'Password123',
        }),
      });
      const loginJson = loginRes.json<{
        ok: boolean;
        token: string;
        state: ReturnType<typeof createEmptyNexBillState>;
      }>();
      expect(loginRes.status).toBe(200);
      expect(loginJson.ok).toBe(true);
      const token = loginJson.token;
      const clientState = loginJson.state;

      // 1. Burst 250 parallel state writes (concurrent bill uploads)
      const tWrite0 = Date.now();
      const writePromises = Array.from({ length: 250 }, (_, idx) => {
        const nextState = {
          ...clientState,
          invoices: [
            {
              id: `inv_burst_${idx}`,
              tenantId: s1.tenant!.id,
              branchId: s1.branch!.id,
              counterId: `CTR-0${(idx % 4) + 1}`,
              invoiceNumber: `INV-IND1-B${idx}`,
              idempotencyKey: `idem_burst_${idx}`,
              cashierId: emp.employee!.id,
              cashierName: 'Burst Cashier',
              lines: [],
              taxableTotalPaise: 5000,
              cgstTotalPaise: 125,
              sgstTotalPaise: 125,
              grandTotalPaise: 5250,
              payment: {
                method: 'CASH',
                status: 'VERIFIED',
                amountPaise: 5250,
                providerRef: `REF-B-${idx}`,
                cashTenderedPaise: 10000,
                changeReturnedPaise: 4750,
                verifiedAt: new Date().toISOString(),
              },
              status: 'COMPLETED',
              createdOffline: false,
              createdAt: new Date().toISOString(),
            },
          ],
        };
        return dispatchLocalRequest(server, {
          method: 'POST',
          url: '/api/state',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ state: nextState }),
        });
      });

      const writeResponses = await Promise.all(writePromises);
      expect(writeResponses.every((r) => r.status === 200)).toBe(true);
      const writeElapsedMs = Date.now() - tWrite0;
      expect(writeElapsedMs).toBeLessThan(15000);

      // Flush coalesced checkpoint & confirm every bill is durable on disk
      await flushDiskCheckpointNow();
      const diskSaved = persistence.readStoreSafe(storePath);
      expect(diskSaved.invoices).toHaveLength(250);

      // 2. Burst 3,000 parallel authenticated GET /api/state + /api/health reads (0 server busy / 0 failed)
      const readBatchSize = 500;
      let totalReads = 0;
      for (let batch = 0; batch < 6; batch += 1) {
        const resBatch = await Promise.all(
          Array.from({ length: readBatchSize }, (_, j) =>
            j % 5 === 0
              ? dispatchLocalRequest(server, {
                  method: 'GET',
                  url: '/api/health',
                })
              : dispatchLocalRequest(server, {
                  method: 'GET',
                  url: '/api/state',
                  headers: { Authorization: `Bearer ${token}` },
                }),
          ),
        );
        expect(resBatch.every((r) => r.status === 200)).toBe(true);
        totalReads += resBatch.length;
      }
      expect(totalReads).toBe(3000);
    } finally {
      server.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 30000);

  it('supports 2-way external interface catalog pull, inbound order webhook, and outbound callback push', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexbill-twoway-test-'));
    const storePath = path.join(tmpDir, 'nexbill-store.json');

    let seed = createEmptyNexBillState();
    const s1 = adminProvisionStore(seed, {
      businessName: 'OpenSync Dark Store',
      legalName: 'OpenSync Fulfillment Pvt Ltd',
      gstin: '29OPEN1234K1Z5',
      city: 'Bengaluru',
      plan: 'ENTERPRISE_PRO',
      operatingMode: 'DARK_STORE',
      managerApprovalPin: '9999',
      branchName: 'HSR Pod',
      branchCode: 'HSR1',
      branchAddress: '27th Main',
      activeCounters: 2,
    });
    seed = switchTenant(s1.state, s1.tenant!.id);
    const prod = addProduct(seed, {
      name: 'Organic Cow Ghee 500ml',
      barcode: '890444555666',
      category: 'Fresh & Dairy',
      sellingPricePaise: 42000,
      stockQty: 18,
    });
    seed = prod.state;
    const ch = connectDarkStoreChannel(seed, {
      interfaceName: 'CityGrocer Custom App',
      interfaceKind: 'CUSTOM_API',
      storeCode: 'CG-HSR-01',
      callbackUrl: 'https://citygrocer.test/nexbill-callback',
    });
    seed = ch.state;
    const emp = adminIssueCredentials(seed, {
      tenantId: s1.tenant!.id,
      branchId: s1.branch!.id,
      name: 'DarkStore Ops',
      role: 'OWNER',
      email: 'ops@opensync.test',
      password: 'Password123',
      shiftPin: '1234',
      maxDiscountPct: 25,
      openingFloatPaise: 0,
    });
    seed = emp.state;
    persistence.writeStoreScopedAtomic(storePath, seed, 'admin');

    const { server } = createStoreApiApp({
      storeFilePath: storePath,
      enableCloudSync: false,
    });

    const originalFetch = globalThis.fetch;
    const callbackDeliveries: Array<{ url: string; token: string | null; body: Record<string, unknown> }> = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      const hdrs = (init?.headers || {}) as Record<string, string>;
      callbackDeliveries.push({
        url: urlStr,
        token: hdrs['X-NexBill-Webhook-Token'] || hdrs['x-nexbill-webhook-token'] || null,
        body: JSON.parse(String(init?.body || '{}')) as Record<string, unknown>,
      });
      return new Response(JSON.stringify({ received: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const loginRes = await dispatchLocalRequest(server, {
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'PORTAL',
          email: 'ops@opensync.test',
          password: 'Password123',
        }),
      });
      expect(loginRes.status).toBe(200);
      const token = loginRes.json<{ token: string }>().token;
      const webhookToken = ch.channel!.webhookToken;

      // 1. Outbound Live Catalog Pull (External Interface GETs NexBill Warehouse Stock)
      const catRes = await dispatchLocalRequest(server, {
        method: 'GET',
        url: `/api/darkstore/catalog/${webhookToken}`,
      });
      expect(catRes.status).toBe(200);
      const catJson = catRes.json<{
        ok: boolean;
        interfaceName: string;
        items: Array<{ barcode: string; stockQty: number; inStock: boolean; sellingPricePaise: number }>;
      }>();
      expect(catJson.ok).toBe(true);
      expect(catJson.interfaceName).toBe('CityGrocer Custom App');
      expect(catJson.items).toHaveLength(1);
      expect(catJson.items[0]?.barcode).toBe('890444555666');
      expect(catJson.items[0]?.stockQty).toBe(18);
      expect(catJson.items[0]?.inStock).toBe(true);

      // 2. Inbound Order Webhook (External Interface POSTs Order into NexBill)
      const hookRes = await dispatchLocalRequest(server, {
        method: 'POST',
        url: `/api/darkstore/webhook/${webhookToken}`,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          externalOrderId: 'CG-8821',
          items: [{ barcode: '890444555666', qty: 2 }],
        }),
      });
      expect(hookRes.status).toBe(200);
      const hookJson = hookRes.json<{
        ok: boolean;
        order: { sourceAppName: string; externalOrderId: string; items: Array<{ linkStatus: string }> };
      }>();
      expect(hookJson.ok).toBe(true);
      expect(hookJson.order.sourceAppName).toBe('CityGrocer Custom App');
      expect(hookJson.order.items[0]?.linkStatus).toBe('LINKED');

      // 3. Outbound 2-Way Callback Push (NexBill POSTs catalog & status to External Interface callbackUrl)
      const pushRes = await dispatchLocalRequest(server, {
        method: 'POST',
        url: '/api/darkstore/push-sync',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          branchId: s1.branch!.id,
          event: 'TWO_WAY_CATALOG_SYNC',
        }),
      });
      expect(pushRes.status).toBe(200);
      const pushJson = pushRes.json<{ ok: boolean; attempted: number; succeeded: number }>();
      expect(pushJson.ok).toBe(true);
      expect(pushJson.attempted).toBe(1);
      expect(pushJson.succeeded).toBe(1);
      expect(callbackDeliveries).toHaveLength(1);
      expect(callbackDeliveries[0]?.url).toBe('https://citygrocer.test/nexbill-callback');
      expect(callbackDeliveries[0]?.token).toBe(webhookToken);
      expect(callbackDeliveries[0]?.body.event).toBe('TWO_WAY_CATALOG_SYNC');
      expect(Array.isArray(callbackDeliveries[0]?.body.catalog)).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
      server.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('flushes updated Admin & Staff credentials synchronously and blocks stale cloud GET /api/state?sync=1 overwrites', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexbill-cred-sync-test-'));
    const storePath = path.join(tmpDir, 'nexbill-store.json');
    const prevEnvUrl = process.env.SUPABASE_URL;
    const prevEnvKey = process.env.SUPABASE_ANON_KEY;
    process.env.SUPABASE_URL = 'https://cred-test.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'cred-test-key';

    let seed = createEmptyNexBillState();
    const s1 = adminProvisionStore(seed, {
      businessName: 'SyncGuard Mart',
      legalName: 'SyncGuard Retail Pvt Ltd',
      gstin: '29SYNC1234K1Z5',
      city: 'Bengaluru',
      plan: 'MULTI_BRANCH_SAAS',
      managerApprovalPin: '9999',
      branchName: 'Jayanagar',
      branchCode: 'JYN1',
      branchAddress: '4th Block',
      activeCounters: 2,
    });
    seed = switchTenant(s1.state, s1.tenant!.id);
    const emp = adminIssueCredentials(seed, {
      tenantId: s1.tenant!.id,
      branchId: s1.branch!.id,
      name: 'Manager Guard',
      role: 'OWNER',
      email: 'mgr@syncguard.test',
      password: 'OldPassword123',
      shiftPin: '1234',
      maxDiscountPct: 25,
      openingFloatPaise: 0,
    });
    seed = emp.state;
    const staleCloudSnapshot = persistence.migrateStateSecretsNode(seed);
    persistence.writeStoreScopedAtomic(storePath, staleCloudSnapshot, 'admin');

    const { server } = createStoreApiApp({
      storeFilePath: storePath,
      enableCloudSync: true,
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      if (urlStr.includes('/rest/v1/nexbill_store_sync?scope_key=')) {
        // Cloud always returns an older stale snapshot containing OldPassword123 & NexAdmin@2026
        return new Response(
          JSON.stringify([{ state_json: staleCloudSnapshot, version: 1000 }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    try {
      // 1. Admin logs in and changes Admin password
      const adminLogin = await dispatchLocalRequest(server, {
        method: 'POST',
        url: '/api/auth/admin/login',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'superadmin@nexbill.app', password: 'NexAdmin@2026' }),
      });
      expect(adminLogin.status).toBe(200);
      const adminToken = adminLogin.json<{ token: string }>().token;

      const changePass = await dispatchLocalRequest(server, {
        method: 'POST',
        url: '/api/auth/admin/change-password',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          currentPassword: 'NexAdmin@2026',
          newPassword: 'BrandNewAdmin@2027',
        }),
      });
      expect(changePass.status).toBe(200);
      const newAdminToken = changePass.json<{ token: string }>().token;

      // 2. Focus refresh triggers GET /api/state?sync=1 pulling stale Supabase snapshot
      const syncPull = await dispatchLocalRequest(server, {
        method: 'GET',
        url: '/api/state?sync=1',
        headers: { Authorization: `Bearer ${newAdminToken}` },
      });
      expect(syncPull.status).toBe(200);

      // 3. New Admin password MUST still work immediately on disk and over HTTP!
      const verifyNewLogin = await dispatchLocalRequest(server, {
        method: 'POST',
        url: '/api/auth/admin/login',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'superadmin@nexbill.app', password: 'BrandNewAdmin@2027' }),
      });
      expect(verifyNewLogin.status).toBe(200);
    } finally {
      globalThis.fetch = originalFetch;
      if (prevEnvUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = prevEnvUrl;
      if (prevEnvKey === undefined) delete process.env.SUPABASE_ANON_KEY;
      else process.env.SUPABASE_ANON_KEY = prevEnvKey;
      supabaseBridge.resetCloudCircuitBreaker();
      server.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
