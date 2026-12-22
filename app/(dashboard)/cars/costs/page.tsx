"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { format, subMonths } from "date-fns";
import { toast } from "sonner";
import { Download, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { KPICard } from "@/components/dashboard/KPICard";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTenantPreferences } from "@/components/tenant/TenantPreferencesProvider";
import { FleetLoadState, SimpleSelect, fmtDate, money, useCarFleet } from "@/components/cars/shared";
import { CostDialog, PlatePaymentDialog } from "@/components/cars/dialogs";
import {
  CAR_COST_TYPE_LABELS,
  carCostCategoryLabel,
  carDisplayName,
  type CarCost,
  type CarCostType,
} from "@/lib/car-types";
import { userFacingApiError } from "@/lib/user-facing-error";
import { cn } from "@/lib/utils";

const TYPE_CLASS: Record<CarCostType, string> = {
  investment: "bg-violet-500/15 text-violet-700 dark:text-violet-400",
  repair: "bg-red-500/15 text-red-700 dark:text-red-400",
  maintenance: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  expense: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
};

const TYPES: CarCostType[] = ["investment", "repair", "maintenance", "expense"];

export default function CarCostsPage() {
  const { currencySymbol } = useTenantPreferences();
  const sym = currencySymbol || "£";
  const { data, loading, error, reload } = useCarFleet();
  const [type, setType] = useState<"all" | CarCostType>("all");
  const [carFilter, setCarFilter] = useState("all");
  const [month, setMonth] = useState("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [plateOpen, setPlateOpen] = useState(false);
  const [editing, setEditing] = useState<CarCost | null>(null);

  const now = useMemo(() => new Date(), []);
  const carById = useMemo(() => new Map(data.cars.map((c) => [c.id, c])), [data.cars]);

  const scoped = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return data.costs.filter((c) => {
      if (carFilter === "fleet" && c.car_id != null) return false;
      if (carFilter !== "all" && carFilter !== "fleet" && c.car_id !== carFilter) return false;
      if (month !== "all" && !c.date.startsWith(month)) return false;
      if (needle && ![c.description, c.vendor, c.notes, c.category].join(" ").toLowerCase().includes(needle))
        return false;
      return true;
    });
  }, [data.costs, carFilter, month, q]);

  const byType = useMemo(() => {
    const m: Record<CarCostType, number> = { investment: 0, repair: 0, maintenance: 0, expense: 0 };
    for (const c of scoped) m[c.type] += c.amount;
    return m;
  }, [scoped]);

  const rows = type === "all" ? scoped : scoped.filter((c) => c.type === type);
  const rowsTotal = rows.reduce((s, c) => s + c.amount, 0);

  const monthOptions = useMemo(
    () => [
      { value: "all", label: "All time" },
      ...Array.from({ length: 24 }, (_, i) => {
        const d = subMonths(now, i);
        return { value: format(d, "yyyy-MM"), label: format(d, "MMMM yyyy") };
      }),
    ],
    [now],
  );

  async function remove(id: string) {
    if (!confirm("Delete this cost?")) return;
    const res = await fetch(`/api/cars/costs/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      toast.error(userFacingApiError(j?.error, "Could not delete"));
      return;
    }
    toast.success("Cost deleted");
    void reload();
  }

  function exportCsv() {
    const esc = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = rows.map((c) => {
      const car = c.car_id ? carById.get(c.car_id) : null;
      return [
        c.date,
        car ? carDisplayName(car) : "Fleet",
        CAR_COST_TYPE_LABELS[c.type],
        carCostCategoryLabel(c.type, c.category),
        c.description,
        c.vendor,
        c.odometer ?? "",
        c.amount.toFixed(2),
      ]
        .map(esc)
        .join(",");
    });
    const blob = new Blob([["Date,Car,Type,Category,Description,Supplier,Mileage,Amount", ...lines].join("\n")], {
      type: "text/csv",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `taxi-costs-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const state = FleetLoadState({ title: "Costs & repairs", loading, error });
  if (state) return state;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Costs & repairs</h1>
          <p className="text-sm text-muted-foreground">Investment, repairs, maintenance and running expenses.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportCsv} disabled={rows.length === 0}>
            <Download className="mr-1 h-4 w-4" /> CSV
          </Button>
          <Button variant="outline" onClick={() => setPlateOpen(true)} disabled={data.cars.length === 0}>
            Pay taxi plate
          </Button>
          <Button
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
            disabled={data.cars.length === 0}
          >
            <Plus className="mr-1 h-4 w-4" /> Add cost
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {TYPES.map((t) => (
          <button key={t} type="button" onClick={() => setType(type === t ? "all" : t)} className="text-left">
            <KPICard
              title={CAR_COST_TYPE_LABELS[t]}
              value={money(byType[t], sym)}
              subtitle={type === t ? "Showing only these — click to clear" : "Click to filter"}
              className={cn("transition-shadow hover:shadow-md", type === t && "ring-2 ring-primary")}
            />
          </button>
        ))}
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search description, garage…"
            className="pl-8"
          />
        </div>
        <SimpleSelect
          value={type}
          onChange={(v) => setType(v as "all" | CarCostType)}
          options={[
            { value: "all", label: "All types" },
            ...TYPES.map((t) => ({ value: t, label: CAR_COST_TYPE_LABELS[t] })),
          ]}
        />
        <SimpleSelect
          value={carFilter}
          onChange={setCarFilter}
          options={[
            { value: "all", label: "All cars + fleet" },
            { value: "fleet", label: "Fleet overheads only" },
            ...data.cars.map((c) => ({ value: c.id, label: carDisplayName(c) })),
          ]}
        />
        <SimpleSelect value={month} onChange={setMonth} options={monthOptions} />
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table className="min-w-[860px]">
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Car</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Garage / supplier</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="w-[90px]" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((c) => {
              const car = c.car_id ? carById.get(c.car_id) : null;
              return (
                <TableRow key={c.id}>
                  <TableCell>{fmtDate(c.date)}</TableCell>
                  <TableCell>
                    {car ? (
                      <Link href={`/cars/${car.id}`} className="text-primary hover:underline">
                        {carDisplayName(car)}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">Whole fleet</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge className={TYPE_CLASS[c.type]}>{CAR_COST_TYPE_LABELS[c.type]}</Badge>
                    <p className="mt-0.5 text-xs text-muted-foreground">{carCostCategoryLabel(c.type, c.category)}</p>
                  </TableCell>
                  <TableCell>
                    {c.description}
                    {c.odometer != null ? (
                      <p className="text-xs text-muted-foreground">{c.odometer.toLocaleString("en-GB")} miles</p>
                    ) : null}
                  </TableCell>
                  <TableCell>{c.vendor || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(c.amount, sym, 2)}</TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Edit"
                        onClick={() => {
                          setEditing(c);
                          setOpen(true);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="text-destructive"
                        aria-label="Delete"
                        onClick={() => remove(c.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                  {data.cars.length === 0
                    ? "Add a taxi first, then log its costs here."
                    : "No costs match these filters."}
                </TableCell>
              </TableRow>
            ) : (
              <TableRow>
                <TableCell colSpan={5} className="text-right font-medium">
                  Total
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{money(rowsTotal, sym, 2)}</TableCell>
                <TableCell />
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <CostDialog
        open={open}
        onOpenChange={setOpen}
        cars={data.cars}
        initial={editing}
        defaultType={type === "all" ? "repair" : type}
        defaultCarId={carFilter !== "all" && carFilter !== "fleet" ? carFilter : undefined}
        sym={sym}
        onSaved={reload}
      />
      <PlatePaymentDialog
        open={plateOpen}
        onOpenChange={setPlateOpen}
        cars={data.cars}
        defaultCarId={carFilter !== "all" && carFilter !== "fleet" ? carFilter : undefined}
        sym={sym}
        onSaved={reload}
      />
    </div>
  );
}
