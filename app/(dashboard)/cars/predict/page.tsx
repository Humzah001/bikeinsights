"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useTenantPreferences } from "@/components/tenant/TenantPreferencesProvider";
import { FleetLoadState, SignedMoney, SimpleSelect, money, useCarFleet } from "@/components/cars/shared";
import { carDisplayName, type Car, type CarFleetData } from "@/lib/car-types";
import {
  DEFAULT_SCENARIO,
  fleetAverageWeeklyCost,
  formatMonthsSpan,
  predictProfit,
  weeklyFromYearly,
  yearlyFromWeekly,
} from "@/lib/car-calc";
import { userFacingApiError } from "@/lib/user-facing-error";

export default function CarPredictPage() {
  const { currencySymbol } = useTenantPreferences();
  const sym = currencySymbol || "£";
  const { data, loading, error, reload } = useCarFleet();
  const [occupancy, setOccupancy] = useState(String(DEFAULT_SCENARIO.occupancyPct));
  const now = useMemo(() => new Date(), []);
  const fleetAvg = useMemo(() => fleetAverageWeeklyCost(data, now), [data, now]);
  const cars = data.cars.filter((c) => c.status === "active" || c.status === "off_road");

  const state = FleetLoadState({ title: "Profit prediction", loading, error });
  if (state) return state;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Profit prediction</h1>
          <p className="text-sm text-muted-foreground">
            Enter the yearly plate price and maintenance to see what each taxi will make until it must retire.
          </p>
        </div>
        <div className="w-full space-y-1.5 sm:w-52">
          <Label htmlFor="occ">Weeks rented out</Label>
          <SimpleSelect
            id="occ"
            value={occupancy}
            onChange={setOccupancy}
            options={[100, 90, 80, 70, 60, 50].map((n) => ({ value: String(n), label: `${n}% of weeks` }))}
          />
        </div>
      </div>

      {cars.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            No taxis in service.{" "}
            <Link href="/cars/new" className="text-primary hover:underline">
              Add taxi
            </Link>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {cars.map((car) => (
          <PredictionCard
            key={car.id}
            car={car}
            data={data}
            occupancy={Number(occupancy)}
            fleetAvg={fleetAvg}
            now={now}
            sym={sym}
            onSaved={reload}
          />
        ))}
      </div>
    </div>
  );
}

function PredictionCard({
  car,
  data,
  occupancy,
  fleetAvg,
  now,
  sym,
  onSaved,
}: {
  car: Car;
  data: CarFleetData;
  occupancy: number;
  fleetAvg: number | null;
  now: Date;
  sym: string;
  onSaved: () => Promise<void>;
}) {
  const [plate, setPlate] = useState(car.yearly_plate_fee > 0 ? String(car.yearly_plate_fee) : "");
  const [maintenance, setMaintenance] = useState(
    car.est_weekly_running_cost != null ? String(yearlyFromWeekly(car.est_weekly_running_cost)) : "",
  );
  const [saving, setSaving] = useState(false);

  const plateFee = Math.max(0, Number(plate) || 0);
  const weeklyCost = maintenance.trim() === "" ? null : weeklyFromYearly(Math.max(0, Number(maintenance) || 0));
  const plateChanged = plateFee !== car.yearly_plate_fee;
  // Compare what is shown, so an estimate entered per week elsewhere is not seen as an edit.
  const savedYearly = car.est_weekly_running_cost != null ? String(yearlyFromWeekly(car.est_weekly_running_cost)) : "";
  const costChanged = maintenance.trim() !== savedYearly;
  const draft: Car = {
    ...car,
    yearly_plate_fee: plateFee,
    est_weekly_running_cost: costChanged ? weeklyCost : car.est_weekly_running_cost,
  };
  const r = predictProfit(draft, data, occupancy, now, fleetAvg);
  const p = r.projection;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/cars/${car.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(plateChanged ? { yearly_plate_fee: plateFee } : {}),
          ...(costChanged ? { est_weekly_running_cost: weeklyCost } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(userFacingApiError(json?.error, "Could not save"));
        return;
      }
      toast.success(`${carDisplayName(car)} saved`);
      await onSaved();
    } catch {
      toast.error("Something went wrong");
    } finally {
      setSaving(false);
    }
  }

  const row = (label: string, value: string) => (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <Link href={`/cars/${car.id}`} className="hover:underline">
            {carDisplayName(car)}
          </Link>
        </CardTitle>
        <CardDescription>
          {p.life.expired
            ? "Past its maximum age, so there is nothing left to earn."
            : `Can work until ${format(p.life.licenceEnd, "MMMM yyyy")} (${formatMonthsSpan(p.life.monthsLeft)} left)`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={save} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`plate-${car.id}`}>Taxi plate per year ({sym})</Label>
              <Input
                id={`plate-${car.id}`}
                type="number"
                min="0"
                step="0.01"
                value={plate}
                onChange={(e) => setPlate(e.target.value)}
                placeholder="0"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`maint-${car.id}`}>Maintenance per year ({sym})</Label>
              <Input
                id={`maint-${car.id}`}
                type="number"
                min="0"
                step="1"
                value={maintenance}
                onChange={(e) => setMaintenance(e.target.value)}
                placeholder={`Auto: ${yearlyFromWeekly(p.weeklyCost)}`}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Maintenance covers all yearly running costs except the plate. Leave it blank to use your recorded costs.
          </p>
          {plateChanged || costChanged ? (
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          ) : null}
        </form>
        <div className="space-y-1.5 border-t pt-3 text-sm">
          {row(`Rent (${money(p.baseWeeklyRent, sym)}/week)`, `+${money(r.rent, sym)}`)}
          {row(`Taxi plate (${p.plateFeesLeft} payment${p.plateFeesLeft === 1 ? "" : "s"})`, `−${money(r.plate, sym)}`)}
          {row("Maintenance", `−${money(r.maintenance, sym)}`)}
          <div className="flex justify-between gap-3 border-t pt-2 text-base font-semibold">
            <span>Predicted net profit</span>
            <SignedMoney value={r.net} sym={sym} />
          </div>
          {p.investment > 0 ? (
            <p className="text-xs text-muted-foreground">
              From today on, before the {money(p.investment, sym)} you invested in this taxi.
            </p>
          ) : null}
          {p.rentSource === "none" ? (
            <p className="text-xs text-red-600 dark:text-red-400">
              No rent set. Add a driver or a usual weekly rent to predict profit.
            </p>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
