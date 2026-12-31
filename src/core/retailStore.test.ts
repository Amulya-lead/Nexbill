import { describe, expect, it } from 'vitest';
import { computeAuthoritativeCartTotals, formatINR } from './money';
import { hashSecret, isHashedSecret, verifySecret } from './crypto';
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
  computePlatformRevenueAnalytics,
  computeStoreCollectionsAnalytics,
  connectDarkStoreChannel,
  decideRefundApplication,
  deleteProduct,
  ingestDarkStoreAppOrder,
  linkDarkStoreOrderItemToProduct,
  migrateStateSecrets,
  processReturnReversal,
  reconcilePendingPayment,
  recordBillingMalpracticeOrCancellation,
  reportDamagedStock,
  resolveProductByScan,
  submitRefundApplication,
  toLocalDateKey,
  switchTenant,
  syncOutboxToCloud,
  toggleNetworkMode,
  updateDarkStoreChannelEndpoints,
  updatePlatformAdminPassword,
  verifyTenantManagerPin,
} from './retailStore';
import { generateProductImage } from './productArt';
import { buildSaleReceiptHtml } from './receiptPrinter';
import { createEmptyNexBillState } from './seedData';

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

  it('authenticates real admin-created staff by work email, staff username, or counter PIN and supports barcode checkout', () => {
    const empty = createEmptyNexBillState();
    const prov = adminProvisionStore(empty, {
      businessName: 'trug',
      legalName: 'food',
      gstin: '36TRUG1234K1Z5',
      city: 'Hyd',
      plan: 'MULTI_BRANCH_SAAS',
      managerApprovalPin: '9876',
      branchName: 'chnadanagr',
      branchCode: 'SRF43',
      branchAddress: 'chandanagar',
      activeCounters: 4,
    });
    expect(prov.ok).toBe(true);

    const cred = adminIssueCredentials(prov.state, {
      tenantId: prov.tenant!.id,
      branchId: prov.branch!.id,
      name: 'amulya',
      role: 'MANAGER',
      email: 'manager@nexbill.app',
      password: 'NexAdmin@2026',
      shiftPin: '1111',
      maxDiscountPct: 25,
      openingFloatPaise: 0,
    });
    expect(cred.ok).toBe(true);

    const byEmail = authenticatePortalLogin(cred.state, {
      mode: 'PORTAL',
      email: 'manager@nexbill.app',
      password: 'NexAdmin@2026',
    });
    expect(byEmail.ok).toBe(true);
    expect(byEmail.employee?.name).toBe('amulya');

    const byUsername = authenticatePortalLogin(cred.state, {
      mode: 'PORTAL',
      email: 'amulya',
      password: 'NexAdmin@2026',
    });
    expect(byUsername.ok).toBe(true);
    expect(byUsername.employee?.email).toBe('manager@nexbill.app');

    const byCounterPin = authenticatePortalLogin(cred.state, {
      mode: 'POS',
      branchId: prov.branch!.id,
      counterId: 'CTR-01',
      shiftPin: '1111',
    });
    expect(byCounterPin.ok).toBe(true);

    const added = addProduct(byUsername.state, {
      name: 'Filter Kaapi 200g',
      sku: 'SKU-KAAPI',
      barcode: '89099999',
      category: 'Beverages',
      unit: 'Pack',
      hsnCode: '0901',
      gstRatePct: 5,
      mrpPaise: 15000,
      sellingPricePaise: 13500,
      costPricePaise: 9500,
      stockQty: 12,
      reorderLevel: 3,
      batchNo: 'B-01',
      expiryDate: '2027-12-31',
    });
    expect(added.ok).toBe(true);

    const resolvedNew = resolveProductByScan(added.state, '89099999');
    expect(resolvedNew?.id).toBe(added.product?.id);

    const sale = commitCheckout(added.state, {
      idempotencyKey: 'real_scan_checkout_1',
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

  it('auto-generates tailored product artwork without requiring manual codes and updates totals with quantity', () => {
    const state = createAdminProvisionedWorkspace();
    const mango = addProduct(state, {
      name: 'Fresh Alphonso Mango',
      barcode: '89077112',
      category: 'Fresh & Dairy',
      sellingPricePaise: 12000,
      stockQty: 15,
    });
    expect(mango.ok).toBe(true);
    expect(mango.product?.imageUrl).toContain('data:image/svg+xml');
    expect(mango.product?.imageUrl).not.toBe(
      generateProductImage('Ceramic Coffee Cup', 'Home Essentials'),
    );

    const qtyOne = computeAuthoritativeCartTotals([
      {
        productId: mango.product!.id,
        sku: mango.product!.sku,
        barcode: mango.product!.barcode,
        name: mango.product!.name,
        gstRatePct: mango.product!.gstRatePct,
        unitPricePaise: mango.product!.sellingPricePaise,
        qty: 1,
        discountPct: 0,
        priceVersion: mango.product!.priceVersion,
      },
    ]);
    const qtyThree = computeAuthoritativeCartTotals([
      {
        productId: mango.product!.id,
        sku: mango.product!.sku,
        barcode: mango.product!.barcode,
        name: mango.product!.name,
        gstRatePct: mango.product!.gstRatePct,
        unitPricePaise: mango.product!.sellingPricePaise,
        qty: 3,
        discountPct: 0,
        priceVersion: mango.product!.priceVersion,
      },
    ]);
    expect(qtyThree.grandTotalPaise).toBe(qtyOne.grandTotalPaise * 3);
  });

  it('records all deletions, billing malpractices, and calculates platform revenue analytics', () => {
    let state = createAdminProvisionedWorkspace();
    const milk = resolveProductByScan(state, '890000000001')!;

    // Complete a bill so revenue & stored bill metrics populate
    const sale = commitCheckout(state, {
      idempotencyKey: 'idem_rev_audit_1',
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
      paymentMethod: 'CASH',
      cashTenderedPaise: 20000,
    });
    expect(sale.ok).toBe(true);
    state = sale.state;

    const rev = computePlatformRevenueAnalytics(state);
    expect(rev.totalBillsCount).toBe(1);
    expect(rev.totalRevenuePaise).toBe(sale.invoice!.grandTotalPaise);
    expect(rev.byStore[0]?.billsCount).toBe(1);

    // Record order cancellation/deletion and failed PIN malpractice
    state = recordBillingMalpracticeOrCancellation(state, {
      kind: 'ORDER_CLEARED',
      summary: 'Active Order Deleted',
      detail: 'Cleared ₹140.00 unbilled order',
      valuePaise: 14000,
    });
    state = recordBillingMalpracticeOrCancellation(state, {
      kind: 'FAILED_PIN',
      summary: 'Wrong PIN Entered',
      detail: 'Bad manager PIN attempt',
    });

    // Delete a product permanently -> reported clearly in riskAlerts & auditEvents
    const delProd = deleteProduct(state, milk.id, 'Removed discontinued pack');
    expect(delProd.ok).toBe(true);
    expect(resolveProductByScan(delProd.state, '890000000001')).toBeUndefined();
    expect(delProd.state.auditEvents[0]?.action).toBe('PRODUCT_DELETED');
    expect(delProd.state.riskAlerts[0]?.category).toBe('DELETION_REPORTED');

    // Revoke staff -> also logs STAFF_ACCOUNT_DELETED & DELETION_REPORTED
    const empId = delProd.state.employees[0]!.id;
    const revEmp = adminRevokeEmployee(delProd.state, empId);
    expect(revEmp.ok).toBe(true);
    expect(revEmp.state.auditEvents[0]?.action).toBe('STAFF_ACCOUNT_DELETED');
    expect(revEmp.state.riskAlerts[0]?.category).toBe('DELETION_REPORTED');
  });

  it('tracks damaged things, triggers instant out-of-stock at 0, and separates Cash/UPI/Card collections & products bought', () => {
    let state = createAdminProvisionedWorkspace();
    const milk = resolveProductByScan(state, '890000000001')!;
    // milk starts with 20 units
    const overOrder = commitCheckout(state, {
      idempotencyKey: 'idem_over_stock',
      items: [
        {
          productId: milk.id,
          sku: milk.sku,
          barcode: milk.barcode,
          name: milk.name,
          gstRatePct: milk.gstRatePct,
          unitPricePaise: milk.sellingPricePaise,
          qty: 25,
          discountPct: 0,
          priceVersion: milk.priceVersion,
        },
      ],
      paymentMethod: 'CASH',
      cashTenderedPaise: 500000,
    });
    expect(overOrder.ok).toBe(false);
    expect(overOrder.error).toContain('Insufficient stock');

    // Cash purchase of 5 units
    const cashSale = commitCheckout(state, {
      idempotencyKey: 'idem_col_cash',
      items: [
        {
          productId: milk.id,
          sku: milk.sku,
          barcode: milk.barcode,
          name: milk.name,
          gstRatePct: milk.gstRatePct,
          unitPricePaise: milk.sellingPricePaise,
          qty: 5,
          discountPct: 0,
          priceVersion: milk.priceVersion,
        },
      ],
      paymentMethod: 'CASH',
      cashTenderedPaise: 50000,
    });
    expect(cashSale.ok).toBe(true);
    state = cashSale.state;

    // UPI purchase of 5 units
    const upiSale = commitCheckout(state, {
      idempotencyKey: 'idem_col_upi',
      items: [
        {
          productId: milk.id,
          sku: milk.sku,
          barcode: milk.barcode,
          name: milk.name,
          gstRatePct: milk.gstRatePct,
          unitPricePaise: milk.sellingPricePaise,
          qty: 5,
          discountPct: 0,
          priceVersion: milk.priceVersion,
        },
      ],
      paymentMethod: 'UPI_RAZORPAY',
    });
    expect(upiSale.ok).toBe(true);
    state = upiSale.state;

    // Damage remaining 10 units -> drops stockQty immediately to 0 (Out of Stock)
    const dmgRes = reportDamagedStock(state, {
      productId: milk.id,
      qtyDamaged: 10,
      reason: 'Damaged crate in storage',
    });
    expect(dmgRes.ok).toBe(true);
    state = dmgRes.state;
    expect(resolveProductByScan(state, '890000000001')?.stockQty).toBe(0);
    expect(state.damagedReports).toHaveLength(1);
    expect(state.auditEvents[0]?.action).toBe('DAMAGED_STOCK_REPORTED');

    const todayKey = toLocalDateKey(new Date());
    const colToday = computeStoreCollectionsAnalytics(state, {
      mode: 'SINGLE_DATE',
      singleDate: todayKey,
      fromDate: todayKey,
      toDate: todayKey,
    });
    expect(colToday.billsCount).toBe(2);
    expect(colToday.cashCount).toBe(1);
    expect(colToday.upiCount).toBe(1);
    expect(colToday.cardCount).toBe(0);
    expect(colToday.cashPaise).toBe(cashSale.invoice!.grandTotalPaise);
    expect(colToday.upiPaise).toBe(upiSale.invoice!.grandTotalPaise);
    expect(colToday.productsBought[0]?.qtyBought).toBe(10);

    const colTenYears = computeStoreCollectionsAnalytics(state, {
      mode: 'TEN_YEARS',
      singleDate: todayKey,
      fromDate: todayKey,
      toDate: todayKey,
    });
    expect(colTenYears.billsCount).toBe(2);
    expect(colTenYears.yearlyBreakdown).toHaveLength(10);
  });

  it('supports price/offer overrides cleanly and enforces refund application photo & legitimacy checks', () => {
    let state = createAdminProvisionedWorkspace();
    const milk = resolveProductByScan(state, '890000000001')!;

    // Increase unit price (e.g. ₹72 -> ₹90) and change GST slab cleanly (e.g. 5%) with 10% offer during billing
    const sale = commitCheckout(state, {
      idempotencyKey: 'idem_offer_override',
      items: [
        {
          productId: milk.id,
          sku: milk.sku,
          barcode: milk.barcode,
          name: milk.name,
          gstRatePct: 5,
          gstEdited: true,
          unitPricePaise: 9000,
          priceEdited: true,
          offerLabel: 'Combo Offer',
          qty: 2,
          discountPct: 10,
          priceVersion: milk.priceVersion,
        },
      ],
      paymentMethod: 'CASH',
      cashTenderedPaise: 20000,
    });
    expect(sale.ok).toBe(true);
    expect(sale.invoice!.grandTotalPaise).toBe(16200);
    expect(sale.invoice!.lines[0].gstRatePct).toBe(5);
    expect(sale.invoice!.cgstTotalPaise + sale.invoice!.sgstTotalPaise).toBeGreaterThan(0);
    state = sale.state;

    // Submit refund application with photo proof
    const app1 = submitRefundApplication(state, {
      saleId: sale.invoice!.id,
      itemsToReturn: [{ productId: milk.id, qty: 1 }],
      reason: 'Damaged seal',
      proofImageUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });
    expect(app1.ok).toBe(true);
    state = app1.state;
    expect(state.refundApplications).toHaveLength(1);
    expect(state.refundApplications![0].status).toBe('PENDING_REVIEW');

    // Accept after legitimacy check -> restocks 1 unit cleanly
    const acc = decideRefundApplication(state, {
      applicationId: app1.application!.id,
      decision: 'ACCEPTED',
      legitimacyCheckNote: 'Verified broken seal photo',
    });
    expect(acc.ok).toBe(true);
    state = acc.state;
    expect(resolveProductByScan(state, '890000000001')?.stockQty).toBe(19);
    expect(state.refundApplications![0].status).toBe('ACCEPTED');
    expect(state.returns).toHaveLength(1);

    // Second claim rejected as illegitimate -> zero stock or refund changes
    const app2 = submitRefundApplication(state, {
      saleId: sale.invoice!.id,
      itemsToReturn: [{ productId: milk.id, qty: 1 }],
      reason: 'Claim without proof',
    });
    expect(app2.ok).toBe(true);
    const rej = decideRefundApplication(app2.state, {
      applicationId: app2.application!.id,
      decision: 'REJECTED',
      legitimacyCheckNote: 'No proof & used item',
    });
    expect(rej.ok).toBe(true);
    expect(resolveProductByScan(rej.state, '890000000001')?.stockQty).toBe(19);
    expect(rej.state.refundApplications![0].status).toBe('REJECTED');
  });

  it('supports custom restock quantities with inline MRP/GST/price edits and generates Vijetha/Ratnadeep style tax invoice HTML', () => {
    let state = createAdminProvisionedWorkspace();
    const milk = resolveProductByScan(state, '890000000001')!;

    const adj = adjustProductStockAndPrice(state, {
      productId: milk.id,
      stockDelta: 35,
      newSellingPricePaise: 8500,
      newMrpPaise: 9500,
      newGstRatePct: 12,
      reason: 'RESTOCK_AND_PRICE_EDIT',
    });
    expect(adj.ok).toBe(true);
    state = adj.state;

    const updatedMilk = resolveProductByScan(state, '890000000001')!;
    expect(updatedMilk.stockQty).toBe(55);
    expect(updatedMilk.sellingPricePaise).toBe(8500);
    expect(updatedMilk.mrpPaise).toBe(9500);
    expect(updatedMilk.gstRatePct).toBe(12);

    const sale = commitCheckout(state, {
      idempotencyKey: 'idem_fancy_bill',
      items: [
        {
          productId: updatedMilk.id,
          sku: updatedMilk.sku,
          barcode: updatedMilk.barcode,
          name: updatedMilk.name,
          gstRatePct: updatedMilk.gstRatePct,
          unitPricePaise: updatedMilk.sellingPricePaise,
          qty: 3,
          discountPct: 10,
          offerLabel: 'Store Offer',
          priceVersion: updatedMilk.priceVersion,
        },
      ],
      paymentMethod: 'CASH',
      cashTenderedPaise: 30000,
    });
    expect(sale.ok).toBe(true);

    const html = buildSaleReceiptHtml(sale.invoice!, {
      storeName: 'Org Alpha',
      legalName: 'Org Alpha Retail Pvt Ltd',
      gstin: '29ALPHA1234K1Z5',
      branchName: 'Main Branch',
      branchAddress: 'MG Road',
      city: 'Bengaluru',
    });
    expect(html).toContain('Tax Invoice');
    expect(html).toContain('29ALPHA1234K1Z5');
    expect(html).toContain('GST Tax Breakup');
    expect(html).toContain('CGST');
    expect(html).toContain('SGST');
    expect(html).toContain('You Saved');
    expect(html).toContain('HSN');
    expect(html).not.toContain('Alpha Owner');
  });

  it('encrypts all passwords and PINs with salted PBKDF2-SHA256, prevents plaintext leakage, and migrates legacy records', () => {
    const h1 = hashSecret('SecretPass@99');
    const h2 = hashSecret('SecretPass@99');
    expect(isHashedSecret(h1)).toBe(true);
    expect(h1).not.toBe('SecretPass@99');
    expect(h1).not.toBe(h2); // Unique 16-byte random salt per hash
    expect(verifySecret('SecretPass@99', h1)).toBe(true);
    expect(verifySecret('WrongPass', h1)).toBe(false);

    const state = createAdminProvisionedWorkspace();
    expect(isHashedSecret(state.platformAdmin!.password)).toBe(true);
    expect(state.platformAdmin!.password).not.toBe('NexAdmin@2026');
    expect(isHashedSecret(state.tenants[0].managerApprovalPin)).toBe(true);
    expect(state.tenants[0].managerApprovalPin).not.toBe('9876');
    expect(verifyTenantManagerPin(state, '9876')).toBe(true);
    expect(verifyTenantManagerPin(state, '0000')).toBe(false);
    expect(isHashedSecret(state.employees[0].password)).toBe(true);
    expect(state.employees[0].password).not.toBe('Password123');
    expect(isHashedSecret(state.employees[0].shiftPin)).toBe(true);
    expect(state.employees[0].shiftPin).not.toBe('4321');

    // Legacy plaintext migration test
    const legacy = {
      ...state,
      platformAdmin: { ...state.platformAdmin!, password: 'LegacyPlainPassword' },
      employees: [{ ...state.employees[0], password: 'LegacyUserPass', shiftPin: '5555' }],
    };
    const migrated = migrateStateSecrets(legacy);
    expect(isHashedSecret(migrated.platformAdmin!.password)).toBe(true);
    expect(isHashedSecret(migrated.employees[0].password)).toBe(true);
    expect(isHashedSecret(migrated.employees[0].shiftPin)).toBe(true);
    expect(
      authenticatePlatformAdmin(migrated, {
        email: 'superadmin@nexbill.app',
        password: 'LegacyPlainPassword',
      }).ok,
    ).toBe(true);
    expect(
      authenticatePortalLogin(migrated, {
        mode: 'PORTAL',
        email: 'owner@alpha.test',
        password: 'LegacyUserPass',
      }).ok,
    ).toBe(true);
  });

  it('enforces server scrypt encryption, zero password/cross-tenant leakage, signed token checks, and brute-force lockout', async () => {
    const { createRequire } = await import('module');
    const cryptoNode = await import('crypto');
    const req = createRequire(import.meta.url);
    const persistence = req('../../server/store-persistence.cjs');
    const authSession = req('../../server/auth-session.cjs');

    // 1. OpenSSL scrypt password hashing + timing-safe verification + PBKDF2 v1/v2 verification
    const scryptHash = persistence.hashSecretNode('StrongPass#2026');
    expect(scryptHash.startsWith('nbsec$scrypt$')).toBe(true);
    expect(scryptHash).not.toContain('StrongPass#2026');
    expect(persistence.verifySecretNode('StrongPass#2026', scryptHash)).toBe(true);
    expect(persistence.verifySecretNode('WrongPass', scryptHash)).toBe(false);

    // 2. Build multi-tenant state with Store Alpha and Store Beta
    let multiState = createAdminProvisionedWorkspace();
    const storeB = adminProvisionStore(multiState, {
      businessName: 'Store Beta',
      legalName: 'Beta Retail LLP',
      gstin: '27BETA1234K1Z9',
      city: 'Mumbai',
      plan: 'ENTERPRISE_PRO',
      operatingMode: 'KIOSK',
      managerApprovalPin: '7777',
      branchName: 'Beta Bandra',
      branchCode: 'BET1',
      branchAddress: 'Linking Road, Mumbai',
      activeCounters: 2,
    });
    expect(storeB.ok).toBe(true);
    multiState = storeB.state;
    const empB = adminIssueCredentials(multiState, {
      tenantId: storeB.tenant!.id,
      branchId: storeB.branch!.id,
      name: 'Beta Owner',
      role: 'OWNER',
      email: 'owner@beta.test',
      password: 'BetaPassword#1',
      shiftPin: '8888',
      maxDiscountPct: 20,
      openingFloatPaise: 100000,
    });
    expect(empB.ok).toBe(true);
    multiState = persistence.migrateStateSecretsNode(empB.state);

    // 3. Public login directory leaks zero emails, revenues, hashes, or store financials
    const publicDir = authSession.getPublicLoginDirectory(multiState, false);
    expect(publicDir.hasProvisionedStores).toBe(true);
    expect(JSON.stringify(publicDir)).not.toContain('owner@alpha.test');
    expect(JSON.stringify(publicDir)).not.toContain('nbsec$');
    const adminDir = authSession.getPublicLoginDirectory(multiState, true);
    expect(adminDir).toEqual({ storesCount: 2, branchesCount: 2, staffCount: 2 });

    // 4. Server-side retail login upgrades weak v1/v2 hash to scrypt & returns zero hashes and zero cross-tenant data
    const secretKey = cryptoNode.randomBytes(32);
    const loginRes = authSession.authenticateRetailRequest(
      multiState,
      { mode: 'PORTAL', email: 'owner@alpha.test', password: 'Password123' },
      '127.0.0.1',
      secretKey,
    );
    expect(loginRes.ok).toBe(true);
    expect(loginRes.token.startsWith('nb_tok.')).toBe(true);
    expect(loginRes.upgradedState).toBeTruthy();

    // Verify upgraded password hash on server is OpenSSL scrypt
    const upgradedAlphaEmp = loginRes.upgradedState.employees.find(
      (e: { email?: string }) => e.email === 'owner@alpha.test',
    );
    expect(upgradedAlphaEmp.password.startsWith('nbsec$scrypt$')).toBe(true);

    // Sanitized response to Store Alpha must NEVER contain Store Beta or ANY secret hash
    const retailJson = JSON.stringify(loginRes.sanitizedState);
    expect(retailJson).not.toContain('nbsec$');
    expect(retailJson).not.toContain('Store Beta');
    expect(retailJson).not.toContain('owner@beta.test');
    expect(loginRes.sanitizedState.platformAdmin).toBeNull();
    expect(loginRes.sanitizedState.employees[0].password).toBeUndefined();
    expect(loginRes.sanitizedState.employees[0].shiftPin).toBeUndefined();
    expect(loginRes.sanitizedState.tenants[0].managerApprovalPin).toBe('__SERVER_VERIFIED__');

    // 5. Admin sanitization strips all hashes and all confidential store financial data
    const adminSanitized = persistence.sanitizeStateForScope(loginRes.upgradedState, 'admin');
    const adminJson = JSON.stringify(adminSanitized);
    expect(adminJson).not.toContain('nbsec$');
    expect(adminSanitized.platformAdmin.password).toBe('__ENCRYPTED__');
    expect(adminSanitized.invoices).toHaveLength(0);
    expect(adminSanitized.products).toHaveLength(0);
    expect(adminSanitized.employees.every((e: { hasShiftPin?: boolean }) => e.hasShiftPin === true)).toBe(true);

    // 6. Merge isolation prevents Store Alpha from overwriting Store Beta & preserves hashes on Admin edits
    const tamperedRetail = {
      ...loginRes.sanitizedState,
      products: [
        ...loginRes.sanitizedState.products,
        {
          id: 'prd_forged_beta',
          tenantId: storeB.tenant!.id,
          branchId: storeB.branch!.id,
          sku: 'FORGED',
          barcode: '999999',
          name: 'Injected',
          category: 'Fresh & Dairy',
          unit: 'Unit',
          hsnCode: '0401',
          gstRatePct: 0,
          mrpPaise: 100,
          sellingPricePaise: 100,
          costPricePaise: 50,
          priceVersion: 1,
          stockQty: 99,
          reorderLevel: 1,
          batchNo: 'X',
          expiryDate: '2027-01-01',
          supplierId: '',
        },
      ],
    };
    const mergedAfterTamper = persistence.mergeScopedState(
      loginRes.upgradedState,
      tamperedRetail,
      'retail',
      multiState.tenants[0].id,
    );
    expect(
      mergedAfterTamper.products.some((p: { id: string }) => p.id === 'prd_forged_beta'),
    ).toBe(false);

    const mergedAfterAdminSave = persistence.mergeScopedState(
      loginRes.upgradedState,
      adminSanitized,
      'admin',
    );
    const preservedEmp = mergedAfterAdminSave.employees.find(
      (e: { email?: string }) => e.email === 'owner@alpha.test',
    );
    expect(preservedEmp.password.startsWith('nbsec$scrypt$')).toBe(true);

    // 7. Signed token verification, tampering rejection & logout revocation & admin-on-retail hint
    const adminHint = authSession.authenticateRetailRequest(
      loginRes.upgradedState,
      { mode: 'PORTAL', email: 'superadmin@nexbill.app', password: 'NexAdmin@2026' },
      '10.0.0.50',
      secretKey,
    );
    expect(adminHint.ok).toBe(false);
    expect(adminHint.status).toBe(403);
    expect(adminHint.error).toContain('Admin Portal');

    const validCheck = authSession.verifySessionToken(secretKey, loginRes.token, 'retail', loginRes.upgradedState);
    expect(validCheck.ok).toBe(true);
    const scopeCheck = authSession.verifySessionToken(secretKey, loginRes.token, 'admin', loginRes.upgradedState);
    expect(scopeCheck.ok).toBe(false);
    expect(scopeCheck.status).toBe(403);
    const tamperedTok = `${loginRes.token.slice(0, -4)}XXXX`;
    expect(authSession.verifySessionToken(secretKey, tamperedTok, 'retail').ok).toBe(false);
    authSession.revokeSessionToken(secretKey, loginRes.token);
    expect(authSession.verifySessionToken(secretKey, loginRes.token, 'retail').ok).toBe(false);

    // 8. Brute-force lockout after 5 bad attempts
    for (let i = 0; i < 5; i += 1) {
      const fail = authSession.authenticateRetailRequest(
        loginRes.upgradedState,
        { mode: 'PORTAL', email: 'brute@alpha.test', password: 'wrong' },
        '10.0.0.99',
        secretKey,
      );
      expect(fail.status).toBe(401);
    }
    const locked = authSession.authenticateRetailRequest(
      loginRes.upgradedState,
      { mode: 'PORTAL', email: 'brute@alpha.test', password: 'wrong' },
      '10.0.0.99',
      secretKey,
    );
    expect(locked.ok).toBe(false);
    expect(locked.status).toBe(429);

    // 9. Legacy v1 PBKDF2-2048 hashes + Cashier POS PIN + Admin flow -> Store Staff Portal login
    const adminLogin = authSession.authenticateAdminRequest(
      loginRes.upgradedState,
      { email: '  SUPERADMIN@NEXBILL.APP ', password: 'NexAdmin@2026' },
      '127.0.0.1',
      secretKey,
    );
    expect(adminLogin.ok).toBe(true);
    expect(adminLogin.token.startsWith('nb_tok.')).toBe(true);
    expect(adminLogin.sanitizedState.tenants).toHaveLength(2);

    const posPinLogin = authSession.authenticateRetailRequest(
      loginRes.upgradedState,
      {
        mode: 'POS',
        branchId: storeB.branch!.id,
        counterId: 'CTR-02',
        shiftPin: '8888',
      },
      '127.0.0.1',
      secretKey,
    );
    expect(posPinLogin.ok).toBe(true);
    expect(posPinLogin.session.tenantId).toBe(storeB.tenant!.id);
    expect(posPinLogin.session.counterId).toBe('CTR-02');

    // Also test authenticating by staff name instead of email
    const nameLogin = authSession.authenticateRetailRequest(
      loginRes.upgradedState,
      { mode: 'PORTAL', email: 'Beta Owner', password: 'BetaPassword#1' },
      '127.0.0.1',
      secretKey,
    );
    expect(nameLogin.ok).toBe(true);
    expect(nameLogin.session.tenantId).toBe(storeB.tenant!.id);
  });

  it('persists Admin password resets cleanly for both Store staff (even without Shift PIN) and Super Admin', async () => {
    const { createRequire } = await import('module');
    const cryptoNode = await import('crypto');
    const req = createRequire(import.meta.url);
    const persistence = req('../../server/store-persistence.cjs');
    const authSession = req('../../server/auth-session.cjs');
    const secretKey = cryptoNode.randomBytes(32);

    const base = createAdminProvisionedWorkspace();
    const targetEmp = base.employees[0]!;

    // Simulate legacy/wiped employee credentials without Shift PIN on disk
    const wipedDisk = persistence.migrateStateSecretsNode({
      ...base,
      employees: base.employees.map((e) =>
        e.id === targetEmp.id ? { ...e, password: undefined, shiftPin: undefined } : e,
      ),
    });

    const sanitizedForAdmin = persistence.sanitizeStateForScope(wipedDisk, 'admin');
    const resetRes = adminResetEmployeeCredentials(sanitizedForAdmin, {
      employeeId: targetEmp.id,
      password: 'UpdatedStorePassword#99',
    });
    expect(resetRes.ok).toBe(true);

    const savedDisk = persistence.migrateStateSecretsNode(
      persistence.mergeScopedState(wipedDisk, resetRes.state, 'admin'),
    );
    authSession.clearAllAuthFailures();

    const retailAuth = authSession.authenticateRetailRequest(
      savedDisk,
      { mode: 'PORTAL', email: targetEmp.email, password: 'UpdatedStorePassword#99' },
      '127.0.0.1',
      secretKey,
    );
    expect(retailAuth.ok).toBe(true);
    expect(retailAuth.session.employeeId).toBe(targetEmp.id);

    // Super Admin password change persists cleanly through mergeScopedState and authenticates immediately
    const adminPassRes = authSession.changeAdminPasswordRequest(
      savedDisk,
      'NexAdmin@2026',
      'NewSuperAdmin@2027',
    );
    expect(adminPassRes.ok).toBe(true);
    const afterAdminChange = persistence.migrateStateSecretsNode(
      persistence.mergeScopedState(savedDisk, adminPassRes.nextState, 'admin'),
    );
    const newAdminAuth = authSession.authenticateAdminRequest(
      afterAdminChange,
      { email: 'superadmin@nexbill.app', password: 'NewSuperAdmin@2027' },
      '127.0.0.1',
      secretKey,
    );
    expect(newAdminAuth.ok).toBe(true);

    // Store employee sharing platformAdmin email still authenticates on Store Portal with their own store password
    const sharedEmailEmp = adminIssueCredentials(afterAdminChange, {
      tenantId: base.tenants[0]!.id,
      branchId: base.branches[0]!.id,
      name: 'Store Owner Shared',
      role: 'OWNER',
      email: 'superadmin@nexbill.app',
      password: 'StoreOwnerOnly#99',
      shiftPin: '7890',
      maxDiscountPct: 25,
      openingFloatPaise: 0,
    });
    expect(sharedEmailEmp.ok).toBe(true);
    const sharedDisk = persistence.migrateStateSecretsNode(sharedEmailEmp.state);
    const storeOwnerLogin = authSession.authenticateRetailRequest(
      sharedDisk,
      { mode: 'PORTAL', email: 'superadmin@nexbill.app', password: 'StoreOwnerOnly#99' },
      '127.0.0.1',
      secretKey,
    );
    expect(storeOwnerLogin.ok).toBe(true);
    expect(storeOwnerLogin.session.employeeId).toBe(sharedEmailEmp.employee!.id);
  });

  it('never reverts newer Admin/Store passwords during stale cloud sync, tolerates trailing spaces, and clears lockouts after credential resets', async () => {
    const { createRequire } = await import('module');
    const cryptoNode = await import('crypto');
    const req = createRequire(import.meta.url);
    const persistence = req('../../server/store-persistence.cjs');
    const authSession = req('../../server/auth-session.cjs');
    const secretKey = cryptoNode.randomBytes(32);

    const base = createAdminProvisionedWorkspace();
    const targetEmp = base.employees[0]!;
    const oldCloudSnapshot = persistence.migrateStateSecretsNode(base);

    // 1. Admin triggers 5 bad password failures -> throttled for retail user
    authSession.clearAllAuthFailures();
    for (let i = 0; i < 5; i += 1) {
      authSession.authenticateRetailRequest(
        oldCloudSnapshot,
        { mode: 'PORTAL', email: targetEmp.email, password: `wrong-${i}` },
        '10.0.0.99',
        secretKey,
      );
    }
    const throttled = authSession.authenticateRetailRequest(
      oldCloudSnapshot,
      { mode: 'PORTAL', email: targetEmp.email, password: 'still-wrong' },
      '10.0.0.99',
      secretKey,
    );
    expect(throttled.ok).toBe(false);
    expect(throttled.status).toBe(429);

    // 2. Admin resets employee password (with trailing space copied) & updates Super Admin password
    await new Promise((r) => setTimeout(r, 10));
    const empReset = adminResetEmployeeCredentials(persistence.sanitizeStateForScope(oldCloudSnapshot, 'admin'), {
      employeeId: targetEmp.id,
      password: '  FreshStore#2027  ',
      shiftPin: '5678',
    });
    expect(empReset.ok).toBe(true);
    const afterEmpSave = persistence.migrateStateSecretsNode(
      persistence.mergeScopedState(oldCloudSnapshot, empReset.state, 'admin'),
    );
    const adminPassRes = authSession.changeAdminPasswordRequest(
      afterEmpSave,
      'NexAdmin@2026',
      'FreshAdmin#2027',
    );
    expect(adminPassRes.ok).toBe(true);
    const newerLocalDisk = persistence.migrateStateSecretsNode(
      persistence.mergeScopedState(afterEmpSave, adminPassRes.nextState, 'admin'),
    );

    // 3. Stale cloud snapshot merges safely WITHOUT clobbering newer Admin or Employee passwords
    const safeMerged = persistence.mergeSafeCloudSnapshot(newerLocalDisk, oldCloudSnapshot);
    const afterCloud = safeMerged.mergedState;

    const newAdminLogin = authSession.authenticateAdminRequest(
      afterCloud,
      { email: 'superadmin@nexbill.app', password: 'FreshAdmin#2027 ' },
      '10.0.0.99',
      secretKey,
    );
    expect(newAdminLogin.ok).toBe(true);
    const oldAdminLogin = authSession.authenticateAdminRequest(
      afterCloud,
      { email: 'superadmin@nexbill.app', password: 'NexAdmin@2026' },
      '10.0.0.99',
      secretKey,
    );
    expect(oldAdminLogin.ok).toBe(false);

    // Prior 429 throttle clears automatically because credentialsUpdatedAt > windowStart!
    const newEmpLogin = authSession.authenticateRetailRequest(
      afterCloud,
      { mode: 'PORTAL', email: targetEmp.email, password: 'FreshStore#2027 ' },
      '10.0.0.99',
      secretKey,
    );
    expect(newEmpLogin.ok).toBe(true);
    expect(newEmpLogin.session.employeeId).toBe(targetEmp.id);
  });

  it('resets Super Admin password with scrypt encryption via admin-reset-cli while preserving stores and staff', async () => {
    const { createRequire } = await import('module');
    const cryptoNode = await import('crypto');
    const fsNode = await import('fs');
    const osNode = await import('os');
    const pathNode = await import('path');
    const req = createRequire(import.meta.url);
    const persistence = req('../../server/store-persistence.cjs');
    const authSession = req('../../server/auth-session.cjs');
    const { resetPlatformAdminCredentialsFile } = req('../../server/admin-reset-cli.cjs');

    const tmpDir = fsNode.mkdtempSync(pathNode.join(osNode.tmpdir(), 'nexbill-admin-cli-'));
    const storePath = pathNode.join(tmpDir, 'nexbill-store.json');
    const secretKey = cryptoNode.randomBytes(32);

    try {
      const base = createAdminProvisionedWorkspace();
      const corruptedBeforeReset = {
        ...persistence.migrateStateSecretsNode(base),
        platformAdmin: {
          name: 'Platform Super Admin',
          email: 'superadmin@nexbill.app',
          password: 'nbsec$v1$00000000000000000000000000000000$ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
          createdAt: '2026-12-23T00:00:00.000Z',
        },
      };
      persistence.writeStoreScopedAtomic(storePath, corruptedBeforeReset, 'admin');

      const cliRes = resetPlatformAdminCredentialsFile(storePath, {
        newPassword: '  NewSecureAdmin@2026  ',
      });
      expect(cliRes.ok).toBe(true);
      expect(cliRes.storesCount).toBe(1);
      expect(cliRes.staffCount).toBe(1);

      const disk = persistence.readStoreSafe(storePath);
      expect(persistence.isStrongSecretNode(disk.platformAdmin.password)).toBe(true);
      expect(disk.platformAdmin.password).not.toContain('NewSecureAdmin@2026');

      const loginNew = authSession.authenticateAdminRequest(
        disk,
        { email: 'superadmin@nexbill.app', password: 'NewSecureAdmin@2026' },
        '127.0.0.1',
        secretKey,
      );
      expect(loginNew.ok).toBe(true);
    } finally {
      fsNode.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('connects any external 2-way interface, fetches orders idempotently via webhook, updates endpoints, and interlinks Warehouse Stock', async () => {
    const { createRequire } = await import('module');
    const req = createRequire(import.meta.url);
    const persistence = req('../../server/store-persistence.cjs');

    let dsState = createEmptyNexBillState();
    const s = adminProvisionStore(dsState, {
      businessName: 'FlashPod Dark Store',
      legalName: 'FlashPod Retail Pvt Ltd',
      gstin: '29FLASH1234K1Z5',
      city: 'Bengaluru',
      plan: 'ENTERPRISE_PRO',
      operatingMode: 'DARK_STORE',
      managerApprovalPin: '9999',
      branchName: 'Koramangala Pod',
      branchCode: 'KRM1',
      branchAddress: '80ft Road',
      activeCounters: 2,
    });
    expect(s.ok).toBe(true);
    dsState = switchTenant(s.state, s.tenant!.id);

    const prodRes = addProduct(dsState, {
      name: 'Fresh Tender Coconut 1pc',
      barcode: '890900112233',
      category: 'Fresh & Dairy',
      sellingPricePaise: 6500,
      stockQty: 30,
    });
    expect(prodRes.ok).toBe(true);
    dsState = prodRes.state;
    const coconut = resolveProductByScan(dsState, '890900112233')!;

    // 1. Connect any arbitrary external interface in 2-way mode
    const chRes = connectDarkStoreChannel(dsState, {
      interfaceName: 'FreshBasket Web',
      interfaceKind: 'WEB_STOREFRONT',
      storeCode: 'FBW-KRM-01',
      feedUrl: 'https://freshbasket.test/api/orders',
      callbackUrl: 'https://freshbasket.test/api/nexbill-sync',
    });
    expect(chRes.ok).toBe(true);
    expect(chRes.channel?.webhookToken).toBeTruthy();
    expect(chRes.channel?.callbackUrl).toBe('https://freshbasket.test/api/nexbill-sync');
    dsState = chRes.state;

    // 2. Edit interface endpoints dynamically
    const updRes = updateDarkStoreChannelEndpoints(dsState, chRes.channel!.id, {
      callbackUrl: 'https://freshbasket.test/api/v2/sync',
    });
    expect(updRes.ok).toBe(true);
    dsState = updRes.state;
    expect(dsState.darkStoreChannels?.[0]?.callbackUrl).toBe('https://freshbasket.test/api/v2/sync');

    // 3. External interface webhook ingests order: 1 item matched by barcode + 1 unmapped external item
    const hookRes = persistence.ingestExternalDarkStoreOrderNode(
      dsState,
      dsState.darkStoreChannels![0],
      {
        externalOrderId: 'FBW-99401',
        deliveryZone: 'Koramangala Block 4',
        items: [
          { barcode: '890900112233', name: 'Tender Coconut', qty: 3 },
          { sku: 'EXT-UNKNOWN-7', name: 'Fresh Mango Pack', qty: 1, priceRupees: 120 },
        ],
      },
    );
    expect(hookRes.ok).toBe(true);
    expect(hookRes.duplicate).toBe(false);
    expect(hookRes.order?.sourceAppName).toBe('FreshBasket Web');
    expect(hookRes.order?.items[0]?.linkStatus).toBe('LINKED');
    expect(hookRes.order?.items[0]?.productId).toBe(coconut.id);
    expect(hookRes.order?.items[1]?.linkStatus).toBe('NEEDS_MAPPING');
    dsState = hookRes.state;

    // 4. Replaying same externalOrderId does not duplicate the order
    const dupRes = persistence.ingestExternalDarkStoreOrderNode(
      dsState,
      dsState.darkStoreChannels![0],
      {
        externalOrderId: 'FBW-99401',
        items: [{ barcode: '890900112233', qty: 3 }],
      },
    );
    expect(dupRes.ok).toBe(true);
    expect(dupRes.duplicate).toBe(true);
    expect(dsState.darkStoreOrders).toHaveLength(1);

    // 5. Link unmapped item directly to Warehouse Stock product
    const linked = linkDarkStoreOrderItemToProduct(dsState, hookRes.order.id, 1, coconut.id);
    expect(linked.ok).toBe(true);
    dsState = linked.state;
    expect(dsState.darkStoreOrders?.[0]?.items[1]?.linkStatus).toBe('LINKED');

    // 6. Frontend ingest also creates sequential catalog-linked orders for any custom interface name
    const secondOrd = ingestDarkStoreAppOrder(dsState, {
      channelId: chRes.channel!.id,
      sourceAppName: 'LocalMart ERP',
      externalOrderId: 'LME-55210',
      rawItems: [{ sku: coconut.sku, qty: 2 }],
    });
    expect(secondOrd.ok).toBe(true);
    expect(secondOrd.order?.orderNumber).toBe('DS-1002');
    expect(secondOrd.order?.sourceAppName).toBe('LocalMart ERP');
    expect(secondOrd.order?.items[0]?.productId).toBe(coconut.id);
  });

  it('prevents unscoped cloud merges and stale/empty client saves from wiping products while allowing explicit deleteProduct', async () => {
    const { createRequire } = await import('module');
    const fsNode = await import('fs');
    const osNode = await import('os');
    const pathNode = await import('path');
    const req = createRequire(import.meta.url);
    const persistence = req('../../server/store-persistence.cjs');

    const tmpDir = fsNode.mkdtempSync(pathNode.join(osNode.tmpdir(), 'nexbill-product-wipe-guard-'));
    const storePath = pathNode.join(tmpDir, 'nexbill-store.json');

    try {
      let multi = createEmptyNexBillState();
      const sA = adminProvisionStore(multi, {
        businessName: 'Trug Mart',
        legalName: 'Trug Retail',
        gstin: '29TRUG00001K1Z5',
        city: 'Hyderabad',
        plan: 'MULTI_BRANCH_SAAS',
        managerApprovalPin: '1234',
        branchName: 'Chandanagar',
        branchCode: 'SRF43',
        branchAddress: 'Main Rd',
        activeCounters: 2,
      });
      multi = sA.state;
      const empA = adminIssueCredentials(multi, {
        tenantId: sA.tenant!.id,
        branchId: sA.branch!.id,
        name: 'Uday',
        role: 'OWNER',
        email: 'uday@trug.test',
        password: 'Password123',
        shiftPin: '1111',
        maxDiscountPct: 20,
        openingFloatPaise: 0,
      });
      multi = empA.state;

      const sB = adminProvisionStore(multi, {
        businessName: 'Vgetables Dark',
        legalName: 'Veg Retail',
        gstin: '29VEGG00002K1Z5',
        city: 'Hyderabad',
        plan: 'MULTI_BRANCH_SAAS',
        operatingMode: 'DARK_STORE',
        managerApprovalPin: '1234',
        branchName: 'Madhapur',
        branchCode: 'VEG1',
        branchAddress: 'Hitech',
        activeCounters: 1,
      });
      multi = sB.state;

      multi = switchTenant(multi, sA.tenant!.id);
      multi = addProduct(multi, {
        sku: 'TRUG-1',
        barcode: '890111',
        name: 'Coco Cola',
        category: 'Beverages',
        unit: 'Bottle',
        hsnCode: '2202',
        gstRatePct: 12,
        mrpPaise: 4500,
        sellingPricePaise: 4000,
        costPricePaise: 3200,
        stockQty: 25,
        reorderLevel: 5,
        batchNo: 'B1',
        expiryDate: '2027-06-01',
      }).state;

      multi = switchTenant(multi, sB.tenant!.id);
      multi = addProduct(multi, {
        sku: 'VEG-1',
        barcode: '890222',
        name: 'Tomato',
        category: 'Fresh & Dairy',
        unit: 'Kg',
        hsnCode: '0702',
        gstRatePct: 0,
        mrpPaise: 4000,
        sellingPricePaise: 3500,
        costPricePaise: 2500,
        stockQty: 15,
        reorderLevel: 3,
        batchNo: 'B2',
        expiryDate: '2027-02-01',
      }).state;

      persistence.writeStoreScopedAtomic(storePath, persistence.migrateStateSecretsNode(multi), 'admin');
      persistence.writeStoreScopedAtomic(storePath, multi, 'retail', sA.tenant!.id);
      persistence.writeStoreScopedAtomic(storePath, multi, 'retail', sB.tenant!.id);

      // 1. Simulate unscoped cloud sync carrying ONLY Store B products + activeTenantId = Store B
      const partialCloud = {
        ...multi,
        activeTenantId: sB.tenant!.id,
        products: multi.products.filter((p) => p.tenantId === sB.tenant!.id),
        stockLedger: multi.stockLedger.filter((l) => l.tenantId === sB.tenant!.id),
      };
      const afterPartialCloud = persistence.writeStoreScopedAtomic(storePath, partialCloud, 'retail');
      expect(afterPartialCloud.products.some((p: { name: string }) => p.name === 'Coco Cola')).toBe(true);
      expect(afterPartialCloud.products.some((p: { name: string }) => p.name === 'Tomato')).toBe(true);

      // 2. Simulate stale/empty Store A client save (0 products, no PRODUCT_DELETED audit)
      const staleEmptyStoreA = {
        ...afterPartialCloud,
        activeTenantId: sA.tenant!.id,
        products: [],
        stockLedger: [],
      };
      const afterStaleSave = persistence.writeStoreScopedAtomic(
        storePath,
        staleEmptyStoreA,
        'retail',
        sA.tenant!.id,
      );
      expect(afterStaleSave.products.some((p: { name: string }) => p.name === 'Coco Cola')).toBe(true);
      expect(afterStaleSave.stockLedger.some((l: { tenantId: string }) => l.tenantId === sA.tenant!.id)).toBe(true);

      // 3. Explicit deleteProduct() emits PRODUCT_DELETED audit and removes ONLY the targeted item
      const storeAScoped = {
        ...afterStaleSave,
        activeTenantId: sA.tenant!.id,
        activeBranchId: sA.branch!.id,
        activeEmployeeId: empA.employee!.id,
      };
      const cocoProd = storeAScoped.products.find((p: { name: string }) => p.name === 'Coco Cola')!;
      const delRes = deleteProduct(storeAScoped, cocoProd.id, 'Discontinued SKU');
      expect(delRes.ok).toBe(true);
      const afterExplicitDelete = persistence.writeStoreScopedAtomic(
        storePath,
        delRes.state,
        'retail',
        sA.tenant!.id,
      );
      expect(afterExplicitDelete.products.some((p: { name: string }) => p.name === 'Coco Cola')).toBe(false);
      expect(afterExplicitDelete.products.some((p: { name: string }) => p.name === 'Tomato')).toBe(true);
    } finally {
      fsNode.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
