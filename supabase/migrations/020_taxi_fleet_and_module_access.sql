-- 020: Taxi (car) fleet module + per-member module access (bikes / cars).
-- Run AFTER 019. Safe to re-run (IF NOT EXISTS everywhere).

-- ---------------------------------------------------------------------------
-- Module access: which dashboards each workspace member can open.
-- Existing members keep full access (default both).
-- ---------------------------------------------------------------------------
ALTER TABLE tenant_members
  ADD COLUMN IF NOT EXISTS modules TEXT[] NOT NULL DEFAULT ARRAY['bikes', 'cars']::TEXT[];

ALTER TABLE invitations
  ADD COLUMN IF NOT EXISTS modules TEXT[] NOT NULL DEFAULT ARRAY['bikes', 'cars']::TEXT[];

COMMENT ON COLUMN tenant_members.modules IS 'Dashboards this member may open: bikes, cars.';

-- ---------------------------------------------------------------------------
-- Cars (taxis)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cars (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  plate_number TEXT NOT NULL DEFAULT '',          -- taxi / private-hire licence plate number
  registration_number TEXT NOT NULL DEFAULT '',   -- vehicle registration ("car number")
  make TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  colour TEXT NOT NULL DEFAULT '',
  fuel_type TEXT NOT NULL DEFAULT 'hybrid'
    CHECK (fuel_type IN ('petrol', 'diesel', 'hybrid', 'electric', 'other')),
  reg_year INTEGER NOT NULL CHECK (reg_year BETWEEN 1990 AND 2100),
  reg_month INTEGER NOT NULL CHECK (reg_month BETWEEN 1 AND 12),
  max_age_years INTEGER NOT NULL DEFAULT 10 CHECK (max_age_years BETWEEN 1 AND 30),
  purchase_date DATE,
  purchase_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  residual_value NUMERIC(12, 2) NOT NULL DEFAULT 0,       -- expected resale / scrap value at end of licensed life
  default_weekly_rent NUMERIC(12, 2) NOT NULL DEFAULT 0,  -- used when no driver is assigned (projections)
  est_weekly_running_cost NUMERIC(12, 2),                 -- NULL = derive from cost history
  plate_expiry DATE,
  mot_expiry DATE,
  insurance_expiry DATE,
  mileage INTEGER,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'off_road', 'sold', 'retired')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cars_tenant_created ON cars (tenant_id, created_at DESC);

-- Driver assignments (who is renting the car, at what weekly rent, from when).
CREATE TABLE IF NOT EXISTS car_assignments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  car_id TEXT NOT NULL REFERENCES cars (id) ON DELETE CASCADE,
  driver_name TEXT NOT NULL DEFAULT '',
  driver_phone TEXT NOT NULL DEFAULT '',
  driver_email TEXT NOT NULL DEFAULT '',
  licence_number TEXT NOT NULL DEFAULT '',
  start_date DATE NOT NULL,
  end_date DATE,                                   -- NULL = current driver
  weekly_rent NUMERIC(12, 2) NOT NULL DEFAULT 0,
  deposit NUMERIC(12, 2) NOT NULL DEFAULT 0,
  deposit_returned BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_car_assignments_tenant_car ON car_assignments (tenant_id, car_id, start_date DESC);

-- Weekly rent collections.
CREATE TABLE IF NOT EXISTS car_payments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  car_id TEXT NOT NULL REFERENCES cars (id) ON DELETE CASCADE,
  assignment_id TEXT REFERENCES car_assignments (id) ON DELETE SET NULL,
  driver_name TEXT NOT NULL DEFAULT '',
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  paid_on DATE NOT NULL,
  method TEXT NOT NULL DEFAULT 'cash' CHECK (method IN ('cash', 'bank', 'card', 'other')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_car_payments_tenant_paid ON car_payments (tenant_id, paid_on DESC);
CREATE INDEX IF NOT EXISTS idx_car_payments_car ON car_payments (car_id);

-- Investment, repairs, maintenance and running expenses.
-- car_id NULL = fleet-wide overhead (office, accountant, …).
CREATE TABLE IF NOT EXISTS car_costs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  car_id TEXT REFERENCES cars (id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'expense'
    CHECK (type IN ('investment', 'repair', 'maintenance', 'expense')),
  category TEXT NOT NULL DEFAULT 'other',
  description TEXT NOT NULL DEFAULT '',
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  date DATE NOT NULL,
  vendor TEXT NOT NULL DEFAULT '',
  odometer INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_car_costs_tenant_date ON car_costs (tenant_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_car_costs_car ON car_costs (car_id);
