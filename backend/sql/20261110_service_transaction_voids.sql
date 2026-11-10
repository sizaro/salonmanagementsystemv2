-- Owner-authorised voiding for wrongly entered completed cash services.
--
-- A void preserves the service and its earning snapshots for audit evidence,
-- but excludes it from operational revenue and employee-payable calculations.
-- This migration is additive and does not alter historical financial values.

BEGIN;

ALTER TABLE service_transactions
  ADD COLUMN IF NOT EXISTS void_reason TEXT,
  ADD COLUMN IF NOT EXISTS voided_by INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;

ALTER TABLE employee_earnings
  ADD COLUMN IF NOT EXISTS void_reason TEXT,
  ADD COLUMN IF NOT EXISTS voided_by INTEGER REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;

-- The earlier appointment hardening constraint is replaced so future records
-- may have the explicit, audited `voided` lifecycle status.  NOT VALID keeps
-- the migration safe for any legacy rows with older status spellings.
ALTER TABLE service_transactions
  DROP CONSTRAINT IF EXISTS service_transactions_appointment_status_check;
ALTER TABLE service_transactions
  DROP CONSTRAINT IF EXISTS service_transactions_status_check;
ALTER TABLE service_transactions
  ADD CONSTRAINT service_transactions_status_check
  CHECK (status IS NULL OR status IN ('pending', 'confirmed', 'completed', 'cancelled', 'no_show', 'voided')) NOT VALID;

CREATE INDEX IF NOT EXISTS service_transactions_voided_idx
  ON service_transactions (salon_id, voided_at DESC)
  WHERE status = 'voided';

CREATE INDEX IF NOT EXISTS employee_earnings_active_finance_idx
  ON employee_earnings (salon_id, employee_id, earning_date DESC)
  WHERE voided_at IS NULL;

COMMIT;
