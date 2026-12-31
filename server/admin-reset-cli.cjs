#!/usr/bin/env node
const path = require('path');
const readline = require('readline');
const {
  getSharedStoreFilePath,
  readStoreSafe,
  writeStoreScopedAtomic,
  hashSecretNode,
} = require('./store-persistence.cjs');
const { getSupabaseEnvConfig, pushSupabaseSnapshot } = require('./supabase-bridge.cjs');

/**
 * Reset Super Admin credentials on a local NexBill shared store using one-way scrypt hashing.
 * Never persists or logs plaintext passwords.
 */
function resetPlatformAdminCredentialsFile(storeFilePath, opts = {}) {
  const cleanPassword = String(opts.newPassword || '').trim();
  if (cleanPassword.length < 6) {
    return { ok: false, error: 'New Admin password must be at least 6 characters.' };
  }

  const current = readStoreSafe(storeFilePath) || {
    networkMode: 'ONLINE',
    activeTenantId: '',
    activeBranchId: '',
    activeCounterId: 'CTR-01',
    activeEmployeeId: '',
    activeRole: 'OWNER',
    tenants: [],
    branches: [],
    employees: [],
    products: [],
    suppliers: [],
    purchaseOrders: [],
    invoices: [],
    returns: [],
    refundApplications: [],
    damagedReports: [],
    stockLedger: [],
    approvals: [],
    riskAlerts: [],
    syncOutbox: [],
    syncInboxProcessedIds: [],
    auditEvents: [],
    sequenceCounters: {},
    processedIdempotencyKeys: {},
  };

  const prevAdmin = current.platformAdmin || {};
  const nextEmail = String(opts.email || prevAdmin.email || 'superadmin@nexbill.app')
    .trim()
    .toLowerCase();
  if (!nextEmail || !nextEmail.includes('@')) {
    return { ok: false, error: 'Provide a valid Admin email address.' };
  }

  const now = new Date().toISOString();
  const nextState = {
    ...current,
    platformAdmin: {
      name: prevAdmin.name || 'Platform Super Admin',
      email: nextEmail,
      password: hashSecretNode(cleanPassword),
      passwordUpdatedAt: Date.now(),
      createdAt: prevAdmin.createdAt || now,
    },
  };

  const saved = writeStoreScopedAtomic(storeFilePath, nextState, 'admin');
  return {
    ok: true,
    email: saved.platformAdmin.email,
    storeFilePath,
    storesCount: (saved.tenants || []).length,
    staffCount: (saved.employees || []).length,
    savedState: saved,
  };
}

function parseCliArgs(argv) {
  const out = { email: '', password: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if ((arg === '--password' || arg === '-p') && argv[i + 1]) {
      out.password = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--password=')) {
      out.password = arg.slice('--password='.length);
    } else if ((arg === '--email' || arg === '-e') && argv[i + 1]) {
      out.email = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--email=')) {
      out.email = arg.slice('--email='.length);
    }
  }
  return out;
}

async function promptIfEmpty(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function runCli() {
  const args = parseCliArgs(process.argv.slice(2));
  let newPassword = args.password;
  if (!newPassword) {
    newPassword = await promptIfEmpty('Enter new Super Admin password (6+ chars): ');
  }
  const storePath = getSharedStoreFilePath();
  const res = resetPlatformAdminCredentialsFile(storePath, {
    email: args.email || undefined,
    newPassword,
  });
  if (!res.ok) {
    console.error(`[nexbill-admin-reset] ${res.error}`);
    process.exit(1);
  }
  const sbCfg = getSupabaseEnvConfig(path.resolve(__dirname, '..'));
  if (sbCfg) {
    await pushSupabaseSnapshot(sbCfg, res.savedState).catch(() => false);
  }
  console.log(
    `[nexbill-admin-reset] Updated scrypt-encrypted Super Admin credentials for ${res.email} (${res.storesCount} store(s), ${res.staffCount} staff account(s) preserved).`,
  );
}

if (require.main === module) {
  void runCli();
}

module.exports = {
  resetPlatformAdminCredentialsFile,
};
