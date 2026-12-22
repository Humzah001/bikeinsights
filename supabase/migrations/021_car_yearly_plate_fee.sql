-- 021: Yearly taxi plate fee per car (used in the lifetime forecast).
-- Run AFTER 020. Safe to re-run.

ALTER TABLE cars
  ADD COLUMN IF NOT EXISTS yearly_plate_fee NUMERIC(12, 2) NOT NULL DEFAULT 0;

COMMENT ON COLUMN cars.yearly_plate_fee IS 'Taxi plate renewal fee paid every year; due on plate_expiry.';

NOTIFY pgrst, 'reload schema';
