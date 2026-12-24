import { useCallback, useEffect, useRef, useState } from 'react';
import { createEmptyNexBillState, ensureDemoAccessSeeded } from './seedData';
import type { NexBillState, UserRole } from './types';

export interface NexBillDesktopBridge {
  isDesktopApp: boolean;
  platform: string;
  loadStateSync: () => NexBillState | null;
  saveState: (state: NexBillState) => Promise<{ ok: boolean; error?: string }>;
  onStateUpdated?: (callback: (state: NexBillState) => void) => () => void;
  getAppInfo: () => Promise<{
    isDesktopApp: boolean;
    appVersion: string;
    platform: string;
    dataPath: string;
  }>;
  exportBackup: (state: NexBillState) => Promise<{ ok?: boolean; canceled?: boolean; filePath?: string }>;
  importBackup: () => Promise<{ ok?: boolean; canceled?: boolean; data?: NexBillState }>;
  printThermalReceipt: (receiptHtml: string) => Promise<{ ok: boolean; error?: string }>;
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

  const merged = {
    ...incoming,
    activeTenantId: stillHasActiveTenant ? current.activeTenantId : incoming.activeTenantId,
    activeBranchId: stillHasActiveBranch ? current.activeBranchId : incoming.activeBranchId,
    activeEmployeeId: stillHasActiveEmp ? current.activeEmployeeId : incoming.activeEmployeeId,
    activeRole: stillHasActiveEmp ? current.activeRole : incoming.activeRole,
    activeCounterId: current.activeCounterId,
  };
  return ensureDemoAccessSeeded(merged);
}

function loadInitialState(): NexBillState {
  if (typeof window === 'undefined') return ensureDemoAccessSeeded(createEmptyNexBillState());
  try {
    if (window.nexbillDesktop) {
      const desktopState = window.nexbillDesktop.loadStateSync();
      if (isValidState(desktopState)) return ensureDemoAccessSeeded(desktopState);
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return ensureDemoAccessSeeded(createEmptyNexBillState());
    const parsed = JSON.parse(raw);
    return ensureDemoAccessSeeded(isValidState(parsed) ? parsed : createEmptyNexBillState());
  } catch {
    return ensureDemoAccessSeeded(createEmptyNexBillState());
  }
}

export function useNexBillStore() {
  const [state, setState] = useState<NexBillState>(loadInitialState);
  const stateRef = useRef<NexBillState>(state);
  const serverVersionRef = useRef<number>(0);

  stateRef.current = state;

  const pushToStoreApi = useCallback(async (next: NexBillState) => {
    if (typeof window === 'undefined' || window.nexbillDesktop) {
      return;
    }
    for (const url of getStoreApiCandidates()) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state: next }),
          keepalive: true,
        });
        if (res.ok) {
          const data = (await res.json()) as { version?: number };
          if (typeof data.version === 'number') {
            serverVersionRef.current = data.version;
          }
          return;
        }
      } catch {
        // Try next sync candidate endpoint
      }
    }
  }, []);

  const commitState = useCallback(
    (nextOrUpdater: NexBillState | ((prev: NexBillState) => NexBillState)) => {
      setState((prev) => {
        const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
        try {
          if (window.nexbillDesktop) {
            void window.nexbillDesktop.saveState(next);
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
    [pushToStoreApi],
  );

  const refreshFromStoreApi = useCallback(
    async (force = true): Promise<NexBillState | null> => {
      if (typeof window === 'undefined') return stateRef.current;
      if (window.nexbillDesktop) {
        const desktopState = window.nexbillDesktop.loadStateSync();
        if (isValidState(desktopState)) {
          const merged = mergeIncomingState(stateRef.current, desktopState);
          if (JSON.stringify(merged) !== JSON.stringify(stateRef.current)) {
            stateRef.current = merged;
            setState(merged);
          }
          return merged;
        }
        return stateRef.current;
      }

      for (const url of getStoreApiCandidates()) {
        try {
          const res = await fetch(url, { cache: 'no-store' });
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
          setState((current) => mergeIncomingState(current, incoming));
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
