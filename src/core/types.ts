export type UserRole = 'CASHIER' | 'SHIFT_LEAD' | 'MANAGER' | 'INVENTORY_STAFF' | 'OWNER' | 'SUPER_ADMIN';

export type NetworkMode = 'ONLINE' | 'OFFLINE_GATEWAY';

export type PaymentMethod = 'CASH' | 'UPI_RAZORPAY' | 'CARD_RAZORPAY' | 'SPLIT';

export type PaymentStatus = 'VERIFIED' | 'PENDING_RECONCILIATION' | 'FAILED' | 'REFUNDED';

export type SaleStatus = 'COMPLETED' | 'PARTIALLY_RETURNED' | 'RETURNED';

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export type SyncStatus = 'PENDING_OUTBOX' | 'IN_FLIGHT' | 'SYNCED_CLOUD' | 'DUPLICATE_SKIPPED';

export type StoreOperatingMode = 'STORE' | 'KIOSK' | 'DARK_STORE';

export interface Tenant {
  id: string;
  name: string;
  legalName: string;
  gstin: string;
  plan: 'ENTERPRISE_PRO' | 'MULTI_BRANCH_SAAS';
  operatingMode?: StoreOperatingMode;
  city: string;
  managerApprovalPin: string;
}

export interface Branch {
  id: string;
  tenantId: string;
  code: string;
  name: string;
  address: string;
  gatewayHost: string;
  activeCounters: number;
}

export interface Employee {
  id: string;
  tenantId: string;
  branchId: string;
  name: string;
  email?: string;
  password?: string;
  shiftPin?: string;
  hasPassword?: boolean;
  hasShiftPin?: boolean;
  credentialsUpdatedAt?: number;
  role: UserRole;
  shiftCode: string;
  maxDiscountPct: number;
  offlinePinAuthorized: boolean;
  shiftOpenedAt: string;
  openingFloatPaise: number;
}

export interface Product {
  id: string;
  tenantId: string;
  branchId: string;
  sku: string;
  barcode: string;
  name: string;
  category:
    | 'Fresh & Dairy'
    | 'Staples & Grains'
    | 'Beverages'
    | 'Snacks & Bakery'
    | 'Personal Care'
    | 'Home Essentials';
  unit: string;
  hsnCode: string;
  gstRatePct: 0 | 5 | 12 | 18;
  mrpPaise: number;
  sellingPricePaise: number;
  costPricePaise: number;
  priceVersion: number;
  stockQty: number;
  reorderLevel: number;
  batchNo: string;
  expiryDate: string;
  supplierId: string;
  imageUrl?: string;
}

export interface CartItem {
  productId: string;
  sku: string;
  barcode: string;
  name: string;
  gstRatePct: 0 | 5 | 12 | 18;
  gstEdited?: boolean;
  unitPricePaise: number;
  priceEdited?: boolean;
  offerLabel?: string;
  qty: number;
  discountPct: number;
  priceVersion: number;
}

export interface ComputedCartLine {
  productId: string;
  sku: string;
  name: string;
  qty: number;
  unitPricePaise: number;
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  totalGstPaise: number;
  lineTotalPaise: number;
  gstRatePct: 0 | 5 | 12 | 18;
}

export interface ComputedCartTotals {
  lines: ComputedCartLine[];
  grossSubtotalPaise: number;
  totalDiscountPaise: number;
  taxableTotalPaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  totalTaxPaise: number;
  grandTotalPaise: number;
  maxDiscountPctApplied: number;
}

export interface PaymentRecord {
  id: string;
  tenantId: string;
  saleId: string;
  method: PaymentMethod;
  amountPaise: number;
  cashTenderedPaise?: number;
  changeReturnedPaise?: number;
  providerRef: string;
  razorpayOrderId?: string;
  webhookEventId?: string;
  signatureVerified: boolean;
  status: PaymentStatus;
  createdAt: string;
}

export interface SaleInvoice {
  id: string;
  tenantId: string;
  branchId: string;
  counterId: string;
  invoiceNumber: string;
  idempotencyKey: string;
  cashierId: string;
  cashierName: string;
  customerPhone?: string;
  lines: ComputedCartLine[];
  grossSubtotalPaise: number;
  totalDiscountPaise: number;
  taxableTotalPaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  grandTotalPaise: number;
  payment: PaymentRecord;
  status: SaleStatus;
  returnedQtyByProduct: Record<string, number>;
  createdOffline: boolean;
  createdAt: string;
  receiptPrinted: boolean;
  syncStatus: SyncStatus;
}

export interface StockLedgerEntry {
  id: string;
  tenantId: string;
  branchId: string;
  productId: string;
  sku: string;
  productName: string;
  deltaQty: number;
  balanceAfter: number;
  reason: 'SALE_DEDUCTION' | 'GOODS_RECEIPT' | 'RETURN_RESTOCK' | 'SHRINKAGE_ADJUSTMENT';
  referenceId: string;
  actorName: string;
  createdAt: string;
}

export interface Supplier {
  id: string;
  tenantId: string;
  name: string;
  gstin: string;
  leadTimeDays: number;
  contactPhone: string;
}

export interface PurchaseOrder {
  id: string;
  tenantId: string;
  branchId: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  items: Array<{
    productId: string;
    sku: string;
    productName: string;
    orderedQty: number;
    unitCostPaise: number;
  }>;
  totalCostPaise: number;
  status: 'ORDERED' | 'RECEIVED';
  createdAt: string;
  receivedAt?: string;
}

export interface ReturnRecord {
  id: string;
  tenantId: string;
  branchId: string;
  originalSaleId: string;
  originalInvoiceNumber: string;
  items: Array<{
    productId: string;
    sku: string;
    name: string;
    qty: number;
    refundPaise: number;
  }>;
  totalRefundPaise: number;
  refundMethod: 'CASH' | 'RAZORPAY_REVERSAL';
  refundProviderRef: string;
  reason: string;
  approvedBy: string;
  createdAt: string;
}

export interface RefundApplication {
  id: string;
  tenantId: string;
  branchId: string;
  saleId: string;
  invoiceNumber: string;
  items: Array<{
    productId: string;
    sku: string;
    name: string;
    qty: number;
    refundPaise: number;
  }>;
  requestedRefundPaise: number;
  reason: string;
  customerNote?: string;
  proofImageUrl?: string;
  aiVerification?: AiProofVerificationResult;
  legitimacyCheckNote?: string;
  status: 'PENDING_REVIEW' | 'ACCEPTED' | 'REJECTED';
  createdAt: string;
  reviewedAt?: string;
}

export interface AiProofSignal {
  label: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  detail: string;
}

export interface AiProofVerificationResult {
  verdict: 'LIKELY_LEGITIMATE' | 'NEEDS_REVIEW' | 'SUSPICIOUS';
  confidencePct: number;
  engine: string;
  summary: string;
  proofHash?: string;
  signals: AiProofSignal[];
}

export interface ApprovalRequest {
  id: string;
  tenantId: string;
  branchId: string;
  counterId: string;
  type: 'HIGH_DISCOUNT' | 'HIGH_VALUE_REFUND' | 'MANUAL_PRICE_OVERRIDE';
  requestedBy: string;
  summary: string;
  requestedPctOrAmount: string;
  status: ApprovalStatus;
  reviewedBy?: string;
  createdAt: string;
}

export interface RiskAlert {
  id: string;
  tenantId: string;
  branchId: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  category:
    | 'REPEATED_CANCELLATION'
    | 'HIGH_DISCOUNT_PATTERN'
    | 'REFUND_SPIKE'
    | 'OFFLINE_UPI_AGING'
    | 'FAILED_PIN_ATTEMPTS'
    | 'DELETION_REPORTED'
    | 'STOCK_REDUCTION_ALERT'
    | 'MANUAL_PRICE_OVERRIDE'
    | 'DAMAGED_STOCK_REPORTED';
  title: string;
  detail: string;
  actorName: string;
  status: 'OPEN' | 'REVIEWED';
  createdAt: string;
}

export interface DamagedStockReport {
  id: string;
  tenantId: string;
  branchId: string;
  productId: string;
  sku: string;
  barcode: string;
  productName: string;
  qtyDamaged: number;
  unitSellingPaise: number;
  lossValuePaise: number;
  reason: string;
  reportedBy: string;
  createdAt: string;
}

export interface BackupSnapshotMeta {
  fileName: string;
  kind: 'daily' | 'manual';
  dateLabel: string;
  createdAt: string;
  sizeBytes: number;
  billsCount: number;
  totalRevenuePaise: number;
  storesCount: number;
  deletionsCount?: number;
}

export interface BackupCatalogSummary {
  dailyDir: string;
  manualDir: string;
  daily: BackupSnapshotMeta[];
  manual: BackupSnapshotMeta[];
}

export interface SyncOutboxEvent {
  eventId: string;
  tenantId: string;
  branchId: string;
  counterId: string;
  eventType:
    | 'SALE_COMMITTED'
    | 'STOCK_MOVEMENT'
    | 'PAYMENT_RECONCILED'
    | 'RETURN_REVERSAL'
    | 'PO_RECEIVED';
  aggregateId: string;
  sequenceNo: number;
  status: SyncStatus;
  payloadSummary: string;
  createdAt: string;
  syncedAt?: string;
}

export interface AuditEvent {
  id: string;
  tenantId: string;
  branchId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityRef: string;
  detail: string;
  integrityHash: string;
  createdAt: string;
}

export interface PlatformAdminAccount {
  name: string;
  email: string;
  password: string;
  passwordUpdatedAt?: number;
  createdAt: string;
}

export interface DarkStoreOrderItem {
  productId?: string;
  sku: string;
  barcode: string;
  name: string;
  externalName?: string;
  gstRatePct: 0 | 5 | 12 | 18;
  unitPricePaise: number;
  priceVersion: number;
  qty: number;
  picked: boolean;
  linkStatus: 'LINKED' | 'NEEDS_MAPPING';
}

export type DarkStoreInterfaceKind = 'DELIVERY_APP' | 'WEB_STOREFRONT' | 'AGGREGATOR' | 'CUSTOM_API';

export type DarkStoreOrderStage = 'NEW' | 'PICKING' | 'PACKED' | 'DISPATCHED' | 'DELIVERED';

export interface DarkStoreSyncLogEntry {
  id: string;
  direction: 'INBOUND' | 'OUTBOUND';
  event: string;
  target: string;
  ok: boolean;
  detail: string;
  at: string;
}

export interface DarkStoreChannelConnection {
  id: string;
  tenantId: string;
  branchId: string;
  interfaceName: string;
  interfaceKind: DarkStoreInterfaceKind;
  status: 'CONNECTED' | 'PAUSED';
  storeCode: string;
  webhookToken: string;
  feedUrl?: string;
  callbackUrl?: string;
  autoSyncCatalog: boolean;
  autoPushOrderStatus: boolean;
  lastFetchedAt?: string;
  lastPushedAt?: string;
  lastSyncStatus?: string;
  ordersFetchedCount: number;
  outboundSyncCount: number;
  syncLogs?: DarkStoreSyncLogEntry[];
  createdAt: string;
}

export interface DarkStoreOrder {
  id: string;
  tenantId: string;
  branchId: string;
  channelId?: string;
  sourceAppName: string;
  externalOrderId: string;
  orderNumber: string;
  zone: string;
  paymentMethod: PaymentMethod;
  stage: DarkStoreOrderStage;
  createdAt: string;
  items: DarkStoreOrderItem[];
  totalPaise: number;
  deliveryPartner?: string;
  bagCode?: string;
  invoice?: SaleInvoice;
}

export interface NexBillState {
  platformAdmin: PlatformAdminAccount | null;
  activeTenantId: string;
  activeBranchId: string;
  activeCounterId: string;
  activeEmployeeId: string;
  activeRole: UserRole;
  networkMode: NetworkMode;
  tenants: Tenant[];
  branches: Branch[];
  employees: Employee[];
  products: Product[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  invoices: SaleInvoice[];
  stockLedger: StockLedgerEntry[];
  returns: ReturnRecord[];
  refundApplications?: RefundApplication[];
  approvals: ApprovalRequest[];
  riskAlerts: RiskAlert[];
  syncOutbox: SyncOutboxEvent[];
  syncInboxProcessedIds: string[];
  auditEvents: AuditEvent[];
  damagedReports?: DamagedStockReport[];
  darkStoreChannels?: DarkStoreChannelConnection[];
  darkStoreOrders?: DarkStoreOrder[];
  sequenceCounters: Record<string, number>;
  processedIdempotencyKeys: Record<string, string>;
}
