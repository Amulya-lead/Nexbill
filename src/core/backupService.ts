import { getAuthHeaders, getAuthToken, hasHardenedDesktopBridge } from './authClient';
import type {
  BackupCatalogSummary,
  BackupSnapshotMeta,
  NexBillState,
} from './types';

const BROWSER_BACKUP_STORAGE_KEY = 'nexbill_tenant_backups_v2';
const API_BASE_CANDIDATES = ['http://127.0.0.1:4310', 'http://localhost:4310'];

function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLocalTimestampKey(date = new Date()): string {
  const datePart = getLocalDateKey(date);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${datePart}_${hh}${mm}${ss}`;
}

interface StoredBrowserEntry {
  meta: BackupSnapshotMeta;
  json: string;
}

function computeStateMetrics(state: NexBillState) {
  const totalRevenuePaise = state.invoices.reduce((sum, i) => sum + i.grandTotalPaise, 0);
  const deletionsCount =
    state.riskAlerts.filter((a) => a.category === 'DELETION_REPORTED').length +
    state.auditEvents.filter((a) => a.action.includes('DELETED')).length;
  return {
    billsCount: state.invoices.length,
    totalRevenuePaise,
    storesCount: state.tenants.length,
    deletionsCount,
  };
}

function readBrowserStore(): StoredBrowserEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(BROWSER_BACKUP_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredBrowserEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeBrowserStore(entries: StoredBrowserEntry[]) {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = entries.slice(0, 14);
    window.localStorage.setItem(BROWSER_BACKUP_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore localStorage quota overflow if large product images exist
    try {
      const compact = entries.slice(0, 3);
      window.localStorage.setItem(BROWSER_BACKUP_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // ignore
    }
  }
}

export function ensureBrowserDailyBackup(
  state: NexBillState,
  force = false,
): BackupSnapshotMeta | null {
  if (typeof window === 'undefined' || !state.tenants.length) return null;
  const activeTid = state.activeTenantId || state.tenants[0]?.id || '';
  const sanitizedState: NexBillState = {
    ...state,
    platformAdmin: null,
    tenants: state.tenants
      .filter((t) => t.id === activeTid)
      .map((t) => ({ ...t, managerApprovalPin: '__SERVER_VERIFIED__' })),
    employees: state.employees
      .filter((e) => e.tenantId === activeTid)
      .map((e) => ({ ...e, password: undefined, shiftPin: undefined })),
    invoices: state.invoices.filter((i) => i.tenantId === activeTid),
    products: state.products.filter((p) => p.tenantId === activeTid),
  };
  const dateLabel = getLocalDateKey();
  const fileName = `nexbill-daily-${dateLabel}.json`;
  const existing = readBrowserStore();
  const metrics = computeStateMetrics(sanitizedState);
  const prevDaily = existing.find((e) => e.meta.fileName === fileName);

  if (
    prevDaily &&
    !force &&
    prevDaily.meta.billsCount === metrics.billsCount &&
    prevDaily.meta.storesCount === metrics.storesCount &&
    (prevDaily.meta.deletionsCount ?? 0) === metrics.deletionsCount
  ) {
    return prevDaily.meta;
  }

  const createdAt = new Date().toISOString();
  const json = JSON.stringify(
    {
      backupKind: 'daily',
      dateLabel,
      createdAt,
      metrics,
      state: sanitizedState,
    },
    null,
    2,
  );
  const meta: BackupSnapshotMeta = {
    fileName,
    kind: 'daily',
    dateLabel,
    createdAt,
    sizeBytes: json.length,
    ...metrics,
  };
  const filtered = existing.filter((e) => e.meta.fileName !== fileName);
  writeBrowserStore([{ meta, json }, ...filtered]);
  return meta;
}

export function triggerFileDownload(fileName: string, content: string) {
  if (typeof window === 'undefined') return;
  const blob = new Blob([content], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export async function fetchBackupCatalog(state: NexBillState): Promise<BackupCatalogSummary> {
  ensureBrowserDailyBackup(state, false);

  const token = getAuthToken('retail');

  if (hasHardenedDesktopBridge() && window.nexbillDesktop?.listBackups) {
    try {
      const desktopCatalog = await window.nexbillDesktop.listBackups(token);
      if (desktopCatalog?.ok) {
        return {
          dailyDir: desktopCatalog.dailyDir,
          manualDir: desktopCatalog.manualDir,
          daily: desktopCatalog.daily,
          manual: desktopCatalog.manual,
        };
      }
    } catch {
      // fall through to API/browser
    }
  }

  for (const base of API_BASE_CANDIDATES) {
    try {
      const res = await fetch(`${base}/api/backups`, {
        cache: 'no-store',
        headers: { ...getAuthHeaders('retail') },
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { ok?: boolean } & BackupCatalogSummary;
      if (data.ok) {
        return {
          dailyDir: data.dailyDir,
          manualDir: data.manualDir,
          daily: data.daily,
          manual: data.manual,
        };
      }
    } catch {
      // try next candidate
    }
  }

  const localEntries = readBrowserStore();
  return {
    dailyDir: 'Browser Local Archive (Daily)',
    manualDir: 'Browser Downloads',
    daily: localEntries.filter((e) => e.meta.kind === 'daily').map((e) => e.meta),
    manual: localEntries.filter((e) => e.meta.kind === 'manual').map((e) => e.meta),
  };
}

export async function createBackupNow(
  kind: 'manual' | 'daily',
  state: NexBillState,
  alsoDownloadManual = true,
): Promise<{ ok: boolean; meta?: BackupSnapshotMeta; message: string }> {
  const dateLabel = getLocalDateKey();
  if (kind === 'daily') {
    ensureBrowserDailyBackup(state, true);
  } else {
    const tsKey = getLocalTimestampKey();
    const metrics = computeStateMetrics(state);
    const createdAt = new Date().toISOString();
    const fileName = `nexbill-backup-${tsKey}.json`;
    const json = JSON.stringify(
      { backupKind: 'manual', dateLabel, createdAt, metrics, state },
      null,
      2,
    );
    const existing = readBrowserStore();
    writeBrowserStore([
      {
        meta: {
          fileName,
          kind: 'manual',
          dateLabel,
          createdAt,
          sizeBytes: json.length,
          ...metrics,
        },
        json,
      },
      ...existing,
    ]);
  }

  const token = getAuthToken('retail');

  if (hasHardenedDesktopBridge() && window.nexbillDesktop) {
    if (kind === 'manual' && alsoDownloadManual && window.nexbillDesktop.exportBackup) {
      const exp = await window.nexbillDesktop.exportBackup(state, token);
      if (exp.ok) {
        return {
          ok: true,
          message: `Manual backup saved (${exp.filePath ?? 'Desktop archive'}).`,
        };
      }
    }
    if (window.nexbillDesktop.createBackupSnapshot) {
      const created = await window.nexbillDesktop.createBackupSnapshot(kind, state, token);
      if (created?.ok) {
        return {
          ok: true,
          meta: created.meta,
          message:
            kind === 'daily'
              ? `Daily backup updated for ${dateLabel} (${created.meta?.billsCount ?? state.invoices.length} bills).`
              : `Normal backup snapshot saved (${created.meta?.fileName ?? ''}).`,
        };
      }
    }
  }

  for (const base of API_BASE_CANDIDATES) {
    try {
      const res = await fetch(`${base}/api/backups/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders('retail') },
        body: JSON.stringify({ kind, state }),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { ok?: boolean; meta?: BackupSnapshotMeta };
      if (data.ok) {
        if (kind === 'manual' && alsoDownloadManual && data.meta) {
          const dlRes = await fetch(
            `${base}/api/backups/download?kind=manual&file=${encodeURIComponent(data.meta.fileName)}`,
            { headers: { ...getAuthHeaders('retail') } },
          );
          if (dlRes.ok) {
            const raw = await dlRes.text();
            triggerFileDownload(data.meta.fileName, raw);
          }
        }
        return {
          ok: true,
          meta: data.meta,
          message:
            kind === 'daily'
              ? `Daily backup saved for ${dateLabel} (${state.invoices.length} bill(s)).`
              : `Manual backup downloaded & archived (${data.meta?.fileName ?? dateLabel}).`,
        };
      }
    } catch {
      // fallback below
    }
  }

  if (kind === 'manual' && alsoDownloadManual) {
    const fallbackName = `NexBill-Backup-${getLocalTimestampKey()}.nexbill.json`;
    triggerFileDownload(fallbackName, JSON.stringify({ backupKind: 'manual', createdAt: new Date().toISOString(), state }, null, 2));
    return {
      ok: true,
      message: `Manual backup downloaded (${fallbackName}).`,
    };
  }

  return {
    ok: true,
    message: `Daily browser backup saved for ${dateLabel} (${state.invoices.length} bill(s)).`,
  };
}

export async function downloadArchivedBackup(
  meta: BackupSnapshotMeta,
  fallbackState: NexBillState,
): Promise<boolean> {
  const token = getAuthToken('retail');
  if (hasHardenedDesktopBridge() && window.nexbillDesktop?.downloadBackupFile) {
    try {
      const res = await window.nexbillDesktop.downloadBackupFile(meta.kind, meta.fileName, token);
      if (res?.ok) return true;
      if (res?.canceled) return false;
    } catch {
      // fallback to API/local
    }
  }

  for (const base of API_BASE_CANDIDATES) {
    try {
      const res = await fetch(
        `${base}/api/backups/download?kind=${encodeURIComponent(meta.kind)}&file=${encodeURIComponent(meta.fileName)}`,
        { headers: { ...getAuthHeaders('retail') } },
      );
      if (res.ok) {
        const raw = await res.text();
        triggerFileDownload(meta.fileName, raw);
        return true;
      }
    } catch {
      // try next
    }
  }

  const localEntry = readBrowserStore().find((e) => e.meta.fileName === meta.fileName);
  if (localEntry) {
    triggerFileDownload(meta.fileName, localEntry.json);
    return true;
  }

  triggerFileDownload(
    meta.fileName,
    JSON.stringify({ backupKind: meta.kind, dateLabel: meta.dateLabel, state: fallbackState }, null, 2),
  );
  return true;
}

export async function loadArchivedBackupState(
  meta: BackupSnapshotMeta,
  fallbackState: NexBillState,
): Promise<NexBillState> {
  for (const base of API_BASE_CANDIDATES) {
    try {
      const res = await fetch(
        `${base}/api/backups/download?kind=${encodeURIComponent(meta.kind)}&file=${encodeURIComponent(meta.fileName)}`,
        { cache: 'no-store', headers: { ...getAuthHeaders('retail') } },
      );
      if (res.ok) {
        const raw = await res.text();
        const extracted = extractRestorableBackupState(raw);
        if (extracted) return extracted;
      }
    } catch {
      // try next candidate
    }
  }

  const localEntry = readBrowserStore().find((e) => e.meta.fileName === meta.fileName);
  if (localEntry) {
    const extracted = extractRestorableBackupState(localEntry.json);
    if (extracted) return extracted;
  }

  return fallbackState;
}

export function extractRestorableBackupState(rawText: string): NexBillState | null {
  try {
    const parsed = JSON.parse(rawText) as { state?: NexBillState } & Partial<NexBillState>;
    const candidate = parsed?.state && Array.isArray(parsed.state.tenants) ? parsed.state : parsed;
    if (!candidate || !Array.isArray(candidate.tenants) || !Array.isArray(candidate.products)) {
      return null;
    }
    return candidate as NexBillState;
  } catch {
    return null;
  }
}
