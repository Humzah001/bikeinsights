import { getSupabase } from "@/lib/supabase/server";
import { v4 as uuidv4 } from "uuid";
import type {
  Car,
  CarAssignment,
  CarCost,
  CarCostType,
  CarFleetData,
  CarFuelType,
  CarPayment,
  CarPaymentMethod,
  CarStatus,
} from "@/lib/car-types";

/** PostgREST: table or column missing (a taxi migration, 020 to 022, not applied yet). */
export function isCarTablesMissing(e: unknown): boolean {
  if (typeof e !== "object" || e === null) return false;
  const err = e as { code?: string; message?: string };
  if (err.code === "PGRST205" || err.code === "42P01") return true;
  const msg = String(err.message ?? "");
  return (
    /car(s|_assignments|_payments|_costs)/.test(msg) && (msg.includes("schema cache") || msg.includes("does not exist"))
  );
}

// ---------------------------------------------------------------------------
// Row mapping
// ---------------------------------------------------------------------------

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function dateOrNull(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  return String(v).slice(0, 10);
}

function iso(v: unknown): string {
  return v ? new Date(String(v)).toISOString() : new Date().toISOString();
}

const STATUSES: CarStatus[] = ["active", "off_road", "sold", "retired"];
const FUELS: CarFuelType[] = ["petrol", "diesel", "hybrid", "electric", "other"];
const METHODS: CarPaymentMethod[] = ["cash", "bank", "card", "other"];
const COST_TYPES: CarCostType[] = ["investment", "repair", "maintenance", "expense"];

function rowToCar(r: Record<string, unknown>): Car {
  return {
    id: String(r.id ?? ""),
    name: String(r.name ?? ""),
    plate_number: String(r.plate_number ?? ""),
    registration_number: String(r.registration_number ?? ""),
    make: String(r.make ?? ""),
    model: String(r.model ?? ""),
    colour: String(r.colour ?? ""),
    fuel_type: FUELS.includes(r.fuel_type as CarFuelType) ? (r.fuel_type as CarFuelType) : "other",
    reg_year: num(r.reg_year, new Date().getFullYear()),
    reg_month: num(r.reg_month, 1),
    max_age_years: num(r.max_age_years, 10),
    purchase_date: dateOrNull(r.purchase_date),
    purchase_price: num(r.purchase_price),
    residual_value: num(r.residual_value),
    default_weekly_rent: num(r.default_weekly_rent),
    est_weekly_running_cost: numOrNull(r.est_weekly_running_cost),
    yearly_plate_fee: num(r.yearly_plate_fee),
    plate_expiry: dateOrNull(r.plate_expiry),
    mot_expiry: dateOrNull(r.mot_expiry),
    insurance_expiry: dateOrNull(r.insurance_expiry),
    mileage: numOrNull(r.mileage),
    status: STATUSES.includes(r.status as CarStatus) ? (r.status as CarStatus) : "active",
    notes: String(r.notes ?? ""),
    created_at: iso(r.created_at),
  };
}

function rowToAssignment(r: Record<string, unknown>): CarAssignment {
  return {
    id: String(r.id ?? ""),
    car_id: String(r.car_id ?? ""),
    driver_name: String(r.driver_name ?? ""),
    driver_phone: String(r.driver_phone ?? ""),
    driver_email: String(r.driver_email ?? ""),
    licence_number: String(r.licence_number ?? ""),
    start_date: String(r.start_date ?? "").slice(0, 10),
    end_date: dateOrNull(r.end_date),
    weekly_rent: num(r.weekly_rent),
    deposit: num(r.deposit),
    deposit_returned: Boolean(r.deposit_returned),
    notes: String(r.notes ?? ""),
    created_at: iso(r.created_at),
  };
}

function rowToPayment(r: Record<string, unknown>): CarPayment {
  return {
    id: String(r.id ?? ""),
    car_id: String(r.car_id ?? ""),
    assignment_id: r.assignment_id ? String(r.assignment_id) : null,
    driver_name: String(r.driver_name ?? ""),
    amount: num(r.amount),
    paid_on: String(r.paid_on ?? "").slice(0, 10),
    due_on: dateOrNull(r.due_on),
    method: METHODS.includes(r.method as CarPaymentMethod) ? (r.method as CarPaymentMethod) : "other",
    notes: String(r.notes ?? ""),
    created_at: iso(r.created_at),
  };
}

function rowToCost(r: Record<string, unknown>): CarCost {
  return {
    id: String(r.id ?? ""),
    car_id: r.car_id ? String(r.car_id) : null,
    type: COST_TYPES.includes(r.type as CarCostType) ? (r.type as CarCostType) : "expense",
    category: String(r.category ?? "other"),
    description: String(r.description ?? ""),
    amount: num(r.amount),
    date: String(r.date ?? "").slice(0, 10),
    vendor: String(r.vendor ?? ""),
    odometer: numOrNull(r.odometer),
    notes: String(r.notes ?? ""),
    created_at: iso(r.created_at),
  };
}

// ---------------------------------------------------------------------------
// Input sanitising (API bodies → DB rows)
// ---------------------------------------------------------------------------

function str(v: unknown, max = 500): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function money(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(Math.min(n, 99_999_999) * 100) / 100;
}

function moneyOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  return money(v);
}

function intOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function isoDateOrNull(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
}

export type CarInputError = { error: string };

/** Validates + normalises a car body. `partial` allows omitted fields (PATCH). */
export function parseCarInput(body: Record<string, unknown>, partial = false): Record<string, unknown> | CarInputError {
  const out: Record<string, unknown> = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);

  for (const k of ["name", "plate_number", "registration_number", "make", "model", "colour"] as const) {
    if (!partial || has(k)) out[k] = str(body[k], 120);
  }
  if (!partial || has("registration_number")) {
    out.registration_number = String(out.registration_number ?? "").toUpperCase();
  }
  if (!partial || has("plate_number")) {
    out.plate_number = String(out.plate_number ?? "").toUpperCase();
  }
  if (!partial || has("notes")) out.notes = str(body.notes, 4000);

  if (!partial || has("fuel_type")) {
    out.fuel_type = FUELS.includes(body.fuel_type as CarFuelType) ? body.fuel_type : "hybrid";
  }
  if (!partial || has("status")) {
    out.status = STATUSES.includes(body.status as CarStatus) ? body.status : "active";
  }

  if (!partial || has("reg_year")) {
    const y = Math.floor(Number(body.reg_year));
    if (!Number.isFinite(y) || y < 1990 || y > 2100)
      return { error: "Registration year must be between 1990 and 2100." };
    out.reg_year = y;
  }
  if (!partial || has("reg_month")) {
    const m = Math.floor(Number(body.reg_month));
    if (!Number.isFinite(m) || m < 1 || m > 12) return { error: "Registration month must be 1–12." };
    out.reg_month = m;
  }
  if (!partial || has("max_age_years")) {
    const raw = body.max_age_years;
    const a = raw === undefined || raw === "" || raw === null ? 10 : Math.floor(Number(raw));
    if (!Number.isFinite(a) || a < 1 || a > 30) return { error: "Max licensed age must be 1–30 years." };
    out.max_age_years = a;
  }

  for (const k of ["purchase_price", "residual_value", "default_weekly_rent"] as const) {
    if (!partial || has(k)) out[k] = money(body[k]);
  }
  if (!partial || has("est_weekly_running_cost"))
    out.est_weekly_running_cost = moneyOrNull(body.est_weekly_running_cost);
  // Only written when sent, so cars can still be saved before migration 021 is applied.
  if (has("yearly_plate_fee")) out.yearly_plate_fee = money(body.yearly_plate_fee);
  if (!partial || has("mileage")) out.mileage = intOrNull(body.mileage);

  for (const k of ["purchase_date", "plate_expiry", "mot_expiry", "insurance_expiry"] as const) {
    if (!partial || has(k)) out[k] = isoDateOrNull(body[k]);
  }

  if (!partial && !String(out.name ?? "").trim() && !String(out.registration_number ?? "").trim()) {
    return { error: "Give the car a name or registration number." };
  }
  return out;
}

export function parseAssignmentInput(body: Record<string, unknown>): Record<string, unknown> | CarInputError {
  const driver_name = str(body.driver_name, 160);
  if (!driver_name) return { error: "Driver name is required." };
  const start_date = isoDateOrNull(body.start_date);
  if (!start_date) return { error: "Start date is required." };
  const weekly_rent = money(body.weekly_rent);
  if (!(weekly_rent > 0)) return { error: "Weekly rent must be greater than zero." };
  return {
    driver_name,
    driver_phone: str(body.driver_phone, 40),
    driver_email: str(body.driver_email, 160).toLowerCase(),
    licence_number: str(body.licence_number, 60).toUpperCase(),
    start_date,
    weekly_rent,
    deposit: money(body.deposit),
    notes: str(body.notes, 2000),
  };
}

export function parsePaymentInput(body: Record<string, unknown>): Record<string, unknown> | CarInputError {
  const car_id = str(body.car_id, 80);
  if (!car_id) return { error: "Select a car." };
  const amount = money(body.amount);
  if (!(amount > 0)) return { error: "Amount must be greater than zero." };
  const paid_on = isoDateOrNull(body.paid_on);
  if (!paid_on) return { error: "Payment date is required." };
  return {
    car_id,
    amount,
    paid_on,
    method: METHODS.includes(body.method as CarPaymentMethod) ? body.method : "cash",
    notes: str(body.notes, 1000),
  };
}

export function parseCostInput(
  body: Record<string, unknown>,
  partial = false,
): Record<string, unknown> | CarInputError {
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k);
  const out: Record<string, unknown> = {};
  if (!partial || has("car_id")) {
    const id = str(body.car_id, 80);
    out.car_id = id && id !== "fleet" ? id : null;
  }
  if (!partial || has("type")) {
    if (!COST_TYPES.includes(body.type as CarCostType)) return { error: "Choose a cost type." };
    out.type = body.type;
  }
  if (!partial || has("category")) out.category = str(body.category, 60) || "other";
  if (!partial || has("description")) {
    out.description = str(body.description, 500);
    if (!out.description) return { error: "Description is required." };
  }
  if (!partial || has("amount")) {
    out.amount = money(body.amount);
    if (!((out.amount as number) > 0)) return { error: "Amount must be greater than zero." };
  }
  if (!partial || has("date")) {
    out.date = isoDateOrNull(body.date);
    if (!out.date) return { error: "Date is required." };
  }
  if (!partial || has("vendor")) out.vendor = str(body.vendor, 160);
  if (!partial || has("odometer")) out.odometer = intOrNull(body.odometer);
  if (!partial || has("notes")) out.notes = str(body.notes, 2000);
  return out;
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export async function getCarFleetData(tenantId: string): Promise<CarFleetData> {
  const sb = getSupabase();
  const [cars, assignments, payments, costs] = await Promise.all([
    sb.from("cars").select("*").eq("tenant_id", tenantId).order("created_at", { ascending: false }),
    sb.from("car_assignments").select("*").eq("tenant_id", tenantId).order("start_date", { ascending: false }),
    sb.from("car_payments").select("*").eq("tenant_id", tenantId).order("paid_on", { ascending: false }),
    sb.from("car_costs").select("*").eq("tenant_id", tenantId).order("date", { ascending: false }),
  ]);
  for (const res of [cars, assignments, payments, costs]) {
    if (res.error) throw res.error;
  }
  return {
    cars: (cars.data ?? []).map((r) => rowToCar(r as Record<string, unknown>)),
    assignments: (assignments.data ?? []).map((r) => rowToAssignment(r as Record<string, unknown>)),
    payments: (payments.data ?? []).map((r) => rowToPayment(r as Record<string, unknown>)),
    costs: (costs.data ?? []).map((r) => rowToCost(r as Record<string, unknown>)),
  };
}

export async function getCars(tenantId: string): Promise<Car[]> {
  const { data, error } = await getSupabase()
    .from("cars")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => rowToCar(r as Record<string, unknown>));
}

export async function getCarById(tenantId: string, id: string): Promise<Car | null> {
  const { data, error } = await getSupabase()
    .from("cars")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data ? rowToCar(data as Record<string, unknown>) : null;
}

export async function createCar(tenantId: string, fields: Record<string, unknown>): Promise<Car> {
  const id = `car-${uuidv4().slice(0, 8)}`;
  const { data, error } = await getSupabase()
    .from("cars")
    .insert({ ...fields, id, tenant_id: tenantId })
    .select()
    .single();
  if (error) throw error;
  return rowToCar(data as Record<string, unknown>);
}

export async function updateCar(tenantId: string, id: string, fields: Record<string, unknown>): Promise<Car> {
  const { data, error } = await getSupabase()
    .from("cars")
    .update(fields)
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return rowToCar(data as Record<string, unknown>);
}

export async function deleteCar(tenantId: string, id: string): Promise<void> {
  const { error } = await getSupabase().from("cars").delete().eq("tenant_id", tenantId).eq("id", id);
  if (error) throw error;
}

// Assignments ---------------------------------------------------------------

export async function getAssignmentsForCar(tenantId: string, carId: string): Promise<CarAssignment[]> {
  const { data, error } = await getSupabase()
    .from("car_assignments")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("car_id", carId)
    .order("start_date", { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => rowToAssignment(r as Record<string, unknown>));
}

export async function createAssignment(
  tenantId: string,
  carId: string,
  fields: Record<string, unknown>,
): Promise<CarAssignment> {
  const id = `drv-${uuidv4().slice(0, 8)}`;
  const { data, error } = await getSupabase()
    .from("car_assignments")
    .insert({ ...fields, id, tenant_id: tenantId, car_id: carId, end_date: null })
    .select()
    .single();
  if (error) throw error;
  return rowToAssignment(data as Record<string, unknown>);
}

export async function updateAssignment(
  tenantId: string,
  id: string,
  fields: Partial<Omit<CarAssignment, "id" | "car_id" | "created_at">>,
): Promise<CarAssignment> {
  const { data, error } = await getSupabase()
    .from("car_assignments")
    .update(fields)
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return rowToAssignment(data as Record<string, unknown>);
}

export async function deleteAssignment(tenantId: string, id: string): Promise<void> {
  const { error } = await getSupabase().from("car_assignments").delete().eq("tenant_id", tenantId).eq("id", id);
  if (error) throw error;
}

// Payments ------------------------------------------------------------------

export async function createPayment(tenantId: string, fields: Record<string, unknown>): Promise<CarPayment> {
  const id = `cpay-${uuidv4().slice(0, 8)}`;
  const { data, error } = await getSupabase()
    .from("car_payments")
    .insert({ ...fields, id, tenant_id: tenantId })
    .select()
    .single();
  if (error) throw error;
  return rowToPayment(data as Record<string, unknown>);
}

export async function getPaymentsForAssignment(tenantId: string, assignmentId: string): Promise<CarPayment[]> {
  const { data, error } = await getSupabase()
    .from("car_payments")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("assignment_id", assignmentId);
  if (error) throw error;
  return (data ?? []).map((r) => rowToPayment(r as Record<string, unknown>));
}

export async function renamePaymentsDriver(tenantId: string, assignmentId: string, driverName: string): Promise<void> {
  const { error } = await getSupabase()
    .from("car_payments")
    .update({ driver_name: driverName })
    .eq("tenant_id", tenantId)
    .eq("assignment_id", assignmentId);
  if (error) throw error;
}

export async function deletePayment(tenantId: string, id: string): Promise<void> {
  const { error } = await getSupabase().from("car_payments").delete().eq("tenant_id", tenantId).eq("id", id);
  if (error) throw error;
}

// Costs ---------------------------------------------------------------------

export async function createCost(tenantId: string, fields: Record<string, unknown>): Promise<CarCost> {
  const id = `ccost-${uuidv4().slice(0, 8)}`;
  const { data, error } = await getSupabase()
    .from("car_costs")
    .insert({ ...fields, id, tenant_id: tenantId })
    .select()
    .single();
  if (error) throw error;
  return rowToCost(data as Record<string, unknown>);
}

export async function updateCost(tenantId: string, id: string, fields: Record<string, unknown>): Promise<CarCost> {
  const { data, error } = await getSupabase()
    .from("car_costs")
    .update(fields)
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return rowToCost(data as Record<string, unknown>);
}

export async function deleteCost(tenantId: string, id: string): Promise<void> {
  const { error } = await getSupabase().from("car_costs").delete().eq("tenant_id", tenantId).eq("id", id);
  if (error) throw error;
}
