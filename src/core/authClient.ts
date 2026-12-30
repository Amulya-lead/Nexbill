import type { NexBillState } from './types';

export type AuthScope = 'retail' | 'admin';

export const RETAIL_TOKEN_KEY = 'nexbill_retail_auth_token_v2';
export const ADMIN_TOKEN_KEY = 'nexbill_admin_auth_token_v2';
export const RETAIL_CACHE_KEY = 'nexbill_retail_cache_v2';

const LEGACY_KEYS = [
  'nexbill_retail_os_state_v3',
  'nexbill_retail_auth_session_v1',
  'nexbill_admin_auth_session_v1',
  'nexbill_browser_backups_v1',
];

const STORE_API_PORT = 4310;

export interface AuthDirectoryBranch {
  id: string;
  code: string;
  name: string;
}

export interface AuthDirectorySummary {
  ok: boolean;
  hasProvisionedStores?: boolean;
  branches?: AuthDirectoryBranch[];
  storesCount?: number;
  branchesCount?: number;
  staffCount?: number;
}

export interface ServerSessionMeta {
  sid: string;
  scope: AuthScope;
  tenantId?: string;
  branchId?: string;
  employeeId?: string;
  role?: string;
  counterId?: string;
  email?: string;
  iat: number;
  exp: number;
}

export function hasHardenedDesktopBridge(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.nexbillDesktop?.authVerifySession) &&
    Boolean(window.nexbillDesktop?.authLogout)
  );
}

export function getApiBaseCandidates(): string[] {
  const candidates: string[] = [];
  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    candidates.push('./api');
    const host = window.location.hostname || '127.0.0.1';
    candidates.push(`http://${host}:${STORE_API_PORT}/api`);
  }
  candidates.push(`http://127.0.0.1:${STORE_API_PORT}/api`);
  candidates.push(`http://localhost:${STORE_API_PORT}/api`);
  return Array.from(new Set(candidates));
}

export function purgeLegacyInsecureStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const k of LEGACY_KEYS) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

export function getAuthToken(scope: AuthScope): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(scope === 'admin' ? ADMIN_TOKEN_KEY : RETAIL_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setAuthToken(scope: AuthScope, token: string): void {
  if (typeof window === 'undefined') return;
  try {
    purgeLegacyInsecureStorage();
    window.localStorage.setItem(scope === 'admin' ? ADMIN_TOKEN_KEY : RETAIL_TOKEN_KEY, token);
  } catch {
    // ignore storage errors
  }
}

export function clearAuthToken(scope: AuthScope): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(scope === 'admin' ? ADMIN_TOKEN_KEY : RETAIL_TOKEN_KEY);
    if (scope === 'retail') {
      window.localStorage.removeItem(RETAIL_CACHE_KEY);
    }
    purgeLegacyInsecureStorage();
  } catch {
    // ignore storage errors
  }
}

export function getAuthHeaders(scope: AuthScope): Record<string, string> {
  const token = getAuthToken(scope);
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function decodeTokenClaimsUnsafe(token: string): ServerSessionMeta | null {
  try {
    if (!token || !token.startsWith('nb_tok.')) return null;
    const body = token.slice('nb_tok.'.length);
    const dotIdx = body.indexOf('.');
    if (dotIdx <= 0) return null;
    const b64 = body.slice(0, dotIdx).replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const json = atob(pad);
    const parsed = JSON.parse(json) as ServerSessionMeta;
    if (!parsed || typeof parsed.exp !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function readTenantOfflineCache(expectedTenantId?: string): NexBillState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(RETAIL_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as NexBillState;
    if (!parsed || !Array.isArray(parsed.tenants) || !Array.isArray(parsed.products)) {
      return null;
    }
    if (expectedTenantId && !parsed.tenants.some((t) => t.id === expectedTenantId)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeTenantOfflineCache(state: NexBillState): void {
  if (typeof window === 'undefined') return;
  try {
    // Defensive double-strip before touching localStorage
    const cleanState: NexBillState = {
      ...state,
      platformAdmin: null,
      tenants: state.tenants.map((t) => ({ ...t, managerApprovalPin: '__SERVER_VERIFIED__' })),
      employees: state.employees.map((e) => ({
        ...e,
        password: undefined,
        shiftPin: undefined,
      })),
    };
    window.localStorage.setItem(RETAIL_CACHE_KEY, JSON.stringify(cleanState));
  } catch {
    // ignore storage quota errors
  }
}

async function fetchFirstReachable(
  pathSuffix: string,
  init: RequestInit,
): Promise<{ reached: boolean; status: number; json: Record<string, unknown> | null }> {
  let lastBad: { reached: boolean; status: number; json: Record<string, unknown> | null } | null =
    null;
  for (const base of getApiBaseCandidates()) {
    try {
      const res = await fetch(`${base}${pathSuffix}`, {
        cache: 'no-store',
        ...init,
      });
      let json: Record<string, unknown> | null = null;
      try {
        json = (await res.json()) as Record<string, unknown>;
      } catch {
        json = null;
      }
      // If a Vite proxy / static host returned 5xx or non-API 404 HTML, try direct 4310 fallback
      if (res.status >= 500 || (res.status === 404 && json === null)) {
        lastBad = { reached: true, status: res.status, json };
        continue;
      }
      return { reached: true, status: res.status, json };
    } catch {
      // try next base URL
    }
  }
  return lastBad ?? { reached: false, status: 0, json: null };
}

export async function fetchAuthDirectory(
  scope: AuthScope,
  sync = true,
): Promise<AuthDirectorySummary> {
  if (hasHardenedDesktopBridge() && window.nexbillDesktop?.getAuthDirectory) {
    try {
      return await window.nexbillDesktop.getAuthDirectory(scope);
    } catch {
      // fall through
    }
  }

  const res = await fetchFirstReachable(
    `/auth/directory?scope=${scope}${sync ? '&sync=1' : ''}`,
    { method: 'GET' },
  );
  if (res.reached && res.json && res.json.ok) {
    return res.json as unknown as AuthDirectorySummary;
  }
  return { ok: false, hasProvisionedStores: false, branches: [] };
}

export async function loginRetailServerOrDesktop(payload: {
  mode: 'PORTAL' | 'POS';
  email?: string;
  password?: string;
  branchId?: string;
  counterId?: string;
  shiftPin?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  token?: string;
  session?: ServerSessionMeta;
  state?: NexBillState;
}> {
  if (hasHardenedDesktopBridge() && window.nexbillDesktop?.authLogin) {
    try {
      const res = await window.nexbillDesktop.authLogin(payload);
      if (res.ok && res.token && res.state) {
        setAuthToken('retail', res.token);
        writeTenantOfflineCache(res.state);
      }
      return res;
    } catch {
      // Fall through cleanly to HTTP API if desktop IPC fails
    }
  }

  const res = await fetchFirstReachable('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.reached) {
    return {
      ok: false,
      error: 'Authentication server unavailable. Ensure NexBill Store API is running.',
    };
  }

  if (res.status >= 200 && res.status < 300 && res.json?.ok && typeof res.json.token === 'string') {
    const token = res.json.token;
    const state = res.json.state as NexBillState;
    setAuthToken('retail', token);
    if (state) writeTenantOfflineCache(state);
    return {
      ok: true,
      token,
      session: res.json.session as ServerSessionMeta,
      state,
    };
  }

  return {
    ok: false,
    error: String(res.json?.error || 'Authentication failed.'),
  };
}

export async function loginAdminServerOrDesktop(payload: {
  email: string;
  password: string;
}): Promise<{
  ok: boolean;
  error?: string;
  token?: string;
  session?: ServerSessionMeta;
  state?: NexBillState;
}> {
  if (hasHardenedDesktopBridge() && window.nexbillDesktop?.authAdminLogin) {
    try {
      const res = await window.nexbillDesktop.authAdminLogin(payload);
      if (res.ok && res.token) {
        setAuthToken('admin', res.token);
      }
      return res;
    } catch {
      // Fall through cleanly to HTTP API if desktop IPC fails
    }
  }

  const res = await fetchFirstReachable('/auth/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.reached) {
    return {
      ok: false,
      error: 'Admin authentication server unavailable. Ensure NexBill Store API is running.',
    };
  }

  if (res.status >= 200 && res.status < 300 && res.json?.ok && typeof res.json.token === 'string') {
    const token = res.json.token;
    setAuthToken('admin', token);
    return {
      ok: true,
      token,
      session: res.json.session as ServerSessionMeta,
      state: res.json.state as NexBillState,
    };
  }

  return {
    ok: false,
    error: String(res.json?.error || 'Admin authentication failed.'),
  };
}

export async function verifySessionServerOrDesktop(scope: AuthScope): Promise<{
  ok: boolean;
  unauthorized?: boolean;
  offline?: boolean;
  session?: ServerSessionMeta;
  state?: NexBillState;
  error?: string;
}> {
  purgeLegacyInsecureStorage();
  const token = getAuthToken(scope);
  if (!token) {
    return { ok: false, unauthorized: true };
  }

  if (hasHardenedDesktopBridge() && window.nexbillDesktop?.authVerifySession) {
    try {
      const res = await window.nexbillDesktop.authVerifySession(token, scope);
      if (res.ok && res.state) {
        if (scope === 'retail') writeTenantOfflineCache(res.state);
        return { ok: true, session: res.session, state: res.state };
      }
      clearAuthToken(scope);
      return { ok: false, unauthorized: true, error: res.error };
    } catch {
      // Fall through cleanly to HTTP API verification
    }
  }

  const res = await fetchFirstReachable(`/auth/session?scope=${scope}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.reached) {
    // Allow temporary offline POS continuity only if token hasn't expired and tenant cache exists
    if (scope === 'retail') {
      const claims = decodeTokenClaimsUnsafe(token);
      if (claims && claims.scope === 'retail' && claims.exp > Date.now()) {
        const cached = readTenantOfflineCache(claims.tenantId);
        if (cached) {
          return { ok: true, offline: true, session: claims, state: cached };
        }
      }
    }
    return { ok: false, offline: true };
  }

  if (res.status === 200 && res.json?.ok) {
    const state = res.json.state as NexBillState | undefined;
    if (scope === 'retail' && state) {
      writeTenantOfflineCache(state);
    }
    return {
      ok: true,
      session: res.json.session as ServerSessionMeta,
      state,
    };
  }

  clearAuthToken(scope);
  return {
    ok: false,
    unauthorized: true,
    error: String(res.json?.error || 'Session expired.'),
  };
}

export async function logoutServerOrDesktop(scope: AuthScope): Promise<void> {
  const token = getAuthToken(scope);
  try {
    if (token && hasHardenedDesktopBridge() && window.nexbillDesktop?.authLogout) {
      await window.nexbillDesktop.authLogout(token);
    } else if (token) {
      await fetchFirstReachable('/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    }
  } finally {
    clearAuthToken(scope);
  }
}

export async function changeAdminPasswordServerOrDesktop(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: boolean; state?: NexBillState; error?: string }> {
  const token = getAuthToken('admin');
  if (!token) return { ok: false, error: 'Admin session expired.' };

  if (hasHardenedDesktopBridge() && window.nexbillDesktop?.changeAdminPassword) {
    const res = await window.nexbillDesktop.changeAdminPassword(
      token,
      currentPassword,
      newPassword,
    );
    if (res.ok && res.token) setAuthToken('admin', res.token);
    return res;
  }

  const res = await fetchFirstReachable('/auth/admin/change-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ currentPassword, newPassword }),
  });

  if (!res.reached) {
    return { ok: false, error: 'Admin API unavailable.' };
  }
  if (res.status === 200 && res.json?.ok) {
    if (typeof res.json.token === 'string') {
      setAuthToken('admin', res.json.token);
    }
    return { ok: true, state: res.json.state as NexBillState };
  }
  return { ok: false, error: String(res.json?.error || 'Could not update Admin password.') };
}

export async function verifyManagerPinServerOrDesktop(
  pin: string,
): Promise<{ ok: boolean; error?: string }> {
  const token = getAuthToken('retail');
  if (!token) return { ok: false, error: 'Authentication required.' };

  if (hasHardenedDesktopBridge() && window.nexbillDesktop?.verifyManagerPin) {
    return window.nexbillDesktop.verifyManagerPin(token, pin);
  }

  const res = await fetchFirstReachable('/auth/verify-manager-pin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ pin }),
  });
  if (!res.reached) {
    return { ok: false, error: 'Store API unavailable for Manager PIN check.' };
  }
  return {
    ok: res.status === 200 && Boolean(res.json?.ok),
    error: res.json?.error ? String(res.json.error) : undefined,
  };
}

export async function pushDarkStoreTwoWaySync(payload: {
  branchId: string;
  channelId?: string;
  event: string;
  order?: unknown;
}): Promise<{
  ok: boolean;
  attempted: number;
  succeeded: number;
  state?: NexBillState;
  error?: string;
}> {
  const token = getAuthToken('retail');
  if (!token) {
    return { ok: false, attempted: 0, succeeded: 0, error: 'Authentication required.' };
  }
  const res = await fetchFirstReachable('/darkstore/push-sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.reached) {
    return { ok: false, attempted: 0, succeeded: 0, error: 'Store API unavailable.' };
  }
  if (res.status === 200 && res.json?.ok) {
    const nextState = res.json.state as NexBillState | undefined;
    if (nextState) writeTenantOfflineCache(nextState);
    return {
      ok: true,
      attempted: Number(res.json.attempted || 0),
      succeeded: Number(res.json.succeeded || 0),
      state: nextState,
    };
  }
  return {
    ok: false,
    attempted: 0,
    succeeded: 0,
    error: String(res.json?.error || 'Outbound sync failed.'),
  };
}

export async function fetchDarkStoreOrdersInbound(payload: {
  branchId: string;
}): Promise<{
  ok: boolean;
  addedCount: number;
  state?: NexBillState;
  error?: string;
}> {
  const token = getAuthToken('retail');
  if (!token) {
    return { ok: false, addedCount: 0, error: 'Authentication required.' };
  }
  const res = await fetchFirstReachable('/darkstore/fetch-orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.reached) {
    return { ok: false, addedCount: 0, error: 'Store API unavailable.' };
  }
  if (res.status === 200 && res.json?.ok) {
    const nextState = res.json.state as NexBillState | undefined;
    if (nextState) writeTenantOfflineCache(nextState);
    return {
      ok: true,
      addedCount: Number(res.json.fetchedNewCount ?? res.json.addedCount ?? 0),
      state: nextState,
    };
  }
  return {
    ok: false,
    addedCount: 0,
    error: String(res.json?.error || 'Could not pull orders from external feeds.'),
  };
}
