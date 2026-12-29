import { useCallback, useEffect, useRef, useState } from 'react';
import { ensureBrowserDailyBackup } from './backupService';
import { createEmptyNexBillState } from './seedData';
import {
  getEnvSupabaseConfig,
  pullStateFromSupabase,
  pushStateToSupabase,
} from './supabaseSync';
import type {
  BackupCatalogSummary,
  BackupSnapshotMeta,
  NexBillState,
  UserRole,
} from './types';

export type StoreSyncScope = 'retail' | 'admin';

export interface NexBillDesktopBridge {
  isDesktopApp: boolean;
  platform: string;
  loadStateSync: () => NexBillState | null;
  saveState: (
    state: NexBillState,
    scope?: StoreSyncScope,
  ) => Promise<{ ok: boolean; state?: NexBillState; error?: string }>;
  onStateUpdated?: (callback: (state: NexBillState) => void) => () => void;
  getAppInfo: () => Promise<{
    isDesktopApp: boolean;
    appVersion: string;
    platform: string;
    dataPath: string;
  }>;
  exportBackup: (
    state: NexBillState,
  ) => Promise<{ ok?: boolean; canceled?: boolean; filePath?: string; meta?: BackupSnapshotMeta }>;
  importBackup: () => Promise<{ ok?: boolean; canceled?: boolean; data?: NexBillState }>;
  listBackups?: () => Promise<{ ok?: boolean } & BackupCatalogSummary>;
  createBackupSnapshot?: (
    kind: 'manual' | 'daily',
    state?: NexBillState,
  ) => Promise<{ ok?: boolean; meta?: BackupSnapshotMeta; catalog?: BackupCatalogSummary }>;
  downloadBackupFile?: (
    kind: 'manual' | 'daily',
    fileName: string,
  ) => Promise<{ ok?: boolean; canceled?: boolean; filePath?: string }>;
  printThermalReceipt: (receiptHtml: string) => Promise<{ ok: boolean; error?: string }>;
  saveHtmlAsPdf?: (
    html: string,
    defaultFileName?: string,
  ) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }>;
  syncCloudNow?: () => Promise<NexBillState | null>;
  reloadApp?: () => Promise<{ ok: boolean }>;
  findProductPhoto?: (opts: {
    name: string;
    category?: string;
    barcode?: string;
    variant?: number;
  }) => Promise<{ ok: boolean; imageUrl?: string; suggestedName?: string }>;
}

declare global {
  interface Window {
    nexbillDesktop?: NexBillDesktopBridge;
  }
}

const STORAGE_KEY = 'nexbill_retail_os_state_v3';
const CHANNEL_NAME = 'nexbill_local_store_gateway_sync_v3';
const STORE_API_PORT = 4310;

function getStoreApiCandidates(): string[] {
  const candidates: string[] = [];
  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    candidates.push('./api/state');
    const host = window.location.hostname || '127.0.0.1';
    candidates.push(`http://${host}:${STORE_API_PORT}/api/state`);
  }
  candidates.push(`http://127.0.0.1:${STORE_API_PORT}/api/state`);
  candidates.push(`http://localhost:${STORE_API_PORT}/api/state`);
  return Array.from(new Set(candidates));
}

function isValidState(candidate: unknown): candidate is NexBillState {
  if (!candidate || typeof candidate !== 'object') return false;
  const parsed = candidate as NexBillState;
  return Array.isArray(parsed.tenants) && Array.isArray(parsed.products);
}

function mergeIncomingState(current: NexBillState, incoming: NexBillState): NexBillState {
  const stillHasActiveEmp =
    current.activeEmployeeId &&
    incoming.employees.some((e) => e.id === current.activeEmployeeId);
  const stillHasActiveTenant =
    current.activeTenantId &&
    incoming.tenants.some((t) => t.id === current.activeTenantId);
  const stillHasActiveBranch =
    current.activeBranchId &&
    incoming.branches.some((b) => b.id === current.activeBranchId);

  return {
    ...incoming,
    activeTenantId: stillHasActiveTenant ? current.activeTenantId : incoming.activeTenantId,
    activeBranchId: stillHasActiveBranch ? current.activeBranchId : incoming.activeBranchId,
    activeEmployeeId: stillHasActiveEmp ? current.activeEmployeeId : incoming.activeEmployeeId,
    activeRole: stillHasActiveEmp ? current.activeRole : incoming.activeRole,
    activeCounterId: current.activeCounterId,
  };
}

function loadInitialState(): NexBillState {
  if (typeof window === 'undefined') return createEmptyNexBillState();
  try {
    if (window.nexbillDesktop) {
      const desktopState = window.nexbillDesktop.loadStateSync();
      if (isValidState(desktopState)) return desktopState;
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyNexBillState();
    const parsed = JSON.parse(raw);
    return isValidState(parsed) ? parsed : createEmptyNexBillState();
  } catch {
    return createEmptyNexBillState();
  }
}

export function useNexBillStore(scope: StoreSyncScope = 'retail') {
  const [state, setState] = useState<NexBillState>(loadInitialState);
  const stateRef = useRef<NexBillState>(state);
  const serverVersionRef = useRef<number>(0);

  stateRef.current = state;

  const pushToStoreApi = useCallback(
    async (next: NexBillState) => {
      if (typeof window === 'undefined' || window.nexbillDesktop) {
        return;
      }
      let pushedLocalApi = false;
      for (const url of getStoreApiCandidates()) {
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ state: next, scope }),
            keepalive: true,
          });
          if (res.ok) {
            pushedLocalApi = true;
            const data = (await res.json()) as { version?: number; state?: unknown };
            if (typeof data.version === 'number') {
              serverVersionRef.current = data.version;
            }
            if (isValidState(data.state)) {
              const synced = mergeIncomingState(stateRef.current, data.state);
              if (JSON.stringify(synced) !== JSON.stringify(stateRef.current)) {
                stateRef.current = synced;
                setState(synced);
                window.localStorage.setItem(STORAGE_KEY, JSON.stringify(synced));
              }
            }
            break;
          }
        } catch {
          // Try next sync candidate endpoint
        }
      }

      // If no local store API server is running (e.g. cloud-only browser), sync directly with Supabase
      if (!pushedLocalApi) {
        const sbConfig = getEnvSupabaseConfig();
        if (sbConfig) {
          const sbRes = await pushStateToSupabase(sbConfig, next, scope);
          if (sbRes.ok && isValidState(sbRes.state)) {
            const synced = mergeIncomingState(stateRef.current, sbRes.state);
            if (JSON.stringify(synced) !== JSON.stringify(stateRef.current)) {
              stateRef.current = synced;
              setState(synced);
              window.localStorage.setItem(STORAGE_KEY, JSON.stringify(synced));
            }
          }
        }
      }
    },
    [scope],
  );

  const commitState = useCallback(
    (nextOrUpdater: NexBillState | ((prev: NexBillState) => NexBillState)) => {
      setState((prev) => {
        const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
        stateRef.current = next;
        try {
          ensureBrowserDailyBackup(next, false);
          if (window.nexbillDesktop) {
            void window.nexbillDesktop.saveState(next, scope).then((res) => {
              if (res?.ok && isValidState(res.state)) {
                const synced = mergeIncomingState(stateRef.current, res.state);
                if (JSON.stringify(synced) !== JSON.stringify(stateRef.current)) {
                  stateRef.current = synced;
                  setState(synced);
                  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(synced));
                }
              }
            });
          } else {
            void pushToStoreApi(next);
          }
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          if ('BroadcastChannel' in window) {
            const ch = new BroadcastChannel(CHANNEL_NAME);
            ch.postMessage({ type: 'GATEWAY_STATE_SYNC', state: next });
            ch.close();
          }
        } catch {
          // Ignore storage quota issues
        }
        return next;
      });
    },
    [pushToStoreApi, scope],
  );

  const refreshFromStoreApi = useCallback(
    async (force = true): Promise<NexBillState | null> => {
      if (typeof window === 'undefined') return stateRef.current;
      if (window.nexbillDesktop) {
        const localDesktop = window.nexbillDesktop.loadStateSync();
        if (isValidState(localDesktop)) {
          const mergedLocal = mergeIncomingState(stateRef.current, localDesktop);
          if (JSON.stringify(mergedLocal) !== JSON.stringify(stateRef.current)) {
            stateRef.current = mergedLocal;
            setState(mergedLocal);
          }
        }
        if (force && window.nexbillDesktop.syncCloudNow) {
          const cloudSynced = await window.nexbillDesktop.syncCloudNow();
          if (isValidState(cloudSynced)) {
            const mergedCloud = mergeIncomingState(stateRef.current, cloudSynced);
            if (JSON.stringify(mergedCloud) !== JSON.stringify(stateRef.current)) {
              stateRef.current = mergedCloud;
              setState(mergedCloud);
            }
            return mergedCloud;
          }
        }
        return stateRef.current;
      }

      for (const url of getStoreApiCandidates()) {
        try {
          const targetUrl = force ? `${url}?sync=1` : url;
          const res = await fetch(targetUrl, { cache: 'no-store' });
          if (!res.ok) continue;
          const payload = (await res.json()) as { version?: number; state?: unknown };
          const incomingVersion = typeof payload.version === 'number' ? payload.version : 0;
          if (isValidState(payload.state)) {
            if (force || incomingVersion > serverVersionRef.current) {
              serverVersionRef.current = Math.max(serverVersionRef.current, incomingVersion);
              window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload.state));
              const merged = mergeIncomingState(stateRef.current, payload.state);
              if (JSON.stringify(merged) !== JSON.stringify(stateRef.current)) {
                stateRef.current = merged;
                setState(merged);
              }
              return merged;
            }
            return stateRef.current;
          }
        } catch {
          // Try next sync candidate endpoint
        }
      }

      const sbConfig = getEnvSupabaseConfig();
      if (sbConfig) {
        const remote = await pullStateFromSupabase(sbConfig);
        if (remote && isValidState(remote.state)) {
          if (force || remote.version > serverVersionRef.current) {
            serverVersionRef.current = Math.max(serverVersionRef.current, remote.version);
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(remote.state));
            const merged = mergeIncomingState(stateRef.current, remote.state);
            if (JSON.stringify(merged) !== JSON.stringify(stateRef.current)) {
              stateRef.current = merged;
              setState(merged);
            }
            return merged;
          }
        }
      }
      return stateRef.current;
    },
    [],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cleanupDesktop: (() => void) | undefined;
    if (window.nexbillDesktop?.onStateUpdated) {
      cleanupDesktop = window.nexbillDesktop.onStateUpdated((incoming) => {
        if (isValidState(incoming)) {
          setState((current) => {
            const next = mergeIncomingState(current, incoming);
            stateRef.current = next;
            return next;
          });
        }
      });
    }

    let channel: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event) => {
        if (event.data?.type === 'GATEWAY_STATE_SYNC' && isValidState(event.data?.state)) {
          setState((current) => mergeIncomingState(current, event.data.state as NexBillState));
        }
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (isValidState(parsed)) {
            setState((current) => mergeIncomingState(current, parsed));
          }
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', onStorage);

    void refreshFromStoreApi(true);
    const pollTimer = window.setInterval(() => {
      void refreshFromStoreApi(false);
    }, 2000);
    const onFocus = () => {
      void refreshFromStoreApi(true);
    };
    window.addEventListener('focus', onFocus);

    return () => {
      cleanupDesktop?.();
      channel?.close();
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onFocus);
      window.clearInterval(pollTimer);
    };
  }, [refreshFromStoreApi]);

  const clearWorkspaceData = useCallback(() => {
    const fresh = createEmptyNexBillState();
    commitState(fresh);
  }, [commitState]);

  const setActiveCounter = useCallback(
    (counterId: string) => {
      commitState((prev) => ({ ...prev, activeCounterId: counterId }));
    },
    [commitState],
  );

  const setActiveRole = useCallback(
    (role: UserRole) => {
      commitState((prev) => ({ ...prev, activeRole: role }));
    },
    [commitState],
  );

  return {
    state,
    isDesktopApp: typeof window !== 'undefined' && Boolean(window.nexbillDesktop?.isDesktopApp),
    commitState,
    refreshFromStoreApi,
    clearWorkspaceData,
    setActiveCounter,
    setActiveRole,
  };
}
