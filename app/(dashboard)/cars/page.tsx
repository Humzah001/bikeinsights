"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { endOfMonth, endOfYear, format, parseISO, startOfMonth, startOfYear, subMonths } from "date-fns";
import { AlertTriangle, Banknote, CarFront, Plus, TrendingUp } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { KPICard } from "@/components/dashboard/KPICard";
import { useTenantPreferences } from "@/components/tenant/TenantPreferencesProvider";
import {
  FleetLoadState,
  SignedMoney,
  SimpleSelect,
  fmtDate,
  money,
  moneyShort,
  useCarFleet,
} from "@/components/cars/shared";
import { RecordPaymentDialog } from "@/components/cars/dialogs";
import { WeeklyRent } from "@/components/cars/WeeklyRent";
import { carCostCategoryLabel, carDisplayName, type CarFleetData } from "@/lib/car-types";
import {
  COMPLIANCE_LABELS,
  DEFAULT_SCENARIO,
  complianceAlerts,
  driverLedger,
  earliestRecordDate,
  inRange,
  monthlySeries,
  pendingRentWeeks,
  periodTotals,
  predictProfit,
  projectFleet,
} from "@/lib/car-calc";

type PeriodKey = "this_month" | "last_month" | "last_3" | "this_year" | "last_12" | "all" | "custom";

const PERIOD_OPTIONS: { value: PeriodKey; label: string }[] = [
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "last_3", label: "Last 3 months" },
  { value: "this_year", label: "This year" },
  { value: "last_12", label: "Last 12 months" },
  { value: "all", label: "All time" },
  { value: "custom", label: "Custom dates" },
];

const PIE_COLORS = ["#ef4444", "#f59e0b", "#3b82f6", "#8b5cf6", "#14b8a6", "#ec4899", "#64748b", "#22c55e", "#eab308"];

function resolvePeriod(key: PeriodKey, now: Date, data: CarFleetData, from: string, to: string): [Date, Date] {
  switch (key) {
    case "this_month":
      return [startOfMonth(now), endOfMonth(now)];
    case "last_month": {
      const m = subMonths(now, 1);
      return [startOfMonth(m), endOfMonth(m)];
    }
    case "last_3":
      return [startOfMonth(subMonths(now, 2)), endOfMonth(now)];
    case "this_year":
      return [startOfYear(now), endOfYear(now)];
    case "last_12":
      return [startOfMonth(subMonths(now, 11)), endOfMonth(now)];
    case "all":
      return [startOfMonth(earliestRecordDate(data) ?? now), endOfMonth(now)];
    case "custom": {
      const s = /^\d{4}-\d{2}-\d{2}$/.test(from) ? parseISO(from) : startOfMonth(now);
      const e = /^\d{4}-\d{2}-\d{2}$/.test(to) ? parseISO(to) : endOfMonth(now);
      return s <= e ? [s, e] : [e, s];
    }
  }
}

export default function CarsDashboardPage() {
  const { currencySymbol, businessName } = useTenantPreferences();
  const sym = currencySymbol || "£";
  const { data, loading, error, reload } = useCarFleet();
  const [period, setPeriod] = useState<PeriodKey>("last_12");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [carFilter, setCarFilter] = useState("all");
  const [modelFilter, setModelFilter] = useState("all");
  const [payOpen, setPayOpen] = useState(false);

  const now = useMemo(() => new Date(), []);
  const [start, end] = useMemo(() => resolvePeriod(period, now, data, from, to), [period, now, data, from, to]);

  const modelOptions = useMemo(() => {
    const set = new Set(data.cars.map((c) => [c.make, c.model].filter(Boolean).join(" ")).filter(Boolean));
    return [...set].sort();
  }, [data.cars]);

  /** Cars in scope after car / model filters (null = whole fleet incl. overheads). */
  const scopedCars = useMemo(() => {
    return data.cars.filter((c) => {
      if (carFilter !== "all" && c.id !== carFilter) return false;
      if (modelFilter !== "all" && [c.make, c.model].filter(Boolean).join(" ") !== modelFilter) return false;
      return true;
    });
  }, [data.cars, carFilter, modelFilter]);
  const filtered = carFilter !== "all" || modelFilter !== "all";
  const carIds = useMemo(() => (filtered ? new Set(scopedCars.map((c) => c.id)) : null), [filtered, scopedCars]);

  const totals = useMemo(() => periodTotals(data, start, end, carIds), [data, start, end, carIds]);
  const monthly = useMemo(() => monthlySeries(data, start, end, carIds), [data, start, end, carIds]);
  const fleet = useMemo(() => projectFleet(data, DEFAULT_SCENARIO, now, scopedCars), [data, now, scopedCars]);

  const inService = scopedCars.filter((c) => c.status === "active" || c.status === "off_road");
  const predictions = inService.map((car) => ({
    car,
    r: predictProfit(car, data, DEFAULT_SCENARIO.occupancyPct, now, fleet.fleetAvgCost),
  }));
  const byId = new Map(fleet.projections.map((p) => [p.carId, p]));
  const letCount = inService.filter((c) => byId.get(c.id)?.current).length;
  const offRoad = inService.filter((c) => c.status === "off_road").length;
  const vacantCars = inService.filter((c) => c.status === "active" && !byId.get(c.id)?.current);
  const weeklyRentRoll = inService.reduce((s, c) => s + (byId.get(c.id)?.current?.weekly_rent ?? 0), 0);
  const utilisation = inService.length > 0 ? Math.round((letCount / inService.length) * 100) : 0;
  const margin = totals.revenue > 0 ? Math.round((totals.operatingProfit / totals.revenue) * 100) : null;

  const costPie = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of data.costs) {
      if (c.type === "investment") continue;
      if (carIds && (c.car_id == null || !carIds.has(c.car_id))) continue;
      if (!inRange(c.date, start, end)) continue;
      const k = carCostCategoryLabel(c.type, c.category);
      m.set(k, (m.get(k) ?? 0) + c.amount);
    }
    return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [data.costs, carIds, start, end]);

  const carLeague = useMemo(() => {
    return scopedCars
      .map((c) => {
        const t = periodTotals(data, start, end, new Set([c.id]), false);
        return { name: carDisplayName(c), profit: Math.round(t.operatingProfit), revenue: t.revenue };
      })
      .filter((r) => r.revenue !== 0 || r.profit !== 0)
      .sort((a, b) => b.profit - a.profit)
      .slice(0, 12);
  }, [scopedCars, data, start, end]);

  const forecastChart = useMemo(() => {
    let cum = fleet.totals.netToDate;
    return fleet.yearly.map((y) => {
      cum += y.net;
      return { year: String(y.year), net: Math.round(y.net), cumulative: Math.round(cum) };
    });
  }, [fleet]);

  const retirements = useMemo(() => {
    const m = new Map<number, { year: string; cars: number; replacement: number }>();
    for (const p of fleet.projections) {
      const car = data.cars.find((c) => c.id === p.carId);
      if (!car || car.status === "sold" || car.status === "retired") continue;
      const y = p.life.licenceEnd.getFullYear();
      const row = m.get(y) ?? { year: String(y), cars: 0, replacement: 0 };
      row.cars += 1;
      row.replacement += car.purchase_price;
      m.set(y, row);
    }
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  }, [fleet, data.cars]);

  const arrearsRows = useMemo(() => {
    const ids = new Set(scopedCars.map((c) => c.id));
    return data.assignments
      .filter((a) => ids.has(a.car_id))
      .map((a) => ({ a, l: driverLedger(a, data.payments, now) }))
      .filter((r) => r.l.balance > 0.009)
      .sort((x, y) => y.l.balance - x.l.balance)
      .slice(0, 8);
  }, [data, scopedCars, now]);

  const alerts = useMemo(() => complianceAlerts(scopedCars, now, 30), [scopedCars, now]);
  const carName = (id: string) => {
    const c = data.cars.find((x) => x.id === id);
    return c ? carDisplayName(c) : "Car";
  };

  const pendingRent = pendingRentWeeks(data.assignments, data.payments, now);
  const overdueWeeks = pendingRent.filter((w) => !w.isCurrent).length;
  const pendingTotal = pendingRent.reduce((sum, w) => sum + w.left, 0);

  const state = FleetLoadState({ title: "Taxi dashboard", loading, error });
  if (state) return state;

  const periodLabel =
    period === "custom"
      ? `${format(start, "d MMM yyyy")} – ${format(end, "d MMM yyyy")}`
      : PERIOD_OPTIONS.find((o) => o.value === period)?.label;
  const title = businessName.trim() ? `${businessName.trim()} — Taxis` : "Taxi dashboard";

  if (data.cars.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">{title}</h1>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <CarFront className="h-10 w-10 text-primary" />
            <p className="text-lg font-semibold">Track your taxi fleet</p>
            <p className="max-w-lg text-sm text-muted-foreground">
              Add each car with its registration month, purchase price and weekly rent. You&apos;ll see who owes rent,
              which documents are expiring, what each car has earned, and what it will earn before it must retire.
            </p>
            <Button asChild>
              <Link href="/cars/new">
                <Plus className="mr-1 h-4 w-4" /> Add your first taxi
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="text-sm text-muted-foreground">
            {periodLabel}
            {filtered ? ` · ${scopedCars.length} car${scopedCars.length === 1 ? "" : "s"} selected` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setPayOpen(true)}>
            <Banknote className="mr-1 h-4 w-4" /> Record rent
          </Button>
          <Button asChild>
            <Link href="/cars/new">
              <Plus className="mr-1 h-4 w-4" /> Add taxi
            </Link>
          </Button>
        </div>
      </div>

      {/* Whole fleet on purpose: the filters below must never hide rent that is waiting. */}
      {pendingRent.length > 0 ? (
        <Alert
          variant={overdueWeeks > 0 ? "destructive" : "default"}
          className={overdueWeeks > 0 ? undefined : "border-amber-500/50 bg-amber-500/10"}
        >
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{overdueWeeks > 0 ? "Overdue rent" : "Pending rent"}</AlertTitle>
          <AlertDescription>
            <Link href="/cars/rentals" className="underline">
              {pendingRent.length} week{pendingRent.length === 1 ? "" : "s"} of taxi rent pending
              {overdueWeeks > 0 ? ` (${overdueWeeks} overdue)` : ""}
            </Link>{" "}
            · {money(pendingTotal, sym)} to collect
          </AlertDescription>
        </Alert>
      ) : null}
      <WeeklyRent data={data} sym={sym} onChanged={reload} />

      <Card>
        <CardContent className="grid gap-3 pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <Label>Period</Label>
            <SimpleSelect value={period} onChange={(v) => setPeriod(v as PeriodKey)} options={PERIOD_OPTIONS} />
          </div>
          <div className="space-y-1.5">
            <Label>Car</Label>
            <SimpleSelect
              value={carFilter}
              onChange={setCarFilter}
              options={[
                { value: "all", label: "All cars" },
                ...data.cars.map((c) => ({ value: c.id, label: carDisplayName(c) })),
              ]}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Make / model</Label>
            <SimpleSelect
              value={modelFilter}
              onChange={setModelFilter}
              options={[{ value: "all", label: "All models" }, ...modelOptions.map((m) => ({ value: m, label: m }))]}
            />
          </div>
          {period === "custom" ? (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="from">From</Label>
                <Input id="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="to">To</Label>
                <Input id="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </div>
            </div>
          ) : filtered ? (
            <div className="flex items-end">
              <Button
                variant="ghost"
                onClick={() => {
                  setCarFilter("all");
                  setModelFilter("all");
                }}
              >
                Clear filters
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-muted-foreground">Selected period</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KPICard title="Rent collected" value={money(totals.revenue, sym)} variant="positive" />
          <KPICard
            title="Running costs"
            value={money(totals.operatingCosts, sym)}
            subtitle={`Repairs ${money(totals.repairs, sym)} · maintenance ${money(totals.maintenance, sym)}`}
            variant="negative"
          />
          <KPICard
            title="Operating profit"
            value={money(totals.operatingProfit, sym)}
            subtitle={margin != null ? `${margin}% margin` : undefined}
            variant={totals.operatingProfit >= 0 ? "positive" : "negative"}
          />
          <KPICard
            title="Capital invested"
            value={money(totals.investment, sym)}
            subtitle="Car purchases + one-off investment"
          />
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-muted-foreground">Right now</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <KPICard
            title="Cars earning"
            value={`${letCount} / ${inService.length}`}
            subtitle={`${utilisation}% utilisation · ${vacantCars.length} vacant · ${offRoad} off road`}
            variant={utilisation >= 90 ? "positive" : utilisation >= 70 ? "warning" : "negative"}
          />
          <KPICard
            title="Expected weekly rent"
            value={money(weeklyRentRoll, sym)}
            subtitle={`≈ ${money(weeklyRentRoll * 52, sym)} a year`}
          />
          <KPICard
            title="Rent owed to you"
            value={money(fleet.totals.arrears, sym)}
            subtitle={
              arrearsRows.length > 0
                ? `${arrearsRows.length} driver${arrearsRows.length === 1 ? "" : "s"} owe rent`
                : "Everyone is paid up"
            }
            variant={fleet.totals.arrears > 0 ? "warning" : "positive"}
          />
          <KPICard
            title="Forecast to end of life"
            value={money(fleet.totals.futureNet, sym)}
            subtitle={`Lifetime ROI ${fleet.totals.roiPct != null ? `${Math.round(fleet.totals.roiPct)}%` : "—"}`}
            variant={fleet.totals.futureNet >= 0 ? "positive" : "negative"}
          />
        </div>
      </section>

      {predictions.length > 0 ? (
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle>Predicted net profit</CardTitle>
              <CardDescription>
                Rent until each taxi must retire ({DEFAULT_SCENARIO.occupancyPct}% of weeks rented), minus yearly plate
                and maintenance. Purchase price is not taken off here.
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" asChild>
              <Link href="/cars/predict">Set prices</Link>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-md border">
              <Table className="min-w-[640px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Taxi</TableHead>
                    <TableHead>Works until</TableHead>
                    <TableHead className="text-right">Rent</TableHead>
                    <TableHead className="text-right">Taxi plate</TableHead>
                    <TableHead className="text-right">Maintenance</TableHead>
                    <TableHead className="text-right">Net profit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {predictions.map(({ car, r }) => (
                    <TableRow key={car.id}>
                      <TableCell>
                        <Link href={`/cars/${car.id}`} className="font-medium text-primary hover:underline">
                          {carDisplayName(car)}
                        </Link>
                      </TableCell>
                      <TableCell>{format(r.projection.life.licenceEnd, "MMM yyyy")}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(r.rent, sym)}</TableCell>
                      <TableCell className="text-right tabular-nums">−{money(r.plate, sym)}</TableCell>
                      <TableCell className="text-right tabular-nums">−{money(r.maintenance, sym)}</TableCell>
                      <TableCell className="text-right font-semibold">
                        <SignedMoney value={r.net} sym={sym} />
                      </TableCell>
                    </TableRow>
                  ))}
                  {predictions.length > 1 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-right font-medium">
                        Total
                      </TableCell>
                      <TableCell className="text-right font-semibold">
                        <SignedMoney value={predictions.reduce((s, x) => s + x.r.net, 0)} sym={sym} />
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {alerts.length > 0 || arrearsRows.length > 0 || vacantCars.length > 0 ? (
        <Card className="border-amber-500/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" /> Needs attention
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6 md:grid-cols-3">
            <div className="space-y-2">
              <p className="text-sm font-medium">Rent owed</p>
              {arrearsRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">No rent owed.</p>
              ) : (
                arrearsRows.map(({ a, l }) => (
                  <Link
                    key={a.id}
                    href={`/cars/${a.car_id}`}
                    className="flex justify-between gap-2 text-sm hover:underline"
                  >
                    <span className="truncate">
                      {a.driver_name} <span className="text-muted-foreground">· {carName(a.car_id)}</span>
                    </span>
                    <span className="shrink-0 font-medium text-red-600 tabular-nums dark:text-red-400">
                      {money(l.balance, sym)}
                    </span>
                  </Link>
                ))
              )}
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium">Documents & retirement</p>
              {alerts.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing due in the next 30 days.</p>
              ) : (
                alerts.slice(0, 8).map((al) => (
                  <Link
                    key={`${al.carId}-${al.kind}`}
                    href={`/cars/${al.carId}`}
                    className="flex justify-between gap-2 text-sm hover:underline"
                  >
                    <span className="truncate">
                      {carName(al.carId)} <span className="text-muted-foreground">· {COMPLIANCE_LABELS[al.kind]}</span>
                    </span>
                    <span
                      className={
                        al.severity === "expired"
                          ? "shrink-0 font-medium text-red-600 dark:text-red-400"
                          : "shrink-0 text-amber-700 dark:text-amber-400"
                      }
                    >
                      {al.daysLeft < 0 ? "expired" : fmtDate(al.date, "d MMM yy")}
                    </span>
                  </Link>
                ))
              )}
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium">Vacant cars</p>
              {vacantCars.length === 0 ? (
                <p className="text-sm text-muted-foreground">Every car in service has a driver.</p>
              ) : (
                vacantCars.map((c) => (
                  <Link
                    key={c.id}
                    href={`/cars/${c.id}`}
                    className="flex justify-between gap-2 text-sm hover:underline"
                  >
                    <span className="truncate">{carDisplayName(c)}</span>
                    <span className="shrink-0 text-muted-foreground">−{money(c.default_weekly_rent || 0, sym)}/wk</span>
                  </Link>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Rent vs costs</CardTitle>
            <CardDescription>Monthly, {periodLabel?.toLowerCase()}.</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={monthly} margin={{ top: 8, right: 8, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tickFormatter={(v: number) => moneyShort(v, sym)} tick={{ fontSize: 12 }} width={56} />
                <Tooltip formatter={(v) => money(Number(v), sym)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="revenue" name="Rent" fill="#22c55e" radius={[3, 3, 0, 0]} />
                <Bar dataKey="costs" name="Running costs" fill="#ef4444" radius={[3, 3, 0, 0]} />
                <Line dataKey="profit" name="Operating profit" stroke="#3b82f6" strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Where costs go</CardTitle>
            <CardDescription>Running costs by category.</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {costPie.length === 0 ? (
              <p className="text-sm text-muted-foreground">No running costs in this period.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={costPie} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} paddingAngle={2}>
                    {costPie.map((_, i) => (
                      <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => money(Number(v), sym)} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Profit by car</CardTitle>
            <CardDescription>Operating profit in the period — spot cars that cost more than they earn.</CardDescription>
          </CardHeader>
          <CardContent style={{ height: Math.max(220, carLeague.length * 34 + 40) }}>
            {carLeague.length === 0 ? (
              <p className="text-sm text-muted-foreground">No activity in this period.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={carLeague} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" horizontal={false} />
                  <XAxis type="number" tickFormatter={(v: number) => moneyShort(v, sym)} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v) => money(Number(v), sym)} />
                  <Bar dataKey="profit" name="Operating profit" radius={[0, 3, 3, 0]}>
                    {carLeague.map((r, i) => (
                      <Cell key={i} fill={r.profit >= 0 ? "#22c55e" : "#ef4444"} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4" /> Forecast by year
              </CardTitle>
              <CardDescription>
                Net profit per year until every car retires ({DEFAULT_SCENARIO.occupancyPct}% occupancy).
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" asChild>
              <Link href="/cars/forecast">What-if</Link>
            </Button>
          </CardHeader>
          <CardContent className="h-72">
            {forecastChart.length === 0 ? (
              <p className="text-sm text-muted-foreground">No earning weeks left in the selected cars.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={forecastChart} margin={{ top: 8, right: 8, left: 4, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                  <YAxis tickFormatter={(v: number) => moneyShort(v, sym)} tick={{ fontSize: 12 }} width={56} />
                  <Tooltip formatter={(v) => money(Number(v), sym)} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="net" name="Net profit" fill="#22c55e" radius={[3, 3, 0, 0]} />
                  <Line dataKey="cumulative" name="Cumulative (after investment)" stroke="#3b82f6" strokeWidth={2} />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {retirements.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Replacement plan</CardTitle>
            <CardDescription>
              When cars reach their maximum age, and roughly what replacing them would cost at today&apos;s purchase
              prices.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {retirements.map((r) => (
                <div key={r.year} className="rounded-lg border bg-muted/30 p-3">
                  <p className="text-xs text-muted-foreground">{r.year}</p>
                  <p className="text-lg font-semibold">
                    {r.cars} car{r.cars === 1 ? "" : "s"}
                  </p>
                  <p className="text-xs text-muted-foreground">≈ {money(r.replacement, sym)} to replace</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Fleet to date</CardTitle>
          <CardDescription>All-time position of the selected cars.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <p className="text-muted-foreground">Total invested</p>
            <p className="text-lg font-semibold tabular-nums">{money(fleet.totals.investment, sym)}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Rent collected</p>
            <p className="text-lg font-semibold tabular-nums">{money(fleet.totals.revenueToDate, sym)}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Running costs</p>
            <p className="text-lg font-semibold tabular-nums">{money(fleet.totals.operatingCostsToDate, sym)}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Net position</p>
            <p className="text-lg font-semibold">
              <SignedMoney value={fleet.totals.netToDate} sym={sym} />
            </p>
          </div>
          <div>
            <p className="text-muted-foreground">Projected lifetime net</p>
            <p className="text-lg font-semibold">
              <SignedMoney value={fleet.totals.lifetimeNet} sym={sym} />
            </p>
          </div>
        </CardContent>
      </Card>

      <RecordPaymentDialog
        open={payOpen}
        onOpenChange={setPayOpen}
        cars={data.cars}
        assignments={data.assignments}
        payments={data.payments}
        sym={sym}
        onSaved={reload}
      />
    </div>
  );
}
