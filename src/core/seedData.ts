import { hashSecret } from './crypto';
import type { Branch, Employee, NexBillState, Product, StockLedgerEntry, Supplier, Tenant } from './types';

export const DEMO_TENANT_ID = 'ten_demo_nexbill';
export const DEMO_BRANCH_ID = 'br_demo_nexbill';
export const DEMO_EMPLOYEE_ID = 'emp_demo_nexbill';
export const DEMO_CASHIER_ID = 'emp_demo_cashier';
export const DEMO_SUPPLIER_ID = 'sup_demo_nexbill';

export const DEMO_CREDENTIALS = {
  username: 'demo',
  email: 'demo@nexbill.app',
  password: 'demo123',
  shiftPin: '1111',
  branchCode: 'DEM1',
  cashierUsername: 'cashier',
  cashierEmail: 'cashier@nexbill.app',
  cashierPassword: 'cashier123',
  cashierPin: '2222',
  managerApprovalPin: '1234',
} as const;

const DEMO_TENANT: Tenant = {
  id: DEMO_TENANT_ID,
  name: 'NexBill Demo Mart',
  legalName: 'NexBill Demo Retail Pvt Ltd',
  gstin: '29DEMONEX1234K1Z5',
  plan: 'MULTI_BRANCH_SAAS',
  city: 'Bengaluru',
  managerApprovalPin: hashSecret('1234'),
};

const DEMO_BRANCH: Branch = {
  id: DEMO_BRANCH_ID,
  tenantId: DEMO_TENANT_ID,
  code: 'DEM1',
  name: 'Main Counter',
  address: 'Indiranagar 100ft Rd, Bengaluru',
  gatewayHost: 'gw-dem1.local',
  activeCounters: 4,
};

const DEMO_EMPLOYEE: Employee = {
  id: DEMO_EMPLOYEE_ID,
  tenantId: DEMO_TENANT_ID,
  branchId: DEMO_BRANCH_ID,
  name: 'Demo Operator',
  email: DEMO_CREDENTIALS.email,
  password: hashSecret(DEMO_CREDENTIALS.password),
  shiftPin: hashSecret(DEMO_CREDENTIALS.shiftPin),
  role: 'OWNER',
  shiftCode: 'SHF-DEM1-01',
  maxDiscountPct: 35,
  offlinePinAuthorized: true,
  shiftOpenedAt: '2026-12-23T09:00:00.000Z',
  openingFloatPaise: 500000,
};

const DEMO_CASHIER: Employee = {
  id: DEMO_CASHIER_ID,
  tenantId: DEMO_TENANT_ID,
  branchId: DEMO_BRANCH_ID,
  name: 'Demo Cashier',
  email: DEMO_CREDENTIALS.cashierEmail,
  password: hashSecret(DEMO_CREDENTIALS.cashierPassword),
  shiftPin: hashSecret(DEMO_CREDENTIALS.cashierPin),
  role: 'CASHIER',
  shiftCode: 'SHF-DEM1-02',
  maxDiscountPct: 5,
  offlinePinAuthorized: true,
  shiftOpenedAt: '2026-12-23T09:00:00.000Z',
  openingFloatPaise: 300000,
};

const DEMO_SUPPLIER: Supplier = {
  id: DEMO_SUPPLIER_ID,
  tenantId: DEMO_TENANT_ID,
  name: 'Sahyadri Fresh & Pantry Distributors',
  gstin: '29SAHYA5678M1Z2',
  leadTimeDays: 2,
  contactPhone: '+91 80 4000 1200',
};

const DEMO_PRODUCTS: Product[] = [
  {
    id: 'prd_demo_milk',
    tenantId: DEMO_TENANT_ID,
    branchId: DEMO_BRANCH_ID,
    sku: 'DEM-MILK-1L',
    barcode: '8901001',
    name: 'Organic A2 Farm Milk 1L',
    category: 'Fresh & Dairy',
    unit: 'Carton',
    hsnCode: '0401',
    gstRatePct: 0,
    mrpPaise: 8500,
    sellingPricePaise: 7800,
    costPricePaise: 6500,
    priceVersion: 1,
    stockQty: 36,
    reorderLevel: 8,
    batchNo: 'D-201',
    expiryDate: '2027-03-15',
    supplierId: DEMO_SUPPLIER_ID,
  },
  {
    id: 'prd_demo_coffee',
    tenantId: DEMO_TENANT_ID,
    branchId: DEMO_BRANCH_ID,
    sku: 'DEM-COF-250',
    barcode: '8901002',
    name: 'Coorg Arabica Filter Roast 250g',
    category: 'Beverages',
    unit: 'Pack',
    hsnCode: '0901',
    gstRatePct: 5,
    mrpPaise: 28000,
    sellingPricePaise: 24500,
    costPricePaise: 18500,
    priceVersion: 1,
    stockQty: 22,
    reorderLevel: 5,
    batchNo: 'D-202',
    expiryDate: '2027-09-30',
    supplierId: DEMO_SUPPLIER_ID,
  },
  {
    id: 'prd_demo_oil',
    tenantId: DEMO_TENANT_ID,
    branchId: DEMO_BRANCH_ID,
    sku: 'DEM-OIL-1L',
    barcode: '8901003',
    name: 'Cold-Pressed Groundnut Oil 1L',
    category: 'Staples & Grains',
    unit: 'Bottle',
    hsnCode: '1508',
    gstRatePct: 5,
    mrpPaise: 34000,
    sellingPricePaise: 31000,
    costPricePaise: 26000,
    priceVersion: 1,
    stockQty: 18,
    reorderLevel: 4,
    batchNo: 'D-203',
    expiryDate: '2027-11-20',
    supplierId: DEMO_SUPPLIER_ID,
  },
  {
    id: 'prd_demo_bread',
    tenantId: DEMO_TENANT_ID,
    branchId: DEMO_BRANCH_ID,
    sku: 'DEM-BRD-400',
    barcode: '8901004',
    name: 'Artisan Multigrain Sourdough 400g',
    category: 'Snacks & Bakery',
    unit: 'Loaf',
    hsnCode: '1905',
    gstRatePct: 5,
    mrpPaise: 11000,
    sellingPricePaise: 9500,
    costPricePaise: 7000,
    priceVersion: 1,
    stockQty: 15,
    reorderLevel: 4,
    batchNo: 'D-204',
    expiryDate: '2027-01-10',
    supplierId: DEMO_SUPPLIER_ID,
  },
  {
    id: 'prd_demo_choc',
    tenantId: DEMO_TENANT_ID,
    branchId: DEMO_BRANCH_ID,
    sku: 'DEM-CHC-100',
    barcode: '8901005',
    name: '70% Sea Salt Dark Chocolate 100g',
    category: 'Snacks & Bakery',
    unit: 'Bar',
    hsnCode: '1806',
    gstRatePct: 18,
    mrpPaise: 18000,
    sellingPricePaise: 16000,
    costPricePaise: 11500,
    priceVersion: 1,
    stockQty: 28,
    reorderLevel: 6,
    batchNo: 'D-205',
    expiryDate: '2027-08-18',
    supplierId: DEMO_SUPPLIER_ID,
  },
  {
    id: 'prd_demo_wash',
    tenantId: DEMO_TENANT_ID,
    branchId: DEMO_BRANCH_ID,
    sku: 'DEM-WSH-300',
    barcode: '8901006',
    name: 'Vetiver & Cedar Hand Wash 300ml',
    category: 'Personal Care',
    unit: 'Bottle',
    hsnCode: '3401',
    gstRatePct: 18,
    mrpPaise: 21000,
    sellingPricePaise: 18500,
    costPricePaise: 13200,
    priceVersion: 1,
    stockQty: 20,
    reorderLevel: 5,
    batchNo: 'D-206',
    expiryDate: '2028-02-01',
    supplierId: DEMO_SUPPLIER_ID,
  },
];

const DEMO_LEDGER: StockLedgerEntry[] = DEMO_PRODUCTS.map((p) => ({
  id: `led_demo_${p.id}`,
  tenantId: DEMO_TENANT_ID,
  branchId: DEMO_BRANCH_ID,
  productId: p.id,
  productName: p.name,
  sku: p.sku,
  deltaQty: p.stockQty,
  balanceAfter: p.stockQty,
  reason: 'GOODS_RECEIPT',
  referenceId: 'DEMO-INIT',
  actorName: DEMO_EMPLOYEE.name,
  createdAt: '2026-12-23T09:00:00.000Z',
}));

/**
 * Ensures the ready-to-test Demo Store (username: demo, password: demo123) and starter
 * scannable items exist without overwriting any stores provisioned via the Admin Portal.
 */
export function ensureDemoAccessSeeded(state: NexBillState): NexBillState {
  const hasDemoTenant = state.tenants.some((t) => t.id === DEMO_TENANT_ID);
  const hasDemoBranch = state.branches.some((b) => b.id === DEMO_BRANCH_ID);
  const hasDemoEmployee = state.employees.some(
    (e) => e.id === DEMO_EMPLOYEE_ID || e.email?.toLowerCase() === DEMO_CREDENTIALS.email,
  );
  const hasDemoCashier = state.employees.some(
    (e) => e.id === DEMO_CASHIER_ID || e.email?.toLowerCase() === DEMO_CREDENTIALS.cashierEmail,
  );
  const hasDemoSupplier = state.suppliers.some((s) => s.id === DEMO_SUPPLIER_ID);
  const hasDemoProducts = state.products.some((p) => p.tenantId === DEMO_TENANT_ID);

  if (
    hasDemoTenant &&
    hasDemoBranch &&
    hasDemoEmployee &&
    hasDemoCashier &&
    hasDemoSupplier &&
    hasDemoProducts
  ) {
    return state;
  }

  let nextEmployees = state.employees;
  if (!hasDemoEmployee) nextEmployees = [...nextEmployees, DEMO_EMPLOYEE];
  if (!hasDemoCashier) nextEmployees = [...nextEmployees, DEMO_CASHIER];

  return {
    ...state,
    tenants: hasDemoTenant ? state.tenants : [...state.tenants, DEMO_TENANT],
    branches: hasDemoBranch ? state.branches : [...state.branches, DEMO_BRANCH],
    employees: nextEmployees,
    suppliers: hasDemoSupplier ? state.suppliers : [...state.suppliers, DEMO_SUPPLIER],
    products: hasDemoProducts ? state.products : [...state.products, ...DEMO_PRODUCTS],
    stockLedger: hasDemoProducts ? state.stockLedger : [...state.stockLedger, ...DEMO_LEDGER],
    sequenceCounters:
      typeof state.sequenceCounters[DEMO_BRANCH_ID] === 'number'
        ? state.sequenceCounters
        : { ...state.sequenceCounters, [DEMO_BRANCH_ID]: 0 },
  };
}

/**
 * Clean empty initial state for NexBill Retail OS unit tests and fresh admin provisioning.
 */
export function createEmptyNexBillState(): NexBillState {
  return {
    platformAdmin: {
      name: 'Platform Super Admin',
      email: 'superadmin@nexbill.app',
      password: hashSecret('NexAdmin@2026'),
      createdAt: '2026-12-23T00:00:00.000Z',
    },
    activeTenantId: '',
    activeBranchId: '',
    activeCounterId: 'CTR-01',
    activeEmployeeId: '',
    activeRole: 'OWNER',
    networkMode: 'ONLINE',
    tenants: [],
    branches: [],
    employees: [],
    products: [],
    suppliers: [],
    purchaseOrders: [],
    invoices: [],
    stockLedger: [],
    returns: [],
    refundApplications: [],
    approvals: [],
    riskAlerts: [],
    syncOutbox: [],
    syncInboxProcessedIds: [],
    auditEvents: [],
    damagedReports: [],
    darkStoreChannels: [],
    darkStoreOrders: [],
    sequenceCounters: {},
    processedIdempotencyKeys: {},
  };
}
