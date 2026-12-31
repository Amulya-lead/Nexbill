const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  hashSecretNode,
  verifySecretNode,
  isStrongSecretNode,
  sanitizeStateForScope,
  sanitizeStateForTenant,
} = require('./store-persistence.cjs');

const TOKEN_PREFIX = 'nb_tok.';
const RETAIL_TTL_MS = 12 * 60 * 60 * 1000;
const ADMIN_TTL_MS = 8 * 60 * 60 * 1000;
const AUTH_WINDOW_MS = 5 * 60 * 1000;
const AUTH_MAX_FAILURES = 5;
const AUTH_LOCKOUT_MS = 60 * 1000;

const failedLoginBuckets = new Map();
const revokedSessionIds = new Set();

function loadOrCreateServerSecret(storeFilePath) {
  const dir = path.dirname(storeFilePath);
  const keyPath = path.join(dir, 'server-secret.key');
  try {
    if (fs.existsSync(keyPath)) {
      const hex = fs.readFileSync(keyPath, 'utf8').trim();
      if (/^[a-f0-9]{64,}$/i.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
    }
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const secret = crypto.randomBytes(32);
    fs.writeFileSync(keyPath, secret.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    return secret;
  } catch {
    return crypto.randomBytes(32);
  }
}

function toBase64Url(input) {
  return Buffer.from(input).toString('base64url');
}

function fromBase64Url(str) {
  return Buffer.from(str, 'base64url');
}

function signTokenPayload(secretKey, payloadJson) {
  return crypto.createHmac('sha256', secretKey).update(payloadJson).digest();
}

function issueSessionToken(secretKey, claims) {
  const now = Date.now();
  const ttl = claims.scope === 'admin' ? ADMIN_TTL_MS : RETAIL_TTL_MS;
  const payload = {
    sid: crypto.randomBytes(16).toString('hex'),
    scope: claims.scope,
    tenantId: claims.tenantId || undefined,
    branchId: claims.branchId || undefined,
    employeeId: claims.employeeId || undefined,
    role: claims.role || undefined,
    counterId: claims.counterId || undefined,
    email: claims.email || undefined,
    iat: now,
    exp: now + ttl,
  };
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const sigB64 = toBase64Url(signTokenPayload(secretKey, payloadB64));
  return {
    token: `${TOKEN_PREFIX}${payloadB64}.${sigB64}`,
    session: payload,
  };
}

function extractBearerToken(req) {
  const authHeader = String(req?.headers?.authorization || '');
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  const altHeader = req?.headers?.['x-nexbill-token'];
  if (typeof altHeader === 'string' && altHeader.trim()) {
    return altHeader.trim();
  }
  return '';
}

function verifySessionToken(secretKey, tokenStr, expectedScope = null, diskState = null) {
  if (!tokenStr || typeof tokenStr !== 'string' || !tokenStr.startsWith(TOKEN_PREFIX)) {
    return { ok: false, status: 401, error: 'Authentication required. Please sign in.' };
  }
  const body = tokenStr.slice(TOKEN_PREFIX.length);
  const dotIdx = body.indexOf('.');
  if (dotIdx <= 0) {
    return { ok: false, status: 401, error: 'Invalid session token.' };
  }
  const payloadB64 = body.slice(0, dotIdx);
  const sigB64 = body.slice(dotIdx + 1);

  try {
    const providedSig = fromBase64Url(sigB64);
    const expectedSig = signTokenPayload(secretKey, payloadB64);
    if (
      providedSig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(providedSig, expectedSig)
    ) {
      return { ok: false, status: 401, error: 'Invalid or tampered session token.' };
    }

    const payload = JSON.parse(fromBase64Url(payloadB64).toString('utf8'));
    if (!payload || !payload.sid || !payload.scope || !payload.exp) {
      return { ok: false, status: 401, error: 'Malformed session claims.' };
    }
    if (revokedSessionIds.has(payload.sid)) {
      return { ok: false, status: 401, error: 'Session has been signed out.' };
    }
    if (Date.now() > Number(payload.exp)) {
      return { ok: false, status: 401, error: 'Session expired. Please sign in again.' };
    }
    if (expectedScope && payload.scope !== expectedScope) {
      return {
        ok: false,
        status: 403,
        error: `Access denied for ${expectedScope} endpoint.`,
      };
    }

    if (diskState && payload.scope === 'retail') {
      const tenantExists = (diskState.tenants || []).some((t) => t.id === payload.tenantId);
      const emp = (diskState.employees || []).find(
        (e) => e.id === payload.employeeId && e.tenantId === payload.tenantId,
      );
      if (!tenantExists || !emp) {
        return {
          ok: false,
          status: 401,
          error: 'Account access has been revoked. Please sign in again.',
        };
      }
      payload.role = emp.role;
    }

    if (diskState && payload.scope === 'admin') {
      const admin = diskState.platformAdmin;
      if (admin?.passwordUpdatedAt && payload.iat < admin.passwordUpdatedAt) {
        return {
          ok: false,
          status: 401,
          error: 'Admin password was changed. Please sign in again.',
        };
      }
    }

    return { ok: true, session: payload };
  } catch {
    return { ok: false, status: 401, error: 'Invalid session token.' };
  }
}

function revokeSessionToken(secretKey, tokenStr) {
  const verified = verifySessionToken(secretKey, tokenStr);
  if (verified.ok && verified.session?.sid) {
    revokedSessionIds.add(verified.session.sid);
    if (revokedSessionIds.size > 10000) {
      const first = revokedSessionIds.values().next().value;
      revokedSessionIds.delete(first);
    }
    return true;
  }
  return false;
}

function verifySecretWithTrimFallback(plainInput, storedSecret) {
  if (verifySecretNode(plainInput, storedSecret)) return true;
  if (typeof plainInput === 'string') {
    const trimmed = plainInput.trim();
    if (trimmed && trimmed !== plainInput && verifySecretNode(trimmed, storedSecret)) {
      return true;
    }
  }
  return false;
}

function checkAuthThrottle(bucketKey, newestCredentialChangeMs = 0) {
  const now = Date.now();
  const entry = failedLoginBuckets.get(bucketKey);
  if (!entry) return { blocked: false };
  // Automatically clear prior lockout if credentials were updated/reset more recently
  if (newestCredentialChangeMs > entry.windowStart) {
    failedLoginBuckets.delete(bucketKey);
    return { blocked: false };
  }
  if (entry.lockedUntil && now < entry.lockedUntil) {
    const secs = Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000));
    return {
      blocked: true,
      retryAfterSec: secs,
      error: `Too many failed sign-in attempts. Wait ${secs}s before trying again.`,
    };
  }
  if (now - entry.windowStart > AUTH_WINDOW_MS) {
    failedLoginBuckets.delete(bucketKey);
    return { blocked: false };
  }
  return { blocked: false };
}

function recordAuthFailure(bucketKey) {
  const now = Date.now();
  let entry = failedLoginBuckets.get(bucketKey);
  if (!entry || now - entry.windowStart > AUTH_WINDOW_MS) {
    entry = { count: 1, windowStart: now, lockedUntil: 0 };
  } else {
    entry.count += 1;
  }
  if (entry.count >= AUTH_MAX_FAILURES) {
    entry.lockedUntil = now + AUTH_LOCKOUT_MS;
  }
  if (failedLoginBuckets.size > 10000) failedLoginBuckets.clear();
  failedLoginBuckets.set(bucketKey, entry);
}

function clearAuthFailures(bucketKey) {
  failedLoginBuckets.delete(bucketKey);
}

function clearAllAuthFailures() {
  failedLoginBuckets.clear();
}

function getDefaultAdminRecord() {
  return {
    name: 'Platform Super Admin',
    email: 'superadmin@nexbill.app',
    password: hashSecretNode('NexAdmin@2026'),
    createdAt: new Date().toISOString(),
  };
}

function authenticateRetailRequest(diskState, body, clientIp, secretKey) {
  const mode = body?.mode === 'POS' ? 'POS' : 'PORTAL';
  const cleanId =
    mode === 'PORTAL'
      ? String(body?.email || '').trim().toLowerCase()
      : `pos:${String(body?.branchId || '').trim()}`;

  const newestEmpUpdate = (diskState?.employees || []).reduce(
    (mx, e) => Math.max(mx, Number(e?.credentialsUpdatedAt || 0)),
    0,
  );
  const bucketKey = `retail:${mode}:${cleanId || 'anon'}:${clientIp}`;
  const throttle = checkAuthThrottle(bucketKey, newestEmpUpdate);
  if (throttle.blocked) {
    return { ok: false, status: 429, error: throttle.error };
  }

  if (!diskState || !Array.isArray(diskState.tenants) || diskState.tenants.length === 0) {
    return {
      ok: false,
      status: 403,
      error: 'No store provisioned yet. Create a store in the Admin Portal first.',
    };
  }

  let matchedEmp = null;
  let targetBranchId = '';
  let targetCounterId = 'CTR-01';
  let needsUpgrade = false;

  if (mode === 'PORTAL') {
    const plainPassword = typeof body?.password === 'string' ? body.password : '';
    if (!cleanId || !plainPassword) {
      return { ok: false, status: 400, error: 'Username/email and password are required.' };
    }
    const adminEmail = (diskState?.platformAdmin?.email || 'superadmin@nexbill.app')
      .trim()
      .toLowerCase();
    const trimmedPass = plainPassword.trim();
    matchedEmp = (diskState.employees || []).find(
      (e) =>
        (e.email?.trim().toLowerCase() === cleanId ||
          (Boolean(e.password) && e.name.trim().toLowerCase() === cleanId)) &&
        verifySecretWithTrimFallback(plainPassword, e.password),
    );
    if (!matchedEmp && cleanId === adminEmail) {
      return {
        ok: false,
        status: 403,
        error:
          'Super Admin credentials belong on the separate Admin Portal (http://localhost:5174 or NexBill Admin Portal shortcut), not Store Login.',
      };
    }
    if (!matchedEmp) {
      const existingPinOnly = (diskState.employees || []).find(
        (e) =>
          (e.email?.trim().toLowerCase() === cleanId || e.name.trim().toLowerCase() === cleanId) &&
          !e.password,
      );
      if (existingPinOnly) {
        return {
          ok: false,
          status: 401,
          error:
            'This account only has a Counter Shift PIN set. Set a Portal password in Admin Portal → Grant Access → Edit Access, or sign in on Counter Terminal.',
        };
      }
      recordAuthFailure(bucketKey);
      return { ok: false, status: 401, error: 'Invalid username/email or password.' };
    }
    targetBranchId = matchedEmp.branchId;
    if (!isStrongSecretNode(matchedEmp.password)) {
      const normalizedSecret =
        verifySecretNode(plainPassword, matchedEmp.password) ? plainPassword : trimmedPass;
      matchedEmp = { ...matchedEmp, password: hashSecretNode(normalizedSecret) };
      needsUpgrade = true;
    }
  } else {
    const branchId = String(body?.branchId || '').trim();
    const branch =
      (diskState.branches || []).find((b) => b.id === branchId) || diskState.branches?.[0];
    if (!branch) {
      return { ok: false, status: 400, error: 'Please select a valid store branch.' };
    }
    targetBranchId = branch.id;
    targetCounterId = String(body?.counterId || 'CTR-01').trim() || 'CTR-01';
    const plainPin = typeof body?.shiftPin === 'string' ? body.shiftPin.trim() : '';
    if (!plainPin) {
      return { ok: false, status: 400, error: 'Cashier Shift PIN is required.' };
    }
    matchedEmp = (diskState.employees || []).find(
      (e) =>
        e.tenantId === branch.tenantId &&
        e.branchId === branch.id &&
        verifySecretNode(plainPin, e.shiftPin),
    );
    if (!matchedEmp) {
      recordAuthFailure(bucketKey);
      return { ok: false, status: 401, error: 'Incorrect Cashier Shift PIN for this branch.' };
    }
    if (!isStrongSecretNode(matchedEmp.shiftPin)) {
      matchedEmp = { ...matchedEmp, shiftPin: hashSecretNode(plainPin) };
      needsUpgrade = true;
    }
  }

  clearAuthFailures(bucketKey);

  let nextState = diskState;
  if (needsUpgrade && matchedEmp) {
    nextState = {
      ...diskState,
      employees: diskState.employees.map((e) => (e.id === matchedEmp.id ? matchedEmp : e)),
    };
  }

  const { token, session } = issueSessionToken(secretKey, {
    scope: 'retail',
    tenantId: matchedEmp.tenantId,
    branchId: targetBranchId,
    employeeId: matchedEmp.id,
    role: matchedEmp.role,
    counterId: targetCounterId,
  });

  return {
    ok: true,
    token,
    session,
    upgradedState: needsUpgrade ? nextState : null,
    sanitizedState: sanitizeStateForTenant(nextState, matchedEmp.tenantId, session),
  };
}

function authenticateAdminRequest(diskState, body, clientIp, secretKey) {
  const email = String(body?.email || '').trim().toLowerCase();
  const plainPassword = typeof body?.password === 'string' ? body.password : '';
  const bucketKey = `admin:${email || 'anon'}:${clientIp}`;
  const adminRecord = diskState?.platformAdmin?.email
    ? diskState.platformAdmin
    : getDefaultAdminRecord();
  const throttle = checkAuthThrottle(bucketKey, Number(adminRecord?.passwordUpdatedAt || 0));
  if (throttle.blocked) {
    return { ok: false, status: 429, error: throttle.error };
  }

  const admin = adminRecord;
  if (
    !email ||
    admin.email.trim().toLowerCase() !== email ||
    !verifySecretWithTrimFallback(plainPassword, admin.password)
  ) {
    recordAuthFailure(bucketKey);
    return { ok: false, status: 401, error: 'Invalid Super Admin email or password.' };
  }

  clearAuthFailures(bucketKey);

  let nextState = diskState;
  let needsUpgrade = false;
  if (!isStrongSecretNode(admin.password)) {
    const normalizedSecret =
      verifySecretNode(plainPassword, admin.password) ? plainPassword : plainPassword.trim();
    const upgradedAdmin = {
      ...admin,
      password: hashSecretNode(normalizedSecret),
    };
    nextState = diskState
      ? { ...diskState, platformAdmin: upgradedAdmin }
      : null;
    needsUpgrade = Boolean(nextState);
  }

  const { token, session } = issueSessionToken(secretKey, {
    scope: 'admin',
    email: admin.email,
    role: 'SUPER_ADMIN',
  });

  return {
    ok: true,
    token,
    session,
    upgradedState: needsUpgrade ? nextState : null,
    sanitizedState: sanitizeStateForScope(nextState, 'admin'),
  };
}

function verifyManagerPinRequest(diskState, tenantId, pinInput, clientIp) {
  const bucketKey = `mgrpin:${tenantId}:${clientIp}`;
  const throttle = checkAuthThrottle(bucketKey);
  if (throttle.blocked) {
    return { ok: false, status: 429, error: throttle.error };
  }
  const tenant = (diskState?.tenants || []).find((t) => t.id === tenantId);
  if (!tenant) {
    return { ok: false, status: 404, error: 'Active store not found.' };
  }
  const pin = String(pinInput || '').trim();
  if (!verifySecretNode(pin, tenant.managerApprovalPin)) {
    recordAuthFailure(bucketKey);
    return { ok: false, status: 401, error: 'Incorrect Manager Approval PIN.' };
  }
  clearAuthFailures(bucketKey);
  return { ok: true };
}

function changeAdminPasswordRequest(diskState, currentPassword, newPassword) {
  const admin = diskState?.platformAdmin?.email ? diskState.platformAdmin : getDefaultAdminRecord();
  if (!verifySecretWithTrimFallback(String(currentPassword || ''), admin.password)) {
    return { ok: false, status: 401, error: 'Current Admin password is incorrect.' };
  }
  const cleanNext = typeof newPassword === 'string' ? newPassword.trim() : '';
  if (cleanNext.length < 6) {
    return { ok: false, status: 400, error: 'New Admin password must be at least 6 characters.' };
  }
  const nextState = {
    ...diskState,
    platformAdmin: {
      ...admin,
      password: hashSecretNode(cleanNext),
      passwordUpdatedAt: Date.now(),
    },
  };
  clearAllAuthFailures();
  return {
    ok: true,
    nextState,
    sanitizedState: sanitizeStateForScope(nextState, 'admin'),
  };
}

function getPublicLoginDirectory(diskState, isAdminScope = false) {
  const tenants = Array.isArray(diskState?.tenants) ? diskState.tenants : [];
  const branches = Array.isArray(diskState?.branches) ? diskState.branches : [];
  const employees = Array.isArray(diskState?.employees) ? diskState.employees : [];

  if (isAdminScope) {
    return {
      storesCount: tenants.length,
      branchesCount: branches.length,
      staffCount: employees.length,
    };
  }

  return {
    hasProvisionedStores: tenants.length > 0 && employees.length > 0,
    branches: branches.map((b) => ({
      id: b.id,
      code: b.code,
      name: b.name,
    })),
  };
}

module.exports = {
  loadOrCreateServerSecret,
  issueSessionToken,
  extractBearerToken,
  verifySessionToken,
  revokeSessionToken,
  clearAllAuthFailures,
  authenticateRetailRequest,
  authenticateAdminRequest,
  verifyManagerPinRequest,
  changeAdminPasswordRequest,
  getPublicLoginDirectory,
};
