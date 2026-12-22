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
import {
  carCostCategoryLabel,
  type Car,
  type CarAssignment,
  type CarCost,
  type CarFleetData,
  type CarPayment,
} from "@/lib/car-types";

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

export type RentalState = "active" | "ending" | "upcoming" | "ended";

/** Where a rental is on `today` (YYYY-MM-DD). Ended from its last day on, matching `currentAssignment`. */
export function rentalState(a: Pick<CarAssignment, "start_date" | "end_date">, today: string): RentalState {
  if (a.end_date != null && a.end_date <= today) return "ended";
  if (a.start_date > today) return "upcoming";
  return a.end_date != null ? "ending" : "active";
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

export interface RentWeek {
  assignment: CarAssignment;
  /** 1-based week of the rental. */
  week: number;
  dueOn: string;
  lastDay: string;
  amount: number;
  paid: number;
  /** Still to be received for this week. */
  left: number;
  /** Date of the last payment counted towards this week. */
  paidOn: string | null;
  /** The week running on `asOf` (false = an earlier week). */
  isCurrent: boolean;
}

/**
 * Every rental week that has fallen due, oldest first. Payments marked for a week count there;
 * the rest (and any excess) fill the oldest unpaid weeks. The weeks' `left` add up to what the driver owes.
 */
export function rentWeeks(a: CarAssignment, payments: CarPayment[], asOf: Date): RentWeek[] {
  const start = toDate(a.start_date);
  const count = weeksDue(a, asOf);
  const ended = a.end_date != null && toDate(a.end_date) < startOfDay(asOf);
  const cents = (n: number) => Math.round(n * 100);
  const rent = cents(a.weekly_rent);
  const weeks = Array.from({ length: count }, (_, i) => ({
    dueOn: format(addDays(start, i * 7), "yyyy-MM-dd"),
    paid: 0,
    paidOn: null as string | null,
  }));
  const put = (w: (typeof weeks)[number], amount: number, date: string): number => {
    const used = Math.min(amount, rent - w.paid);
    if (used > 0) {
      w.paid += used;
      if (w.paidOn == null || date > w.paidOn) w.paidOn = date;
    }
    return amount - used;
  };
  const rest: { amount: number; date: string }[] = [];
  const mine = payments.filter((p) => p.assignment_id === a.id).sort((x, y) => x.paid_on.localeCompare(y.paid_on));
  for (const p of mine) {
    const w = p.due_on ? weeks.find((x) => x.dueOn === p.due_on) : undefined;
    const over = w ? put(w, cents(p.amount), p.paid_on) : cents(p.amount);
    if (over > 0) rest.push({ amount: over, date: p.paid_on });
  }
  for (const r of rest) {
    let amount = r.amount;
    for (const w of weeks) {
      if (amount <= 0) break;
      amount = put(w, amount, r.date);
    }
  }
  return weeks.map((w, i) => ({
    assignment: a,
    week: i + 1,
    dueOn: w.dueOn,
    lastDay: format(addDays(start, i * 7 + 6), "yyyy-MM-dd"),
    amount: a.weekly_rent,
    paid: w.paid / 100,
    left: (rent - w.paid) / 100,
    paidOn: w.paidOn,
    isCurrent: !ended && i === count - 1,
  }));
}

/** Weeks whose rent has not been fully received, across rentals. */
export function pendingRentWeeks(assignments: CarAssignment[], payments: CarPayment[], asOf: Date): RentWeek[] {
  return assignments.flatMap((a) => rentWeeks(a, payments, asOf)).filter((w) => w.left > 0);
}

// ---------------------------------------------------------------------------
// Costs
// ---------------------------------------------------------------------------

export function isOperatingCost(c: CarCost): boolean {
  return c.type !== "investment";
}

function isPlateRenewal(c: CarCost): boolean {
  return c.type === "expense" && c.category === "plate_renewal";
}

/**
 * Dates the yearly plate fee falls due from `asOf` until the car must retire.
 * Follows plate expiry; without one, a year after the last plate payment, or now.
 * An overdue plate counts as due now, then on its next anniversaries.
 */
export function plateFeeDueDates(car: Car, costs: CarCost[], asOf: Date): Date[] {
  if (!(car.yearly_plate_fee > 0) || car.status === "sold" || car.status === "retired") return [];
  const today = startOfDay(asOf);
  const end = carLicenceEndDate(car);
  const lastPaid = costs
    .filter(
      (c) => c.car_id === car.id && (isPlateRenewal(c) || (c.type === "investment" && c.category === "licence_fee")),
    )
    .reduce<string | null>((m, c) => (m == null || c.date > m ? c.date : m), null);
  const first = car.plate_expiry ? toDate(car.plate_expiry) : lastPaid ? addYears(toDate(lastPaid), 1) : today;
  const out: Date[] = first < today && today < end ? [today] : [];
  for (let i = 0; i < 60; i++) {
    const d = addYears(first, i);
    if (d >= end) break;
    if (d >= today) out.push(d);
  }
  return out;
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
    // With a yearly fee set, plate renewals are forecast on their own dates, not in the weekly average.
    .filter((c) => !(car.yearly_plate_fee > 0 && isPlateRenewal(c)))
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
  /** Running costs + plate fees. */
  futureCosts: number;
  futurePlateFees: number;
  plateFeesLeft: number;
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
  let futurePlateFees = 0;
  const plateDue = remainingWeeks > 0 ? plateFeeDueDates(car, data.costs, asOf) : [];
  const plateWeeks = plateDue.map((d) =>
    Math.min(remainingWeeks - 1, Math.floor(differenceInCalendarDays(d, asOf) / 7)),
  );
  let cumulative = netToDate;
  let paybackDate: string | null = null;
  const paidBack = netToDate >= 0 && investment > 0;
  if (paidBack) paybackDate = historicPaybackDate(car, data, investmentCosts);

  for (let w = 0; w < remainingWeeks; w++) {
    const d = addDays(asOf, w * 7);
    const infl = Math.pow(1 + scenario.costInflationPct / 100, w / 52);
    const rev = projectedWeeklyRent * occ;
    const plate = plateWeeks.filter((x) => x === w).length * car.yearly_plate_fee * infl;
    futurePlateFees += plate;
    const c = cost.value * infl + plate;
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
    weeklyNet: isGone ? 0 : projectedWeeklyRent * occ - cost.value - (car.yearly_plate_fee * 7) / 365.25,
    investment,
    revenueToDate,
    operatingCostsToDate,
    netToDate,
    arrears,
    remainingWeeks,
    futureRevenue,
    futureCosts,
    futurePlateFees,
    plateFeesLeft: plateDue.length,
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

/** Yearly running cost stored as the car's weekly estimate (whole amounts survive the round trip). */
export function weeklyFromYearly(yearly: number): number {
  return Math.round((yearly / 52) * 100) / 100;
}

export function yearlyFromWeekly(weekly: number): number {
  return Math.round(weekly * 52);
}

/** Simple prediction at today's prices: rent until the car must retire, less plate fees, less maintenance. */
export function predictProfit(car: Car, data: CarFleetData, occupancyPct: number, asOf: Date, fleetAvg: number | null) {
  const p = projectCar(car, data, { occupancyPct, rentChangePct: 0, costInflationPct: 0 }, asOf, fleetAvg);
  return {
    projection: p,
    rent: p.futureRevenue,
    plate: p.futurePlateFees,
    maintenance: p.futureCosts - p.futurePlateFees,
    net: p.futureRevenue - p.futureCosts,
  };
}

export interface BreakdownLine {
  label: string;
  amount: number;
  note?: string;
}

/** Itemises lifetime net profit; `net` always equals the sum of the projections' `lifetimeNet`. */
export function profitBreakdown(projections: CarProjection[], cars: Car[], costs: CarCost[]) {
  const ids = new Set(projections.map((p) => p.carId));
  const mine = cars.filter((c) => ids.has(c.id));
  const sum = (f: (p: CarProjection) => number) => projections.reduce((s, p) => s + f(p), 0);
  const recorded = (keep: (c: CarCost) => boolean, prefix: (c: CarCost) => string): BreakdownLine[] => {
    const m = new Map<string, number>();
    for (const c of costs) {
      if (c.car_id == null || !ids.has(c.car_id) || !keep(c)) continue;
      const label = `${prefix(c)}${carCostCategoryLabel(c.type, c.category)}`;
      m.set(label, (m.get(label) ?? 0) + c.amount);
    }
    return [...m].map(([label, amount]) => ({ label, amount })).sort((a, b) => b.amount - a.amount);
  };
  const prefix = (c: CarCost) => (c.type === "repair" ? "Repairs: " : c.type === "maintenance" ? "Maintenance: " : "");
  const nonZero = (lines: BreakdownLine[]) => lines.filter((l) => Math.abs(l.amount) > 0.004);
  const plates = sum((p) => p.plateFeesLeft);

  const added = nonZero([
    { label: "Rent collected", amount: sum((p) => p.revenueToDate), note: "so far" },
    { label: "Rent still to earn", amount: sum((p) => p.futureRevenue), note: "forecast" },
    {
      label: "Sale / resale value",
      amount: sum((p) => p.futureResidual) + mine.reduce((s, c) => s + (c.status === "sold" ? c.residual_value : 0), 0),
    },
  ]);
  const investment = nonZero([
    { label: "Purchase price", amount: mine.reduce((s, c) => s + c.purchase_price, 0) },
    ...recorded(
      (c) => c.type === "investment",
      () => "",
    ),
  ]);
  const costLines = nonZero([
    ...recorded(isOperatingCost, prefix).map((l) => ({ ...l, note: "so far" })),
    {
      label: "Running costs still to come",
      amount: sum((p) => p.futureCosts - p.futurePlateFees),
      note: "forecast",
    },
    {
      label: "Taxi plate fees still to come",
      amount: sum((p) => p.futurePlateFees),
      note: `forecast, ${plates} payment${plates === 1 ? "" : "s"}`,
    },
  ]);
  const total = (l: BreakdownLine[]) => l.reduce((s, x) => s + x.amount, 0);
  return { added, investment, costs: costLines, net: total(added) - total(investment) - total(costLines) };
}

// ---------------------------------------------------------------------------
// Compliance
// ---------------------------------------------------------------------------

export type ComplianceKind = "plate" | "mot" | "insurance" | "licence_end";

export const COMPLIANCE_LABELS: Record<ComplianceKind, string> = {
  plate: "Taxi plate licence",
  mot: "NCT",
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
