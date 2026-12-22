"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { Calculator, Lightbulb } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { KPICard } from "@/components/dashboard/KPICard";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTenantPreferences } from "@/components/tenant/TenantPreferencesProvider";
import {
  EMPTY_FLEET,
  FleetLoadState,
  MONTH_NAMES,
  SignedMoney,
  SimpleSelect,
  fmtDate,
  money,
  moneyShort,
  useCarFleet,
} from "@/components/cars/shared";
import { ProfitBreakdown } from "@/components/cars/ProfitBreakdown";
import { ScenarioControls } from "@/components/cars/ScenarioControls";
import { carDisplayName, type Car } from "@/lib/car-types";
import {
  DEFAULT_SCENARIO,
  RUNNING_COST_SOURCE_LABELS,
  formatMonthsSpan,
  projectCar,
  projectFleet,
  type ProjectionScenario,
} from "@/lib/car-calc";

export default function CarForecastPage() {
  const { currencySymbol } = useTenantPreferences();
  const sym = currencySymbol || "£";
  const { data, loading, error } = useCarFleet();
  const [scenario, setScenario] = useState<ProjectionScenario>(DEFAULT_SCENARIO);
  const now = useMemo(() => new Date(), []);

  const inFleet = useMemo(() => data.cars.filter((c) => c.status !== "sold" && c.status !== "retired"), [data.cars]);
  const fleet = useMemo(() => projectFleet(data, scenario, now, inFleet), [data, scenario, now, inFleet]);
  const carById = useMemo(() => new Map(data.cars.map((c) => [c.id, c])), [data.cars]);

  const chart = useMemo(() => {
    let cum = fleet.totals.netToDate;
    return fleet.yearly.map((y) => {
      cum += y.net;
      return {
        year: String(y.year),
        revenue: Math.round(y.revenue),
        costs: Math.round(y.costs),
        cumulative: Math.round(cum),
      };
    });
  }, [fleet]);

  const sensitivity = useMemo(
    () =>
      [70, 80, 90, 100].map((occ) => {
        const f = projectFleet(data, { ...scenario, occupancyPct: occ }, now, inFleet);
        return { occ, futureNet: f.totals.futureNet, lifetimeNet: f.totals.lifetimeNet };
      }),
    [data, scenario, now, inFleet],
  );

  const insights = useMemo(() => {
    const out: { tone: "bad" | "warn" | "good"; text: string; href?: string }[] = [];
    for (const p of fleet.projections) {
      const car = carById.get(p.carId);
      if (!car) continue;
      const name = carDisplayName(car);
      if (p.weeklyNet < 0) {
        out.push({
          tone: "bad",
          text: `${name} costs more to run than it earns (${money(p.weeklyNet, sym)}/week). Consider raising rent or selling.`,
          href: `/cars/${car.id}`,
        });
      } else if (!p.paidBack && p.paybackDate == null && p.investment > 0) {
        out.push({
          tone: "bad",
          text: `${name} will not pay back its ${money(p.investment, sym)} investment before it must retire.`,
          href: `/cars/${car.id}`,
        });
      }
      if (!p.current && car.status === "active" && p.baseWeeklyRent > 0) {
        out.push({
          tone: "warn",
          text: `${name} is vacant — each empty week loses about ${money(p.baseWeeklyRent, sym)}.`,
          href: `/cars/${car.id}`,
        });
      }
      if (p.life.monthsLeft <= 12 && !p.life.expired) {
        out.push({
          tone: "warn",
          text: `${name} must retire in ${formatMonthsSpan(p.life.monthsLeft)} (${format(p.life.licenceEnd, "MMM yyyy")}). Plan a replacement.`,
          href: `/cars/${car.id}`,
        });
      }
      if (p.weeklyCostSource === "none") {
        out.push({
          tone: "warn",
          text: `${name} has no running costs recorded, so its forecast may be too optimistic. Add costs or a weekly estimate.`,
          href: `/cars/${car.id}/edit`,
        });
      }
    }
    const best = [...fleet.projections]
      .filter((p) => p.roiPct != null)
      .sort((a, b) => (b.roiPct ?? 0) - (a.roiPct ?? 0))[0];
    if (best && (best.roiPct ?? 0) > 0) {
      const car = carById.get(best.carId);
      if (car)
        out.push({
          tone: "good",
          text: `Best performer: ${carDisplayName(car)} with ${Math.round(best.roiPct ?? 0)}% lifetime ROI. More cars like it?`,
          href: `/cars/${car.id}`,
        });
    }
    return out;
  }, [fleet, carById, sym]);

  const state = FleetLoadState({ title: "Forecast", loading, error });
  if (state) return state;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Forecast</h1>
        <p className="text-sm text-muted-foreground">
          What your taxis will earn until each one reaches its maximum licensed age. Move the sliders to test scenarios.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Assumptions</CardTitle>
          <CardDescription>
            Rent comes from each car&apos;s current driver (or its usual rent if vacant). Running costs come from your
            own cost history, a per-car estimate, or the fleet average.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ScenarioControls value={scenario} onChange={setScenario} />
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KPICard title="Rent still to earn" value={money(fleet.totals.futureRevenue, sym)} variant="positive" />
        <KPICard title="Future costs" value={money(fleet.totals.futureCosts, sym)} variant="negative" />
        <KPICard
          title="Future net profit"
          value={money(fleet.totals.futureNet, sym)}
          subtitle={`Incl. ${money(fleet.totals.futureResidual, sym)} resale values`}
          variant={fleet.totals.futureNet >= 0 ? "positive" : "negative"}
        />
        <KPICard
          title="Lifetime net (fleet)"
          value={money(fleet.totals.lifetimeNet, sym)}
          subtitle={`On ${money(fleet.totals.investment, sym)} invested · ROI ${fleet.totals.roiPct != null ? `${Math.round(fleet.totals.roiPct)}%` : "—"}`}
          variant={fleet.totals.lifetimeNet >= 0 ? "positive" : "negative"}
        />
      </div>

      <ProfitBreakdown projections={fleet.projections} cars={data.cars} costs={data.costs} sym={sym} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Year by year</CardTitle>
            <CardDescription>
              Projected rent and costs, with your cumulative position after all investment.
            </CardDescription>
          </CardHeader>
          <CardContent className="h-80">
            {chart.length === 0 ? (
              <p className="text-sm text-muted-foreground">No cars with earning weeks left.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chart} margin={{ top: 8, right: 8, left: 4, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                  <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                  <YAxis tickFormatter={(v: number) => moneyShort(v, sym)} tick={{ fontSize: 12 }} width={56} />
                  <Tooltip formatter={(v) => money(Number(v), sym)} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="revenue" name="Rent" fill="#22c55e" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="costs" name="Running costs" fill="#ef4444" radius={[3, 3, 0, 0]} />
                  <Line dataKey="cumulative" name="Cumulative net position" stroke="#3b82f6" strokeWidth={2} />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>If occupancy changes</CardTitle>
            <CardDescription>Keeping cars rented matters more than anything else.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Occupancy</TableHead>
                  <TableHead className="text-right">Future net</TableHead>
                  <TableHead className="text-right">Lifetime net</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sensitivity.map((s) => (
                  <TableRow key={s.occ} className={s.occ === scenario.occupancyPct ? "bg-muted/50 font-medium" : ""}>
                    <TableCell>{s.occ}%</TableCell>
                    <TableCell className="text-right">
                      <SignedMoney value={s.futureNet} sym={sym} />
                    </TableCell>
                    <TableCell className="text-right">
                      <SignedMoney value={s.lifetimeNet} sym={sym} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {insights.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lightbulb className="h-4 w-4 text-amber-500" /> Things to act on
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {insights.map((i, idx) => (
              <Link
                key={idx}
                href={i.href ?? "#"}
                className={
                  i.tone === "bad"
                    ? "block rounded-md border border-red-500/30 bg-red-500/5 px-3 py-2 text-sm hover:bg-red-500/10"
                    : i.tone === "warn"
                      ? "block rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm hover:bg-amber-500/10"
                      : "block rounded-md border border-green-500/30 bg-green-500/5 px-3 py-2 text-sm hover:bg-green-500/10"
                }
              >
                {i.text}
              </Link>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Per car</CardTitle>
          <CardDescription>Sorted by lifetime net profit.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border">
            <Table className="min-w-[1000px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Car</TableHead>
                  <TableHead>Retires</TableHead>
                  <TableHead className="text-right">Rent/wk</TableHead>
                  <TableHead className="text-right">Cost/wk</TableHead>
                  <TableHead className="text-right">Net to date</TableHead>
                  <TableHead className="text-right">Future net</TableHead>
                  <TableHead className="text-right">Lifetime net</TableHead>
                  <TableHead className="text-right">ROI</TableHead>
                  <TableHead>Payback</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...fleet.projections]
                  .sort((a, b) => b.lifetimeNet - a.lifetimeNet)
                  .map((p) => {
                    const car = carById.get(p.carId)!;
                    return (
                      <TableRow key={p.carId}>
                        <TableCell>
                          <Link href={`/cars/${car.id}`} className="font-medium text-primary hover:underline">
                            {carDisplayName(car)}
                          </Link>
                          <p className="text-xs text-muted-foreground">
                            {p.current ? p.current.driver_name : "Vacant"}
                          </p>
                        </TableCell>
                        <TableCell className="text-xs">
                          {format(p.life.licenceEnd, "MMM yyyy")}
                          <p className="text-muted-foreground">
                            {p.life.expired ? "expired" : `${formatMonthsSpan(p.life.monthsLeft)} left`}
                          </p>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{money(p.projectedWeeklyRent, sym)}</TableCell>
                        <TableCell
                          className="text-right tabular-nums"
                          title={`From ${RUNNING_COST_SOURCE_LABELS[p.weeklyCostSource]}`}
                        >
                          {money(p.weeklyCost, sym)}
                        </TableCell>
                        <TableCell className="text-right">
                          <SignedMoney value={p.netToDate} sym={sym} />
                        </TableCell>
                        <TableCell className="text-right">
                          <SignedMoney value={p.futureNet} sym={sym} />
                        </TableCell>
                        <TableCell className="text-right font-medium">
                          <SignedMoney value={p.lifetimeNet} sym={sym} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {p.roiPct != null ? `${Math.round(p.roiPct)}%` : "—"}
                        </TableCell>
                        <TableCell className="text-xs">
                          {p.paidBack ? (
                            <span className="text-green-600 dark:text-green-400">
                              Paid back{p.paybackDate ? ` ${fmtDate(p.paybackDate, "MMM yy")}` : ""}
                            </span>
                          ) : p.paybackDate ? (
                            fmtDate(p.paybackDate, "MMM yyyy")
                          ) : (
                            <span className="text-red-600 dark:text-red-400">Never</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                {fleet.projections.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                      No cars in service.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <BuyCalculator sym={sym} scenario={scenario} fleetAvgCost={fleet.fleetAvgCost} />
    </div>
  );
}

/** "Should I buy this car?" — runs a hypothetical car through the same projection engine. */
function BuyCalculator({
  sym,
  scenario,
  fleetAvgCost,
}: {
  sym: string;
  scenario: ProjectionScenario;
  fleetAvgCost: number | null;
}) {
  const now = new Date();
  const [price, setPrice] = useState("12000");
  const [year, setYear] = useState(String(now.getFullYear() - 3));
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [maxAge, setMaxAge] = useState("10");
  const [rent, setRent] = useState("250");
  const [cost, setCost] = useState(fleetAvgCost != null ? String(Math.round(fleetAvgCost)) : "50");
  const [extras, setExtras] = useState("0");
  const [plateFee, setPlateFee] = useState("0");
  const [resale, setResale] = useState("1500");

  const result = useMemo(() => {
    const y = Number(year);
    const m = Number(month);
    if (!(y >= 1990 && m >= 1 && m <= 12)) return null;
    const today = format(new Date(), "yyyy-MM-dd");
    const car: Car = {
      id: "calc",
      name: "Candidate",
      plate_number: "",
      registration_number: "",
      make: "",
      model: "",
      colour: "",
      fuel_type: "hybrid",
      reg_year: y,
      reg_month: m,
      max_age_years: Number(maxAge) || 10,
      purchase_date: today,
      purchase_price: (Number(price) || 0) + (Number(extras) || 0),
      residual_value: Number(resale) || 0,
      default_weekly_rent: Number(rent) || 0,
      est_weekly_running_cost: Number(cost) || 0,
      yearly_plate_fee: Number(plateFee) || 0,
      plate_expiry: null,
      mot_expiry: null,
      insurance_expiry: null,
      mileage: null,
      status: "active",
      notes: "",
      created_at: new Date().toISOString(),
    };
    return projectCar(car, { ...EMPTY_FLEET, cars: [car] }, scenario, new Date(), null);
  }, [price, year, month, maxAge, rent, cost, extras, plateFee, resale, scenario]);

  const yearOptions = Array.from({ length: 15 }, (_, i) => String(now.getFullYear() - i)).map((v) => ({
    value: v,
    label: v,
  }));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Calculator className="h-4 w-4" /> Should I buy this car?
        </CardTitle>
        <CardDescription>
          Older cars are cheaper but have fewer earning years left. Uses the assumptions above.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-2">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="bc-price">Price ({sym})</Label>
            <Input id="bc-price" type="number" min="0" value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bc-extras">Setup costs ({sym})</Label>
            <Input id="bc-extras" type="number" min="0" value={extras} onChange={(e) => setExtras(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Registration year</Label>
            <SimpleSelect value={year} onChange={setYear} options={yearOptions} />
          </div>
          <div className="space-y-1.5">
            <Label>Registration month</Label>
            <SimpleSelect
              value={month}
              onChange={setMonth}
              options={MONTH_NAMES.map((l, i) => ({ value: String(i + 1), label: l }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bc-rent">Weekly rent ({sym})</Label>
            <Input id="bc-rent" type="number" min="0" value={rent} onChange={(e) => setRent(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bc-cost">Weekly running cost ({sym})</Label>
            <Input id="bc-cost" type="number" min="0" value={cost} onChange={(e) => setCost(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bc-plate">Yearly plate fee ({sym})</Label>
            <Input
              id="bc-plate"
              type="number"
              min="0"
              value={plateFee}
              onChange={(e) => setPlateFee(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bc-resale">Resale at end ({sym})</Label>
            <Input id="bc-resale" type="number" min="0" value={resale} onChange={(e) => setResale(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bc-age">Max age (years)</Label>
            <Input
              id="bc-age"
              type="number"
              min="1"
              max="30"
              value={maxAge}
              onChange={(e) => setMaxAge(e.target.value)}
            />
          </div>
        </div>
        {result ? (
          <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Earning time left</span>
              <span className="font-medium">
                {result.life.expired
                  ? "None — already past max age"
                  : `${formatMonthsSpan(result.life.monthsLeft)} (until ${format(result.life.licenceEnd, "MMM yyyy")})`}
              </span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Rent earned</span>
              <span className="tabular-nums">{money(result.futureRevenue, sym)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Running costs + plate fees</span>
              <span className="tabular-nums">−{money(result.futureCosts, sym)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Purchase + setup</span>
              <span className="tabular-nums">−{money(result.investment, sym)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Resale</span>
              <span className="tabular-nums">+{money(result.futureResidual, sym)}</span>
            </div>
            <div className="flex justify-between border-t pt-3 text-base font-semibold">
              <span>Profit over its life</span>
              <SignedMoney value={result.lifetimeNet} sym={sym} />
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Return on money</span>
              <span className="font-medium">{result.roiPct != null ? `${Math.round(result.roiPct)}%` : "—"}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Pays for itself by</span>
              <span className="font-medium">
                {result.paybackDate ? (
                  fmtDate(result.paybackDate, "MMM yyyy")
                ) : (
                  <span className="text-red-600 dark:text-red-400">Never</span>
                )}
              </span>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
