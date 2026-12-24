import { describe, expect, it } from 'vitest';
import { computeAuthoritativeCartTotals, formatINR } from './money';
import {
  addProduct,
  adjustProductStockAndPrice,
  adminIssueCredentials,
  adminProvisionBranch,
  adminProvisionStore,
  adminResetEmployeeCredentials,
  adminRevokeEmployee,
  authenticatePlatformAdmin,
  authenticatePortalLogin,
  commitCheckout,
  processReturnReversal,
  reconcilePendingPayment,
  resolveProductByScan,
  switchTenant,
  syncOutboxToCloud,
  toggleNetworkMode,
  updatePlatformAdminPassword,
  verifyTenantManagerPin,
} from './retailStore';
import { createEmptyNexBillState, DEMO_CREDENTIALS, ensureDemoAccessSeeded } from './seedData';

function createAdminProvisionedWorkspace() {
  let state = createEmptyNexBillState();
  expect(
    authenticatePlatformAdmin(state, {
      email: 'superadmin@nexbill.app',
      password: 'NexAdmin@2026',
    }).ok,
  ).toBe(true);

  const provStore = adminProvisionStore(state, {
    businessName: 'Org Alpha',
    legalName: 'Org Alpha Retail Pvt Ltd',
    gstin: '29ALPHA1234K1Z5',
    city: 'Bengaluru',
    plan: 'MULTI_BRANCH_SAAS',
    managerApprovalPin: '9876',
    branchName: 'Main Branch',
    branchCode: 'ALP1',
    branchAddress: 'MG Road, Bengaluru',
    activeCounters: 3,
  });
  expect(provStore.ok).toBe(true);
  state = provStore.state;

  const cred = adminIssueCredentials(state, {
    tenantId: provStore.tenant!.id,
    branchId: provStore.branch!.id,
    name: 'Alpha Owner',
    role: 'OWNER',
    email: 'owner@alpha.test',
    password: 'Password123',
    shiftPin: '4321',
    maxDiscountPct: 35,
    openingFloatPaise: 500000,
  });
  expect(cred.ok).toBe(true);
  state = cred.state;

  const login = authenticatePortalLogin(state, {
    mode: 'PORTAL',
    email: 'owner@alpha.test',
    password: 'Password123',
  });
  expect(login.ok).toBe(true);
  state = login.state;

  const p1 = addProduct(state, {
    name: 'Test Milk 1L',
    sku: 'SKU-MILK',
    barcode: '890000000001',
    category: 'Fresh & Dairy',
    unit: 'Pack',
    hsnCode: '0401',
    gstRatePct: 0,
    mrpPaise: 7400,
    sellingPricePaise: 7200,
    costPricePaise: 6200,
    stockQty: 20,
    reorderLevel: 5,
    batchNo: 'B1',
    expiryDate: '2027-06-01',
  });
  state = p1.state;

  const p2 = addProduct(state, {
    name: 'Test Rice 5kg',
    sku: 'SKU-RICE',
    barcode: '890000000002',
    category: 'Staples & Grains',
    unit: 'Bag',
    hsnCode: '1006',
    gstRatePct: 5,
    mrpPaise: 54000,
    sellingPricePaise: 49500,
    costPricePaise: 42000,
    stockQty: 1,
    reorderLevel: 4,
    batchNo: 'B2',
    expiryDate: '2027-10-01',
  });
  return p2.state;
}

describe('NexBill Retail OS Core Engine (Super Admin Provisioning)', () => {
  it('starts empty with zero stores or staff, and validates built-in Super Admin credentials', () => {
    const empty = createEmptyNexBillState();
    expect(empty.platformAdmin?.email).toBe('superadmin@nexbill.app');
    expect(empty.tenants).toHaveLength(0);
    expect(empty.employees).toHaveLength(0);
    expect(empty.products).toHaveLength(0);
  });

  it('requires Super Admin authentication to provision stores and issue valid sign-in credentials', () => {
    const state = createAdminProvisionedWorkspace();
    expect(authenticatePlatformAdmin(state, { email: 'superadmin@nexbill.app', password: 'NexAdmin@2026' }).ok).toBe(true);
    expect(authenticatePlatformAdmin(state, { email: 'superadmin@nexbill.app', password: 'wrong' }).ok).toBe(false);
    const passUpd = updatePlatformAdminPassword(state, 'NewStrongAdmin@2026');
    expect(passUpd.ok).toBe(true);
    expect(authenticatePlatformAdmin(passUpd.state, { email: 'superadmin@nexbill.app', password: 'NewStrongAdmin@2026' }).ok).toBe(true);
    expect(verifyTenantManagerPin(state, '9876')).toBe(true);
    expect(verifyTenantManagerPin(state, '0000')).toBe(false);

    const badLogin = authenticatePortalLogin(state, {
      mode: 'PORTAL',
      email: 'unknown@alpha.test',
      password: 'Password123',
    });
    expect(badLogin.ok).toBe(false);
  });

  it('computes GST and discounts in integer paise without floating-point drift', () => {
    const totals = computeAuthoritativeCartTotals([
      {
        productId: 'prd_1',
        sku: 'SKU-RICE',
        barcode: '890000000002',
        name: 'Test Rice 5kg',
        gstRatePct: 5,
        unitPricePaise: 49500,
        qty: 2,
        discountPct: 10,
        priceVersion: 1,
      },
    ]);

    expect(totals.grossSubtotalPaise).toBe(99000);
    expect(totals.totalDiscountPaise).toBe(9900);
    expect(totals.grandTotalPaise).toBe(89100);
    expect(totals.cgstTotalPaise + totals.sgstTotalPaise).toBe(totals.totalTaxPaise);
    expect(totals.taxableTotalPaise + totals.totalTaxPaise).toBe(totals.grandTotalPaise);
    expect(formatINR(totals.grandTotalPaise)).toBe('₹891.00');
  });

  it('prevents duplicate checkout and double stock deduction via idempotency keys', () => {
    const state = createAdminProvisionedWorkspace();
    const milk = resolveProductByScan(state, '890000000001')!;

    const payload = {
      idempotencyKey: 'idem_test_unique_001',
      items: [
        {
          productId: milk.id,
          sku: milk.sku,
          barcode: milk.barcode,
          name: milk.name,
          gstRatePct: milk.gstRatePct,
          unitPricePaise: milk.sellingPricePaise,
          qty: 2,
          discountPct: 0,
          priceVersion: milk.priceVersion,
        },
      ],
      paymentMethod: 'CASH' as const,
      cashTenderedPaise: 20000,
    };

    const first = commitCheckout(state, payload);
    expect(first.ok).toBe(true);
    expect(first.state.products.find((p) => p.id === milk.id)!.stockQty).toBe(18);

    const replay = commitCheckout(first.state, payload);
    expect(replay.ok).toBe(true);
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.state.products.find((p) => p.id === milk.id)!.stockQty).toBe(18);
  });

  it('rejects concurrent overselling and logs audit event', () => {
    const state = createAdminProvisionedWorkspace();
    const rice = resolveProductByScan(state, '890000000002')!;

    const res = commitCheckout(state, {
      idempotencyKey: 'idem_oversell_test',
      counterId: 'CTR-02',
      items: [
        {
          productId: rice.id,
          sku: rice.sku,
          barcode: rice.barcode,
          name: rice.name,
          gstRatePct: rice.gstRatePct,
          unitPricePaise: rice.sellingPricePaise,
          qty: 2,
          discountPct: 0,
          priceVersion: rice.priceVersion,
        },
      ],
      paymentMethod: 'CASH',
      cashTenderedPaise: 100000,
    });

    expect(res.ok).toBe(false);
    expect(res.error).toContain('Insufficient stock');
    expect(res.state.auditEvents[0]?.action).toBe('CONCURRENT_STOCK_REJECTED');
  });

  it('keeps offline UPI payments pending until online verification and handles non-destructive returns', () => {
    let state = toggleNetworkMode(createAdminProvisionedWorkspace());
    const milk = resolveProductByScan(state, '890000000001')!;

    const checkout = commitCheckout(state, {
      idempotencyKey: 'idem_offline_upi',
      items: [
        {
          productId: milk.id,
          sku: milk.sku,
          barcode: milk.barcode,
          name: milk.name,
          gstRatePct: milk.gstRatePct,
          unitPricePaise: milk.sellingPricePaise,
          qty: 2,
          discountPct: 0,
          priceVersion: milk.priceVersion,
        },
      ],
      paymentMethod: 'UPI_RAZORPAY',
    });

    expect(checkout.ok).toBe(true);
    expect(checkout.invoice?.payment.status).toBe('PENDING_RECONCILIATION');

    state = toggleNetworkMode(checkout.state);
    const verified = reconcilePendingPayment(state, checkout.invoice!.id, 'VERIFY_SIGNATURE');
    expect(verified.ok).toBe(true);

    const synced = syncOutboxToCloud(verified.state);
    expect(synced.ok).toBe(true);
    expect(synced.syncedCount).toBeGreaterThan(0);

    const ret = processReturnReversal(synced.state, {
      saleId: checkout.invoice!.id,
      itemsToReturn: [{ productId: milk.id, qty: 1 }],
      reason: 'Wrong pack',
    });
    expect(ret.ok).toBe(true);
    expect(ret.state.invoices).toHaveLength(1);
    expect(ret.state.invoices[0].status).toBe('PARTIALLY_RETURNED');
  });

  it('isolates products cleanly across admin-provisioned stores and branches', () => {
    let state = createAdminProvisionedWorkspace();
    const second = adminProvisionStore(state, {
      businessName: 'Org Beta',
      legalName: 'Org Beta LLP',
      gstin: '27BETA1234K1Z8',
      city: 'Mumbai',
      plan: 'ENTERPRISE_PRO',
      managerApprovalPin: '5555',
      branchName: 'Bandra',
      branchCode: 'BET1',
      branchAddress: 'Bandra West',
      activeCounters: 2,
    });
    expect(second.ok).toBe(true);

    const addSecondBranch = adminProvisionBranch(second.state, {
      tenantId: second.tenant!.id,
      name: 'Juhu',
      code: 'BET2',
      address: 'Juhu Tara Rd',
      activeCounters: 2,
    });
    expect(addSecondBranch.ok).toBe(true);

    state = switchTenant(addSecondBranch.state, second.tenant!.id);
    expect(resolveProductByScan(state, '890000000001')).toBeUndefined();
  });

  it('adjusts product stock and increments priceVersion atomically with ledger trail', () => {
    const state = createAdminProvisionedWorkspace();
    const milk = resolveProductByScan(state, '890000000001')!;
    const adj = adjustProductStockAndPrice(state, {
      productId: milk.id,
      stockDelta: 5,
      newSellingPricePaise: 7500,
      reason: 'SHELF-RESTOCK',
    });
    expect(adj.ok).toBe(true);
    const updated = resolveProductByScan(adj.state, '890000000001')!;
    expect(updated.stockQty).toBe(25);
    expect(updated.sellingPricePaise).toBe(7500);
    expect(updated.priceVersion).toBe(2);
    expect(adj.state.stockLedger[0]?.deltaQty).toBe(5);
  });

  it('allows platform admin to reset credentials and revoke access cleanly', () => {
    const state = createAdminProvisionedWorkspace();
    const emp = state.employees[0]!;
    const resetRes = adminResetEmployeeCredentials(state, {
      employeeId: emp.id,
      password: 'NewPass@999',
      shiftPin: '8888',
      role: 'MANAGER',
    });
    expect(resetRes.ok).toBe(true);
    expect(resetRes.employee?.role).toBe('MANAGER');

    const newLogin = authenticatePortalLogin(resetRes.state, {
      mode: 'PORTAL',
      email: emp.email!,
      password: 'NewPass@999',
    });
    expect(newLogin.ok).toBe(true);

    const revokeRes = adminRevokeEmployee(resetRes.state, emp.id);
    expect(revokeRes.ok).toBe(true);
    expect(revokeRes.state.employees).toHaveLength(0);
  });

  it('hydrates admin-issued store and employee credentials into empty main portal for portal and counter sign-in', () => {
    const emptyPortalState = createEmptyNexBillState();
    const blocked = authenticatePortalLogin(emptyPortalState, {
      mode: 'PORTAL',
      email: 'manager@nexbill.app',
      password: 'NexAdmin@2026',
    });
    expect(blocked.ok).toBe(false);

    // Separate Admin Portal provisions store, branch, owner and manager/cashier credentials
    const storeRes = adminProvisionStore(emptyPortalState, {
      businessName: 'Sunrise Mart',
      legalName: 'Sunrise Retail Pvt Ltd',
      gstin: '36SUNRI1234K1Z2',
      city: 'Hyderabad',
      plan: 'MULTI_BRANCH_SAAS',
      managerApprovalPin: '4321',
      branchName: 'Chandanagar',
      branchCode: 'SRF43',
      branchAddress: 'Hyderabad',
      activeCounters: 2,
    });
    expect(storeRes.ok).toBe(true);

    const credRes = adminIssueCredentials(storeRes.state, {
      tenantId: storeRes.tenant!.id,
      branchId: storeRes.branch!.id,
      name: 'Branch Manager',
      role: 'MANAGER',
      email: 'manager@sunrisemart.in',
      password: 'Pass@2026',
      shiftPin: '1111',
      maxDiscountPct: 20,
      openingFloatPaise: 300000,
    });
    expect(credRes.ok).toBe(true);

    // Simulate JSON payload fetched over GET /api/state into main Retail OS portal
    const syncedState = JSON.parse(JSON.stringify(credRes.state));

    const portalLogin = authenticatePortalLogin(syncedState, {
      mode: 'PORTAL',
      email: '  MANAGER@SUNRISEMART.IN ',
      password: 'Pass@2026',
    });
    expect(portalLogin.ok).toBe(true);
    expect(portalLogin.employee?.name).toBe('Branch Manager');

    const counterLogin = authenticatePortalLogin(syncedState, {
      mode: 'POS',
      branchId: storeRes.branch!.id,
      counterId: 'CTR-01',
      shiftPin: '1111',
    });
    expect(counterLogin.ok).toBe(true);
    expect(counterLogin.state.activeCounterId).toBe('CTR-01');
  });

  it('seeds ready-to-use demo credentials with scannable items and supports adding new barcodes', () => {
    const seeded = ensureDemoAccessSeeded(createEmptyNexBillState());
    const login = authenticatePortalLogin(seeded, {
      mode: 'PORTAL',
      email: DEMO_CREDENTIALS.username,
      password: DEMO_CREDENTIALS.password,
    });
    expect(login.ok).toBe(true);
    expect(login.employee?.name).toBe('Demo Operator');

    const cashierLogin = authenticatePortalLogin(seeded, {
      mode: 'PORTAL',
      email: DEMO_CREDENTIALS.cashierUsername,
      password: DEMO_CREDENTIALS.cashierPassword,
    });
    expect(cashierLogin.ok).toBe(true);
    expect(cashierLogin.employee?.role).toBe('CASHIER');

    const demoItem = resolveProductByScan(login.state, '8901001');
    expect(demoItem?.name).toBe('Organic A2 Farm Milk 1L');

    const added = addProduct(login.state, {
      name: 'Demo Trail Mix 200g',
      sku: 'DEM-MIX-200',
      barcode: '89099999',
      category: 'Snacks & Bakery',
      unit: 'Pack',
      hsnCode: '2106',
      gstRatePct: 12,
      mrpPaise: 15000,
      sellingPricePaise: 13500,
      costPricePaise: 9500,
      stockQty: 12,
      reorderLevel: 3,
      batchNo: 'B-DEMO',
      expiryDate: '2027-12-31',
    });
    expect(added.ok).toBe(true);

    const resolvedNew = resolveProductByScan(added.state, '89099999');
    expect(resolvedNew?.id).toBe(added.product?.id);

    const sale = commitCheckout(added.state, {
      idempotencyKey: 'demo_scan_checkout_1',
      counterId: 'CTR-01',
      items: [
        {
          productId: resolvedNew!.id,
          sku: resolvedNew!.sku,
          barcode: resolvedNew!.barcode,
          name: resolvedNew!.name,
          gstRatePct: resolvedNew!.gstRatePct,
          unitPricePaise: resolvedNew!.sellingPricePaise,
          qty: 2,
          discountPct: 0,
          priceVersion: resolvedNew!.priceVersion,
        },
      ],
      paymentMethod: 'CASH',
      cashTenderedPaise: 30000,
    });
    expect(sale.ok).toBe(true);
    expect(resolveProductByScan(sale.state, '89099999')?.stockQty).toBe(10);
  });
});
