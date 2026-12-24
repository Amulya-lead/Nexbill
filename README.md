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
  - Manager approval PIN overrides (`1234` in Demo Mart) and Risk Guard anomaly review queue.
- **PostgreSQL Multi-Tenant Schema & RLS (`database/migrations/001_nexbill_core_schema.sql`)** and **Windows Electron Shell (`electron/main.cjs`)**.

## Demo Credentials (Ready Out of the Box)

### Retail OS Portal (`http://localhost:5173`)
| Role | Username / Email | Password | Cashier Counter PIN (`DEM1`) |
| --- | --- | --- | --- |
| Demo Store Owner | `demo` (or `demo@nexbill.app`) | `demo123` | `1111` |
| Demo Cashier | `cashier` (or `cashier@nexbill.app`) | `cashier123` | `2222` |

Starter scannable demo barcodes in `NexBill Demo Mart`: `8901001` – `8901006`, plus inline **Quick-Add** in POS for any new barcode.

### Standalone Admin Portal (`http://localhost:5174`)
- **Email**: `superadmin@nexbill.app`
- **Password**: `NexAdmin@2026`

## Running Locally

```bash
npm install
npm run test
npm run store:api   # Shared store sync API (port 4310)
npm run dev         # Retail OS Portal (port 5173)
npm run admin:web   # Standalone Admin Portal (port 5174)
```
