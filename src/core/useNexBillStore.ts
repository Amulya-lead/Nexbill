import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearAuthToken,
  decodeTokenClaimsUnsafe,
  getAuthHeaders,
  getAuthToken,
  hasHardenedDesktopBridge,
  purgeLegacyInsecureStorage,
  readTenantOfflineCache,
  verifySessionServerOrDesktop,
  writeTenantOfflineCache,
  type AuthDirectorySummary,
  type ServerSessionMeta,
} from './authClient';
import { ensureBrowserDailyBackup } from './backupService';
import { createEmptyNexBillState } from './seedData';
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
  getAuthDirectory: (scope: StoreSyncScope) => Promise<AuthDirectorySummary>;
  authLogin: (payload: {
    mode: 'PORTAL' | 'POS';
    email?: string;
    password?: string;
    branchId?: string;
    counterId?: string;
    shiftPin?: string;
  }) => Promise<{
    ok: boolean;
    error?: string;
    token?: string;
    session?: ServerSessionMeta;
    state?: NexBillState;
  }>;
  authAdminLogin: (payload: { email: string; password: string }) => Promise<{
    ok: boolean;
    error?: string;
    token?: string;
    session?: ServerSessionMeta;
    state?: NexBillState;
  }>;
  authVerifySession: (
    token: string,
    expectedScope?: StoreSyncScope,
  ) => Promise<{
    ok: boolean;
    error?: string;
    session?: ServerSessionMeta;
    state?: NexBillState;
  }>;
  authLogout: (token: string) => Promise<{ ok: boolean }>;
  verifyManagerPin: (token: string, pin: string) => Promise<{ ok: boolean; error?: string }>;
  changeAdminPassword: (
    token: string,
    currentPassword: string,
    newPassword: string,
  ) => Promise<{ ok: boolean; token?: string; state?: NexBillState; error?: string }>;
  loadStateSync: (token: string) => NexBillState | null;
  saveState: (
    state: NexBillState,
    scope?: StoreSyncScope,
    token?: string,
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
    token?: string,
  ) => Promise<{ ok?: boolean; canceled?: boolean; filePath?: string; meta?: BackupSnapshotMeta }>;
  importBackup: (token?: string) => Promise<{ ok?: boolean; canceled?: boolean; data?: NexBillState }>;
  listBackups?: (token?: string) => Promise<{ ok?: boolean } & BackupCatalogSummary>;
  createBackupSnapshot?: (
    kind: 'manual' | 'daily',
    state?: NexBillState,
    token?: string,
  ) => Promise<{ ok?: boolean; meta?: BackupSnapshotMeta; catalog?: BackupCatalogSummary }>;
  downloadBackupFile?: (
    kind: 'manual' | 'daily',
    fileName: string,
    token?: string,
  ) => Promise<{ ok?: boolean; canceled?: boolean; filePath?: string }>;
  printThermalReceipt: (receiptHtml: string) => Promise<{ ok: boolean; error?: string }>;
  saveHtmlAsPdf?: (
    html: string,
    defaultFileName?: string,
  ) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }>;
  syncCloudNow?: (token?: string) => Promise<NexBillState | null>;
  reloadApp?: () => Promise<{ ok: boolean }>;
  findProductPhoto?: (
    opts: {
      name: string;
      category?: string;
      barcode?: string;
      variant?: number;
    },
    token?: string,
  ) => Promise<{ ok: boolean; imageUrl?: string; suggestedName?: string }>;
}

declare global {
  interface Window {
    nexbillDesktop?: NexBillDesktopBridge;
  }
}

const CHANNEL_NAME = 'nexbill_local_store_gateway_sync_v4';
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
    activeCounterId: current.activeCounterId || incoming.activeCounterId,
  };
}

function loadInitialAuthenticatedState(scope: StoreSyncScope): NexBillState {
  if (typeof window === 'undefined') return createEmptyNexBillState();
  purgeLegacyInsecureStorage();
  const token = getAuthToken(scope);
  if (!token) {
    return createEmptyNexBillState();
  }
  try {
    if (hasHardenedDesktopBridge() && window.nexbillDesktop) {
      const desktopState = window.nexbillDesktop.loadStateSync(token);
      if (isValidState(desktopState)) return desktopState;
    }
    if (scope === 'retail') {
      const claims = decodeTokenClaimsUnsafe(token);
      if (claims && claims.exp > Date.now()) {
        const cached = readTenantOfflineCache(claims.tenantId);
        if (cached) return cached;
      }
    }
  } catch {
    // start clean
  }
  return createEmptyNexBillState();
}

export function useNexBillStore(
  scope: StoreSyncScope = 'retail',
  options?: { onSessionInvalidated?: () => void },
) {
  const [state, setState] = useState<NexBillState>(() => loadInitialAuthenticatedState(scope));
  const stateRef = useRef<NexBillState>(state);
  const serverVersionRef = useRef<number>(0);
  const pendingMutationsRef = useRef<number>(0);
  const invalidatedCbRef = useRef(options?.onSessionInvalidated);
  invalidatedCbRef.current = options?.onSessionInvalidated;

  stateRef.current = state;

  const handleUnauthorized = useCallback(() => {
    clearAuthToken(scope);
    const clean = createEmptyNexBillState();
    stateRef.current = clean;
    setState(clean);
    invalidatedCbRef.current?.();
  }, [scope]);

  const applyAuthenticatedState = useCallback(
    (incoming: NexBillState) => {
      stateRef.current = incoming;
      setState(incoming);
      if (scope === 'retail') {
        writeTenantOfflineCache(incoming);
        ensureBrowserDailyBackup(incoming, false);
      }
    },
    [scope],
  );

  const pushToStoreApi = useCallback(
    async (next: NexBillState): Promise<{ ok: boolean; error?: string }> => {
      if (typeof window === 'undefined' || hasHardenedDesktopBridge()) {
        return { ok: true };
      }
      const token = getAuthToken(scope);
      if (!token) return { ok: false, error: 'Authentication required.' };

      pendingMutationsRef.current += 1;
      try {
        let lastError = 'Unable to save to Store API.';
        for (const url of getStoreApiCandidates()) {
          try {
            const res = await fetch(url, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ state: next, scope }),
              keepalive: true,
            });
            if (res.status === 401 || res.status === 403) {
              handleUnauthorized();
              return { ok: false, error: 'Session expired. Please sign in again.' };
            }
            if (res.ok) {
              const data = (await res.json()) as { version?: number; state?: unknown };
              if (typeof data.version === 'number') {
                serverVersionRef.current = Math.max(serverVersionRef.current, data.version);
              }
              if (isValidState(data.state)) {
                const synced = mergeIncomingState(stateRef.current, data.state);
                if (JSON.stringify(synced) !== JSON.stringify(stateRef.current)) {
                  stateRef.current = synced;
                  setState(synced);
                  if (scope === 'retail') writeTenantOfflineCache(synced);
                }
              }
              return { ok: true };
            }
            const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
            if (errJson?.error) lastError = errJson.error;
          } catch {
            // Try next sync candidate endpoint
          }
        }
        return { ok: false, error: lastError };
      } finally {
        pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
      }
    },
    [handleUnauthorized, scope],
  );

  const commitStateAndFlush = useCallback(
    async (next: NexBillState): Promise<{ ok: boolean; error?: string }> => {
      const token = getAuthToken(scope);
      if (!token) return { ok: false, error: 'Authentication required. Please sign in again.' };
      if (scope === 'retail' && (!Array.isArray(next.tenants) || next.tenants.length === 0)) {
        return { ok: false, error: 'Store workspace is still hydrating. Please retry in a moment.' };
      }

      stateRef.current = next;
      setState(next);
      try {
        if (scope === 'retail') {
          ensureBrowserDailyBackup(next, false);
          writeTenantOfflineCache(next);
        }
        if (hasHardenedDesktopBridge() && window.nexbillDesktop) {
          pendingMutationsRef.current += 1;
          try {
            const res = await window.nexbillDesktop.saveState(next, scope, token);
            if (res?.ok && isValidState(res.state)) {
              const synced = mergeIncomingState(stateRef.current, res.state);
              stateRef.current = synced;
              setState(synced);
              if (scope === 'retail') writeTenantOfflineCache(synced);
              return { ok: true };
            }
            if (res && res.ok === false && res.error?.toLowerCase().includes('sign in')) {
              handleUnauthorized();
            }
            return { ok: false, error: res?.error || 'Could not save state on desktop.' };
          } finally {
            pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
          }
        }
        const netRes = await pushToStoreApi(next);
        if (netRes.ok && 'BroadcastChannel' in window && scope === 'retail') {
          const activeTid = next.activeTenantId;
          const channel = new BroadcastChannel(CHANNEL_NAME);
          channel.postMessage({ type: 'GATEWAY_STATE_SYNC', tenantId: activeTid, state: next });
          channel.close();
        }
        return netRes;
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Save failed.' };
      }
    },
    [handleUnauthorized, pushToStoreApi, scope],
  );

  const commitState = useCallback(
    (nextOrUpdater: NexBillState | ((prev: NexBillState) => NexBillState)) => {
      const token = getAuthToken(scope);
      if (!token) return;

      setState((prev) => {
        const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
        stateRef.current = next;
        if (scope === 'retail' && (!Array.isArray(next.tenants) || next.tenants.length === 0)) {
          return next;
        }
        try {
          if (scope === 'retail') {
            ensureBrowserDailyBackup(next, false);
            writeTenantOfflineCache(next);
          }
          if (hasHardenedDesktopBridge() && window.nexbillDesktop) {
            pendingMutationsRef.current += 1;
            void window.nexbillDesktop
              .saveState(next, scope, token)
              .then((res) => {
                if (res?.ok && isValidState(res.state)) {
                  const synced = mergeIncomingState(stateRef.current, res.state);
                  if (JSON.stringify(synced) !== JSON.stringify(stateRef.current)) {
                    stateRef.current = synced;
                    setState(synced);
                    if (scope === 'retail') writeTenantOfflineCache(synced);
                  }
                } else if (res && res.ok === false && res.error?.toLowerCase().includes('sign in')) {
                  handleUnauthorized();
                }
              })
              .finally(() => {
                pendingMutationsRef.current = Math.max(0, pendingMutationsRef.current - 1);
              });
          } else {
            void pushToStoreApi(next);
          }
          if ('BroadcastChannel' in window && scope === 'retail') {
            const activeTid = next.activeTenantId;
            const channel = new BroadcastChannel(CHANNEL_NAME);
            channel.postMessage({ type: 'GATEWAY_STATE_SYNC', tenantId: activeTid, state: next });
            channel.close();
          }
        } catch {
          // Ignore storage errors
        }
        return next;
      });
    },
    [handleUnauthorized, pushToStoreApi, scope],
  );

  const refreshFromStoreApi = useCallback(
    async (force = true): Promise<NexBillState | null> => {
      if (typeof window === 'undefined') return stateRef.current;
      const token = getAuthToken(scope);
      if (!token) return null;

      if (hasHardenedDesktopBridge() && window.nexbillDesktop) {
        const verified = await verifySessionServerOrDesktop(scope);
        if (verified.unauthorized) {
          handleUnauthorized();
          return null;
        }
        if (verified.ok && verified.state && isValidState(verified.state)) {
          const mergedLocal = mergeIncomingState(stateRef.current, verified.state);
          if (JSON.stringify(mergedLocal) !== JSON.stringify(stateRef.current)) {
            stateRef.current = mergedLocal;
            setState(mergedLocal);
          }
        }
        if (force && window.nexbillDesktop.syncCloudNow) {
          const cloudSynced = await window.nexbillDesktop.syncCloudNow(token);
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
          const res = await fetch(targetUrl, {
            cache: 'no-store',
            headers: { ...getAuthHeaders(scope) },
          });
          if (res.status === 401 || res.status === 403) {
            handleUnauthorized();
            return null;
          }
          if (!res.ok) continue;
          const payload = (await res.json()) as { version?: number; state?: unknown };
          const incomingVersion = typeof payload.version === 'number' ? payload.version : 0;
          if (pendingMutationsRef.current > 0) {
            return stateRef.current;
          }
          if (isValidState(payload.state)) {
            if (force || incomingVersion > serverVersionRef.current) {
              serverVersionRef.current = Math.max(serverVersionRef.current, incomingVersion);
              if (scope === 'retail') writeTenantOfflineCache(payload.state);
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

      return stateRef.current;
    },
    [handleUnauthorized, scope],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cleanupDesktop: (() => void) | undefined;
    if (hasHardenedDesktopBridge() && window.nexbillDesktop?.onStateUpdated) {
      cleanupDesktop = window.nexbillDesktop.onStateUpdated((incoming) => {
        if (!getAuthToken(scope)) return;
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
    if ('BroadcastChannel' in window && scope === 'retail') {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event) => {
        const token = getAuthToken('retail');
        const claims = decodeTokenClaimsUnsafe(token);
        if (
          token &&
          claims?.tenantId &&
          event.data?.type === 'GATEWAY_STATE_SYNC' &&
          event.data?.tenantId === claims.tenantId &&
          isValidState(event.data?.state)
        ) {
          setState((current) => mergeIncomingState(current, event.data.state as NexBillState));
        }
      };
    }

    if (getAuthToken(scope)) {
      void refreshFromStoreApi(true);
    }

    const pollTimer = window.setInterval(() => {
      if (getAuthToken(scope)) {
        void refreshFromStoreApi(false);
      }
    }, 2500);

    const onFocus = () => {
      if (getAuthToken(scope)) {
        void refreshFromStoreApi(true);
      }
    };
    window.addEventListener('focus', onFocus);

    return () => {
      cleanupDesktop?.();
      channel?.close();
      window.removeEventListener('focus', onFocus);
      window.clearInterval(pollTimer);
    };
  }, [refreshFromStoreApi, scope]);

  const clearWorkspaceData = useCallback(() => {
    const fresh = createEmptyNexBillState();
    stateRef.current = fresh;
    setState(fresh);
  }, []);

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
    commitStateAndFlush,
    applyAuthenticatedState,
    refreshFromStoreApi,
    clearWorkspaceData,
    setActiveCounter,
    setActiveRole,
  };
}
