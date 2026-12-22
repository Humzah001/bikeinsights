"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { format } from "date-fns";
import { toast } from "sonner";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { userFacingApiError } from "@/lib/user-facing-error";
import { CAR_FUEL_LABELS, CAR_STATUS_LABELS, type Car } from "@/lib/car-types";
import { carLifeStatus, formatMonthsSpan } from "@/lib/car-calc";
import { useTenantPreferences } from "@/components/tenant/TenantPreferencesProvider";
import { MONTH_NAMES, SimpleSelect, money, todayIso } from "./shared";

type Values = Record<string, string>;

function initialValues(car?: Car | null): Values {
  const now = new Date();
  return {
    name: car?.name ?? "",
    make: car?.make ?? "",
    model: car?.model ?? "",
    colour: car?.colour ?? "",
    fuel_type: car?.fuel_type ?? "hybrid",
    registration_number: car?.registration_number ?? "",
    plate_number: car?.plate_number ?? "",
    reg_year: String(car?.reg_year ?? now.getFullYear()),
    reg_month: String(car?.reg_month ?? now.getMonth() + 1),
    max_age_years: String(car?.max_age_years ?? 10),
    yearly_plate_fee: car?.yearly_plate_fee ? String(car.yearly_plate_fee) : "",
    plate_expiry: car?.plate_expiry ?? "",
    mot_expiry: car?.mot_expiry ?? "",
    insurance_expiry: car?.insurance_expiry ?? "",
    mileage: car?.mileage != null ? String(car.mileage) : "",
    purchase_date: car?.purchase_date ?? "",
    purchase_price: car ? String(car.purchase_price) : "",
    residual_value: car ? String(car.residual_value) : "",
    default_weekly_rent: car ? String(car.default_weekly_rent) : "",
    est_weekly_running_cost: car?.est_weekly_running_cost != null ? String(car.est_weekly_running_cost) : "",
    status: car?.status ?? "active",
    notes: car?.notes ?? "",
    // first driver (new cars only)
    driver_name: "",
    driver_phone: "",
    driver_start: todayIso(),
    driver_rent: "",
    driver_deposit: "",
  };
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function CarForm({ car }: { car?: Car | null }) {
  const router = useRouter();
  const { currencySymbol } = useTenantPreferences();
  const sym = currencySymbol || "£";
  const [v, setV] = useState<Values>(() => initialValues(car));
  const [saving, setSaving] = useState(false);
  const isEdit = Boolean(car);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setV((prev) => ({ ...prev, [k]: e.target.value }));
  const setVal = (k: string) => (val: string) => setV((prev) => ({ ...prev, [k]: val }));

  const life = useMemo(() => {
    const y = Number(v.reg_year);
    const m = Number(v.reg_month);
    const a = Number(v.max_age_years) || 10;
    if (!(y >= 1990 && y <= 2100 && m >= 1 && m <= 12)) return null;
    return carLifeStatus({ reg_year: y, reg_month: m, max_age_years: a } as Car, new Date());
  }, [v.reg_year, v.reg_month, v.max_age_years]);

  const rentForPreview = Number(v.driver_rent) || Number(v.default_weekly_rent) || 0;

  const yearOptions = useMemo(() => {
    const now = new Date().getFullYear();
    return Array.from({ length: 25 }, (_, i) => String(now + 1 - i)).map((y) => ({ value: y, label: y }));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const body: Record<string, unknown> = {
      name: v.name,
      make: v.make,
      model: v.model,
      colour: v.colour,
      fuel_type: v.fuel_type,
      registration_number: v.registration_number,
      plate_number: v.plate_number,
      reg_year: Number(v.reg_year),
      reg_month: Number(v.reg_month),
      max_age_years: Number(v.max_age_years) || 10,
      plate_expiry: v.plate_expiry,
      mot_expiry: v.mot_expiry,
      insurance_expiry: v.insurance_expiry,
      mileage: v.mileage,
      purchase_date: v.purchase_date,
      purchase_price: Number(v.purchase_price) || 0,
      residual_value: Number(v.residual_value) || 0,
      default_weekly_rent: Number(v.default_weekly_rent) || 0,
      est_weekly_running_cost: v.est_weekly_running_cost === "" ? null : Number(v.est_weekly_running_cost),
      status: v.status,
      notes: v.notes,
    };
    const plateFee = Number(v.yearly_plate_fee) || 0;
    if (plateFee !== (car?.yearly_plate_fee ?? 0)) body.yearly_plate_fee = plateFee;
    if (!isEdit && v.driver_name.trim()) {
      body.driver = {
        driver_name: v.driver_name,
        driver_phone: v.driver_phone,
        start_date: v.driver_start,
        weekly_rent: Number(v.driver_rent) || Number(v.default_weekly_rent) || 0,
        deposit: Number(v.driver_deposit) || 0,
      };
    }
    try {
      const res = await fetch(isEdit ? `/api/cars/${car!.id}` : "/api/cars", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(userFacingApiError(json?.error, "Could not save the car"));
        return;
      }
      toast.success(isEdit ? "Car updated" : "Car added");
      router.push(`/cars/${json.id ?? car?.id}`);
      router.refresh();
    } catch {
      toast.error("Something went wrong");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle>Vehicle</CardTitle>
            <CardDescription>How you identify this taxi.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name / fleet no." htmlFor="name" hint="Short label, e.g. “Prius 07”.">
                <Input id="name" value={v.name} onChange={set("name")} />
              </Field>
              <Field label="Registration number *" htmlFor="reg">
                <Input
                  id="reg"
                  value={v.registration_number}
                  onChange={set("registration_number")}
                  className="uppercase"
                  required
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Taxi plate number" htmlFor="plate" hint="Council licence plate / badge no.">
                <Input id="plate" value={v.plate_number} onChange={set("plate_number")} className="uppercase" />
              </Field>
              <Field label="Fuel">
                <SimpleSelect
                  value={v.fuel_type}
                  onChange={setVal("fuel_type")}
                  options={Object.entries(CAR_FUEL_LABELS).map(([value, label]) => ({ value, label }))}
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Make" htmlFor="make">
                <Input id="make" value={v.make} onChange={set("make")} placeholder="Toyota" />
              </Field>
              <Field label="Model" htmlFor="model">
                <Input id="model" value={v.model} onChange={set("model")} placeholder="Prius+" />
              </Field>
              <Field label="Colour" htmlFor="colour">
                <Input id="colour" value={v.colour} onChange={set("colour")} />
              </Field>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Registration & licensing</CardTitle>
            <CardDescription>The registration month decides when the car must come off the road.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Registration year *">
                <SimpleSelect value={v.reg_year} onChange={setVal("reg_year")} options={yearOptions} />
              </Field>
              <Field label="Registration month *">
                <SimpleSelect
                  value={v.reg_month}
                  onChange={setVal("reg_month")}
                  options={MONTH_NAMES.map((label, i) => ({ value: String(i + 1), label }))}
                />
              </Field>
              <Field label="Max licensed age (years)" htmlFor="maxage" hint="Most councils: 10.">
                <Input
                  id="maxage"
                  type="number"
                  min="1"
                  max="30"
                  value={v.max_age_years}
                  onChange={set("max_age_years")}
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Plate licence expiry" htmlFor="plate_exp">
                <Input id="plate_exp" type="date" value={v.plate_expiry} onChange={set("plate_expiry")} />
              </Field>
              <Field label="NCT expiry" htmlFor="mot_exp">
                <Input id="mot_exp" type="date" value={v.mot_expiry} onChange={set("mot_expiry")} />
              </Field>
              <Field label="Insurance expiry" htmlFor="ins_exp">
                <Input id="ins_exp" type="date" value={v.insurance_expiry} onChange={set("insurance_expiry")} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field
                label={`Yearly plate fee (${sym})`}
                htmlFor="plate_fee"
                hint="Paid every year on the plate expiry date."
              >
                <Input
                  id="plate_fee"
                  type="number"
                  step="0.01"
                  min="0"
                  value={v.yearly_plate_fee}
                  onChange={set("yearly_plate_fee")}
                />
              </Field>
              <Field label="Current mileage" htmlFor="mileage">
                <Input id="mileage" type="number" min="0" value={v.mileage} onChange={set("mileage")} />
              </Field>
              <Field label="Status">
                <SimpleSelect
                  value={v.status}
                  onChange={setVal("status")}
                  options={Object.entries(CAR_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
                />
              </Field>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Investment & earnings</CardTitle>
            <CardDescription>Used for the profit report and lifetime forecast.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Purchase date" htmlFor="pdate">
                <Input id="pdate" type="date" value={v.purchase_date} onChange={set("purchase_date")} />
              </Field>
              <Field
                label={`Purchase price (${sym})`}
                htmlFor="pprice"
                hint="Add conversion, plate fees etc. later as Investment costs."
              >
                <Input
                  id="pprice"
                  type="number"
                  step="0.01"
                  min="0"
                  value={v.purchase_price}
                  onChange={set("purchase_price")}
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={`Usual weekly rent (${sym})`} htmlFor="drent" hint="Assumed when the car has no driver.">
                <Input
                  id="drent"
                  type="number"
                  step="0.01"
                  min="0"
                  value={v.default_weekly_rent}
                  onChange={set("default_weekly_rent")}
                />
              </Field>
              <Field
                label={`Weekly running cost (${sym})`}
                htmlFor="wcost"
                hint="Leave blank to work it out from your costs. Don't include the plate fee."
              >
                <Input
                  id="wcost"
                  type="number"
                  step="0.01"
                  min="0"
                  value={v.est_weekly_running_cost}
                  onChange={set("est_weekly_running_cost")}
                  placeholder="Auto"
                />
              </Field>
              <Field
                label={v.status === "sold" ? `Sale price (${sym})` : `Resale value at end (${sym})`}
                htmlFor="resid"
              >
                <Input
                  id="resid"
                  type="number"
                  step="0.01"
                  min="0"
                  value={v.residual_value}
                  onChange={set("residual_value")}
                />
              </Field>
            </div>
          </CardContent>
        </Card>

        {!isEdit ? (
          <Card>
            <CardHeader>
              <CardTitle>Driver (optional)</CardTitle>
              <CardDescription>
                Who is renting the car now. You can also do this later from the car page.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Driver name" htmlFor="dname">
                  <Input id="dname" value={v.driver_name} onChange={set("driver_name")} />
                </Field>
                <Field label="Phone" htmlFor="dphone">
                  <Input id="dphone" type="tel" value={v.driver_phone} onChange={set("driver_phone")} />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Start date" htmlFor="dstart">
                  <Input id="dstart" type="date" value={v.driver_start} onChange={set("driver_start")} />
                </Field>
                <Field label={`Weekly rent (${sym})`} htmlFor="drent2">
                  <Input
                    id="drent2"
                    type="number"
                    step="0.01"
                    min="0"
                    value={v.driver_rent}
                    onChange={set("driver_rent")}
                    placeholder={v.default_weekly_rent || ""}
                  />
                </Field>
                <Field label={`Deposit (${sym})`} htmlFor="ddep">
                  <Input
                    id="ddep"
                    type="number"
                    step="0.01"
                    min="0"
                    value={v.driver_deposit}
                    onChange={set("driver_deposit")}
                  />
                </Field>
              </div>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardContent className="pt-4">
            <Field label="Notes" htmlFor="notes">
              <textarea
                id="notes"
                value={v.notes}
                onChange={set("notes")}
                rows={3}
                className="w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
              />
            </Field>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-4">
        <Card className="lg:sticky lg:top-4">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4" /> Licensed life
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {life ? (
              <>
                <div>
                  <p className="text-muted-foreground">Must retire by</p>
                  <p className="text-xl font-semibold">{format(life.licenceEnd, "MMMM yyyy")}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Time left</p>
                  <p className={life.expired ? "font-semibold text-red-600 dark:text-red-400" : "font-semibold"}>
                    {life.expired
                      ? "Already past max age"
                      : `${formatMonthsSpan(life.monthsLeft)} (${life.weeksLeft} weeks)`}
                  </p>
                </div>
                {rentForPreview > 0 && !life.expired ? (
                  <div>
                    <p className="text-muted-foreground">Max rent still to earn</p>
                    <p className="font-semibold">{money(rentForPreview * life.weeksLeft, sym)}</p>
                    <p className="text-xs text-muted-foreground">
                      {life.weeksLeft} weeks × {money(rentForPreview, sym)} at 100% occupancy, before costs.
                    </p>
                  </div>
                ) : null}
              </>
            ) : (
              <p className="text-muted-foreground">Pick the registration year and month.</p>
            )}
            <div className="flex flex-col gap-2 pt-2">
              <Button type="submit" disabled={saving}>
                {saving ? "Saving…" : isEdit ? "Save changes" : "Add car"}
              </Button>
              <Button type="button" variant="outline" asChild>
                <Link href={isEdit ? `/cars/${car!.id}` : "/cars/fleet"}>Cancel</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </form>
  );
}
