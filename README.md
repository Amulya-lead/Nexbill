# NexBill — Cloud-Connected, Offline-Capable Retail Operating System

> *“Calm counters build loyal crowds; honest ledgers build lasting empires.”*

NexBill is a multi-tenant, offline-capable Retail Operating System built around a **burnt-orange & midnight-navy** visual design system harmonized with the NexBill brand emblem on a soothing warm alabaster canvas (`#FAF6F2`).

## Key Implemented Capabilities

- **Integer-Paise Billing & GST Engine (`src/core/money.ts`)**: All prices, discounts, CGST/SGST splits, and cash change amounts are computed in integer paise (`₹` formatted via `formatINR`), preventing floating-point rounding bugs.
- **Idempotent Checkout & Atomic Stock Locking (`src/core/retailStore.ts`)**:
  - Every checkout generates an `idempotencyKey` to prevent double billing on retries.
  - Concurrent sibling counter race simulation (`CTR-02 Race`) demonstrates atomic stock reservation preventing overselling.
  - Opening two browser tabs shares Local Store Gateway state via `BroadcastChannel` + `localStorage`.
- **Offline-First 3-Layer Policy (`src/components/OfflineSyncWorkspace.tsx`)**:
  - Toggle **Online (Cloud SQL Mumbai)** vs **Offline Gateway Mode** at any time.
  - Cash sales and local stock deductions continue cleanly; offline Razorpay UPI payments stay in `PENDING_RECONCILIATION` until HMAC signature verification succeeds.
  - Transactional outbox drains events cleanly when connectivity returns.
- **Non-Destructive Returns, Procurement & Risk Guard (`src/components/PaymentsRiskWorkspace.tsx`, `src/components/InventoryProcurementWorkspace.tsx`)**:
  - Completed sales are never hard-deleted; returns issue reversal records and `RETURN_RESTOCK` entries in the append-only stock ledger.
  - Purchase orders & Goods Receipts (`GRN`) increment stock atomically.
  - Manager approval PIN overrides and Risk Guard anomaly review queue.
- **PostgreSQL Multi-Tenant Schema & RLS (`database/migrations/001_nexbill_core_schema.sql`)** and **Windows Electron Shell (`electron/main.cjs`)**.

## Store, Credential & Supabase Cloud Sync

1. Run [002_supabase_cloud_sync.sql](database/migrations/002_supabase_cloud_sync.sql) once inside your Supabase Dashboard **SQL Editor**.
2. Open [.env](.env) (copied from [.env.example](.env.example)) and paste your `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. Start the local sync API (`npm run store:api`, port `4310`), standalone Admin Portal (`npm run admin:web`, port `5174`), and Retail OS (`npm run dev`, port `5173`) — changes mirror live to your Supabase PostgreSQL database while keeping offline local billing resilient.
4. Sign into the **Standalone Admin Portal** (`superadmin@nexbill.app` / `NexAdmin@2026`) to create stores, branches, and staff credentials, then sign into **NexBill Retail OS** with your Admin-issued account.

## Running Locally

```bash
npm install
npm run test
npm run store:api   # Shared store sync API (port 4310)
npm run dev         # Retail OS Portal (port 5173)
npm run admin:web   # Standalone Admin Portal (port 5174)
```
