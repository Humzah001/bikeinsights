"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { Banknote, Download, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTenantPreferences } from "@/components/tenant/TenantPreferencesProvider";
import {
  CarStatusBadge,
  DriverBadge,
  FleetLoadState,
  LifeBar,
  SignedMoney,
  SimpleSelect,
  money,
  useCarFleet,
} from "@/components/cars/shared";
import { RecordPaymentDialog } from "@/components/cars/dialogs";
import { CAR_FUEL_LABELS, CAR_STATUS_LABELS, carDisplayName } from "@/lib/car-types";
import { DEFAULT_SCENARIO, formatMonthsSpan, projectFleet } from "@/lib/car-calc";

type SortKey = "name" | "retire" | "profit" | "arrears" | "roi";

function csvCell(v: unknown): string {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export default function CarFleetPage() {
  const { currencySymbol } = useTenantPreferences();
  const sym = currencySymbol || "£";
  const { data, loading, error, reload } = useCarFleet();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("in_fleet");
  const [occupancy, setOccupancy] = useState("all");
  const [fuel, setFuel] = useState("all");
  const [sort, setSort] = useState<SortKey>("name");
  const [payOpen, setPayOpen] = useState(false);

  const asOf = useMemo(() => new Date(), []);
  const fleet = useMemo(() => projectFleet(data, DEFAULT_SCENARIO, asOf), [data, asOf]);
  const byId = useMemo(() => new Map(fleet.projections.map((p) => [p.carId, p])), [fleet]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = data.cars.filter((c) => {
      const p = byId.get(c.id);
      if (status === "in_fleet" && (c.status === "sold" || c.status === "retired")) return false;
      if (status !== "all" && status !== "in_fleet" && c.status !== status) return false;
      if (occupancy === "let" && !p?.current) return false;
      if (occupancy === "vacant" && p?.current) return false;
      if (fuel !== "all" && c.fuel_type !== fuel) return false;
      if (needle) {
        const hay = [c.name, c.make, c.model, c.registration_number, c.plate_number, p?.current?.driver_name ?? ""]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    return list.sort((a, b) => {
      const pa = byId.get(a.id)!;
      const pb = byId.get(b.id)!;
      switch (sort) {
        case "retire":
          return pa.life.licenceEnd.getTime() - pb.life.licenceEnd.getTime();
        case "profit":
          return pb.netToDate - pa.netToDate;
        case "arrears":
          return pb.arrears - pa.arrears;
        case "roi":
          return (pb.roiPct ?? -Infinity) - (pa.roiPct ?? -Infinity);
        default:
          return carDisplayName(a).localeCompare(carDisplayName(b));
      }
    });
  }, [data.cars, byId, q, status, occupancy, fuel, sort]);

  function exportCsv() {
    const header = [
      "Name",
      "Registration",
      "Plate",
      "Make",
      "Model",
      "Reg month",
      "Licensed until",
      "Status",
      "Driver",
      "Weekly rent",
      "Rent owed",
      "Investment",
      "Rent collected",
      "Running costs",
      "Net to date",
      "Projected lifetime net",
      "ROI %",
    ];
    const lines = rows.map((c) => {
      const p = byId.get(c.id)!;
      return [
        c.name,
        c.registration_number,
        c.plate_number,
        c.make,
        c.model,
        `${c.reg_year}-${String(c.reg_month).padStart(2, "0")}`,
        format(p.life.licenceEnd, "yyyy-MM"),
        CAR_STATUS_LABELS[c.status],
        p.current?.driver_name ?? "",
        p.baseWeeklyRent,
        p.arrears.toFixed(2),
        p.investment.toFixed(2),
        p.revenueToDate.toFixed(2),
        p.operatingCostsToDate.toFixed(2),
        p.netToDate.toFixed(2),
        p.lifetimeNet.toFixed(0),
        p.roiPct != null ? p.roiPct.toFixed(0) : "",
      ]
        .map(csvCell)
        .join(",");
    });
    const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `taxi-fleet-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const state = FleetLoadState({ title: "Taxis", loading, error });
  if (state) return state;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Taxis</h1>
          <p className="text-sm text-muted-foreground">
            {data.cars.length} car{data.cars.length === 1 ? "" : "s"} · click a car for its full report
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setPayOpen(true)} disabled={data.cars.length === 0}>
            <Banknote className="mr-1 h-4 w-4" /> Record rent
          </Button>
          <Button variant="outline" onClick={exportCsv} disabled={rows.length === 0}>
            <Download className="mr-1 h-4 w-4" /> CSV
          </Button>
          <Button asChild>
            <Link href="/cars/new">
              <Plus className="mr-1 h-4 w-4" /> Add taxi
            </Link>
          </Button>
        </div>
      </div>

      {data.cars.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="text-lg font-semibold">No taxis yet</p>
            <p className="max-w-md text-sm text-muted-foreground">
              Add your first car with its registration month, purchase price and weekly rent. The app works out when it
              must retire and how much it will earn until then.
            </p>
            <Button asChild>
              <Link href="/cars/new">
                <Plus className="mr-1 h-4 w-4" /> Add taxi
              </Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <div className="relative lg:col-span-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search reg, plate, driver…"
                className="pl-8"
              />
            </div>
            <SimpleSelect
              value={status}
              onChange={setStatus}
              options={[
                { value: "in_fleet", label: "In fleet" },
                { value: "all", label: "All statuses" },
                ...Object.entries(CAR_STATUS_LABELS).map(([value, label]) => ({ value, label })),
              ]}
            />
            <SimpleSelect
              value={occupancy}
              onChange={setOccupancy}
              options={[
                { value: "all", label: "Let & vacant" },
                { value: "let", label: "With driver" },
                { value: "vacant", label: "Vacant" },
              ]}
            />
            <SimpleSelect
              value={fuel}
              onChange={setFuel}
              options={[
                { value: "all", label: "All fuel types" },
                ...Object.entries(CAR_FUEL_LABELS).map(([value, label]) => ({ value, label })),
              ]}
            />
            <SimpleSelect
              value={sort}
              onChange={(v) => setSort(v as SortKey)}
              options={[
                { value: "name", label: "Sort: name" },
                { value: "retire", label: "Sort: retires soonest" },
                { value: "profit", label: "Sort: most profit to date" },
                { value: "roi", label: "Sort: best lifetime ROI" },
                { value: "arrears", label: "Sort: most rent owed" },
              ]}
            />
          </div>

          <div className="overflow-x-auto rounded-md border">
            <Table className="min-w-[960px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Car</TableHead>
                  <TableHead>Driver</TableHead>
                  <TableHead className="text-right">Weekly rent</TableHead>
                  <TableHead className="text-right">Rent owed</TableHead>
                  <TableHead className="w-[170px]">Licensed until</TableHead>
                  <TableHead className="text-right">Net to date</TableHead>
                  <TableHead className="text-right">Lifetime forecast</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((c) => {
                  const p = byId.get(c.id)!;
                  return (
                    <TableRow key={c.id}>
                      <TableCell>
                        <Link href={`/cars/${c.id}`} className="font-medium text-primary hover:underline">
                          {carDisplayName(c)}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {[
                            c.registration_number,
                            c.plate_number && `Plate ${c.plate_number}`,
                            [c.make, c.model].filter(Boolean).join(" "),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </TableCell>
                      <TableCell>
                        <DriverBadge name={p.current?.driver_name} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {p.baseWeeklyRent > 0 ? money(p.baseWeeklyRent, sym) : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {p.arrears > 0 ? (
                          <span className="font-medium text-red-600 dark:text-red-400">{money(p.arrears, sym)}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-between text-xs">
                          <span>{format(p.life.licenceEnd, "MMM yyyy")}</span>
                          <span className="text-muted-foreground">
                            {p.life.expired ? "expired" : `${formatMonthsSpan(p.life.monthsLeft)} left`}
                          </span>
                        </div>
                        <LifeBar pct={p.life.pctUsed} className="mt-1" />
                      </TableCell>
                      <TableCell className="text-right">
                        <SignedMoney value={p.netToDate} sym={sym} />
                      </TableCell>
                      <TableCell className="text-right">
                        <SignedMoney value={p.lifetimeNet} sym={sym} />
                        {p.roiPct != null ? (
                          <p className="text-xs text-muted-foreground">ROI {Math.round(p.roiPct)}%</p>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <CarStatusBadge status={c.status} />
                      </TableCell>
                    </TableRow>
                  );
                })}
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                      No cars match these filters.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">
            Lifetime forecast assumes {DEFAULT_SCENARIO.occupancyPct}% occupancy and {DEFAULT_SCENARIO.costInflationPct}
            % yearly cost growth. Change the assumptions on the Forecast page.
          </p>
        </>
      )}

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
