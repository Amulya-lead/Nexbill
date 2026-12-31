import { hashSecret, isHashedSecret, verifySecret } from './crypto';
import { computeAuthoritativeCartTotals, formatINR } from './money';
import { generateProductImage } from './productArt';
import type {
  AiProofVerificationResult,
  ApprovalRequest,
  AuditEvent,
  Branch,
  CartItem,
  DamagedStockReport,
  DarkStoreChannelConnection,
  DarkStoreInterfaceKind,
  DarkStoreOrder,
  DarkStoreOrderItem,
  DarkStoreSyncLogEntry,
  Employee,
  NexBillState,
  PaymentMethod,
  Product,
  PurchaseOrder,
  RefundApplication,
  ReturnRecord,
  RiskAlert,
  SaleInvoice,
  StockLedgerEntry,
  Supplier,
  SyncOutboxEvent,
  Tenant,
  UserRole,
} from './types';

export interface CheckoutPayload {
  idempotencyKey: string;
  counterId?: string;
  customerPhone?: string;
  items: CartItem[];
  paymentMethod: PaymentMethod;
  cashTenderedPaise?: number;
  simulateRazorpayTimeout?: boolean;
  managerApprovedOfflinePin?: boolean;
  simulatePrinterFailure?: boolean;
}

export interface CheckoutResult {
  ok: boolean;
  error?: string;
  idempotentReplay?: boolean;
  invoice?: SaleInvoice;
  state: NexBillState;
}

function pseudoHash(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hex = (h >>> 0).toString(16).padStart(8, '0');
  return `sha256:${hex}...${hex.slice(0, 4)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

export function getActiveEmployeeName(state: NexBillState): string {
  const activeById = state.employees.find(
    (e) => e.id === state.activeEmployeeId && e.tenantId === state.activeTenantId,
  );
  if (activeById) return activeById.name;
  const emp = state.employees.find(
    (e) => e.tenantId === state.activeTenantId && e.role === state.activeRole,
  );
  if (emp) return emp.name;
  const fallback = state.employees.find((e) => e.tenantId === state.activeTenantId);
  return fallback?.name ?? 'Authorized Operator';
}

export function authenticatePlatformAdmin(
  state: NexBillState,
  input: { email: string; password: string },
): { ok: boolean; error?: string } {
  const admin = state.platformAdmin ?? {
    name: 'Platform Super Admin',
    email: 'superadmin@nexbill.app',
    password: hashSecret('NexAdmin@2026'),
    createdAt: nowIso(),
  };
  const cleanEmail = input.email.trim().toLowerCase();
  if (admin.email.toLowerCase() !== cleanEmail || !verifySecret(input.password, admin.password)) {
    return { ok: false, error: 'Invalid Super Admin email or password.' };
  }
  return { ok: true };
}

export function updatePlatformAdminPassword(
  state: NexBillState,
  newPassword: string,
): { ok: boolean; error?: string; state: NexBillState } {
  if (newPassword.trim().length < 6) {
    return { ok: false, error: 'Admin password must be at least 6 characters.', state };
  }
  const current = state.platformAdmin ?? {
    name: 'Platform Super Admin',
    email: 'superadmin@nexbill.app',
    password: hashSecret('NexAdmin@2026'),
    createdAt: nowIso(),
  };
  return {
    ok: true,
    state: {
      ...state,
      platformAdmin: {
        ...current,
        password: hashSecret(newPassword.trim()),
        passwordUpdatedAt: Date.now(),
      },
    },
  };
}

const isPlaceholderSecret = (val?: string | null) =>
  val === '__REDACTED__' || val === '__ENCRYPTED__' || val === '__SERVER_VERIFIED__';

export function migrateStateSecrets(state: NexBillState): NexBillState {
  const nextAdmin = state.platformAdmin
    ? {
        ...state.platformAdmin,
        password:
          isHashedSecret(state.platformAdmin.password) ||
          isPlaceholderSecret(state.platformAdmin.password)
            ? state.platformAdmin.password
            : hashSecret(state.platformAdmin.password),
      }
    : null;
  const nextTenants = state.tenants.map((t) => ({
    ...t,
    managerApprovalPin:
      isHashedSecret(t.managerApprovalPin) || isPlaceholderSecret(t.managerApprovalPin)
        ? t.managerApprovalPin
        : hashSecret(t.managerApprovalPin),
  }));
  const nextEmployees = state.employees.map((e) => ({
    ...e,
    password:
      e.password && !isPlaceholderSecret(e.password)
        ? isHashedSecret(e.password)
          ? e.password
          : hashSecret(e.password)
        : e.password,
    shiftPin:
      e.shiftPin && !isPlaceholderSecret(e.shiftPin)
        ? isHashedSecret(e.shiftPin)
          ? e.shiftPin
          : hashSecret(e.shiftPin)
        : e.shiftPin,
  }));
  return {
    ...state,
    platformAdmin: nextAdmin,
    tenants: nextTenants,
    employees: nextEmployees,
  };
}

export function adminProvisionStore(
  state: NexBillState,
  input: {
    businessName: string;
    legalName: string;
    gstin: string;
    city: string;
    plan: Tenant['plan'];
    operatingMode?: Tenant['operatingMode'];
    managerApprovalPin: string;
    branchName: string;
    branchCode: string;
    branchAddress: string;
    activeCounters: number;
  },
): { ok: boolean; error?: string; tenant?: Tenant; branch?: Branch; state: NexBillState } {
  const cleanGstin = input.gstin.trim().toUpperCase();
  const cleanCode =
    input.branchCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'STR1';

  if (!input.businessName.trim() || !input.branchName.trim()) {
    return { ok: false, error: 'Store name and initial branch name are required.', state };
  }
  if (input.managerApprovalPin.trim().length < 4) {
    return { ok: false, error: 'Manager approval PIN must be at least 4 digits.', state };
  }
  if (cleanGstin && state.tenants.some((t) => t.gstin === cleanGstin)) {
    return { ok: false, error: 'A store with this GSTIN is already provisioned.', state };
  }

  const uid = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const tenantId = `ten_${uid}`;
  const branchId = `br_${uid}`;

  const tenant: Tenant = {
    id: tenantId,
    name: input.businessName.trim(),
    legalName: input.legalName.trim() || input.businessName.trim(),
    gstin: cleanGstin || `GST-${cleanCode}-${uid.slice(0, 4).toUpperCase()}`,
    plan: input.plan,
    operatingMode: input.operatingMode ?? 'STORE',
    city: input.city.trim() || 'India',
    managerApprovalPin: hashSecret(input.managerApprovalPin.trim()),
  };

  const branch: Branch = {
    id: branchId,
    tenantId,
    code: cleanCode,
    name: input.branchName.trim(),
    address: input.branchAddress.trim() || `${input.branchName.trim()}, ${tenant.city}`,
    gatewayHost: `gw-${cleanCode.toLowerCase()}.local`,
    activeCounters: Math.max(1, Math.min(16, Math.trunc(input.activeCounters || 2))),
  };

  return {
    ok: true,
    tenant,
    branch,
    state: {
      ...state,
      tenants: [...state.tenants, tenant],
      branches: [...state.branches, branch],
      sequenceCounters: { ...state.sequenceCounters, [branchId]: 0 },
    },
  };
}

export function adminUpdateStoreOperatingMode(
  state: NexBillState,
  tenantId: string,
  operatingMode: NonNullable<Tenant['operatingMode']>,
): { ok: boolean; error?: string; state: NexBillState } {
  const tenant = state.tenants.find((t) => t.id === tenantId);
  if (!tenant) {
    return { ok: false, error: 'Store not found.', state };
  }
  const ts = nowIso();
  const audit: AuditEvent = {
    id: `aud_mode_${Date.now()}`,
    tenantId,
    branchId: state.branches.find((b) => b.tenantId === tenantId)?.id ?? 'PLATFORM',
    actorName: state.platformAdmin?.email ?? 'Platform Admin',
    actorRole: 'SUPER_ADMIN',
    action: 'STORE_OPERATING_MODE_CHANGED',
    entityRef: tenant.gstin,
    detail: `Changed operating mode of "${tenant.name}" from ${tenant.operatingMode ?? 'STORE'} to ${operatingMode}.`,
    integrityHash: pseudoHash(`${tenantId}:${operatingMode}:${ts}`),
    createdAt: ts,
  };
  return {
    ok: true,
    state: {
      ...state,
      tenants: state.tenants.map((t) =>
        t.id === tenantId ? { ...t, operatingMode } : t,
      ),
      auditEvents: [audit, ...state.auditEvents],
    },
  };
}

export function adminProvisionBranch(
  state: NexBillState,
  input: {
    tenantId: string;
    name: string;
    code: string;
    address: string;
    activeCounters: number;
  },
): { ok: boolean; error?: string; branch?: Branch; state: NexBillState } {
  if (!state.tenants.some((t) => t.id === input.tenantId)) {
    return { ok: false, error: 'Selected store not found.', state };
  }
  const cleanCode = input.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (!input.name.trim() || !cleanCode) {
    return { ok: false, error: 'Branch name and short code are required.', state };
  }
  if (state.branches.some((b) => b.tenantId === input.tenantId && b.code === cleanCode)) {
    return { ok: false, error: `Branch code ${cleanCode} already exists for this store.`, state };
  }
  const branchId = `br_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const branch: Branch = {
    id: branchId,
    tenantId: input.tenantId,
    code: cleanCode,
    name: input.name.trim(),
    address: input.address.trim() || input.name.trim(),
    gatewayHost: `gw-${cleanCode.toLowerCase()}.local`,
    activeCounters: Math.max(1, Math.min(16, Math.trunc(input.activeCounters || 2))),
  };
  return {
    ok: true,
    branch,
    state: {
      ...state,
      branches: [...state.branches, branch],
      sequenceCounters: { ...state.sequenceCounters, [branchId]: 0 },
    },
  };
}

export function adminIssueCredentials(
  state: NexBillState,
  input: {
    tenantId: string;
    branchId: string;
    name: string;
    role: UserRole;
    email?: string;
    password?: string;
    shiftPin: string;
    maxDiscountPct: number;
    openingFloatPaise: number;
  },
): { ok: boolean; error?: string; employee?: Employee; state: NexBillState } {
  const branch = state.branches.find(
    (b) => b.id === input.branchId && b.tenantId === input.tenantId,
  );
  if (!branch) {
    return { ok: false, error: 'Select a valid store and branch.', state };
  }
  if (!input.name.trim()) {
    return { ok: false, error: 'Staff member name is required.', state };
  }
  const cleanPass = input.password?.trim() || '';
  const cleanEmail = input.email?.trim().toLowerCase() || '';
  if (cleanEmail) {
    if (!cleanEmail.includes('@') || cleanPass.length < 6) {
      return {
        ok: false,
        error: 'Portal accounts require a valid email and a password of at least 6 characters.',
        state,
      };
    }
    if (state.employees.some((e) => e.email?.toLowerCase() === cleanEmail)) {
      return { ok: false, error: 'This work email is already issued to an account.', state };
    }
  }
  const cleanPin = input.shiftPin.trim();
  if (cleanPin.length < 4) {
    return { ok: false, error: 'Counter Shift PIN must be at least 4 digits.', state };
  }

  const ts = nowIso();
  const updatedTs = Date.now();
  const emp: Employee = {
    id: `emp_${updatedTs.toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    tenantId: input.tenantId,
    branchId: input.branchId,
    name: input.name.trim(),
    email: cleanEmail || undefined,
    password: cleanEmail && cleanPass ? hashSecret(cleanPass) : undefined,
    shiftPin: hashSecret(cleanPin),
    hasPassword: Boolean(cleanEmail && cleanPass),
    hasShiftPin: true,
    credentialsUpdatedAt: updatedTs,
    role: input.role,
    shiftCode: `SHF-${branch.code}-${String(state.employees.length + 1).padStart(2, '0')}`,
    maxDiscountPct: Math.min(35, Math.max(0, Math.trunc(input.maxDiscountPct))),
    offlinePinAuthorized: input.role === 'MANAGER' || input.role === 'OWNER',
    shiftOpenedAt: ts,
    openingFloatPaise: Math.max(0, Math.trunc(input.openingFloatPaise)),
  };

  return {
    ok: true,
    employee: emp,
    state: {
      ...state,
      employees: [...state.employees, emp],
    },
  };
}

export function authenticatePortalLogin(
  state: NexBillState,
  input: {
    mode: 'PORTAL' | 'POS';
    email?: string;
    password?: string;
    branchId?: string;
    counterId?: string;
    shiftPin?: string;
  },
): { ok: boolean; error?: string; employee?: Employee; state: NexBillState } {
  if (!state.tenants.length) {
    return { ok: false, error: 'No store registered on this device yet. Create your store account first.', state };
  }

  if (input.mode === 'PORTAL') {
    const cleanId = (input.email ?? '').trim().toLowerCase();
    const rawPass = input.password ?? '';
    const trimmedPass = rawPass.trim();
    const emp = state.employees.find(
      (e) =>
        Boolean(cleanId) &&
        (e.email?.trim().toLowerCase() === cleanId ||
          (Boolean(e.password) && e.name.trim().toLowerCase() === cleanId)) &&
        (verifySecret(rawPass, e.password) ||
          (trimmedPass !== rawPass && verifySecret(trimmedPass, e.password))),
    );
    if (!emp) {
      return { ok: false, error: 'Invalid username/email or password.', state };
    }
    return {
      ok: true,
      employee: emp,
      state: {
        ...state,
        activeTenantId: emp.tenantId,
        activeBranchId: emp.branchId,
        activeCounterId: 'CTR-01',
        activeEmployeeId: emp.id,
        activeRole: emp.role,
      },
    };
  }

  // POS Counter PIN Sign-In
  const branch = state.branches.find((b) => b.id === input.branchId);
  if (!branch) {
    return { ok: false, error: 'Please select a valid store branch.', state };
  }
  const emp = state.employees.find(
    (e) =>
      e.tenantId === branch.tenantId &&
      e.branchId === branch.id &&
      verifySecret((input.shiftPin ?? '').trim(), e.shiftPin),
  );
  if (!emp) {
    return { ok: false, error: 'Incorrect Cashier Shift PIN for this branch.', state };
  }

  return {
    ok: true,
    employee: emp,
    state: {
      ...state,
      activeTenantId: branch.tenantId,
      activeBranchId: branch.id,
      activeCounterId: input.counterId || 'CTR-01',
      activeEmployeeId: emp.id,
      activeRole: emp.role,
    },
  };
}

export function addSupplier(
  state: NexBillState,
  input: { name: string; gstin: string; leadTimeDays: number; contactPhone: string },
): { ok: boolean; error?: string; supplier?: Supplier; state: NexBillState } {
  if (!input.name.trim()) {
    return { ok: false, error: 'Supplier name is required.', state };
  }
  const supplier: Supplier = {
    id: `sup_${Date.now().toString(36)}`,
    tenantId: state.activeTenantId,
    name: input.name.trim(),
    gstin: input.gstin.trim().toUpperCase() || 'UNSPECIFIED',
    leadTimeDays: Math.max(1, Math.trunc(input.leadTimeDays || 2)),
    contactPhone: input.contactPhone.trim() || 'Not provided',
  };
  return {
    ok: true,
    supplier,
    state: {
      ...state,
      suppliers: [supplier, ...state.suppliers],
    },
  };
}

export function addProduct(
  state: NexBillState,
  input: {
    name: string;
    sku?: string;
    barcode: string;
    category: Product['category'];
    unit?: string;
    hsnCode?: string;
    gstRatePct?: 0 | 5 | 12 | 18;
    mrpPaise?: number;
    sellingPricePaise: number;
    costPricePaise?: number;
    stockQty: number;
    reorderLevel?: number;
    batchNo?: string;
    expiryDate?: string;
    supplierId?: string;
    imageUrl?: string;
  },
): { ok: boolean; error?: string; product?: Product; state: NexBillState } {
  const cleanName = input.name.trim();
  const cleanBarcode = input.barcode.trim();
  if (!cleanName || !cleanBarcode) {
    return { ok: false, error: 'Product name and barcode are required.', state };
  }
  const cleanSku =
    input.sku?.trim().toUpperCase() ||
    `NB-${cleanBarcode.replace(/[^A-Z0-9]/gi, '').slice(-6).toUpperCase() || Date.now().toString(36).slice(-4).toUpperCase()}`;
  const safeSell = Math.trunc(input.sellingPricePaise);
  const safeMrp = Math.trunc(input.mrpPaise ?? safeSell);
  if (safeSell <= 0 || safeMrp <= 0) {
    return { ok: false, error: 'Selling price must be greater than zero.', state };
  }
  const dup = state.products.some(
    (p) =>
      p.tenantId === state.activeTenantId &&
      p.branchId === state.activeBranchId &&
      (p.barcode.toLowerCase() === cleanBarcode.toLowerCase() ||
        (Boolean(input.sku?.trim()) && p.sku.toLowerCase() === cleanSku.toLowerCase())),
  );
  if (dup) {
    return { ok: false, error: 'An item with this barcode already exists in this branch.', state };
  }

  const ts = nowIso();
  const productId = `prd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const initialQty = Math.max(0, Math.trunc(input.stockQty));
  const product: Product = {
    id: productId,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    sku: cleanSku,
    barcode: cleanBarcode,
    name: cleanName,
    category: input.category,
    unit: input.unit?.trim() || 'Unit',
    hsnCode: input.hsnCode?.trim() || '2106',
    gstRatePct: input.gstRatePct ?? 5,
    mrpPaise: Math.max(safeSell, safeMrp),
    sellingPricePaise: safeSell,
    costPricePaise: Math.max(0, Math.trunc(input.costPricePaise ?? Math.round(safeSell * 0.78))),
    priceVersion: 1,
    stockQty: initialQty,
    reorderLevel: Math.max(0, Math.trunc(input.reorderLevel ?? 5)),
    batchNo: input.batchNo?.trim() || 'CURRENT',
    expiryDate: input.expiryDate || '2027-12-31',
    supplierId: input.supplierId ?? '',
    imageUrl: input.imageUrl?.trim() || generateProductImage(cleanName, input.category),
  };

  const actorName = getActiveEmployeeName(state);
  const openingLedger: StockLedgerEntry | null =
    initialQty > 0
      ? {
          id: `stk_open_${Date.now()}`,
          tenantId: state.activeTenantId,
          branchId: state.activeBranchId,
          productId,
          sku: product.sku,
          productName: product.name,
          deltaQty: initialQty,
          balanceAfter: initialQty,
          reason: 'GOODS_RECEIPT',
          referenceId: 'OPENING-STOCK',
          actorName,
          createdAt: ts,
        }
      : null;

  return {
    ok: true,
    product,
    state: {
      ...state,
      products: [product, ...state.products],
      stockLedger: openingLedger ? [openingLedger, ...state.stockLedger] : state.stockLedger,
    },
  };
}

export function verifyTenantManagerPin(state: NexBillState, pinInput: string): boolean {
  const tenant = state.tenants.find((t) => t.id === state.activeTenantId);
  if (!tenant) return false;
  return verifySecret(pinInput.trim(), tenant.managerApprovalPin);
}

export function adjustProductStockAndPrice(
  state: NexBillState,
  input: {
    productId: string;
    stockDelta: number;
    newSellingPricePaise?: number;
    newMrpPaise?: number;
    newGstRatePct?: 0 | 5 | 12 | 18;
    reason?: string;
  },
): { ok: boolean; error?: string; state: NexBillState } {
  const product = state.products.find(
    (p) =>
      p.id === input.productId &&
      p.tenantId === state.activeTenantId &&
      p.branchId === state.activeBranchId,
  );
  if (!product) {
    return { ok: false, error: 'Product not found in active branch.', state };
  }
  const nextQty = product.stockQty + Math.trunc(input.stockDelta);
  if (nextQty < 0) {
    return { ok: false, error: 'Stock quantity cannot go below zero.', state };
  }
  const nextPrice =
    input.newSellingPricePaise !== undefined && input.newSellingPricePaise > 0
      ? Math.trunc(input.newSellingPricePaise)
      : product.sellingPricePaise;
  const nextMrp =
    input.newMrpPaise !== undefined && input.newMrpPaise > 0
      ? Math.max(nextPrice, Math.trunc(input.newMrpPaise))
      : Math.max(product.mrpPaise, nextPrice);
  const nextGst = input.newGstRatePct !== undefined ? input.newGstRatePct : product.gstRatePct;
  const priceChanged =
    nextPrice !== product.sellingPricePaise ||
    nextMrp !== product.mrpPaise ||
    nextGst !== product.gstRatePct;
  const priceDropPct =
    nextPrice < product.sellingPricePaise && product.sellingPricePaise > 0
      ? Math.round(((product.sellingPricePaise - nextPrice) / product.sellingPricePaise) * 100)
      : 0;

  const ts = nowIso();
  const actorName = getActiveEmployeeName(state);

  const updatedProducts = state.products.map((p) =>
    p.id === product.id
      ? {
          ...p,
          stockQty: nextQty,
          sellingPricePaise: nextPrice,
          mrpPaise: nextMrp,
          gstRatePct: nextGst,
          priceVersion: priceChanged ? p.priceVersion + 1 : p.priceVersion,
        }
      : p,
  );

  const ledgerEntry: StockLedgerEntry | null =
    input.stockDelta !== 0
      ? {
          id: `stk_adj_${Date.now()}`,
          tenantId: state.activeTenantId,
          branchId: state.activeBranchId,
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          deltaQty: Math.trunc(input.stockDelta),
          balanceAfter: nextQty,
          reason: input.stockDelta > 0 ? 'GOODS_RECEIPT' : 'SHRINKAGE_ADJUSTMENT',
          referenceId: input.reason?.trim() || 'MANUAL-ADJUSTMENT',
          actorName,
          createdAt: ts,
        }
      : null;

  const nextAlerts = [...state.riskAlerts];
  if (input.stockDelta < 0) {
    const absRemoved = Math.abs(Math.trunc(input.stockDelta));
    nextAlerts.unshift({
      id: `rsk_stk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      tenantId: state.activeTenantId,
      branchId: state.activeBranchId,
      severity: absRemoved >= 10 ? 'HIGH' : 'MEDIUM',
      category: 'STOCK_REDUCTION_ALERT',
      title: `Stock Removed: ${product.name} (-${absRemoved} unit${absRemoved === 1 ? '' : 's'})`,
      detail: `${actorName} manually reduced ${product.name} (${product.sku}) from ${product.stockQty} to ${nextQty}. Reason: ${input.reason?.trim() || 'Manual adjustment'}.`,
      actorName,
      status: 'OPEN',
      createdAt: ts,
    });
  }
  if (priceDropPct >= 20) {
    nextAlerts.unshift({
      id: `rsk_prc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      tenantId: state.activeTenantId,
      branchId: state.activeBranchId,
      severity: 'HIGH',
      category: 'MANUAL_PRICE_OVERRIDE',
      title: `Sharp Price Drop on ${product.name} (-${priceDropPct}%)`,
      detail: `${actorName} reduced price from ${formatINR(product.sellingPricePaise)} to ${formatINR(nextPrice)}.`,
      actorName,
      status: 'OPEN',
      createdAt: ts,
    });
  }

  const audit: AuditEvent = {
    id: `aud_adj_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    actorName,
    actorRole: state.activeRole,
    action: input.stockDelta < 0 ? 'STOCK_REMOVED_ADJUSTMENT' : 'INVENTORY_ADJUSTED',
    entityRef: product.sku,
    detail: `Updated ${product.name}: stock ${product.stockQty} → ${nextQty}${priceChanged ? `, price ${formatINR(product.sellingPricePaise)} → ${formatINR(nextPrice)}` : ''}.`,
    integrityHash: pseudoHash(`${product.sku}:${nextQty}:${nextPrice}:${ts}`),
    createdAt: ts,
  };

  return {
    ok: true,
    state: {
      ...state,
      products: updatedProducts,
      stockLedger: ledgerEntry ? [ledgerEntry, ...state.stockLedger] : state.stockLedger,
      riskAlerts: nextAlerts,
      auditEvents: [audit, ...state.auditEvents],
    },
  };
}

export function deleteProduct(
  state: NexBillState,
  productId: string,
  reason?: string,
): { ok: boolean; error?: string; state: NexBillState } {
  const product = state.products.find(
    (p) =>
      p.id === productId &&
      p.tenantId === state.activeTenantId &&
      p.branchId === state.activeBranchId,
  );
  if (!product) {
    return { ok: false, error: 'Product not found in active branch.', state };
  }

  const ts = nowIso();
  const actorName = getActiveEmployeeName(state);
  const remainingProducts = state.products.filter((p) => p.id !== productId);

  const ledgerEntry: StockLedgerEntry | null =
    product.stockQty > 0
      ? {
          id: `stk_del_${Date.now()}`,
          tenantId: state.activeTenantId,
          branchId: state.activeBranchId,
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          deltaQty: -product.stockQty,
          balanceAfter: 0,
          reason: 'SHRINKAGE_ADJUSTMENT',
          referenceId: 'PRODUCT-DELETED',
          actorName,
          createdAt: ts,
        }
      : null;

  const deletionAlert: RiskAlert = {
    id: `rsk_del_prod_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    severity: 'HIGH',
    category: 'DELETION_REPORTED',
    title: `Product Deleted: ${product.name}`,
    detail: `${actorName} (${state.activeRole}) permanently removed ${product.name} (${product.barcode}, ${product.stockQty} unit(s) @ ${formatINR(product.sellingPricePaise)}). ${reason?.trim() ? `Note: ${reason.trim()}` : ''}`.trim(),
    actorName,
    status: 'OPEN',
    createdAt: ts,
  };

  const deletionAudit: AuditEvent = {
    id: `aud_del_prod_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    actorName,
    actorRole: state.activeRole,
    action: 'PRODUCT_DELETED',
    entityRef: product.barcode || product.sku,
    detail: `DELETED product "${product.name}" (SKU ${product.sku}, stock ${product.stockQty}, price ${formatINR(product.sellingPricePaise)}) by ${actorName}.`,
    integrityHash: pseudoHash(`del:${product.id}:${product.stockQty}:${ts}`),
    createdAt: ts,
  };

  return {
    ok: true,
    state: {
      ...state,
      products: remainingProducts,
      stockLedger: ledgerEntry ? [ledgerEntry, ...state.stockLedger] : state.stockLedger,
      riskAlerts: [deletionAlert, ...state.riskAlerts],
      auditEvents: [deletionAudit, ...state.auditEvents],
    },
  };
}

export function reportDamagedStock(
  state: NexBillState,
  input: {
    productId: string;
    qtyDamaged: number;
    reason: string;
  },
): { ok: boolean; error?: string; report?: DamagedStockReport; state: NexBillState } {
  const product = state.products.find(
    (p) =>
      p.id === input.productId &&
      p.tenantId === state.activeTenantId &&
      p.branchId === state.activeBranchId,
  );
  if (!product) {
    return { ok: false, error: 'Product not found in active branch.', state };
  }
  const qty = Math.trunc(input.qtyDamaged || 0);
  if (qty <= 0) {
    return { ok: false, error: 'Damaged quantity must be at least 1.', state };
  }
  if (qty > product.stockQty) {
    return {
      ok: false,
      error: `Cannot mark ${qty} damaged — only ${product.stockQty} unit(s) of ${product.name} in stock.`,
      state,
    };
  }
  const reason = input.reason.trim() || 'Damaged / expired on shelf';
  const ts = nowIso();
  const actorName = getActiveEmployeeName(state);
  const nextQty = product.stockQty - qty;
  const lossValuePaise = qty * product.sellingPricePaise;

  const updatedProducts = state.products.map((p) =>
    p.id === product.id ? { ...p, stockQty: nextQty } : p,
  );

  const report: DamagedStockReport = {
    id: `dmg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    productId: product.id,
    sku: product.sku,
    barcode: product.barcode,
    productName: product.name,
    qtyDamaged: qty,
    unitSellingPaise: product.sellingPricePaise,
    lossValuePaise,
    reason,
    reportedBy: actorName,
    createdAt: ts,
  };

  const ledgerEntry: StockLedgerEntry = {
    id: `stk_dmg_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    productId: product.id,
    sku: product.sku,
    productName: product.name,
    deltaQty: -qty,
    balanceAfter: nextQty,
    reason: 'SHRINKAGE_ADJUSTMENT',
    referenceId: `DAMAGED: ${reason}`,
    actorName,
    createdAt: ts,
  };

  const dmgAlert: RiskAlert = {
    id: `rsk_dmg_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    severity: qty >= 10 || lossValuePaise >= 50000 ? 'HIGH' : 'MEDIUM',
    category: 'DAMAGED_STOCK_REPORTED',
    title: `Damaged Stock Reported: ${qty} × ${product.name}`,
    detail: `${actorName} marked ${qty} unit(s) of ${product.name} (${formatINR(lossValuePaise)} value) as damaged. Reason: ${reason}. Remaining stock: ${nextQty}.`,
    actorName,
    status: 'OPEN',
    createdAt: ts,
  };

  const dmgAudit: AuditEvent = {
    id: `aud_dmg_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    actorName,
    actorRole: state.activeRole,
    action: 'DAMAGED_STOCK_REPORTED',
    entityRef: product.barcode || product.sku,
    detail: `Reported ${qty} damaged ${product.name} (${formatINR(lossValuePaise)}). Reason: ${reason}. Stock ${product.stockQty} → ${nextQty}.`,
    integrityHash: pseudoHash(`dmg:${product.id}:${qty}:${ts}`),
    createdAt: ts,
  };

  return {
    ok: true,
    report,
    state: {
      ...state,
      products: updatedProducts,
      stockLedger: [ledgerEntry, ...state.stockLedger],
      damagedReports: [report, ...(state.damagedReports ?? [])],
      riskAlerts: [dmgAlert, ...state.riskAlerts],
      auditEvents: [dmgAudit, ...state.auditEvents],
    },
  };
}

export function recordBillingMalpracticeOrCancellation(
  state: NexBillState,
  input: {
    kind: 'ORDER_CLEARED' | 'ITEM_REMOVED' | 'FAILED_PIN' | 'FAILED_LOGIN';
    summary: string;
    detail: string;
    valuePaise?: number;
  },
): NexBillState {
  const ts = nowIso();
  const actorName = getActiveEmployeeName(state);
  const branchId = state.activeBranchId || state.branches[0]?.id || 'UNSPECIFIED';
  const tenantId = state.activeTenantId || state.tenants[0]?.id || 'UNSPECIFIED';

  const actionMap: Record<typeof input.kind, string> = {
    ORDER_CLEARED: 'ACTIVE_ORDER_CLEARED_DELETED',
    ITEM_REMOVED: 'CART_ITEM_REMOVED',
    FAILED_PIN: 'FAILED_MANAGER_PIN_ATTEMPT',
    FAILED_LOGIN: 'FAILED_SIGN_IN_ATTEMPT',
  };

  const audit: AuditEvent = {
    id: `aud_mal_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    tenantId,
    branchId,
    actorName,
    actorRole: state.activeRole,
    action: actionMap[input.kind],
    entityRef: state.activeCounterId || 'COUNTER',
    detail: input.detail,
    integrityHash: pseudoHash(`${input.kind}:${input.detail}:${ts}`),
    createdAt: ts,
  };

  const recentSameKind = state.auditEvents.filter(
    (a) => a.tenantId === tenantId && a.action === actionMap[input.kind],
  ).length;

  const shouldFlagAlert =
    input.kind === 'FAILED_PIN' ||
    input.kind === 'FAILED_LOGIN' ||
    (input.kind === 'ORDER_CLEARED' && (input.valuePaise ?? 0) > 0) ||
    (input.kind === 'ITEM_REMOVED' && recentSameKind >= 1);

  const nextAlerts = [...state.riskAlerts];
  if (shouldFlagAlert) {
    const category: RiskAlert['category'] =
      input.kind === 'FAILED_PIN' || input.kind === 'FAILED_LOGIN'
        ? 'FAILED_PIN_ATTEMPTS'
        : input.kind === 'ORDER_CLEARED'
          ? 'DELETION_REPORTED'
          : 'REPEATED_CANCELLATION';
    nextAlerts.unshift({
      id: `rsk_mal_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      tenantId,
      branchId,
      severity: input.kind === 'ORDER_CLEARED' || input.kind === 'FAILED_PIN' ? 'HIGH' : 'MEDIUM',
      category,
      title: input.summary,
      detail: `${input.detail} (Actor: ${actorName}, Counter: ${state.activeCounterId || 'N/A'})`,
      actorName,
      status: 'OPEN',
      createdAt: ts,
    });
  }

  return {
    ...state,
    riskAlerts: nextAlerts,
    auditEvents: [audit, ...state.auditEvents],
  };
}

export function resolveProductByScan(state: NexBillState, query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return undefined;
  return state.products.find(
    (p) =>
      p.tenantId === state.activeTenantId &&
      p.branchId === state.activeBranchId &&
      (p.barcode.toLowerCase() === needle || p.sku.toLowerCase() === needle),
  );
}

export function getTenantScopedProducts(state: NexBillState) {
  return state.products.filter(
    (p) => p.tenantId === state.activeTenantId && p.branchId === state.activeBranchId,
  );
}

export function switchTenant(state: NexBillState, tenantId: string): NexBillState {
  const tenantExists = state.tenants.some((t) => t.id === tenantId);
  if (!tenantExists) return state;
  const firstBranch = state.branches.find((b) => b.tenantId === tenantId);
  if (!firstBranch) return state;
  return {
    ...state,
    activeTenantId: tenantId,
    activeBranchId: firstBranch.id,
    activeCounterId: 'CTR-01',
  };
}

export function switchBranch(state: NexBillState, branchId: string): NexBillState {
  const branch = state.branches.find(
    (b) => b.id === branchId && b.tenantId === state.activeTenantId,
  );
  if (!branch) return state;
  return {
    ...state,
    activeBranchId: branch.id,
    activeCounterId: 'CTR-01',
  };
}

export function toggleNetworkMode(state: NexBillState): NexBillState {
  const nextMode = state.networkMode === 'ONLINE' ? 'OFFLINE_GATEWAY' : 'ONLINE';
  const actorName = getActiveEmployeeName(state);
  const ts = nowIso();
  const audit: AuditEvent = {
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    actorName,
    actorRole: state.activeRole,
    action: nextMode === 'OFFLINE_GATEWAY' ? 'OFFLINE_MODE_ENABLED' : 'CLOUD_LINK_RESTORED',
    entityRef: state.activeBranchId,
    detail:
      nextMode === 'OFFLINE_GATEWAY'
        ? 'Store switched to offline billing mode — bills saved locally until reconnected.'
        : 'Store internet reconnected — pending offline bills ready to sync.',
    integrityHash: pseudoHash(`${nextMode}:${ts}`),
    createdAt: ts,
  };
  return {
    ...state,
    networkMode: nextMode,
    auditEvents: [audit, ...state.auditEvents],
  };
}

export function commitCheckout(state: NexBillState, payload: CheckoutPayload): CheckoutResult {
  if (!payload.items.length) {
    return { ok: false, error: 'Cart is empty. Scan at least one item before checkout.', state };
  }

  const existingSaleId = state.processedIdempotencyKeys[payload.idempotencyKey];
  if (existingSaleId) {
    const existingInvoice = state.invoices.find((inv) => inv.id === existingSaleId);
    return {
      ok: true,
      idempotentReplay: true,
      invoice: existingInvoice,
      state,
    };
  }

  const branch = state.branches.find(
    (b) => b.id === state.activeBranchId && b.tenantId === state.activeTenantId,
  );
  if (!branch) {
    return { ok: false, error: 'Active branch ownership validation failed.', state };
  }

  const counterId = payload.counterId ?? state.activeCounterId;
  const actorName = getActiveEmployeeName(state);

  const verifiedCartItems: CartItem[] = [];
  const editedRateNotes: string[] = [];
  for (const item of payload.items) {
    const product = state.products.find(
      (p) =>
        p.id === item.productId &&
        p.tenantId === state.activeTenantId &&
        p.branchId === state.activeBranchId,
    );
    if (!product) {
      return {
        ok: false,
        error: `Cross-tenant or unknown product rejected (${item.sku}).`,
        state,
      };
    }
    if (product.stockQty < item.qty) {
      const ts = nowIso();
      const rejectAudit: AuditEvent = {
        id: `aud_${Date.now()}_rej`,
        tenantId: state.activeTenantId,
        branchId: state.activeBranchId,
        actorName,
        actorRole: state.activeRole,
        action: 'CONCURRENT_STOCK_REJECTED',
        entityRef: product.sku,
        detail: `${counterId} requested ${item.qty} × ${product.name}, but only ${product.stockQty} remain in stock.`,
        integrityHash: pseudoHash(`${product.sku}:${counterId}:${ts}`),
        createdAt: ts,
      };
      return {
        ok: false,
        error: `Insufficient stock for "${product.name}". Requested ${item.qty}, available ${product.stockQty}.`,
        state: {
          ...state,
          auditEvents: [rejectAudit, ...state.auditEvents],
        },
      };
    }
    const effectiveUnitPricePaise =
      item.priceEdited && item.unitPricePaise > 0
        ? Math.trunc(item.unitPricePaise)
        : product.sellingPricePaise;
    if (item.priceEdited && effectiveUnitPricePaise < Math.round(product.sellingPricePaise * 0.8)) {
      editedRateNotes.push(
        `${product.name}: ${formatINR(product.sellingPricePaise)} → ${formatINR(effectiveUnitPricePaise)}`,
      );
    }
    verifiedCartItems.push({
      ...item,
      unitPricePaise: effectiveUnitPricePaise,
      gstRatePct: item.gstEdited ? item.gstRatePct : product.gstRatePct,
      priceVersion: product.priceVersion,
    });
  }

  const totals = computeAuthoritativeCartTotals(verifiedCartItems);

  if (payload.paymentMethod === 'CASH') {
    const tendered = payload.cashTenderedPaise ?? totals.grandTotalPaise;
    if (tendered < totals.grandTotalPaise) {
      return {
        ok: false,
        error: `Cash received (${formatINR(tendered)}) is less than bill total (${formatINR(totals.grandTotalPaise)}).`,
        state,
      };
    }
  }

  const ts = nowIso();
  const nextSeq = (state.sequenceCounters[branch.id] ?? 0) + 1;
  const invoiceNumber = `INV-${branch.code}-2026-${String(nextSeq).padStart(5, '0')}`;
  const saleId = `sale_${Date.now()}_${nextSeq}`;
  const isOffline = state.networkMode === 'OFFLINE_GATEWAY';

  const isDigital = payload.paymentMethod === 'UPI_RAZORPAY' || payload.paymentMethod === 'CARD_RAZORPAY';
  const paymentPendingReconciliation = isDigital && (isOffline || Boolean(payload.simulateRazorpayTimeout));

  const webhookId = isDigital && !paymentPendingReconciliation ? `evt_pay_${nextSeq}_${Date.now()}` : undefined;
  const providerRef =
    payload.paymentMethod === 'CASH'
      ? `CASH-${branch.code}-${String(nextSeq).padStart(5, '0')}`
      : paymentPendingReconciliation
        ? `pay_pending_${branch.code}_${nextSeq}`
        : `pay_Nx${nextSeq}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  const cashTendered =
    payload.paymentMethod === 'CASH' ? (payload.cashTenderedPaise ?? totals.grandTotalPaise) : undefined;
  const changeReturned =
    cashTendered !== undefined ? Math.max(0, cashTendered - totals.grandTotalPaise) : undefined;

  const updatedProducts = state.products.map((product) => {
    const cartLine = verifiedCartItems.find((c) => c.productId === product.id);
    if (!cartLine) return product;
    return {
      ...product,
      stockQty: product.stockQty - cartLine.qty,
    };
  });

  const newLedgerEntries: StockLedgerEntry[] = verifiedCartItems.map((cartLine, idx) => {
    const updatedProduct = updatedProducts.find((p) => p.id === cartLine.productId)!;
    return {
      id: `stk_${Date.now()}_${nextSeq}_${idx}`,
      tenantId: state.activeTenantId,
      branchId: state.activeBranchId,
      productId: cartLine.productId,
      sku: cartLine.sku,
      productName: cartLine.name,
      deltaQty: -cartLine.qty,
      balanceAfter: updatedProduct.stockQty,
      reason: 'SALE_DEDUCTION',
      referenceId: invoiceNumber,
      actorName,
      createdAt: ts,
    };
  });

  const invoice: SaleInvoice = {
    id: saleId,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    counterId,
    invoiceNumber,
    idempotencyKey: payload.idempotencyKey,
    cashierId:
      state.activeEmployeeId ||
      state.employees.find((e) => e.tenantId === state.activeTenantId && e.role === state.activeRole)
        ?.id ||
      'emp_active',
    cashierName: actorName,
    customerPhone: payload.customerPhone?.trim() || undefined,
    lines: totals.lines,
    grossSubtotalPaise: totals.grossSubtotalPaise,
    totalDiscountPaise: totals.totalDiscountPaise,
    taxableTotalPaise: totals.taxableTotalPaise,
    cgstTotalPaise: totals.cgstTotalPaise,
    sgstTotalPaise: totals.sgstTotalPaise,
    grandTotalPaise: totals.grandTotalPaise,
    payment: {
      id: `pay_${Date.now()}_${nextSeq}`,
      tenantId: state.activeTenantId,
      saleId,
      method: payload.paymentMethod,
      amountPaise: totals.grandTotalPaise,
      cashTenderedPaise: cashTendered,
      changeReturnedPaise: changeReturned,
      providerRef,
      razorpayOrderId: isDigital ? `order_Nx${nextSeq}` : undefined,
      webhookEventId: webhookId,
      signatureVerified: !paymentPendingReconciliation,
      status: paymentPendingReconciliation ? 'PENDING_RECONCILIATION' : 'VERIFIED',
      createdAt: ts,
    },
    status: 'COMPLETED',
    returnedQtyByProduct: {},
    createdOffline: isOffline,
    createdAt: ts,
    receiptPrinted: !payload.simulatePrinterFailure,
    syncStatus: isOffline ? 'PENDING_OUTBOX' : 'SYNCED_CLOUD',
  };

  const outboxEvent: SyncOutboxEvent = {
    eventId: `evt_out_${nextSeq}_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    counterId,
    eventType: 'SALE_COMMITTED',
    aggregateId: invoiceNumber,
    sequenceNo: nextSeq,
    status: isOffline ? 'PENDING_OUTBOX' : 'SYNCED_CLOUD',
    payloadSummary: `Bill ${formatINR(totals.grandTotalPaise)} · ${verifiedCartItems.length} item(s)`,
    createdAt: ts,
    syncedAt: isOffline ? undefined : ts,
  };

  const newRiskAlerts = [...state.riskAlerts];
  if (paymentPendingReconciliation) {
    newRiskAlerts.unshift({
      id: `rsk_${Date.now()}_${nextSeq}`,
      tenantId: state.activeTenantId,
      branchId: state.activeBranchId,
      severity: 'HIGH',
      category: 'OFFLINE_UPI_AGING',
      title: 'Offline Digital Payment Awaiting Confirmation',
      detail: `${invoiceNumber} (${formatINR(totals.grandTotalPaise)}) was billed while offline and needs payment confirmation.`,
      actorName: `${actorName} · ${counterId}`,
      status: 'OPEN',
      createdAt: ts,
    });
  }
  if (totals.maxDiscountPctApplied > 12) {
    newRiskAlerts.unshift({
      id: `rsk_${Date.now()}_disc_${nextSeq}`,
      tenantId: state.activeTenantId,
      branchId: state.activeBranchId,
      severity: 'MEDIUM',
      category: 'HIGH_DISCOUNT_PATTERN',
      title: `High Discount Applied (${totals.maxDiscountPctApplied}%)`,
      detail: `${invoiceNumber} applied ${formatINR(totals.totalDiscountPaise)} discount at ${counterId}.`,
      actorName: `${actorName} · ${counterId}`,
      status: 'OPEN',
      createdAt: ts,
    });
  }

  const audit: AuditEvent = {
    id: `aud_${Date.now()}_${nextSeq}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    actorName,
    actorRole: state.activeRole,
    action: paymentPendingReconciliation ? 'CHECKOUT_COMMITTED_UPI_PENDING' : 'CHECKOUT_COMMITTED',
    entityRef: invoiceNumber,
    detail: `Completed bill ${formatINR(totals.grandTotalPaise)} via ${payload.paymentMethod} at ${counterId}.`,
    integrityHash: pseudoHash(`${invoiceNumber}:${totals.grandTotalPaise}:${ts}`),
    createdAt: ts,
  };

  if (editedRateNotes.length > 0) {
    newRiskAlerts.unshift({
      id: `rsk_${Date.now()}_rate_${nextSeq}`,
      tenantId: state.activeTenantId,
      branchId: state.activeBranchId,
      severity: 'HIGH',
      category: 'MANUAL_PRICE_OVERRIDE',
      title: `Sharp Price Override on ${invoiceNumber}`,
      detail: `Rate reduced sharply during checkout: ${editedRateNotes.join('; ')}.`,
      actorName: counterId,
      status: 'OPEN',
      createdAt: ts,
    });
  }

  return {
    ok: true,
    invoice,
    state: {
      ...state,
      products: updatedProducts,
      invoices: [invoice, ...state.invoices],
      stockLedger: [...newLedgerEntries, ...state.stockLedger],
      syncOutbox: [outboxEvent, ...state.syncOutbox],
      syncInboxProcessedIds: webhookId
        ? [webhookId, ...state.syncInboxProcessedIds]
        : state.syncInboxProcessedIds,
      riskAlerts: newRiskAlerts,
      auditEvents: [audit, ...state.auditEvents],
      sequenceCounters: {
        ...state.sequenceCounters,
        [branch.id]: nextSeq,
      },
      processedIdempotencyKeys: {
        ...state.processedIdempotencyKeys,
        [payload.idempotencyKey]: saleId,
      },
    },
  };
}

export function reconcilePendingPayment(
  state: NexBillState,
  saleId: string,
  outcome: 'VERIFY_SIGNATURE' | 'MARK_FAILED',
): { ok: boolean; error?: string; state: NexBillState } {
  const invoice = state.invoices.find(
    (inv) => inv.id === saleId && inv.tenantId === state.activeTenantId,
  );
  if (!invoice) {
    return { ok: false, error: 'Invoice not found in active store.', state };
  }
  if (invoice.payment.status !== 'PENDING_RECONCILIATION') {
    return { ok: false, error: 'Payment is not awaiting confirmation.', state };
  }

  const ts = nowIso();
  const webhookEventId = `evt_rec_${invoice.invoiceNumber.slice(-5)}`;
  if (state.syncInboxProcessedIds.includes(webhookEventId)) {
    return { ok: false, error: 'Duplicate payment confirmation ignored.', state };
  }

  const updatedInvoices = state.invoices.map((inv) => {
    if (inv.id !== saleId) return inv;
    return {
      ...inv,
      payment: {
        ...inv.payment,
        providerRef:
          outcome === 'VERIFY_SIGNATURE'
            ? `pay_Verified_${inv.invoiceNumber.slice(-5)}`
            : inv.payment.providerRef,
        webhookEventId,
        signatureVerified: outcome === 'VERIFY_SIGNATURE',
        status: outcome === 'VERIFY_SIGNATURE' ? ('VERIFIED' as const) : ('FAILED' as const),
      },
    };
  });

  const actorName = getActiveEmployeeName(state);
  const outboxEvent: SyncOutboxEvent = {
    eventId: `evt_out_rec_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: invoice.branchId,
    counterId: invoice.counterId,
    eventType: 'PAYMENT_RECONCILED',
    aggregateId: invoice.invoiceNumber,
    sequenceNo: (state.sequenceCounters[invoice.branchId] ?? 0) + 1,
    status: state.networkMode === 'ONLINE' ? 'SYNCED_CLOUD' : 'PENDING_OUTBOX',
    payloadSummary: `${invoice.invoiceNumber} payment ${outcome === 'VERIFY_SIGNATURE' ? 'confirmed' : 'marked unpaid'}`,
    createdAt: ts,
    syncedAt: state.networkMode === 'ONLINE' ? ts : undefined,
  };

  const audit: AuditEvent = {
    id: `aud_${Date.now()}_rec`,
    tenantId: state.activeTenantId,
    branchId: invoice.branchId,
    actorName,
    actorRole: state.activeRole,
    action: outcome === 'VERIFY_SIGNATURE' ? 'PAYMENT_CONFIRMED' : 'PAYMENT_MARKED_FAILED',
    entityRef: invoice.invoiceNumber,
    detail: `Updated payment status for ${invoice.invoiceNumber}.`,
    integrityHash: pseudoHash(`${webhookEventId}:${ts}`),
    createdAt: ts,
  };

  const updatedAlerts = state.riskAlerts.map((alert) =>
    alert.detail.includes(invoice.invoiceNumber) ? { ...alert, status: 'REVIEWED' as const } : alert,
  );

  return {
    ok: true,
    state: {
      ...state,
      invoices: updatedInvoices,
      syncOutbox: [outboxEvent, ...state.syncOutbox],
      syncInboxProcessedIds: [webhookEventId, ...state.syncInboxProcessedIds],
      riskAlerts: updatedAlerts,
      auditEvents: [audit, ...state.auditEvents],
    },
  };
}

export function processReturnReversal(
  state: NexBillState,
  payload: {
    saleId: string;
    itemsToReturn: Array<{ productId: string; qty: number }>;
    reason: string;
  },
): { ok: boolean; error?: string; returnRecord?: ReturnRecord; state: NexBillState } {
  const invoice = state.invoices.find(
    (inv) => inv.id === payload.saleId && inv.tenantId === state.activeTenantId,
  );
  if (!invoice) {
    return { ok: false, error: 'Original invoice not found in active store.', state };
  }

  const returnItems: ReturnRecord['items'] = [];
  let totalRefundPaise = 0;
  const nextReturnedMap = { ...invoice.returnedQtyByProduct };

  for (const reqItem of payload.itemsToReturn) {
    if (reqItem.qty <= 0) continue;
    const origLine = invoice.lines.find((l) => l.productId === reqItem.productId);
    if (!origLine) {
      return { ok: false, error: 'Item does not belong to original bill.', state };
    }
    const alreadyReturned = nextReturnedMap[reqItem.productId] ?? 0;
    const remainingReturnable = origLine.qty - alreadyReturned;
    if (reqItem.qty > remainingReturnable) {
      return {
        ok: false,
        error: `Cannot return ${reqItem.qty} × ${origLine.name}; only ${remainingReturnable} unit(s) remain eligible.`,
        state,
      };
    }

    const perUnitNetPaise = Math.round(origLine.lineTotalPaise / origLine.qty);
    const refundPaise = perUnitNetPaise * reqItem.qty;
    totalRefundPaise += refundPaise;
    nextReturnedMap[reqItem.productId] = alreadyReturned + reqItem.qty;

    returnItems.push({
      productId: origLine.productId,
      sku: origLine.sku,
      name: origLine.name,
      qty: reqItem.qty,
      refundPaise,
    });
  }

  if (!returnItems.length) {
    return { ok: false, error: 'Select at least one unit to return.', state };
  }

  const ts = nowIso();
  const actorName = getActiveEmployeeName(state);
  const returnId = `ret_${Date.now()}`;

  const updatedProducts = state.products.map((p) => {
    const ret = returnItems.find((r) => r.productId === p.id);
    if (!ret || p.tenantId !== state.activeTenantId || p.branchId !== invoice.branchId) return p;
    return { ...p, stockQty: p.stockQty + ret.qty };
  });

  const restockLedger: StockLedgerEntry[] = returnItems.map((ret, idx) => {
    const prod = updatedProducts.find((p) => p.id === ret.productId);
    return {
      id: `stk_ret_${Date.now()}_${idx}`,
      tenantId: state.activeTenantId,
      branchId: invoice.branchId,
      productId: ret.productId,
      sku: ret.sku,
      productName: ret.name,
      deltaQty: ret.qty,
      balanceAfter: prod?.stockQty ?? ret.qty,
      reason: 'RETURN_RESTOCK',
      referenceId: `${invoice.invoiceNumber} (${returnId})`,
      actorName,
      createdAt: ts,
    };
  });

  const allUnitsReturned = invoice.lines.every(
    (line) => (nextReturnedMap[line.productId] ?? 0) >= line.qty,
  );

  const updatedInvoices = state.invoices.map((inv) => {
    if (inv.id !== invoice.id) return inv;
    return {
      ...inv,
      returnedQtyByProduct: nextReturnedMap,
      status: allUnitsReturned ? ('RETURNED' as const) : ('PARTIALLY_RETURNED' as const),
    };
  });

  const returnRecord: ReturnRecord = {
    id: returnId,
    tenantId: state.activeTenantId,
    branchId: invoice.branchId,
    originalSaleId: invoice.id,
    originalInvoiceNumber: invoice.invoiceNumber,
    items: returnItems,
    totalRefundPaise,
    refundMethod: invoice.payment.method === 'CASH' ? 'CASH' : 'RAZORPAY_REVERSAL',
    refundProviderRef:
      invoice.payment.method === 'CASH'
        ? `REFCASH-${invoice.invoiceNumber.slice(-5)}`
        : `rfnd_Nx${Date.now().toString().slice(-6)}`,
    reason: payload.reason || 'Customer return',
    approvedBy: actorName,
    createdAt: ts,
  };

  const outboxEvent: SyncOutboxEvent = {
    eventId: `evt_out_ret_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: invoice.branchId,
    counterId: state.activeCounterId,
    eventType: 'RETURN_REVERSAL',
    aggregateId: invoice.invoiceNumber,
    sequenceNo: (state.sequenceCounters[invoice.branchId] ?? 0) + 1,
    status: state.networkMode === 'ONLINE' ? 'SYNCED_CLOUD' : 'PENDING_OUTBOX',
    payloadSummary: `Refund ${formatINR(totalRefundPaise)} on ${invoice.invoiceNumber}`,
    createdAt: ts,
    syncedAt: state.networkMode === 'ONLINE' ? ts : undefined,
  };

  const audit: AuditEvent = {
    id: `aud_ret_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: invoice.branchId,
    actorName,
    actorRole: state.activeRole,
    action: 'RETURN_REVERSAL_ISSUED',
    entityRef: invoice.invoiceNumber,
    detail: `Issued refund ${formatINR(totalRefundPaise)} (${returnRecord.refundMethod}) while preserving original bill.`,
    integrityHash: pseudoHash(`${returnId}:${totalRefundPaise}:${ts}`),
    createdAt: ts,
  };

  const todayIsoDate = ts.slice(0, 10);
  const priorReturnsToday = state.returns.filter(
    (r) => r.tenantId === state.activeTenantId && r.createdAt.slice(0, 10) === todayIsoDate,
  ).length;
  const nextAlerts = [...state.riskAlerts];
  if (totalRefundPaise >= 50000 || priorReturnsToday >= 1) {
    nextAlerts.unshift({
      id: `rsk_ret_${Date.now()}`,
      tenantId: state.activeTenantId,
      branchId: invoice.branchId,
      severity: 'HIGH',
      category: 'REFUND_SPIKE',
      title: `Refund Anomaly Reviewed: ${invoice.invoiceNumber}`,
      detail: `${actorName} issued refund ${formatINR(totalRefundPaise)} (${priorReturnsToday + 1} refund(s) today on ${invoice.invoiceNumber}). Reason: ${returnRecord.reason}.`,
      actorName,
      status: 'OPEN',
      createdAt: ts,
    });
  }

  return {
    ok: true,
    returnRecord,
    state: {
      ...state,
      products: updatedProducts,
      invoices: updatedInvoices,
      stockLedger: [...restockLedger, ...state.stockLedger],
      returns: [returnRecord, ...state.returns],
      syncOutbox: [outboxEvent, ...state.syncOutbox],
      riskAlerts: nextAlerts,
      auditEvents: [audit, ...state.auditEvents],
    },
  };
}

export function submitRefundApplication(
  state: NexBillState,
  payload: {
    saleId: string;
    itemsToReturn: Array<{ productId: string; qty: number }>;
    reason: string;
    customerNote?: string;
    proofImageUrl?: string;
    aiVerification?: AiProofVerificationResult;
  },
): {
  ok: boolean;
  error?: string;
  application?: RefundApplication;
  state: NexBillState;
} {
  const invoice = state.invoices.find(
    (inv) => inv.id === payload.saleId && inv.tenantId === state.activeTenantId,
  );
  if (!invoice) {
    return { ok: false, error: 'Original customer bill was not found.', state };
  }

  const pendingAppsForSale = (state.refundApplications ?? []).filter(
    (a) => a.saleId === invoice.id && a.status === 'PENDING_REVIEW',
  );

  const items: RefundApplication['items'] = [];
  let requestedRefundPaise = 0;

  for (const reqItem of payload.itemsToReturn) {
    if (reqItem.qty <= 0) continue;
    const origLine = invoice.lines.find((l) => l.productId === reqItem.productId);
    if (!origLine) {
      return { ok: false, error: 'Item does not belong to selected bill.', state };
    }
    const alreadyReturned = invoice.returnedQtyByProduct[reqItem.productId] ?? 0;
    const alreadyPending = pendingAppsForSale.reduce(
      (sum, app) =>
        sum + (app.items.find((i) => i.productId === reqItem.productId)?.qty ?? 0),
      0,
    );
    const eligible = origLine.qty - alreadyReturned - alreadyPending;
    if (reqItem.qty > eligible) {
      return {
        ok: false,
        error: `Only ${eligible} unit(s) of ${origLine.name} remain eligible for refund.`,
        state,
      };
    }

    const perUnitPaise = Math.round(origLine.lineTotalPaise / origLine.qty);
    const refundPaise = perUnitPaise * reqItem.qty;
    requestedRefundPaise += refundPaise;
    items.push({
      productId: origLine.productId,
      sku: origLine.sku,
      name: origLine.name,
      qty: reqItem.qty,
      refundPaise,
    });
  }

  if (!items.length || requestedRefundPaise <= 0) {
    return { ok: false, error: 'Select at least one item quantity to apply for refund.', state };
  }

  const reason = payload.reason.trim();
  if (!reason) {
    return { ok: false, error: 'Please specify a reason for the refund application.', state };
  }

  const ts = nowIso();
  const actorName = getActiveEmployeeName(state);
  const application: RefundApplication = {
    id: `rfa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    tenantId: state.activeTenantId,
    branchId: invoice.branchId,
    saleId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    items,
    requestedRefundPaise,
    reason,
    customerNote: payload.customerNote?.trim() || undefined,
    proofImageUrl: payload.proofImageUrl || undefined,
    aiVerification: payload.aiVerification,
    status: 'PENDING_REVIEW',
    createdAt: ts,
  };

  const audit: AuditEvent = {
    id: `aud_rfa_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: invoice.branchId,
    actorName,
    actorRole: state.activeRole,
    action: 'REFUND_APPLICATION_SUBMITTED',
    entityRef: invoice.invoiceNumber,
    detail: `Submitted refund application ${application.id} for ${formatINR(requestedRefundPaise)} (${items.map((i) => `${i.qty}× ${i.name}`).join(', ')}). Proof attached: ${payload.proofImageUrl ? 'Yes' : 'No'}.`,
    integrityHash: pseudoHash(`${application.id}:${requestedRefundPaise}:${ts}`),
    createdAt: ts,
  };

  return {
    ok: true,
    application,
    state: {
      ...state,
      refundApplications: [application, ...(state.refundApplications ?? [])],
      auditEvents: [audit, ...state.auditEvents],
    },
  };
}

export function decideRefundApplication(
  state: NexBillState,
  payload: {
    applicationId: string;
    decision: 'ACCEPTED' | 'REJECTED';
    legitimacyCheckNote: string;
  },
): { ok: boolean; error?: string; state: NexBillState } {
  const apps = state.refundApplications ?? [];
  const target = apps.find(
    (a) => a.id === payload.applicationId && a.tenantId === state.activeTenantId,
  );
  if (!target) {
    return { ok: false, error: 'Refund application not found.', state };
  }
  if (target.status !== 'PENDING_REVIEW') {
    return { ok: false, error: 'Refund application has already been processed.', state };
  }

  const ts = nowIso();
  const actorName = getActiveEmployeeName(state);
  const checkNote =
    payload.legitimacyCheckNote.trim() ||
    (payload.decision === 'ACCEPTED'
      ? 'Verified bill match & photo proof as legitimate.'
      : 'Rejected after legitimacy verification.');

  if (payload.decision === 'ACCEPTED') {
    const rev = processReturnReversal(state, {
      saleId: target.saleId,
      itemsToReturn: target.items.map((i) => ({ productId: i.productId, qty: i.qty })),
      reason: `${target.reason} (${checkNote})`,
    });
    if (!rev.ok) {
      return { ok: false, error: rev.error ?? 'Could not process return reversal.', state };
    }
    const updatedApps = (rev.state.refundApplications ?? []).map((a) =>
      a.id === target.id
        ? {
            ...a,
            status: 'ACCEPTED' as const,
            legitimacyCheckNote: checkNote,
            reviewedAt: ts,
          }
        : a,
    );
    return {
      ok: true,
      state: {
        ...rev.state,
        refundApplications: updatedApps,
      },
    };
  }

  // REJECTED as illegitimate
  const updatedApps = apps.map((a) =>
    a.id === target.id
      ? {
          ...a,
          status: 'REJECTED' as const,
          legitimacyCheckNote: checkNote,
          reviewedAt: ts,
        }
      : a,
  );

  const rejectAlert: RiskAlert = {
    id: `rsk_rfa_rej_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: target.branchId,
    severity: 'MEDIUM',
    category: 'REFUND_SPIKE',
    title: `Illegitimate Refund Rejected: ${target.invoiceNumber}`,
    detail: `Rejected refund claim of ${formatINR(target.requestedRefundPaise)} on ${target.invoiceNumber}. Reason: ${checkNote}.`,
    actorName,
    status: 'OPEN',
    createdAt: ts,
  };

  const audit: AuditEvent = {
    id: `aud_rfa_rej_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: target.branchId,
    actorName,
    actorRole: state.activeRole,
    action: 'REFUND_APPLICATION_REJECTED',
    entityRef: target.invoiceNumber,
    detail: `Rejected refund claim (${formatINR(target.requestedRefundPaise)}): ${checkNote}.`,
    integrityHash: pseudoHash(`${target.id}:REJECTED:${ts}`),
    createdAt: ts,
  };

  return {
    ok: true,
    state: {
      ...state,
      refundApplications: updatedApps,
      riskAlerts: [rejectAlert, ...state.riskAlerts],
      auditEvents: [audit, ...state.auditEvents],
    },
  };
}

export function receivePurchaseOrder(
  state: NexBillState,
  poId: string,
): { ok: boolean; error?: string; state: NexBillState } {
  const po = state.purchaseOrders.find(
    (p) => p.id === poId && p.tenantId === state.activeTenantId && p.branchId === state.activeBranchId,
  );
  if (!po) {
    return { ok: false, error: 'Purchase order not found in active branch.', state };
  }
  if (po.status === 'RECEIVED') {
    return { ok: false, error: 'Purchase order already received.', state };
  }

  const ts = nowIso();
  const actorName = getActiveEmployeeName(state);

  const updatedProducts = state.products.map((prod) => {
    const poItem = po.items.find((i) => i.productId === prod.id);
    if (!poItem || prod.tenantId !== state.activeTenantId || prod.branchId !== po.branchId) {
      return prod;
    }
    return {
      ...prod,
      stockQty: prod.stockQty + poItem.orderedQty,
    };
  });

  const ledgerEntries: StockLedgerEntry[] = po.items.map((item, idx) => {
    const prod = updatedProducts.find((p) => p.id === item.productId);
    return {
      id: `stk_grn_${Date.now()}_${idx}`,
      tenantId: state.activeTenantId,
      branchId: po.branchId,
      productId: item.productId,
      sku: item.sku,
      productName: item.productName,
      deltaQty: item.orderedQty,
      balanceAfter: prod?.stockQty ?? item.orderedQty,
      reason: 'GOODS_RECEIPT',
      referenceId: po.poNumber,
      actorName,
      createdAt: ts,
    };
  });

  const updatedPOs: PurchaseOrder[] = state.purchaseOrders.map((item) =>
    item.id === poId ? { ...item, status: 'RECEIVED', receivedAt: ts } : item,
  );

  const outboxEvent: SyncOutboxEvent = {
    eventId: `evt_out_po_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: po.branchId,
    counterId: 'BACKOFFICE',
    eventType: 'PO_RECEIVED',
    aggregateId: po.poNumber,
    sequenceNo: (state.sequenceCounters[po.branchId] ?? 0) + 1,
    status: state.networkMode === 'ONLINE' ? 'SYNCED_CLOUD' : 'PENDING_OUTBOX',
    payloadSummary: `Stock received for ${po.poNumber}`,
    createdAt: ts,
    syncedAt: state.networkMode === 'ONLINE' ? ts : undefined,
  };

  const audit: AuditEvent = {
    id: `aud_grn_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: po.branchId,
    actorName,
    actorRole: state.activeRole,
    action: 'GOODS_RECEIPT_POSTED',
    entityRef: po.poNumber,
    detail: `Received ${po.poNumber} from ${po.supplierName}; updated shelf stock.`,
    integrityHash: pseudoHash(`${po.poNumber}:${ts}`),
    createdAt: ts,
  };

  return {
    ok: true,
    state: {
      ...state,
      products: updatedProducts,
      purchaseOrders: updatedPOs,
      stockLedger: [...ledgerEntries, ...state.stockLedger],
      syncOutbox: [outboxEvent, ...state.syncOutbox],
      auditEvents: [audit, ...state.auditEvents],
    },
  };
}

export function createPurchaseOrder(
  state: NexBillState,
  supplierId: string,
  productId: string,
  qty: number,
): { ok: boolean; error?: string; state: NexBillState } {
  const supplier = state.suppliers.find(
    (s) => s.id === supplierId && s.tenantId === state.activeTenantId,
  );
  const product = state.products.find(
    (p) =>
      p.id === productId &&
      p.tenantId === state.activeTenantId &&
      p.branchId === state.activeBranchId,
  );
  if (!supplier || !product || qty <= 0) {
    return { ok: false, error: 'Invalid supplier, product, or quantity.', state };
  }
  const branch = state.branches.find((b) => b.id === state.activeBranchId);
  const ts = nowIso();
  const poNumber = `PO-${branch?.code ?? 'STR'}-2026-${String(state.purchaseOrders.length + 1).padStart(4, '0')}`;
  const po: PurchaseOrder = {
    id: `po_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    poNumber,
    supplierId: supplier.id,
    supplierName: supplier.name,
    items: [
      {
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        orderedQty: Math.trunc(qty),
        unitCostPaise: product.costPricePaise,
      },
    ],
    totalCostPaise: Math.trunc(qty) * product.costPricePaise,
    status: 'ORDERED',
    createdAt: ts,
  };
  return {
    ok: true,
    state: {
      ...state,
      purchaseOrders: [po, ...state.purchaseOrders],
    },
  };
}

export function resolveApprovalRequest(
  state: NexBillState,
  approvalId: string,
  decision: 'APPROVED' | 'REJECTED',
): NexBillState {
  const ts = nowIso();
  const actorName = getActiveEmployeeName(state);
  const target = state.approvals.find((a) => a.id === approvalId);
  const updatedApprovals: ApprovalRequest[] = state.approvals.map((apr) =>
    apr.id === approvalId ? { ...apr, status: decision, reviewedBy: actorName } : apr,
  );
  const audit: AuditEvent = {
    id: `aud_apr_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    actorName,
    actorRole: state.activeRole,
    action: decision === 'APPROVED' ? 'MANAGER_APPROVAL_GRANTED' : 'MANAGER_APPROVAL_REJECTED',
    entityRef: approvalId,
    detail: `${decision}: ${target?.summary ?? approvalId}`,
    integrityHash: pseudoHash(`${approvalId}:${decision}:${ts}`),
    createdAt: ts,
  };
  return {
    ...state,
    approvals: updatedApprovals,
    auditEvents: [audit, ...state.auditEvents],
  };
}

export function reviewRiskAlert(state: NexBillState, alertId: string): NexBillState {
  return {
    ...state,
    riskAlerts: state.riskAlerts.map((a) => (a.id === alertId ? { ...a, status: 'REVIEWED' } : a)),
  };
}

export function syncOutboxToCloud(state: NexBillState): {
  ok: boolean;
  syncedCount: number;
  error?: string;
  state: NexBillState;
} {
  if (state.networkMode !== 'ONLINE') {
    return {
      ok: false,
      syncedCount: 0,
      error: 'Store is currently offline. Reconnect internet to sync.',
      state,
    };
  }
  const pendingForTenant = state.syncOutbox.filter(
    (e) => e.tenantId === state.activeTenantId && e.status === 'PENDING_OUTBOX',
  );
  if (!pendingForTenant.length) {
    return { ok: true, syncedCount: 0, state };
  }
  const ts = nowIso();
  const syncedIds = new Set(pendingForTenant.map((e) => e.eventId));
  const aggregateRefs = new Set(pendingForTenant.map((e) => e.aggregateId));

  const updatedOutbox = state.syncOutbox.map((evt) =>
    syncedIds.has(evt.eventId) ? { ...evt, status: 'SYNCED_CLOUD' as const, syncedAt: ts } : evt,
  );
  const updatedInvoices = state.invoices.map((inv) =>
    inv.tenantId === state.activeTenantId && aggregateRefs.has(inv.invoiceNumber)
      ? { ...inv, syncStatus: 'SYNCED_CLOUD' as const }
      : inv,
  );

  const actorName = getActiveEmployeeName(state);
  const audit: AuditEvent = {
    id: `aud_sync_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    actorName,
    actorRole: state.activeRole,
    action: 'OUTBOX_DRAINED_TO_CLOUD',
    entityRef: state.activeBranchId,
    detail: `Synced ${pendingForTenant.length} offline bill(s) to cloud reports.`,
    integrityHash: pseudoHash(`sync:${pendingForTenant.length}:${ts}`),
    createdAt: ts,
  };

  return {
    ok: true,
    syncedCount: pendingForTenant.length,
    state: {
      ...state,
      syncOutbox: updatedOutbox,
      invoices: updatedInvoices,
      auditEvents: [audit, ...state.auditEvents],
    },
  };
}

export function adminResetEmployeeCredentials(
  state: NexBillState,
  input: {
    employeeId: string;
    email?: string;
    password?: string;
    shiftPin?: string;
    role?: UserRole;
  },
): { ok: boolean; error?: string; employee?: Employee; state: NexBillState } {
  const existing = state.employees.find((e) => e.id === input.employeeId);
  if (!existing) {
    return { ok: false, error: 'Staff account not found.', state };
  }

  const nextEmail =
    input.email !== undefined ? input.email.trim().toLowerCase() : existing.email;
  const trimmedNewPassword = input.password?.trim() || '';
  const hasNewPassword = trimmedNewPassword.length > 0;
  const nextPassword = hasNewPassword ? trimmedNewPassword : existing.password;
  const hasExistingEncryptedPassword = Boolean(existing.hasPassword);
  const hasNewShiftPin = Boolean(input.shiftPin && input.shiftPin.trim().length > 0);
  const nextShiftPin = hasNewShiftPin ? input.shiftPin!.trim() : existing.shiftPin;
  const hasExistingEncryptedPin = Boolean(existing.hasShiftPin);

  if (nextEmail) {
    if (
      !nextEmail.includes('@') ||
      (!hasExistingEncryptedPassword &&
        (!existing.password || isPlaceholderSecret(existing.password)) &&
        (nextPassword?.trim().length ?? 0) < 6)
    ) {
      return {
        ok: false,
        error: 'Portal accounts require a valid email and at least 6-character password.',
        state,
      };
    }
    if (hasNewPassword && (nextPassword?.trim().length ?? 0) < 6) {
      return {
        ok: false,
        error: 'New password must be at least 6 characters.',
        state,
      };
    }
    const emailTaken = state.employees.some(
      (e) => e.id !== existing.id && e.email?.toLowerCase() === nextEmail,
    );
    if (emailTaken) {
      return { ok: false, error: 'Work email is already assigned to another account.', state };
    }
  }

  const hasFinalPassword = Boolean(
    nextEmail &&
      ((hasNewPassword && (nextPassword?.trim().length ?? 0) >= 6) ||
        hasExistingEncryptedPassword ||
        Boolean(existing.password && !isPlaceholderSecret(existing.password))),
  );
  if (hasNewShiftPin && (nextShiftPin?.length ?? 0) < 4) {
    return { ok: false, error: 'Shift PIN must be at least 4 characters.', state };
  }
  if (!hasFinalPassword && !hasExistingEncryptedPin && (!hasNewShiftPin || (nextShiftPin?.length ?? 0) < 4)) {
    return {
      ok: false,
      error: 'Provide at least a 6+ character password or a 4+ character Shift PIN.',
      state,
    };
  }

  const nextRole = input.role ?? existing.role;
  const updated: Employee = {
    ...existing,
    email: nextEmail || undefined,
    password: nextEmail
      ? hasNewPassword && nextPassword
        ? hashSecret(nextPassword)
        : existing.password || (hasExistingEncryptedPassword ? '__ENCRYPTED__' : undefined)
      : undefined,
    shiftPin: hasNewShiftPin && nextShiftPin
      ? hashSecret(nextShiftPin)
      : existing.shiftPin || (hasExistingEncryptedPin ? '__ENCRYPTED__' : undefined),
    hasPassword: hasFinalPassword,
    hasShiftPin: Boolean(hasNewShiftPin || existing.shiftPin || hasExistingEncryptedPin),
    credentialsUpdatedAt: Date.now(),
    role: nextRole,
    offlinePinAuthorized: nextRole === 'MANAGER' || nextRole === 'OWNER',
  };

  return {
    ok: true,
    employee: updated,
    state: {
      ...state,
      employees: state.employees.map((e) => (e.id === existing.id ? updated : e)),
    },
  };
}

export function adminRevokeEmployee(
  state: NexBillState,
  employeeId: string,
): { ok: boolean; error?: string; state: NexBillState } {
  const emp = state.employees.find((e) => e.id === employeeId);
  if (!emp) {
    return { ok: false, error: 'Staff account not found.', state };
  }
  const ts = nowIso();
  const storeName = state.tenants.find((t) => t.id === emp.tenantId)?.name ?? 'Store';
  const branchName = state.branches.find((b) => b.id === emp.branchId)?.name ?? 'Branch';
  const actorName = state.platformAdmin?.name ?? 'Platform Super Admin';

  const remaining = state.employees.filter((e) => e.id !== employeeId);
  const nextActiveEmp =
    state.activeEmployeeId === employeeId ? remaining[0]?.id ?? '' : state.activeEmployeeId;

  const deletionAlert: RiskAlert = {
    id: `rsk_del_emp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    tenantId: emp.tenantId,
    branchId: emp.branchId,
    severity: 'HIGH',
    category: 'DELETION_REPORTED',
    title: `Staff Account Deleted: ${emp.name} (${emp.role})`,
    detail: `${actorName} permanently removed access for ${emp.name} (${emp.email || 'PIN-only'} · ${storeName} / ${branchName}).`,
    actorName,
    status: 'OPEN',
    createdAt: ts,
  };

  const deletionAudit: AuditEvent = {
    id: `aud_del_emp_${Date.now()}`,
    tenantId: emp.tenantId,
    branchId: emp.branchId,
    actorName,
    actorRole: 'SUPER_ADMIN',
    action: 'STAFF_ACCOUNT_DELETED',
    entityRef: emp.email || emp.name,
    detail: `DELETED staff account "${emp.name}" (${emp.role}) from ${storeName} · ${branchName}.`,
    integrityHash: pseudoHash(`del_emp:${emp.id}:${ts}`),
    createdAt: ts,
  };

  return {
    ok: true,
    state: {
      ...state,
      employees: remaining,
      activeEmployeeId: nextActiveEmp,
      riskAlerts: [deletionAlert, ...state.riskAlerts],
      auditEvents: [deletionAudit, ...state.auditEvents],
    },
  };
}

export interface StoreRevenueBreakdown {
  tenantId: string;
  tenantName: string;
  city: string;
  branchCount: number;
  billsCount: number;
  revenuePaise: number;
  todayRevenuePaise: number;
  refundsPaise: number;
  netRevenuePaise: number;
  gstCollectedPaise: number;
  openAlertsCount: number;
  deletionsCount: number;
}

export interface PlatformRevenueAnalytics {
  totalRevenuePaise: number;
  todayRevenuePaise: number;
  totalRefundsPaise: number;
  netRevenuePaise: number;
  totalGstPaise: number;
  totalBillsCount: number;
  cashRevenuePaise: number;
  upiRevenuePaise: number;
  cardRevenuePaise: number;
  byStore: StoreRevenueBreakdown[];
}

export function computePlatformRevenueAnalytics(state: NexBillState): PlatformRevenueAnalytics {
  const todayStr = new Date().toLocaleDateString('en-CA');
  let totalRevenuePaise = 0;
  let todayRevenuePaise = 0;
  let totalRefundsPaise = 0;
  let totalGstPaise = 0;
  let cashRevenuePaise = 0;
  let upiRevenuePaise = 0;
  let cardRevenuePaise = 0;

  for (const inv of state.invoices) {
    totalRevenuePaise += inv.grandTotalPaise;
    totalGstPaise += inv.cgstTotalPaise + inv.sgstTotalPaise;
    if (inv.createdAt.slice(0, 10) === todayStr || new Date(inv.createdAt).toLocaleDateString('en-CA') === todayStr) {
      todayRevenuePaise += inv.grandTotalPaise;
    }
    if (inv.payment.method === 'CASH') {
      cashRevenuePaise += inv.grandTotalPaise;
    } else if (inv.payment.method === 'UPI_RAZORPAY') {
      upiRevenuePaise += inv.grandTotalPaise;
    } else {
      cardRevenuePaise += inv.grandTotalPaise;
    }
  }

  for (const ret of state.returns) {
    totalRefundsPaise += ret.totalRefundPaise;
  }

  const byStore: StoreRevenueBreakdown[] = state.tenants.map((tenant) => {
    const tBranches = state.branches.filter((b) => b.tenantId === tenant.id);
    const tInvoices = state.invoices.filter((i) => i.tenantId === tenant.id);
    const tReturns = state.returns.filter((r) => r.tenantId === tenant.id);
    const revenuePaise = tInvoices.reduce((s, i) => s + i.grandTotalPaise, 0);
    const tToday = tInvoices
      .filter(
        (i) =>
          i.createdAt.slice(0, 10) === todayStr ||
          new Date(i.createdAt).toLocaleDateString('en-CA') === todayStr,
      )
      .reduce((s, i) => s + i.grandTotalPaise, 0);
    const refundsPaise = tReturns.reduce((s, r) => s + r.totalRefundPaise, 0);
    const gstCollectedPaise = tInvoices.reduce((s, i) => s + i.cgstTotalPaise + i.sgstTotalPaise, 0);
    const openAlertsCount = state.riskAlerts.filter(
      (a) => a.tenantId === tenant.id && a.status === 'OPEN',
    ).length;
    const deletionsCount =
      state.riskAlerts.filter(
        (a) => a.tenantId === tenant.id && a.category === 'DELETION_REPORTED',
      ).length +
      state.auditEvents.filter(
        (a) => a.tenantId === tenant.id && a.action.includes('DELETED'),
      ).length;

    return {
      tenantId: tenant.id,
      tenantName: tenant.name,
      city: tenant.city,
      branchCount: tBranches.length,
      billsCount: tInvoices.length,
      revenuePaise,
      todayRevenuePaise: tToday,
      refundsPaise,
      netRevenuePaise: Math.max(0, revenuePaise - refundsPaise),
      gstCollectedPaise,
      openAlertsCount,
      deletionsCount,
    };
  });

  return {
    totalRevenuePaise,
    todayRevenuePaise,
    totalRefundsPaise,
    netRevenuePaise: Math.max(0, totalRevenuePaise - totalRefundsPaise),
    totalGstPaise,
    totalBillsCount: state.invoices.length,
    cashRevenuePaise,
    upiRevenuePaise,
    cardRevenuePaise,
    byStore,
  };
}

export type CollectionCalendarMode = 'SINGLE_DATE' | 'DATE_RANGE' | 'TEN_YEARS';

export interface CollectionCalendarFilter {
  mode: CollectionCalendarMode;
  singleDate: string;
  fromDate: string;
  toDate: string;
}

export interface ProductBoughtSummary {
  productId: string;
  sku: string;
  name: string;
  category?: Product['category'];
  imageUrl?: string;
  qtyBought: number;
  ordersCount: number;
  revenuePaise: number;
  avgUnitPaise: number;
}

export interface StoreCollectionsAnalytics {
  totalRevenuePaise: number;
  billsCount: number;
  gstCollectedPaise: number;
  cashPaise: number;
  cashCount: number;
  upiPaise: number;
  upiCount: number;
  cardPaise: number;
  cardCount: number;
  productsBought: ProductBoughtSummary[];
  activeDates: string[];
  yearlyBreakdown: Array<{ year: number; billsCount: number; revenuePaise: number }>;
}

export function toLocalDateKey(isoOrDate: string | Date): string {
  const dt = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(dt.getTime())) {
    return typeof isoOrDate === 'string' ? isoOrDate.slice(0, 10) : '';
  }
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeStoreCollectionsAnalytics(
  state: NexBillState,
  filter: CollectionCalendarFilter,
  branchOnly = false,
): StoreCollectionsAnalytics {
  const storeInvoices = state.invoices.filter(
    (inv) =>
      inv.tenantId === state.activeTenantId &&
      (!branchOnly || inv.branchId === state.activeBranchId),
  );

  const today = new Date();
  const tenYearsStart = `${today.getFullYear() - 9}-01-01`;
  const todayKey = toLocalDateKey(today);

  const rangeMin =
    filter.fromDate && filter.toDate
      ? filter.fromDate <= filter.toDate
        ? filter.fromDate
        : filter.toDate
      : filter.fromDate || filter.singleDate;
  const rangeMax =
    filter.fromDate && filter.toDate
      ? filter.fromDate <= filter.toDate
        ? filter.toDate
        : filter.fromDate
      : filter.toDate || todayKey;

  const activeDatesSet = new Set<string>();
  const yearMap = new Map<number, { billsCount: number; revenuePaise: number }>();
  for (let y = today.getFullYear() - 9; y <= today.getFullYear(); y += 1) {
    yearMap.set(y, { billsCount: 0, revenuePaise: 0 });
  }

  for (const inv of storeInvoices) {
    const k = toLocalDateKey(inv.createdAt);
    if (k) activeDatesSet.add(k);
    const yr = Number(k.slice(0, 4));
    if (yearMap.has(yr)) {
      const cur = yearMap.get(yr)!;
      yearMap.set(yr, {
        billsCount: cur.billsCount + 1,
        revenuePaise: cur.revenuePaise + inv.grandTotalPaise,
      });
    }
  }

  const matchedInvoices = storeInvoices.filter((inv) => {
    const k = toLocalDateKey(inv.createdAt);
    if (!k) return false;
    if (filter.mode === 'SINGLE_DATE') {
      return k === filter.singleDate;
    }
    if (filter.mode === 'DATE_RANGE') {
      return k >= rangeMin && k <= rangeMax;
    }
    return k >= tenYearsStart && k <= todayKey;
  });

  let totalRevenuePaise = 0;
  let gstCollectedPaise = 0;
  let cashPaise = 0;
  let cashCount = 0;
  let upiPaise = 0;
  let upiCount = 0;
  let cardPaise = 0;
  let cardCount = 0;

  const productAgg = new Map<
    string,
    {
      productId: string;
      sku: string;
      name: string;
      qtyBought: number;
      invoiceIds: Set<string>;
      revenuePaise: number;
    }
  >();

  for (const inv of matchedInvoices) {
    totalRevenuePaise += inv.grandTotalPaise;
    gstCollectedPaise += inv.cgstTotalPaise + inv.sgstTotalPaise;

    if (inv.payment.method === 'CASH') {
      cashPaise += inv.grandTotalPaise;
      cashCount += 1;
    } else if (inv.payment.method === 'UPI_RAZORPAY') {
      upiPaise += inv.grandTotalPaise;
      upiCount += 1;
    } else {
      cardPaise += inv.grandTotalPaise;
      cardCount += 1;
    }

    for (const line of inv.lines) {
      const existing = productAgg.get(line.productId);
      if (existing) {
        existing.qtyBought += line.qty;
        existing.revenuePaise += line.lineTotalPaise;
        existing.invoiceIds.add(inv.id);
      } else {
        productAgg.set(line.productId, {
          productId: line.productId,
          sku: line.sku,
          name: line.name,
          qtyBought: line.qty,
          invoiceIds: new Set([inv.id]),
          revenuePaise: line.lineTotalPaise,
        });
      }
    }
  }

  const productsBought: ProductBoughtSummary[] = Array.from(productAgg.values())
    .map((item) => {
      const prodMeta = state.products.find((p) => p.id === item.productId);
      return {
        productId: item.productId,
        sku: item.sku,
        name: item.name,
        category: prodMeta?.category,
        imageUrl: prodMeta?.imageUrl,
        qtyBought: item.qtyBought,
        ordersCount: item.invoiceIds.size,
        revenuePaise: item.revenuePaise,
        avgUnitPaise:
          item.qtyBought > 0 ? Math.round(item.revenuePaise / item.qtyBought) : 0,
      };
    })
    .sort((a, b) => b.revenuePaise - a.revenuePaise || b.qtyBought - a.qtyBought);

  const yearlyBreakdown = Array.from(yearMap.entries())
    .map(([year, val]) => ({ year, ...val }))
    .sort((a, b) => b.year - a.year);

  return {
    totalRevenuePaise,
    billsCount: matchedInvoices.length,
    gstCollectedPaise,
    cashPaise,
    cashCount,
    upiPaise,
    upiCount,
    cardPaise,
    cardCount,
    productsBought,
    activeDates: Array.from(activeDatesSet),
    yearlyBreakdown,
  };
}

export function updateProductImage(
  state: NexBillState,
  productId: string,
  imageUrl: string,
): NexBillState {
  if (!imageUrl || !imageUrl.trim()) return state;
  let changed = false;
  const products = state.products.map((p) => {
    if (p.id !== productId || p.imageUrl === imageUrl) return p;
    changed = true;
    return { ...p, imageUrl };
  });
  return changed ? { ...state, products } : state;
}

export const INTERFACE_KIND_META: Record<
  DarkStoreInterfaceKind,
  { label: string; prefix: string; badgeClass: string; defaultZone: string }
> = {
  DELIVERY_APP: {
    label: 'Delivery App',
    prefix: 'APP',
    badgeClass: 'border-[#F2CDB3] bg-[#FFF4EC] text-[#C2440F]',
    defaultZone: 'Partner Delivery Zone',
  },
  WEB_STOREFRONT: {
    label: 'Web Storefront',
    prefix: 'WEB',
    badgeClass: 'border-[#d6ccf5] bg-[#f4f1fd] text-[#5b21b6]',
    defaultZone: 'Online Web Order',
  },
  AGGREGATOR: {
    label: 'Marketplace / Aggregator',
    prefix: 'AGG',
    badgeClass: 'border-[#f3d1a0] bg-[#fef7e6] text-[#a16207]',
    defaultZone: 'Marketplace Hub',
  },
  CUSTOM_API: {
    label: 'Custom REST Interface',
    prefix: 'API',
    badgeClass: 'border-[#cfd7e6] bg-[#f1f4f9] text-[#0A1428]',
    defaultZone: 'External API Channel',
  },
};

function appendChannelSyncLog(
  logs: DarkStoreSyncLogEntry[] | undefined,
  entry: Omit<DarkStoreSyncLogEntry, 'id'>,
): DarkStoreSyncLogEntry[] {
  const next: DarkStoreSyncLogEntry = {
    id: `ds_log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    ...entry,
  };
  return [next, ...(logs ?? [])].slice(0, 25);
}

function makeInterfacePrefix(name: string, kind: DarkStoreInterfaceKind): string {
  const clean = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.length >= 3) return clean.slice(0, 3);
  return INTERFACE_KIND_META[kind].prefix;
}

function normalizeMatchText(str?: string): string {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function matchProductForExternalOrder(
  branchProducts: Product[],
  raw: { productId?: string; barcode?: string; sku?: string; name?: string },
): Product | undefined {
  if (raw.productId) {
    const byId = branchProducts.find((p) => p.id === raw.productId);
    if (byId) return byId;
  }
  const barcode = String(raw.barcode || '').trim();
  if (barcode) {
    const byBarcode = branchProducts.find((p) => p.barcode.trim() === barcode);
    if (byBarcode) return byBarcode;
  }
  const sku = String(raw.sku || '').trim().toLowerCase();
  if (sku) {
    const bySku = branchProducts.find((p) => p.sku.trim().toLowerCase() === sku);
    if (bySku) return bySku;
  }
  const norm = normalizeMatchText(raw.name);
  if (!norm) return undefined;
  return (
    branchProducts.find((p) => normalizeMatchText(p.name) === norm) ??
    (norm.length >= 4
      ? branchProducts.find((p) => {
          const pn = normalizeMatchText(p.name);
          return pn.includes(norm) || norm.includes(pn);
        })
      : undefined)
  );
}

export function connectDarkStoreChannel(
  state: NexBillState,
  input: {
    interfaceName: string;
    interfaceKind?: DarkStoreInterfaceKind;
    storeCode?: string;
    feedUrl?: string;
    callbackUrl?: string;
    autoSyncCatalog?: boolean;
    autoPushOrderStatus?: boolean;
  },
): { ok: boolean; error?: string; channel?: DarkStoreChannelConnection; state: NexBillState } {
  const existing = state.darkStoreChannels ?? [];
  const interfaceKind: DarkStoreInterfaceKind = input.interfaceKind ?? 'CUSTOM_API';
  const interfaceName = String(input.interfaceName || '').trim();
  if (interfaceName.length < 2) {
    return {
      ok: false,
      error: 'Enter the external interface name (for example: Your App, Website, or Partner ERP).',
      state,
    };
  }

  const branch = state.branches.find((b) => b.id === state.activeBranchId);
  const prefix = makeInterfacePrefix(interfaceName, interfaceKind);
  const storeCode =
    input.storeCode?.trim().toUpperCase() ||
    `${prefix}-${branch?.code || 'DC1'}-${String(existing.length + 1).padStart(2, '0')}`;

  if (
    existing.some(
      (c) =>
        c.tenantId === state.activeTenantId &&
        c.branchId === state.activeBranchId &&
        (c.storeCode === storeCode ||
          c.interfaceName.trim().toLowerCase() === interfaceName.toLowerCase()),
    )
  ) {
    return {
      ok: false,
      error: `"${interfaceName}" (${storeCode}) is already connected for this Dark Store.`,
      state,
    };
  }

  const cleanFeedUrl = input.feedUrl?.trim() || undefined;
  if (cleanFeedUrl && !/^https?:\/\//i.test(cleanFeedUrl)) {
    return {
      ok: false,
      error: 'Inbound Order Feed URL must start with http:// or https:// (or leave blank to receive via webhook).',
      state,
    };
  }

  const cleanCallbackUrl = input.callbackUrl?.trim() || undefined;
  if (cleanCallbackUrl && !/^https?:\/\//i.test(cleanCallbackUrl)) {
    return {
      ok: false,
      error: 'Outbound 2-Way Callback URL must start with http:// or https:// (or leave blank if pulling catalog via API).',
      state,
    };
  }

  const ts = nowIso();
  const webhookToken = `nb_ds_${prefix.toLowerCase()}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const channel: DarkStoreChannelConnection = {
    id: `ds_ch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    interfaceName,
    interfaceKind,
    status: 'CONNECTED',
    storeCode,
    webhookToken,
    feedUrl: cleanFeedUrl,
    callbackUrl: cleanCallbackUrl,
    autoSyncCatalog: input.autoSyncCatalog !== false,
    autoPushOrderStatus: input.autoPushOrderStatus !== false,
    ordersFetchedCount: 0,
    outboundSyncCount: 0,
    lastSyncStatus: cleanCallbackUrl
      ? '2-Way Active (Webhook + Outbound Callback)'
      : cleanFeedUrl
        ? '2-Way Active (Feed Pull + Live Catalog API)'
        : '2-Way Ready (Inbound Webhook + Live Catalog API)',
    syncLogs: appendChannelSyncLog([], {
      direction: 'OUTBOUND',
      event: 'CHANNEL_CONNECTED',
      target: cleanCallbackUrl || storeCode,
      ok: true,
      detail: `Connected ${interfaceName} (${INTERFACE_KIND_META[interfaceKind].label}) with 2-way catalog & order sync`,
      at: ts,
    }),
    createdAt: ts,
  };

  return {
    ok: true,
    channel,
    state: {
      ...state,
      darkStoreChannels: [channel, ...existing],
    },
  };
}

export function updateDarkStoreChannelEndpoints(
  state: NexBillState,
  channelId: string,
  input: {
    interfaceName?: string;
    storeCode?: string;
    feedUrl?: string;
    callbackUrl?: string;
  },
): { ok: boolean; error?: string; state: NexBillState } {
  const existing = state.darkStoreChannels ?? [];
  const target = existing.find(
    (c) => c.id === channelId && c.tenantId === state.activeTenantId,
  );
  if (!target) {
    return { ok: false, error: 'Connected interface not found.', state };
  }

  const nextName =
    input.interfaceName !== undefined ? input.interfaceName.trim() : target.interfaceName;
  if (nextName.length < 2) {
    return { ok: false, error: 'Interface name must be at least 2 characters.', state };
  }

  const cleanFeedUrl =
    input.feedUrl !== undefined ? input.feedUrl.trim() || undefined : target.feedUrl;
  if (cleanFeedUrl && !/^https?:\/\//i.test(cleanFeedUrl)) {
    return { ok: false, error: 'Inbound Order Feed URL must start with http:// or https://.', state };
  }

  const cleanCallbackUrl =
    input.callbackUrl !== undefined ? input.callbackUrl.trim() || undefined : target.callbackUrl;
  if (cleanCallbackUrl && !/^https?:\/\//i.test(cleanCallbackUrl)) {
    return { ok: false, error: 'Outbound Callback URL must start with http:// or https://.', state };
  }

  const nextCode =
    input.storeCode !== undefined && input.storeCode.trim()
      ? input.storeCode.trim().toUpperCase()
      : target.storeCode;

  return {
    ok: true,
    state: {
      ...state,
      darkStoreChannels: existing.map((c) =>
        c.id === channelId
          ? {
              ...c,
              interfaceName: nextName,
              storeCode: nextCode,
              feedUrl: cleanFeedUrl,
              callbackUrl: cleanCallbackUrl,
              lastSyncStatus: cleanCallbackUrl
                ? 'Endpoints Updated (2-Way Push Active)'
                : 'Endpoints Updated (Catalog API + Inbound)',
            }
          : c,
      ),
    },
  };
}

export function toggleDarkStoreChannelStatus(
  state: NexBillState,
  channelId: string,
): NexBillState {
  const existing = state.darkStoreChannels ?? [];
  return {
    ...state,
    darkStoreChannels: existing.map((c) =>
      c.id === channelId && c.tenantId === state.activeTenantId
        ? { ...c, status: c.status === 'CONNECTED' ? 'PAUSED' : 'CONNECTED' }
        : c,
    ),
  };
}

export function removeDarkStoreChannel(
  state: NexBillState,
  channelId: string,
): NexBillState {
  return {
    ...state,
    darkStoreChannels: (state.darkStoreChannels ?? []).filter(
      (c) => !(c.id === channelId && c.tenantId === state.activeTenantId),
    ),
  };
}

export function ingestDarkStoreAppOrder(
  state: NexBillState,
  input: {
    channelId?: string;
    sourceAppName?: string;
    interfaceKind?: DarkStoreInterfaceKind;
    externalOrderId?: string;
    zone?: string;
    paymentMethod?: PaymentMethod;
    deliveryPartner?: string;
    rawItems: Array<{
      productId?: string;
      barcode?: string;
      sku?: string;
      name?: string;
      qty: number;
      priceRupees?: number;
    }>;
  },
): {
  ok: boolean;
  duplicate?: boolean;
  error?: string;
  order?: DarkStoreOrder;
  state: NexBillState;
} {
  const branchProducts = getTenantScopedProducts(state).filter(
    (p) => p.branchId === state.activeBranchId,
  );
  const existingOrders = state.darkStoreOrders ?? [];
  const linkedChannel = (state.darkStoreChannels ?? []).find(
    (c) => c.id === input.channelId && c.tenantId === state.activeTenantId,
  );
  const kind: DarkStoreInterfaceKind =
    linkedChannel?.interfaceKind ?? input.interfaceKind ?? 'CUSTOM_API';
  const sourceAppName =
    input.sourceAppName?.trim() ||
    linkedChannel?.interfaceName ||
    INTERFACE_KIND_META[kind].label;
  const prefix = makeInterfacePrefix(sourceAppName, kind);
  const extId =
    input.externalOrderId?.trim() ||
    `${prefix}-${Math.floor(10000 + Math.random() * 89999)}`;

  const dup = existingOrders.find(
    (o) =>
      o.tenantId === state.activeTenantId &&
      o.branchId === state.activeBranchId &&
      o.externalOrderId === extId,
  );
  if (dup) {
    return { ok: true, duplicate: true, order: dup, state };
  }

  const items: DarkStoreOrderItem[] = input.rawItems
    .filter((r) => Math.trunc(r.qty || 0) > 0)
    .map((raw) => {
      const qty = Math.max(1, Math.trunc(raw.qty || 1));
      const matched = matchProductForExternalOrder(branchProducts, raw);
      if (matched) {
        return {
          productId: matched.id,
          sku: matched.sku,
          barcode: matched.barcode,
          name: matched.name,
          externalName:
            raw.name && raw.name.trim() !== matched.name ? raw.name.trim() : undefined,
          gstRatePct: matched.gstRatePct,
          unitPricePaise: matched.sellingPricePaise,
          priceVersion: matched.priceVersion,
          qty,
          picked: false,
          linkStatus: 'LINKED',
        };
      }
      const fallbackPrice = Math.max(100, Math.round((raw.priceRupees || 50) * 100));
      const label = raw.name?.trim() || raw.sku?.trim() || 'Unlinked External Item';
      return {
        productId: undefined,
        sku: raw.sku?.trim() || 'EXT-UNMAPPED',
        barcode: raw.barcode?.trim() || '',
        name: label,
        externalName: label,
        gstRatePct: 5,
        unitPricePaise: fallbackPrice,
        priceVersion: 1,
        qty,
        picked: false,
        linkStatus: 'NEEDS_MAPPING',
      };
    });

  if (items.length === 0) {
    return { ok: false, error: 'Incoming order must include at least 1 item.', state };
  }

  const totalPaise = items.reduce((sum, i) => sum + i.unitPricePaise * i.qty, 0);
  const tenantCount = existingOrders.filter((o) => o.tenantId === state.activeTenantId).length;
  const orderNumber = `DS-${1001 + tenantCount}`;
  const ts = nowIso();

  const order: DarkStoreOrder = {
    id: `ds_ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    channelId: input.channelId,
    sourceAppName,
    externalOrderId: extId,
    orderNumber,
    zone: input.zone?.trim() || INTERFACE_KIND_META[kind].defaultZone,
    paymentMethod: input.paymentMethod ?? 'UPI_RAZORPAY',
    stage: 'NEW',
    createdAt: ts,
    items,
    totalPaise,
    deliveryPartner: input.deliveryPartner?.trim() || undefined,
  };

  const nextChannels = (state.darkStoreChannels ?? []).map((c) =>
    c.id === input.channelId
      ? {
          ...c,
          lastFetchedAt: ts,
          ordersFetchedCount: (c.ordersFetchedCount || 0) + 1,
          lastSyncStatus: `Inbound order ${order.externalOrderId} synced`,
          syncLogs: appendChannelSyncLog(c.syncLogs, {
            direction: 'INBOUND',
            event: 'ORDER_INGESTED',
            target: sourceAppName,
            ok: true,
            detail: `Order #${order.externalOrderId} (${order.items.length} item(s))`,
            at: ts,
          }),
        }
      : c,
  );

  return {
    ok: true,
    duplicate: false,
    order,
    state: {
      ...state,
      darkStoreChannels: nextChannels,
      darkStoreOrders: [order, ...existingOrders],
    },
  };
}

export function linkDarkStoreOrderItemToProduct(
  state: NexBillState,
  orderId: string,
  itemIndex: number,
  productId: string,
): { ok: boolean; error?: string; state: NexBillState } {
  const product = getTenantScopedProducts(state).find(
    (p) => p.id === productId && p.branchId === state.activeBranchId,
  );
  if (!product) {
    return { ok: false, error: 'Selected warehouse catalog product not found.', state };
  }

  let updatedOrder = false;
  const nextOrders = (state.darkStoreOrders ?? []).map((ord) => {
    if (ord.id !== orderId || ord.tenantId !== state.activeTenantId) return ord;
    const nextItems = ord.items.map((it, idx) =>
      idx === itemIndex
        ? {
            ...it,
            productId: product.id,
            sku: product.sku,
            barcode: product.barcode,
            name: product.name,
            externalName: it.externalName || (it.name !== product.name ? it.name : undefined),
            gstRatePct: product.gstRatePct,
            unitPricePaise: product.sellingPricePaise,
            priceVersion: product.priceVersion,
            linkStatus: 'LINKED' as const,
          }
        : it,
    );
    const totalPaise = nextItems.reduce((s, i) => s + i.unitPricePaise * i.qty, 0);
    updatedOrder = true;
    return { ...ord, items: nextItems, totalPaise };
  });

  if (!updatedOrder) {
    return { ok: false, error: 'Order not found.', state };
  }
  return { ok: true, state: { ...state, darkStoreOrders: nextOrders } };
}
