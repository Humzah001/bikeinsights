"use client";

import { use, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format, startOfMonth, subMonths } from "date-fns";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  Pencil,
  Phone,
  Plus,
  Printer,
  Trash2,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BackNavButton } from "@/components/navigation/BackNavButton";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { KPICard } from "@/components/dashboard/KPICard";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTenantPreferences } from "@/components/tenant/TenantPreferencesProvider";
import {
  CarStatusBadge,
  FleetLoadState,
  LifeBar,
  SignedMoney,
  fmtDate,
  money,
  moneyShort,
  useCarFleet,
} from "@/components/cars/shared";
import {
  AssignDriverDialog,
  CostDialog,
  EditRentalDialog,
  EndDriverDialog,
  PlatePaymentDialog,
  RecordPaymentDialog,
} from "@/components/cars/dialogs";
import { WeeklyRent } from "@/components/cars/WeeklyRent";
import { ProfitBreakdown } from "@/components/cars/ProfitBreakdown";
import { ScenarioControls } from "@/components/cars/ScenarioControls";
import {
  CAR_COST_TYPE_LABELS,
  CAR_FUEL_LABELS,
  CAR_PAYMENT_METHOD_LABELS,
  carCostCategoryLabel,
  carDisplayName,
  type CarAssignment,
  type CarCost,
  type CarCostType,
} from "@/lib/car-types";
import {
  COMPLIANCE_LABELS,
  DEFAULT_SCENARIO,
  RUNNING_COST_SOURCE_LABELS,
  assignmentsForCar,
  complianceAlerts,
  driverLedger,
  fleetAverageWeeklyCost,
  formatMonthsSpan,
  monthlySeries,
  projectCar,
  type ProjectionScenario,
} from "@/lib/car-calc";
import { userFacingApiError } from "@/lib/user-facing-error";

const COST_TYPE_CLASS: Record<CarCostType, string> = {
  investment: "bg-violet-500/15 text-violet-700 dark:text-violet-400",
  repair: "bg-red-500/15 text-red-700 dark:text-red-400",
  maintenance: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  expense: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
};

export default function CarReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { currencySymbol } = useTenantPreferences();
  const sym = currencySymbol || "£";
  const { data, loading, error, reload } = useCarFleet();
  const [scenario, setScenario] = useState<ProjectionScenario>(DEFAULT_SCENARIO);
  const [payOpen, setPayOpen] = useState(false);
  const [costOpen, setCostOpen] = useState(false);
  const [editCost, setEditCost] = useState<CarCost | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [editRental, setEditRental] = useState<CarAssignment | null>(null);
  const [plateOpen, setPlateOpen] = useState(false);

  const asOf = useMemo(() => new Date(), []);
  const car = data.cars.find((c) => c.id === id) ?? null;

  const projection = useMemo(() => {
    if (!car) return null;
    return projectCar(car, data, scenario, asOf, fleetAverageWeeklyCost(data, asOf));
  }, [car, data, scenario, asOf]);

  const history = useMemo(() => (car ? assignmentsForCar(data.assignments, car.id) : []), [car, data.assignments]);
  const payments = useMemo(() => data.payments.filter((p) => p.car_id === id), [data.payments, id]);
  const costs = useMemo(() => data.costs.filter((c) => c.car_id === id), [data.costs, id]);
  const alerts = useMemo(() => (car ? complianceAlerts([car], asOf, 45) : []), [car, asOf]);
  const ledger = projection?.current ? driverLedger(projection.current, data.payments, asOf) : null;

  const monthly = useMemo(() => {
    if (!car) return [];
    const start = startOfMonth(subMonths(asOf, 11));
    return monthlySeries(data, start, asOf, new Set([car.id]));
  }, [car, data, asOf]);

  const yearlyChart = useMemo(() => {
    if (!projection) return [];
    let cum = projection.netToDate;
    return projection.yearly.map((y) => {
      cum += y.net;
      return {
        year: String(y.year),
        revenue: Math.round(y.revenue),
        costs: Math.round(y.costs),
        cumulative: Math.round(cum),
      };
    });
  }, [projection]);

  const costByType = useMemo(() => {
    const m: Record<CarCostType, number> = { investment: 0, repair: 0, maintenance: 0, expense: 0 };
    for (const c of costs) m[c.type] += c.amount;
    return m;
  }, [costs]);

  async function deleteRow(url: string, label: string) {
    if (!confirm(`Delete this ${label}?`)) return;
    const res = await fetch(url, { method: "DELETE" });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      toast.error(userFacingApiError(j?.error, `Could not delete ${label}`));
      return;
    }
    toast.success(`${label[0].toUpperCase()}${label.slice(1)} deleted`);
    void reload();
  }

  async function deleteCar() {
    if (!car) return;
    if (!confirm(`Delete ${carDisplayName(car)} and all its payments, drivers and costs? This cannot be undone.`))
      return;
    const res = await fetch(`/api/cars/${car.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("Could not delete the car");
      return;
    }
    toast.success("Car deleted");
    router.push("/cars/fleet");
  }

  const state = FleetLoadState({ title: "Taxi report", loading, error });
  if (state) return state;
  if (!car || !projection) {
    return (
      <div className="space-y-4">
        <BackNavButton href="/cars/fleet">
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to taxis
        </BackNavButton>
        <p className="text-muted-foreground">This car was not found.</p>
      </div>
    );
  }

  const p = projection;
  const subtitle = [
    car.registration_number,
    car.plate_number && `Plate ${car.plate_number}`,
    [car.make, car.model].filter(Boolean).join(" "),
    car.colour,
    CAR_FUEL_LABELS[car.fuel_type],
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-4">
      <div className="print:hidden">
        <BackNavButton href="/cars/fleet">
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to taxis
        </BackNavButton>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold">{carDisplayName(car)}</h1>
            <CarStatusBadge status={car.status} />
          </div>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
          <p className="mt-1 hidden text-xs text-muted-foreground print:block">
            Report generated {format(asOf, "d MMM yyyy")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="outline" onClick={() => setPayOpen(true)}>
            <Banknote className="mr-1 h-4 w-4" /> Record rent
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setEditCost(null);
              setCostOpen(true);
            }}
          >
            <Plus className="mr-1 h-4 w-4" /> Add cost
          </Button>
          <Button variant="outline" asChild>
            <Link href={`/cars/${car.id}/edit`}>
              <Pencil className="mr-1 h-4 w-4" /> Edit
            </Link>
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer className="mr-1 h-4 w-4" /> Print / PDF
          </Button>
          <Button variant="destructive" size="icon" onClick={deleteCar} aria-label="Delete car">
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {alerts.length > 0 ? (
        <div className="space-y-2">
          {alerts.map((a) => (
            <div
              key={a.kind}
              className={
                a.severity === "expired"
                  ? "flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400"
                  : "flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300"
              }
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                <strong>{COMPLIANCE_LABELS[a.kind]}</strong>{" "}
                {a.daysLeft < 0
                  ? `expired ${fmtDate(a.date)} (${-a.daysLeft} days ago)`
                  : `due ${fmtDate(a.date)} (${a.daysLeft} days)`}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KPICard
          title="Total investment"
          value={money(p.investment, sym)}
          subtitle={`Purchase ${money(car.purchase_price, sym)} + ${money(costByType.investment, sym)} extras`}
        />
        <KPICard
          title="Rent collected"
          value={money(p.revenueToDate, sym)}
          subtitle={`${payments.length} payments`}
          variant="positive"
        />
        <KPICard
          title="Running costs"
          value={money(p.operatingCostsToDate, sym)}
          subtitle="Repairs, maintenance, expenses"
          variant="negative"
        />
        <KPICard
          title="Net position"
          value={money(p.netToDate, sym)}
          subtitle={
            p.paidBack
              ? `Investment paid back${p.paybackDate ? ` ${fmtDate(p.paybackDate, "MMM yyyy")}` : ""}`
              : p.paybackDate
                ? `Pays back ~${fmtDate(p.paybackDate, "MMM yyyy")}`
                : "Not paid back within licensed life"
          }
          variant={p.netToDate >= 0 ? "positive" : "negative"}
        />
        <KPICard
          title="Rent owed to you"
          value={money(p.arrears, sym)}
          subtitle={p.arrears > 0 ? "Owed by drivers" : "Nothing owed"}
          variant={p.arrears > 0 ? "warning" : "default"}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Licensed life</CardTitle>
            <CardDescription>
              Registered {format(p.life.registered, "MMMM yyyy")} · max {car.max_age_years} years
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-end justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Must retire by</p>
                <p className="text-2xl font-semibold">{format(p.life.licenceEnd, "MMM yyyy")}</p>
              </div>
              <p
                className={
                  p.life.expired ? "font-medium text-red-600 dark:text-red-400" : "text-sm text-muted-foreground"
                }
              >
                {p.life.expired ? "Past max age" : `${formatMonthsSpan(p.life.monthsLeft)} left`}
              </p>
            </div>
            <LifeBar pct={p.life.pctUsed} />
            <p className="text-xs text-muted-foreground">
              {p.life.pctUsed}% of licensed life used · {p.remainingWeeks} earning weeks left
            </p>
            <dl className="grid grid-cols-2 gap-2 pt-2 text-sm">
              <dt className="text-muted-foreground">Plate expiry</dt>
              <dd className="text-right">{fmtDate(car.plate_expiry)}</dd>
              <dt className="text-muted-foreground">Yearly plate fee</dt>
              <dd className="text-right">{car.yearly_plate_fee > 0 ? money(car.yearly_plate_fee, sym) : "Not set"}</dd>
              <dt className="text-muted-foreground">NCT expiry</dt>
              <dd className="text-right">{fmtDate(car.mot_expiry)}</dd>
              <dt className="text-muted-foreground">Insurance expiry</dt>
              <dd className="text-right">{fmtDate(car.insurance_expiry)}</dd>
              <dt className="text-muted-foreground">Mileage</dt>
              <dd className="text-right">{car.mileage != null ? car.mileage.toLocaleString("en-GB") : "—"}</dd>
            </dl>
            {car.status !== "sold" && car.status !== "retired" ? (
              <Button size="sm" variant="outline" className="print:hidden" onClick={() => setPlateOpen(true)}>
                Pay taxi plate
              </Button>
            ) : null}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle>Driver</CardTitle>
              <CardDescription>
                {p.current ? `Since ${fmtDate(p.current.start_date)}` : "No one is renting this car right now."}
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              <Button size="sm" variant="outline" onClick={() => setAssignOpen(true)}>
                <UserPlus className="mr-1 h-3.5 w-3.5" /> {p.current ? "Next driver" : "New rental"}
              </Button>
              {p.current ? (
                <Button size="sm" variant="outline" onClick={() => setEndOpen(true)}>
                  <UserMinus className="mr-1 h-3.5 w-3.5" /> Remove driver
                </Button>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {p.current && ledger ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <p className="text-lg font-semibold">{p.current.driver_name}</p>
                  {p.current.driver_phone ? (
                    <a
                      href={`tel:${p.current.driver_phone}`}
                      className="flex items-center gap-1 text-sm text-primary hover:underline"
                    >
                      <Phone className="h-3.5 w-3.5" /> {p.current.driver_phone}
                    </a>
                  ) : null}
                  {p.current.licence_number ? (
                    <p className="text-sm text-muted-foreground">Licence {p.current.licence_number}</p>
                  ) : null}
                  <p className="text-sm">
                    {money(p.current.weekly_rent, sym)}/week
                    {p.current.deposit > 0 ? ` · deposit ${money(p.current.deposit, sym)}` : ""}
                  </p>
                </div>
                <dl className="grid grid-cols-2 gap-1.5 text-sm">
                  <dt className="text-muted-foreground">Weeks charged</dt>
                  <dd className="text-right tabular-nums">{ledger.weeksDue}</dd>
                  <dt className="text-muted-foreground">Expected</dt>
                  <dd className="text-right tabular-nums">{money(ledger.expected, sym)}</dd>
                  <dt className="text-muted-foreground">Paid</dt>
                  <dd className="text-right tabular-nums">{money(ledger.paid, sym)}</dd>
                  <dt className="text-muted-foreground">Balance</dt>
                  <dd className="text-right font-semibold tabular-nums">
                    {ledger.balance > 0 ? (
                      <span className="text-red-600 dark:text-red-400">
                        Owes {money(ledger.balance, sym)} ({ledger.weeksBehind.toFixed(1)} wk)
                      </span>
                    ) : ledger.balance < 0 ? (
                      <span className="text-green-600 dark:text-green-400">{money(-ledger.balance, sym)} ahead</span>
                    ) : (
                      <span className="text-green-600 dark:text-green-400">Up to date</span>
                    )}
                  </dd>
                  <dt className="text-muted-foreground">Next due</dt>
                  <dd className="text-right">{fmtDate(ledger.nextDueDate)}</dd>
                  <dt className="text-muted-foreground">Last paid</dt>
                  <dd className="text-right">{fmtDate(ledger.lastPaidOn)}</dd>
                </dl>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Every vacant week costs about {money(p.baseWeeklyRent || car.default_weekly_rent, sym)} in lost rent.
              </p>
            )}

            {history.length > 0 ? (
              <div className="overflow-x-auto rounded-md border">
                <Table className="min-w-[560px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Driver</TableHead>
                      <TableHead>Period</TableHead>
                      <TableHead className="text-right">Rent/wk</TableHead>
                      <TableHead className="text-right">Paid</TableHead>
                      <TableHead className="text-right">Balance</TableHead>
                      <TableHead className="w-[60px] print:hidden" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {history.map((a) => {
                      const l = driverLedger(a, data.payments, asOf);
                      return (
                        <TableRow key={a.id}>
                          <TableCell className="font-medium">{a.driver_name}</TableCell>
                          <TableCell className="text-xs">
                            {fmtDate(a.start_date)} – {a.end_date ? fmtDate(a.end_date) : "now"}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{money(a.weekly_rent, sym)}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(l.paid, sym)}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {l.balance > 0 ? (
                              <span className="text-red-600 dark:text-red-400">{money(l.balance, sym)}</span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                          <TableCell className="print:hidden">
                            <Button size="sm" variant="outline" onClick={() => setEditRental(a)}>
                              Edit
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <WeeklyRent data={data} carIds={new Set([car.id])} sym={sym} onChanged={reload} showHistory />

      <Card>
        <CardHeader>
          <CardTitle>Lifetime forecast</CardTitle>
          <CardDescription>
            From today until {format(p.life.licenceEnd, "MMMM yyyy")}, at {money(p.projectedWeeklyRent, sym)}/week rent
            {p.rentSource === "default" ? " (usual rent — no driver now)" : ""} and {money(p.weeklyCost, sym)}/week
            running costs (from {RUNNING_COST_SOURCE_LABELS[p.weeklyCostSource]})
            {p.plateFeesLeft > 0 ? `, plus the ${money(car.yearly_plate_fee, sym)} plate fee every year` : ""}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="print:hidden">
            <ScenarioControls value={scenario} onChange={setScenario} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-lg border bg-muted/30 p-3">
              <p className="text-xs text-muted-foreground">Rent still to earn</p>
              <p className="text-lg font-semibold text-green-600 tabular-nums dark:text-green-400">
                {money(p.futureRevenue, sym)}
              </p>
            </div>
            <div className="rounded-lg border bg-muted/30 p-3">
              <p className="text-xs text-muted-foreground">Future costs</p>
              <p className="text-lg font-semibold text-red-600 tabular-nums dark:text-red-400">
                {money(p.futureCosts, sym)}
              </p>
            </div>
            <div className="rounded-lg border bg-muted/30 p-3">
              <p className="text-xs text-muted-foreground">{car.status === "sold" ? "Sale price" : "Resale at end"}</p>
              <p className="text-lg font-semibold tabular-nums">{money(car.residual_value, sym)}</p>
            </div>
            <div className="rounded-lg border bg-muted/30 p-3">
              <p className="text-xs text-muted-foreground">Lifetime net profit</p>
              <p className="text-lg font-semibold">
                <SignedMoney value={p.lifetimeNet} sym={sym} />
              </p>
              <p className="text-xs text-muted-foreground">After all costs and the investment</p>
            </div>
            <div className="rounded-lg border bg-muted/30 p-3">
              <p className="text-xs text-muted-foreground">Lifetime ROI</p>
              <p className="text-lg font-semibold tabular-nums">
                {p.roiPct != null ? `${Math.round(p.roiPct)}%` : "—"}
              </p>
              <p className="text-xs text-muted-foreground">Earns ~{money(p.weeklyNet, sym)}/week after costs</p>
            </div>
          </div>
          <ProfitBreakdown projections={[p]} cars={data.cars} costs={data.costs} sym={sym} />
          {yearlyChart.length > 0 ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={yearlyChart} margin={{ top: 8, right: 8, left: 4, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                  <YAxis tickFormatter={(v: number) => moneyShort(v, sym)} tick={{ fontSize: 12 }} width={56} />
                  <Tooltip formatter={(v) => money(Number(v), sym)} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="revenue" name="Rent" fill="#22c55e" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="costs" name="Running costs" fill="#ef4444" radius={[3, 3, 0, 0]} />
                  <Line dataKey="cumulative" name="Cumulative net position" stroke="#3b82f6" strokeWidth={2} dot />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No earning weeks left for this car.</p>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Last 12 months</CardTitle>
            <CardDescription>Rent collected vs running costs, by month.</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={monthly} margin={{ top: 8, right: 8, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                <YAxis tickFormatter={(v: number) => moneyShort(v, sym)} tick={{ fontSize: 12 }} width={56} />
                <Tooltip formatter={(v) => money(Number(v), sym)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="revenue" name="Rent" fill="#22c55e" radius={[3, 3, 0, 0]} />
                <Bar dataKey="costs" name="Costs" fill="#ef4444" radius={[3, 3, 0, 0]} />
                <Line dataKey="profit" name="Profit" stroke="#3b82f6" strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Where the money went</CardTitle>
            <CardDescription>All recorded costs for this car.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(Object.keys(costByType) as CarCostType[]).map((t) => (
              <div key={t} className="flex items-center justify-between">
                <Badge className={COST_TYPE_CLASS[t]}>{CAR_COST_TYPE_LABELS[t]}</Badge>
                <span className="tabular-nums">{money(costByType[t], sym)}</span>
              </div>
            ))}
            <div className="flex items-center justify-between border-t pt-2 font-medium">
              <span>Purchase price</span>
              <span className="tabular-nums">{money(car.purchase_price, sym)}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="payments" className="w-full">
        <TabsList>
          <TabsTrigger value="payments">Payments ({payments.length})</TabsTrigger>
          <TabsTrigger value="costs">Costs ({costs.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="payments">
          <div className="overflow-x-auto rounded-md border">
            <Table className="min-w-[560px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Driver</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="w-[60px] print:hidden" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((pay) => (
                  <TableRow key={pay.id}>
                    <TableCell>{fmtDate(pay.paid_on)}</TableCell>
                    <TableCell>{pay.driver_name || "—"}</TableCell>
                    <TableCell>{CAR_PAYMENT_METHOD_LABELS[pay.method]}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(pay.amount, sym, 2)}</TableCell>
                    <TableCell className="print:hidden">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="text-destructive"
                        aria-label="Delete payment"
                        onClick={() => deleteRow(`/api/cars/payments/${pay.id}`, "payment")}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {payments.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">
                      No payments recorded yet.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
        <TabsContent value="costs">
          <div className="overflow-x-auto rounded-md border">
            <Table className="min-w-[680px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Garage / supplier</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="w-[90px] print:hidden" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {costs.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>{fmtDate(c.date)}</TableCell>
                    <TableCell>
                      <Badge className={COST_TYPE_CLASS[c.type]}>{CAR_COST_TYPE_LABELS[c.type]}</Badge>
                      <p className="mt-0.5 text-xs text-muted-foreground">{carCostCategoryLabel(c.type, c.category)}</p>
                    </TableCell>
                    <TableCell>{c.description}</TableCell>
                    <TableCell>{c.vendor || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(c.amount, sym, 2)}</TableCell>
                    <TableCell className="print:hidden">
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Edit cost"
                          onClick={() => {
                            setEditCost(c);
                            setCostOpen(true);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="text-destructive"
                          aria-label="Delete cost"
                          onClick={() => deleteRow(`/api/cars/costs/${c.id}`, "cost")}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {costs.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                      No costs recorded yet.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>

      {car.notes ? (
        <Card>
          <CardHeader>
            <CardTitle>Notes</CardTitle>
          </CardHeader>
          <CardContent className="whitespace-pre-wrap text-sm">{car.notes}</CardContent>
        </Card>
      ) : null}

      <RecordPaymentDialog
        open={payOpen}
        onOpenChange={setPayOpen}
        cars={data.cars}
        assignments={data.assignments}
        payments={data.payments}
        defaultCarId={car.id}
        sym={sym}
        onSaved={reload}
      />
      <CostDialog
        open={costOpen}
        onOpenChange={setCostOpen}
        cars={data.cars}
        initial={editCost}
        defaultCarId={car.id}
        sym={sym}
        onSaved={reload}
      />
      <AssignDriverDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        car={car}
        cars={data.cars}
        assignments={data.assignments}
        sym={sym}
        onSaved={reload}
      />
      <EndDriverDialog
        open={endOpen}
        onOpenChange={setEndOpen}
        car={car}
        assignment={p.current}
        payments={data.payments}
        sym={sym}
        onSaved={reload}
        onAddNext={() => setAssignOpen(true)}
      />
      <EditRentalDialog
        assignment={editRental}
        car={car}
        onClose={() => setEditRental(null)}
        sym={sym}
        onSaved={reload}
      />
      <PlatePaymentDialog
        open={plateOpen}
        onOpenChange={setPlateOpen}
        cars={data.cars}
        defaultCarId={car.id}
        sym={sym}
        onSaved={reload}
      />
    </div>
  );
}
