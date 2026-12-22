-- 022: Which rental week a taxi rent payment is for, so each week can be marked received on its own.
-- Run AFTER 021. Safe to re-run.

ALTER TABLE car_payments
  ADD COLUMN IF NOT EXISTS due_on DATE;

COMMENT ON COLUMN car_payments.due_on IS 'First day of the rental week this rent is for. NULL = goes to the oldest unpaid week.';

NOTIFY pgrst, 'reload schema';
