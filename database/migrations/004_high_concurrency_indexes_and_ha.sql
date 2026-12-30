-- NexBill Retail OS — High-Concurrency Indexes, Deadlock-Free Stock Deduction & HA Tuning
-- Target: Cloud SQL PostgreSQL 16 (Regional HA) & Supabase PostgreSQL

-- 1. High-throughput multi-tenant composite indexes (zero full-table scans under heavy load)
CREATE INDEX IF NOT EXISTS idx_products_tenant_branch_barcode
  ON products (tenant_id, branch_id, barcode);

CREATE INDEX IF NOT EXISTS idx_stock_balances_low_stock
  ON stock_balances (tenant_id, branch_id, qty_on_hand)
  WHERE qty_on_hand <= reorder_level;

CREATE INDEX IF NOT EXISTS idx_sales_tenant_branch_created
  ON sales (tenant_id, branch_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_ledger_tenant_branch_created
  ON stock_ledger (tenant_id, branch_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sync_outbox_pending
  ON sync_outbox (tenant_id, sequence_no)
  WHERE status <> 'SYNCED_CLOUD';

-- Cloud Sync Mirror Indexes (002 schema)
CREATE INDEX IF NOT EXISTS idx_nb_products_tenant_branch_barcode
  ON public.nexbill_products (tenant_id, branch_id, barcode);

CREATE INDEX IF NOT EXISTS idx_nb_sales_tenant_branch_created
  ON public.nexbill_sales (tenant_id, branch_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nb_employees_tenant_email
  ON public.nexbill_employees (tenant_id, lower(email));

CREATE INDEX IF NOT EXISTS idx_nb_stock_ledger_tenant_created
  ON public.nexbill_stock_ledger (tenant_id, created_at DESC);

-- 2. Single-roundtrip atomic stock deduction (prevents overselling & lock deadlocks)
CREATE OR REPLACE FUNCTION public.nexbill_atomic_deduct_stock(
  p_tenant_id TEXT,
  p_branch_id TEXT,
  p_product_id TEXT,
  p_qty INTEGER
)
RETURNS TABLE(ok BOOLEAN, new_qty INTEGER)
LANGUAGE plpgsql
AS $$
DECLARE
  v_after INTEGER;
BEGIN
  IF p_qty IS NULL OR p_qty <= 0 THEN
    RETURN QUERY SELECT FALSE, -1;
    RETURN;
  END IF;

  UPDATE stock_balances
  SET qty_on_hand = qty_on_hand - p_qty,
      updated_at = NOW()
  WHERE tenant_id = p_tenant_id
    AND branch_id = p_branch_id
    AND product_id = p_product_id
    AND qty_on_hand >= p_qty
  RETURNING qty_on_hand INTO v_after;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, -1;
  ELSE
    RETURN QUERY SELECT TRUE, v_after;
  END IF;
END;
$$;

-- 3. Aggressive autovacuum for high-churn operational tables to prevent bloat/stalls
ALTER TABLE IF EXISTS stock_balances SET (
  autovacuum_vacuum_scale_factor = 0.05,
  autovacuum_analyze_scale_factor = 0.02,
  fillfactor = 80
);

ALTER TABLE IF EXISTS sales SET (
  autovacuum_vacuum_scale_factor = 0.05,
  autovacuum_analyze_scale_factor = 0.02
);

ALTER TABLE IF EXISTS public.nexbill_products SET (
  autovacuum_vacuum_scale_factor = 0.05,
  fillfactor = 85
);
