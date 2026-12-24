-- NexBill Retail OS — Core PostgreSQL Multi-Tenant Schema & Row-Level Security
-- Target: Cloud SQL PostgreSQL (asia-south1) & Local Store Gateway PostgreSQL
-- Rules:
--   1. All monetary values stored strictly as BIGINT integer paise (never FLOAT/NUMERIC money).
--   2. Composite (tenant_id, id) foreign keys enforce hard cross-tenant relational boundaries.
--   3. stock_ledger and audit_events are append-only; completed sales are never deleted.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. TENANTS & BRANCHES
CREATE TABLE tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  legal_name TEXT NOT NULL,
  gstin TEXT NOT NULL UNIQUE,
  plan TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE branches (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  gateway_host TEXT NOT NULL,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, code)
);

-- 2. CATALOGUE & STOCK BALANCES
CREATE TABLE products (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  barcode TEXT NOT NULL,
  name TEXT NOT NULL,
  hsn_code TEXT NOT NULL,
  gst_rate_pct SMALLINT NOT NULL CHECK (gst_rate_pct IN (0, 5, 12, 18, 28)),
  mrp_paise BIGINT NOT NULL CHECK (mrp_paise >= 0),
  selling_price_paise BIGINT NOT NULL CHECK (selling_price_paise >= 0),
  price_version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, branch_id, sku),
  UNIQUE (tenant_id, branch_id, barcode),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)
);

CREATE TABLE stock_balances (
  tenant_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  qty_on_hand INTEGER NOT NULL CHECK (qty_on_hand >= 0),
  reorder_level INTEGER NOT NULL DEFAULT 5,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, branch_id, product_id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);

-- 3. CHECKOUT, INVOICES & PAYMENTS (NON-DELETABLE)
CREATE TABLE sales (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  counter_id TEXT NOT NULL,
  invoice_number TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  taxable_total_paise BIGINT NOT NULL CHECK (taxable_total_paise >= 0),
  cgst_total_paise BIGINT NOT NULL CHECK (cgst_total_paise >= 0),
  sgst_total_paise BIGINT NOT NULL CHECK (sgst_total_paise >= 0),
  grand_total_paise BIGINT NOT NULL CHECK (grand_total_paise >= 0),
  status TEXT NOT NULL CHECK (status IN ('COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED')),
  created_offline BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, branch_id, invoice_number),
  UNIQUE (tenant_id, idempotency_key),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id)
);

CREATE TABLE payment_attempts (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  sale_id TEXT NOT NULL,
  method TEXT NOT NULL,
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  provider_ref TEXT NOT NULL,
  razorpay_order_id TEXT,
  webhook_event_id TEXT,
  signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL CHECK (status IN ('VERIFIED', 'PENDING_RECONCILIATION', 'FAILED', 'REFUNDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, provider_ref),
  FOREIGN KEY (tenant_id, sale_id) REFERENCES sales(tenant_id, id)
);

-- 4. APPEND-ONLY STOCK LEDGER & AUDIT EVENTS
CREATE TABLE stock_ledger (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  delta_qty INTEGER NOT NULL,
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  reason TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)
);

CREATE TABLE audit_events (
  id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_ref TEXT NOT NULL,
  integrity_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, id)
);

-- 5. OFFLINE TRANSACTIONAL OUTBOX & DEDUPLICATION INBOX
CREATE TABLE sync_outbox (
  event_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  sequence_no BIGINT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING_OUTBOX', 'IN_FLIGHT', 'SYNCED_CLOUD')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  synced_at TIMESTAMPTZ,
  PRIMARY KEY (tenant_id, event_id)
);

CREATE TABLE sync_inbox (
  tenant_id TEXT NOT NULL,
  external_event_id TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, external_event_id)
);

-- 6. ROW-LEVEL SECURITY (DEFENSE IN DEPTH)
ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_outbox ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_sales ON sales
  USING (tenant_id = current_setting('app.current_tenant_id', TRUE));

CREATE POLICY tenant_isolation_products ON products
  USING (tenant_id = current_setting('app.current_tenant_id', TRUE));

CREATE POLICY tenant_isolation_stock ON stock_balances
  USING (tenant_id = current_setting('app.current_tenant_id', TRUE));

CREATE POLICY tenant_isolation_ledger ON stock_ledger
  USING (tenant_id = current_setting('app.current_tenant_id', TRUE));

CREATE POLICY tenant_isolation_audit ON audit_events
  USING (tenant_id = current_setting('app.current_tenant_id', TRUE));
