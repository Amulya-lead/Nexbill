-- NexBill Retail OS — Complete Supabase Cloud Sync Migration
-- Run this entire script once inside: Supabase Dashboard -> SQL Editor -> New Query

-- 1. Normalized Relational Tables (visible directly in Supabase Table Editor)
CREATE TABLE IF NOT EXISTS public.nexbill_tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  legal_name TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL DEFAULT 'MULTI_BRANCH_SAAS',
  city TEXT NOT NULL DEFAULT '',
  manager_approval_pin TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.nexbill_branches (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.nexbill_tenants(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  gateway_host TEXT NOT NULL DEFAULT '',
  active_counters INTEGER NOT NULL DEFAULT 2,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.nexbill_employees (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.nexbill_tenants(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES public.nexbill_branches(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT,
  password TEXT,
  shift_pin TEXT,
  role TEXT NOT NULL,
  shift_code TEXT NOT NULL DEFAULT '',
  max_discount_pct INTEGER NOT NULL DEFAULT 0,
  offline_pin_authorized BOOLEAN NOT NULL DEFAULT FALSE,
  shift_opened_at TEXT NOT NULL DEFAULT '',
  opening_float_paise BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.nexbill_products (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.nexbill_tenants(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES public.nexbill_branches(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  barcode TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'Unit',
  hsn_code TEXT NOT NULL DEFAULT '2106',
  gst_rate_pct SMALLINT NOT NULL DEFAULT 5,
  mrp_paise BIGINT NOT NULL DEFAULT 0,
  selling_price_paise BIGINT NOT NULL DEFAULT 0,
  cost_price_paise BIGINT NOT NULL DEFAULT 0,
  price_version INTEGER NOT NULL DEFAULT 1,
  stock_qty INTEGER NOT NULL DEFAULT 0,
  reorder_level INTEGER NOT NULL DEFAULT 5,
  batch_no TEXT NOT NULL DEFAULT 'CURRENT',
  expiry_date TEXT NOT NULL DEFAULT '2027-12-31',
  supplier_id TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.nexbill_sales (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.nexbill_tenants(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES public.nexbill_branches(id) ON DELETE CASCADE,
  counter_id TEXT NOT NULL DEFAULT 'CTR-01',
  invoice_number TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  cashier_id TEXT NOT NULL DEFAULT '',
  cashier_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT,
  taxable_total_paise BIGINT NOT NULL DEFAULT 0,
  cgst_total_paise BIGINT NOT NULL DEFAULT 0,
  sgst_total_paise BIGINT NOT NULL DEFAULT 0,
  grand_total_paise BIGINT NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  status TEXT NOT NULL,
  created_offline BOOLEAN NOT NULL DEFAULT FALSE,
  lines_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.nexbill_stock_ledger (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES public.nexbill_tenants(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES public.nexbill_branches(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  sku TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL,
  delta_qty INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  reason TEXT NOT NULL,
  reference_id TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Scoped Cloud Sync Store (keeps Admin Directory & Retail POS operations synchronized cleanly)
CREATE TABLE IF NOT EXISTS public.nexbill_store_sync (
  scope_key TEXT PRIMARY KEY,
  state_json JSONB NOT NULL,
  version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Row-Level Security Policies (enabled cleanly with explicit access for the NexBill workspace)
ALTER TABLE public.nexbill_tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexbill_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexbill_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexbill_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexbill_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexbill_stock_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nexbill_store_sync ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'nexbill_tenants',
    'nexbill_branches',
    'nexbill_employees',
    'nexbill_products',
    'nexbill_sales',
    'nexbill_stock_ledger',
    'nexbill_store_sync'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS nexbill_workspace_all ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY nexbill_workspace_all ON public.%I FOR ALL TO anon, authenticated USING (true) WITH CHECK (true)',
      tbl
    );
  END LOOP;
END $$;
