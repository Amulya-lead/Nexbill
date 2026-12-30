-- NexBill Retail OS — Production RLS Hardening Migration
-- Apply this in Supabase SQL Editor when running server/store-api.cjs with SUPABASE_SERVICE_ROLE_KEY
-- so public browser anon keys can never read encrypted credential hashes or store records directly.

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
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS nexbill_workspace_all ON public.%I', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', tbl);
    EXECUTE format(
      'CREATE POLICY nexbill_service_only ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
      tbl
    );
  END LOOP;
END $$;
