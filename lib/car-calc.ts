/**
 * Taxi fleet maths: licensed life, driver arrears, running costs, and lifetime projections.
 * Pure functions (no I/O) so they run on the server and in client components for instant filtering.
 */
import {
  addDays,
  addMonths,
  addYears,
  differenceInCalendarDays,
  differenceInCalendarMonths,
  endOfMonth,
  format,
  parseISO,
  startOfDay,
  startOfMonth,
} from "date-fns";
import type { Car, CarAssignment, CarCost, CarFleetData, CarPayment } from "@/lib/car-types";

export interface ProjectionScenario {
  /** % of remaining weeks the car is expected to be rented out (gaps between drivers, off-road time). */
  occupancyPct: number;
  /** Change applied to current weekly rents (e.g. +5 = 5% rent rise). */
  rentChangePct: number;
  /** Yearly increase in running costs (compounding). */
  costInflationPct: number;
}

export const DEFAULT_SCENARIO: ProjectionScenario = {
  occupancyPct: 90,
  rentChangePct: 0,
  costInflationPct: 3,
};

/** Minimum history before a car's own cost history is trusted for its weekly running cost. */
const MIN_HISTORY_WEEKS = 8;

export function toDate(s: string): Date {
  return startOfDay(parseISO(s));
}

export function inRange(dateStr: string, start: Date | null, end: Date | null): boolean {
  if (!dateStr) return false;
  const d = toDate(dateStr);
  if (start && d < start) return false;
  if (end && d > end) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Licensed life
// ---------------------------------------------------------------------------

export function carRegistrationDate(car: Pick<Car, "reg_year" | "reg_month">): Date {
  return new Date(car.reg_year, car.reg_month - 1, 1);
}

/** Last day the car may work as a taxi: registration month + max age (e.g. Mar 2021 + 10y → Mar 2031). */
export function carLicenceEndDate(car: Pick<Car, "reg_year" | "reg_month" | "max_age_years">): Date {
  return addYears(carRegistrationDate(car), car.max_age_years);
}

export function formatMonthsSpan(totalMonths: number): string {
  const m = Math.max(0, Math.round(totalMonths));
  const y = Math.floor(m / 12);
  const r = m % 12;
  if (y === 0) return `${r}m`;
  if (r === 0) return `${y}y`;
  return `${y}y ${r}m`;
}

export function carLifeStatus(car: Car, asOf: Date) {
  const reg = carRegistrationDate(car);
  const end = carLicenceEndDate(car);
  const totalMonths = Math.max(1, differenceInCalendarMonths(end, reg));
  const usedMonths = Math.min(totalMonths, Math.max(0, differenceInCalendarMonths(asOf, reg)));
  const monthsLeft = Math.max(0, differenceInCalendarMonths(end, asOf));
  const weeksLeft = Math.max(0, Math.floor(differenceInCalendarDays(end, asOf) / 7));
  return {
    registered: reg,
    licenceEnd: end,
    ageMonths: usedMonths,
    monthsLeft,
    weeksLeft,
    pctUsed: Math.round((usedMonths / totalMonths) * 100),
    expired: end <= asOf,
  };
}

// ---------------------------------------------------------------------------
// Drivers & arrears
// ---------------------------------------------------------------------------

export function assignmentsForCar(assignments: CarAssignment[], carId: string): CarAssignment[] {
  return assignments.filter((a) => a.car_id === carId).sort((a, b) => b.start_date.localeCompare(a.start_date));
}

/** Driver renting the car on `asOf` (latest start wins). */
export function currentAssignment(assignments: CarAssignment[], carId: string, asOf: Date): CarAssignment | null {
  return (
    assignmentsForCar(assignments, carId).find((a) => {
      const s = toDate(a.start_date);
      if (s > asOf) return false;
      return a.end_date == null || toDate(a.end_date) >= asOf;
    }) ?? null
  );
}

/** Assignment a payment on `paidOn` belongs to (used when recording rent). */
export function assignmentForPaymentDate(
  assignments: CarAssignment[],
  carId: string,
  paidOn: string,
): CarAssignment | null {
  const d = toDate(paidOn);
  const forCar = assignmentsForCar(assignments, carId);
  return (
    forCar.find((a) => toDate(a.start_date) <= d && (a.end_date == null || toDate(a.end_date) >= d)) ??
    forCar.find((a) => a.end_date == null) ??
    forCar.find((a) => toDate(a.start_date) <= d) ??
    null
  );
}

/** Rent is due weekly in advance: week 1 on the start date, week 2 seven days later, … */
export function weeksDue(a: Pick<CarAssignment, "start_date" | "end_date">, asOf: Date): number {
  const start = toDate(a.start_date);
  if (start > asOf) return 0;
  const endBound = a.end_date ? new Date(Math.min(toDate(a.end_date).getTime(), asOf.getTime())) : asOf;
  if (endBound < start) return 0;
  return Math.floor(differenceInCalendarDays(endBound, start) / 7) + 1;
}

export interface DriverLedger {
  assignment: CarAssignment;
  weeksDue: number;
  expected: number;
  paid: number;
  /** Positive = driver owes; negative = paid ahead. */
  balance: number;
  weeksBehind: number;
  lastPaidOn: string | null;
  nextDueDate: string | null;
}

export function driverLedger(a: CarAssignment, payments: CarPayment[], asOf: Date): DriverLedger {
  const mine = payments.filter((p) => p.assignment_id === a.id);
  const paid = mine.reduce((s, p) => s + p.amount, 0);
  const wd = weeksDue(a, asOf);
  const expected = wd * a.weekly_rent;
  const balance = Math.round((expected - paid) * 100) / 100;
  const lastPaidOn = mine.reduce<string | null>((m, p) => (m == null || p.paid_on > m ? p.paid_on : m), null);
  const ended = a.end_date != null && toDate(a.end_date) < asOf;
  const nextDue = ended ? null : format(addDays(toDate(a.start_date), Math.max(wd, 0) * 7), "yyyy-MM-dd");
  return {
    assignment: a,
    weeksDue: wd,
    expected,
    paid,
    balance,
    weeksBehind: a.weekly_rent > 0 ? Math.max(0, balance) / a.weekly_rent : 0,
    lastPaidOn,
    nextDueDate: nextDue,
  };
}

// ---------------------------------------------------------------------------
// Costs
// ---------------------------------------------------------------------------

export function isOperatingCost(c: CarCost): boolean {
  return c.type !== "investment";
}

/** When the car started costing/earning money for us. */
export function carServiceStart(car: Car, data: CarFleetData): Date {
  if (car.purchase_date) return toDate(car.purchase_date);
  const candidates: number[] = [new Date(car.created_at).getTime()];
  for (const a of data.assignments) if (a.car_id === car.id) candidates.push(toDate(a.start_date).getTime());
  for (const c of data.costs) if (c.car_id === car.id) candidates.push(toDate(c.date).getTime());
  for (const p of data.payments) if (p.car_id === car.id) candidates.push(toDate(p.paid_on).getTime());
  return startOfDay(new Date(Math.min(...candidates)));
}

export type RunningCostSource = "manual" | "history" | "fleet_average" | "none";

function historicalWeeklyCost(car: Car, data: CarFleetData, asOf: Date): { value: number; weeks: number } {
  const start = carServiceStart(car, data);
  const weeks = Math.max(0, differenceInCalendarDays(asOf, start) / 7);
  const total = data.costs
    .filter((c) => c.car_id === car.id && isOperatingCost(c) && toDate(c.date) <= asOf)
    .reduce((s, c) => s + c.amount, 0);
  return { value: weeks > 0 ? total / weeks : 0, weeks };
}

/** Average weekly running cost across cars with enough history (used for new cars). */
export function fleetAverageWeeklyCost(data: CarFleetData, asOf: Date): number | null {
  const vals = data.cars
    .map((c) => historicalWeeklyCost(c, data, asOf))
    .filter((h) => h.weeks >= MIN_HISTORY_WEEKS)
    .map((h) => h.value);
  if (vals.length === 0) return null;
  return vals.reduce((s, v) => s + v, 0) / vals.length;
}

export function weeklyRunningCost(
  car: Car,
  data: CarFleetData,
  asOf: Date,
  fleetAvg: number | null,
): { value: number; source: RunningCostSource } {
  if (car.est_weekly_running_cost != null) return { value: car.est_weekly_running_cost, source: "manual" };
  const h = historicalWeeklyCost(car, data, asOf);
  if (h.weeks >= MIN_HISTORY_WEEKS) return { value: h.value, source: "history" };
  if (fleetAvg != null) return { value: fleetAvg, source: "fleet_average" };
  return { value: h.value, source: h.value > 0 ? "history" : "none" };
}

export const RUNNING_COST_SOURCE_LABELS: Record<RunningCostSource, string> = {
  manual: "your estimate",
  history: "this car's cost history",
  fleet_average: "fleet average (not enough history yet)",
  none: "no costs recorded yet",
};

// ---------------------------------------------------------------------------
// Period financials
// ---------------------------------------------------------------------------

export interface PeriodTotals {
  revenue: number;
  repairs: number;
  maintenance: number;
  expenses: number;
  /** repairs + maintenance + expenses */
  operatingCosts: number;
  /** Capital: purchase prices (by purchase date) + investment costs. */
  investment: number;
  operatingProfit: number;
}

export function periodTotals(
  data: CarFleetData,
  start: Date | null,
  end: Date | null,
  carIds?: Set<string> | null,
  includeFleetOverheads = true,
): PeriodTotals {
  const carOk = (id: string | null) => {
    if (id == null) return includeFleetOverheads && !carIds;
    return !carIds || carIds.has(id);
  };
  const revenue = data.payments
    .filter((p) => carOk(p.car_id) && inRange(p.paid_on, start, end))
    .reduce((s, p) => s + p.amount, 0);
  let repairs = 0;
  let maintenance = 0;
  let expenses = 0;
  let investment = 0;
  for (const c of data.costs) {
    if (!carOk(c.car_id) || !inRange(c.date, start, end)) continue;
    if (c.type === "repair") repairs += c.amount;
    else if (c.type === "maintenance") maintenance += c.amount;
    else if (c.type === "expense") expenses += c.amount;
    else investment += c.amount;
  }
  for (const car of data.cars) {
    if (!carOk(car.id)) continue;
    const when = car.purchase_date ?? car.created_at.slice(0, 10);
    if (inRange(when, start, end)) investment += car.purchase_price;
  }
  const operatingCosts = repairs + maintenance + expenses;
  return {
    revenue,
    repairs,
    maintenance,
    expenses,
    operatingCosts,
    investment,
    operatingProfit: revenue - operatingCosts,
  };
}

export interface MonthPoint {
  key: string;
  label: string;
  revenue: number;
  costs: number;
  profit: number;
  investment: number;
}

export function monthlySeries(data: CarFleetData, start: Date, end: Date, carIds?: Set<string> | null): MonthPoint[] {
  const out: MonthPoint[] = [];
  let cursor = startOfMonth(start);
  let guard = 0;
  while (cursor <= end && guard++ < 240) {
    const me = endOfMonth(cursor);
    const t = periodTotals(data, cursor < start ? start : cursor, me > end ? end : me, carIds);
    out.push({
      key: format(cursor, "yyyy-MM"),
      label: format(cursor, "MMM yy"),
      revenue: t.revenue,
      costs: t.operatingCosts,
      profit: t.operatingProfit,
      investment: t.investment,
    });
    cursor = addMonths(cursor, 1);
  }
  return out;
}

/** Earliest dated record in the fleet (for "all time" ranges). */
export function earliestRecordDate(data: CarFleetData): Date | null {
  const ds: string[] = [];
  for (const c of data.cars) ds.push(c.purchase_date ?? c.created_at.slice(0, 10));
  for (const p of data.payments) ds.push(p.paid_on);
  for (const c of data.costs) ds.push(c.date);
  const valid = ds.filter(Boolean).sort();
  return valid.length ? toDate(valid[0]) : null;
}

// ---------------------------------------------------------------------------
// Per-car lifetime projection
// ---------------------------------------------------------------------------

export interface YearBucket {
  year: number;
  revenue: number;
  costs: number;
  residual: number;
  net: number;
}

export interface CarProjection {
  carId: string;
  life: ReturnType<typeof carLifeStatus>;
  current: CarAssignment | null;
  /** Weekly rent used for projections (after scenario rent change). */
  projectedWeeklyRent: number;
  baseWeeklyRent: number;
  rentSource: "driver" | "default" | "none";
  weeklyCost: number;
  weeklyCostSource: RunningCostSource;
  /** Expected weekly profit going forward (rent × occupancy − running cost). */
  weeklyNet: number;

  // To date
  investment: number;
  revenueToDate: number;
  operatingCostsToDate: number;
  /** Rent − running costs − investment (+ sale price if sold). */
  netToDate: number;
  arrears: number;

  // Future (to licence end)
  remainingWeeks: number;
  futureRevenue: number;
  futureCosts: number;
  futureResidual: number;
  futureNet: number;

  // Lifetime
  lifetimeRevenue: number;
  lifetimeCosts: number;
  lifetimeNet: number;
  roiPct: number | null;
  /** ISO date the car covers its investment; null = not within licensed life. */
  paybackDate: string | null;
  paidBack: boolean;
  yearly: YearBucket[];
}

function historicPaybackDate(car: Car, data: CarFleetData, investmentCosts: CarCost[]): string | null {
  type Ev = { d: string; v: number };
  const evs: Ev[] = [];
  evs.push({ d: car.purchase_date ?? car.created_at.slice(0, 10), v: -car.purchase_price });
  for (const c of investmentCosts) evs.push({ d: c.date, v: -c.amount });
  for (const c of data.costs) if (c.car_id === car.id && isOperatingCost(c)) evs.push({ d: c.date, v: -c.amount });
  for (const p of data.payments) if (p.car_id === car.id) evs.push({ d: p.paid_on, v: p.amount });
  evs.sort((a, b) => a.d.localeCompare(b.d) || b.v - a.v);
  let cum = 0;
  let wasNegative = false;
  for (const e of evs) {
    cum += e.v;
    if (cum < 0) wasNegative = true;
    if (wasNegative && cum >= 0) return e.d;
  }
  return null;
}

export function projectCar(
  car: Car,
  data: CarFleetData,
  scenario: ProjectionScenario,
  asOf: Date,
  fleetAvgCost: number | null,
): CarProjection {
  const life = carLifeStatus(car, asOf);
  const current = currentAssignment(data.assignments, car.id, asOf);
  const baseWeeklyRent = current?.weekly_rent ?? car.default_weekly_rent ?? 0;
  const rentSource: CarProjection["rentSource"] = current ? "driver" : car.default_weekly_rent > 0 ? "default" : "none";
  const projectedWeeklyRent = baseWeeklyRent * (1 + scenario.rentChangePct / 100);
  const occ = Math.min(100, Math.max(0, scenario.occupancyPct)) / 100;
  const cost = weeklyRunningCost(car, data, asOf, fleetAvgCost);

  const investmentCosts = data.costs.filter((c) => c.car_id === car.id && c.type === "investment");
  const investment = car.purchase_price + investmentCosts.reduce((s, c) => s + c.amount, 0);
  const revenueToDate = data.payments.filter((p) => p.car_id === car.id).reduce((s, p) => s + p.amount, 0);
  const operatingCostsToDate = data.costs
    .filter((c) => c.car_id === car.id && isOperatingCost(c))
    .reduce((s, c) => s + c.amount, 0);
  const isGone = car.status === "sold" || car.status === "retired";
  const realisedSale = car.status === "sold" ? car.residual_value : 0;
  const netToDate = revenueToDate - operatingCostsToDate - investment + realisedSale;

  const arrears = assignmentsForCar(data.assignments, car.id)
    .map((a) => driverLedger(a, data.payments, asOf).balance)
    .filter((b) => b > 0)
    .reduce((s, b) => s + b, 0);

  const remainingWeeks = isGone ? 0 : life.weeksLeft;
  const buckets = new Map<number, YearBucket>();
  const bucket = (y: number) => {
    let b = buckets.get(y);
    if (!b) {
      b = { year: y, revenue: 0, costs: 0, residual: 0, net: 0 };
      buckets.set(y, b);
    }
    return b;
  };

  let futureRevenue = 0;
  let futureCosts = 0;
  let cumulative = netToDate;
  let paybackDate: string | null = null;
  const paidBack = netToDate >= 0 && investment > 0;
  if (paidBack) paybackDate = historicPaybackDate(car, data, investmentCosts);

  for (let w = 0; w < remainingWeeks; w++) {
    const d = addDays(asOf, w * 7);
    const infl = Math.pow(1 + scenario.costInflationPct / 100, w / 52);
    const rev = projectedWeeklyRent * occ;
    const c = cost.value * infl;
    futureRevenue += rev;
    futureCosts += c;
    const b = bucket(d.getFullYear());
    b.revenue += rev;
    b.costs += c;
    const before = cumulative;
    cumulative += rev - c;
    if (!paidBack && paybackDate == null && before < 0 && cumulative >= 0) {
      paybackDate = format(d, "yyyy-MM-dd");
    }
  }

  const futureResidual = isGone ? 0 : car.residual_value;
  if (futureResidual > 0) {
    const endYear = life.expired ? asOf.getFullYear() : life.licenceEnd.getFullYear();
    bucket(endYear).residual += futureResidual;
    if (!paidBack && paybackDate == null && cumulative < 0 && cumulative + futureResidual >= 0) {
      paybackDate = format(life.expired ? asOf : life.licenceEnd, "yyyy-MM-dd");
    }
  }
  for (const b of buckets.values()) b.net = b.revenue - b.costs + b.residual;

  const futureNet = futureRevenue - futureCosts + futureResidual;
  const lifetimeNet = netToDate + futureNet;

  return {
    carId: car.id,
    life,
    current,
    projectedWeeklyRent,
    baseWeeklyRent,
    rentSource,
    weeklyCost: cost.value,
    weeklyCostSource: cost.source,
    weeklyNet: isGone ? 0 : projectedWeeklyRent * occ - cost.value,
    investment,
    revenueToDate,
    operatingCostsToDate,
    netToDate,
    arrears,
    remainingWeeks,
    futureRevenue,
    futureCosts,
    futureResidual,
    futureNet,
    lifetimeRevenue: revenueToDate + futureRevenue,
    lifetimeCosts: operatingCostsToDate + futureCosts,
    lifetimeNet,
    roiPct: investment > 0 ? (lifetimeNet / investment) * 100 : null,
    paybackDate,
    paidBack,
    yearly: [...buckets.values()].sort((a, b) => a.year - b.year),
  };
}

export function projectFleet(data: CarFleetData, scenario: ProjectionScenario, asOf: Date, cars?: Car[]) {
  const fleetAvg = fleetAverageWeeklyCost(data, asOf);
  const list = cars ?? data.cars;
  const projections = list.map((c) => projectCar(c, data, scenario, asOf, fleetAvg));
  const years = new Map<number, YearBucket>();
  for (const p of projections) {
    for (const y of p.yearly) {
      const b = years.get(y.year) ?? { year: y.year, revenue: 0, costs: 0, residual: 0, net: 0 };
      b.revenue += y.revenue;
      b.costs += y.costs;
      b.residual += y.residual;
      b.net += y.net;
      years.set(y.year, b);
    }
  }
  const yearly = [...years.values()].sort((a, b) => a.year - b.year);
  const sum = (f: (p: CarProjection) => number) => projections.reduce((s, p) => s + f(p), 0);
  const investment = sum((p) => p.investment);
  const lifetimeNet = sum((p) => p.lifetimeNet);
  return {
    fleetAvgCost: fleetAvg,
    projections,
    yearly,
    totals: {
      investment,
      revenueToDate: sum((p) => p.revenueToDate),
      operatingCostsToDate: sum((p) => p.operatingCostsToDate),
      netToDate: sum((p) => p.netToDate),
      arrears: sum((p) => p.arrears),
      futureRevenue: sum((p) => p.futureRevenue),
      futureCosts: sum((p) => p.futureCosts),
      futureResidual: sum((p) => p.futureResidual),
      futureNet: sum((p) => p.futureNet),
      lifetimeNet,
      weeklyNet: sum((p) => p.weeklyNet),
      roiPct: investment > 0 ? (lifetimeNet / investment) * 100 : null,
    },
  };
}

// ---------------------------------------------------------------------------
// Compliance
// ---------------------------------------------------------------------------

export type ComplianceKind = "plate" | "mot" | "insurance" | "licence_end";

export const COMPLIANCE_LABELS: Record<ComplianceKind, string> = {
  plate: "Taxi plate licence",
  mot: "MOT",
  insurance: "Insurance",
  licence_end: "Max age (car must retire)",
};

export interface ComplianceAlert {
  carId: string;
  kind: ComplianceKind;
  date: string;
  daysLeft: number;
  severity: "expired" | "due_soon" | "upcoming";
}

/** Expiring documents (≤ `windowDays`) and cars ageing out within a year. */
export function complianceAlerts(cars: Car[], asOf: Date, windowDays = 30): ComplianceAlert[] {
  const out: ComplianceAlert[] = [];
  for (const car of cars) {
    if (car.status === "sold" || car.status === "retired") continue;
    const docs: [ComplianceKind, string | null][] = [
      ["plate", car.plate_expiry],
      ["mot", car.mot_expiry],
      ["insurance", car.insurance_expiry],
    ];
    for (const [kind, d] of docs) {
      if (!d) continue;
      const daysLeft = differenceInCalendarDays(toDate(d), asOf);
      if (daysLeft <= windowDays) {
        out.push({ carId: car.id, kind, date: d, daysLeft, severity: daysLeft < 0 ? "expired" : "due_soon" });
      }
    }
    const end = carLicenceEndDate(car);
    const daysLeft = differenceInCalendarDays(end, asOf);
    if (daysLeft <= 365) {
      out.push({
        carId: car.id,
        kind: "licence_end",
        date: format(end, "yyyy-MM-dd"),
        daysLeft,
        severity: daysLeft < 0 ? "expired" : daysLeft <= 90 ? "due_soon" : "upcoming",
      });
    }
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}
