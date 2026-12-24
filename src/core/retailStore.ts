import { computeAuthoritativeCartTotals, formatINR } from './money';
import type {
  ApprovalRequest,
  AuditEvent,
  Branch,
  CartItem,
  Employee,
  NexBillState,
  PaymentMethod,
  Product,
  PurchaseOrder,
  ReturnRecord,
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
    password: 'NexAdmin@2026',
    createdAt: nowIso(),
  };
  const cleanEmail = input.email.trim().toLowerCase();
  if (admin.email.toLowerCase() !== cleanEmail || admin.password !== input.password) {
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
    password: 'NexAdmin@2026',
    createdAt: nowIso(),
  };
  return {
    ok: true,
    state: {
      ...state,
      platformAdmin: {
        ...current,
        password: newPassword.trim(),
      },
    },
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
    city: input.city.trim() || 'India',
    managerApprovalPin: input.managerApprovalPin.trim(),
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
  const cleanEmail = input.email?.trim().toLowerCase() || '';
  if (cleanEmail) {
    if (!cleanEmail.includes('@') || (input.password?.trim().length ?? 0) < 6) {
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
  if (input.shiftPin.trim().length < 4) {
    return { ok: false, error: 'Counter Shift PIN must be at least 4 digits.', state };
  }

  const ts = nowIso();
  const emp: Employee = {
    id: `emp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    tenantId: input.tenantId,
    branchId: input.branchId,
    name: input.name.trim(),
    email: cleanEmail || undefined,
    password: cleanEmail ? input.password : undefined,
    shiftPin: input.shiftPin.trim(),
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
    const cleanEmail = (input.email ?? '').trim().toLowerCase();
    const emp = state.employees.find(
      (e) =>
        (e.email?.toLowerCase() === cleanEmail ||
          (cleanEmail === 'demo' && e.email?.toLowerCase() === 'demo@nexbill.app') ||
          (cleanEmail === 'cashier' && e.email?.toLowerCase() === 'cashier@nexbill.app')) &&
        e.password === input.password,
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
      e.shiftPin === (input.shiftPin ?? '').trim(),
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
    sku: string;
    barcode: string;
    category: Product['category'];
    unit: string;
    hsnCode: string;
    gstRatePct: 0 | 5 | 12 | 18;
    mrpPaise: number;
    sellingPricePaise: number;
    costPricePaise: number;
    stockQty: number;
    reorderLevel: number;
    batchNo: string;
    expiryDate: string;
    supplierId?: string;
  },
): { ok: boolean; error?: string; product?: Product; state: NexBillState } {
  if (!input.name.trim() || !input.sku.trim() || !input.barcode.trim()) {
    return { ok: false, error: 'Product name, SKU, and barcode are required.', state };
  }
  if (input.sellingPricePaise <= 0 || input.mrpPaise <= 0) {
    return { ok: false, error: 'MRP and selling price must be greater than zero.', state };
  }
  const dup = state.products.some(
    (p) =>
      p.tenantId === state.activeTenantId &&
      p.branchId === state.activeBranchId &&
      (p.barcode.toLowerCase() === input.barcode.trim().toLowerCase() ||
        p.sku.toLowerCase() === input.sku.trim().toLowerCase()),
  );
  if (dup) {
    return { ok: false, error: 'A product with this SKU or barcode already exists in this branch.', state };
  }

  const ts = nowIso();
  const productId = `prd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const initialQty = Math.max(0, Math.trunc(input.stockQty));
  const product: Product = {
    id: productId,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    sku: input.sku.trim().toUpperCase(),
    barcode: input.barcode.trim(),
    name: input.name.trim(),
    category: input.category,
    unit: input.unit.trim() || 'Unit',
    hsnCode: input.hsnCode.trim() || '0000',
    gstRatePct: input.gstRatePct,
    mrpPaise: Math.trunc(input.mrpPaise),
    sellingPricePaise: Math.trunc(input.sellingPricePaise),
    costPricePaise: Math.max(0, Math.trunc(input.costPricePaise)),
    priceVersion: 1,
    stockQty: initialQty,
    reorderLevel: Math.max(0, Math.trunc(input.reorderLevel)),
    batchNo: input.batchNo.trim() || 'BATCH-01',
    expiryDate: input.expiryDate || '2027-12-31',
    supplierId: input.supplierId ?? '',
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
  return tenant.managerApprovalPin === pinInput.trim();
}

export function adjustProductStockAndPrice(
  state: NexBillState,
  input: {
    productId: string;
    stockDelta: number;
    newSellingPricePaise?: number;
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
  const priceChanged = nextPrice !== product.sellingPricePaise;

  const ts = nowIso();
  const actorName = getActiveEmployeeName(state);

  const updatedProducts = state.products.map((p) =>
    p.id === product.id
      ? {
          ...p,
          stockQty: nextQty,
          sellingPricePaise: nextPrice,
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

  const audit: AuditEvent = {
    id: `aud_adj_${Date.now()}`,
    tenantId: state.activeTenantId,
    branchId: state.activeBranchId,
    actorName,
    actorRole: state.activeRole,
    action: 'INVENTORY_ADJUSTED',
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
      auditEvents: [audit, ...state.auditEvents],
    },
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
  const actorEmployee =
    state.employees.find((e) => e.id === state.activeEmployeeId) ??
    state.employees.find((e) => e.tenantId === state.activeTenantId && e.role === state.activeRole);

  const verifiedCartItems: CartItem[] = [];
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
    verifiedCartItems.push({
      ...item,
      unitPricePaise: product.sellingPricePaise,
      gstRatePct: product.gstRatePct,
      priceVersion: product.priceVersion,
    });
  }

  const totals = computeAuthoritativeCartTotals(verifiedCartItems);

  const roleDiscountCap =
    state.activeRole === 'MANAGER' || state.activeRole === 'OWNER' || state.activeRole === 'SUPER_ADMIN'
      ? 35
      : actorEmployee?.maxDiscountPct ?? 5;

  if (totals.maxDiscountPctApplied > roleDiscountCap && !payload.managerApprovedOfflinePin) {
    return {
      ok: false,
      error: `Discount of ${totals.maxDiscountPctApplied}% exceeds ${state.activeRole} limit (${roleDiscountCap}%). Manager PIN approval required.`,
      state,
    };
  }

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
    cashierId: actorEmployee?.id ?? 'emp_active',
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
  const nextPassword =
    input.password && input.password.trim().length > 0 ? input.password : existing.password;
  const nextShiftPin =
    input.shiftPin && input.shiftPin.trim().length > 0 ? input.shiftPin.trim() : existing.shiftPin;

  if (nextEmail) {
    if (!nextEmail.includes('@') || (nextPassword?.trim().length ?? 0) < 6) {
      return {
        ok: false,
        error: 'Portal accounts require a valid email and at least 6-character password.',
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

  if (!nextShiftPin || nextShiftPin.length < 4) {
    return { ok: false, error: 'Shift PIN must be at least 4 characters.', state };
  }

  const nextRole = input.role ?? existing.role;
  const updated: Employee = {
    ...existing,
    email: nextEmail || undefined,
    password: nextEmail ? nextPassword : undefined,
    shiftPin: nextShiftPin,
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
  if (!state.employees.some((e) => e.id === employeeId)) {
    return { ok: false, error: 'Staff account not found.', state };
  }
  const remaining = state.employees.filter((e) => e.id !== employeeId);
  const nextActiveEmp =
    state.activeEmployeeId === employeeId ? remaining[0]?.id ?? '' : state.activeEmployeeId;

  return {
    ok: true,
    state: {
      ...state,
      employees: remaining,
      activeEmployeeId: nextActiveEmp,
    },
  };
}
