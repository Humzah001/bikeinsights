"use client";

import { useState } from "react";
import { format, parseISO, subDays } from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { userFacingApiError } from "@/lib/user-facing-error";
import {
  CAR_COST_CATEGORIES,
  CAR_COST_TYPE_LABELS,
  CAR_PAYMENT_METHOD_LABELS,
  carDisplayName,
  type Car,
  type CarAssignment,
  type CarCost,
  type CarCostType,
  type CarPayment,
  type CarPaymentMethod,
} from "@/lib/car-types";
import { currentAssignment, driverLedger } from "@/lib/car-calc";
import { SimpleSelect, money, todayIso } from "./shared";

async function send(url: string, method: string, body: unknown): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(userFacingApiError(json?.error, "Could not save"));
      return false;
    }
    return true;
  } catch {
    toast.error("Something went wrong");
    return false;
  }
}

function Field({
  label,
  htmlFor,
  children,
  hint,
}: {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Record rent payment
// ---------------------------------------------------------------------------

type PaymentDialogProps = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  cars: Car[];
  assignments: CarAssignment[];
  payments: CarPayment[];
  defaultCarId?: string;
  sym: string;
  onSaved: () => void;
};

export function RecordPaymentDialog(props: PaymentDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-md">{props.open ? <RecordPaymentForm {...props} /> : null}</DialogContent>
    </Dialog>
  );
}

function RecordPaymentForm({
  onOpenChange,
  cars,
  assignments,
  payments,
  defaultCarId,
  sym,
  onSaved,
}: PaymentDialogProps) {
  const [today] = useState(() => parseISO(todayIso()));
  const [carId, setCarId] = useState(defaultCarId ?? "");
  const [amount, setAmount] = useState(() => {
    const d = defaultCarId ? currentAssignment(assignments, defaultCarId, parseISO(todayIso())) : null;
    return d ? String(d.weekly_rent) : "";
  });
  const [paidOn, setPaidOn] = useState(todayIso());
  const [method, setMethod] = useState<CarPaymentMethod>("cash");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const driver = carId ? currentAssignment(assignments, carId, today) : null;
  const ledger = driver ? driverLedger(driver, payments, today) : null;

  const carOptions = cars
    .filter((c) => c.status !== "sold" && c.status !== "retired")
    .map((c) => {
      const a = currentAssignment(assignments, c.id, today);
      return { value: c.id, label: `${carDisplayName(c)}${a ? ` — ${a.driver_name}` : " — vacant"}` };
    });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!carId) return toast.error("Select a car");
    setSaving(true);
    const ok = await send("/api/cars/payments", "POST", {
      car_id: carId,
      amount: Number(amount),
      paid_on: paidOn,
      method,
      notes,
    });
    setSaving(false);
    if (ok) {
      toast.success("Payment recorded");
      onOpenChange(false);
      onSaved();
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Record rent payment</DialogTitle>
        <DialogDescription>
          Money received from a driver. It is linked to whoever was renting the car on that date.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Car *">
          <SimpleSelect
            value={carId}
            onChange={(v) => {
              setCarId(v);
              const a = currentAssignment(assignments, v, today);
              if (a) setAmount(String(a.weekly_rent));
            }}
            options={carOptions}
            placeholder="Select car"
          />
        </Field>
        {ledger ? (
          <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            {driver?.driver_name} pays {money(driver?.weekly_rent ?? 0, sym)}/week.{" "}
            {ledger.balance > 0 ? (
              <span className="font-medium text-red-600 dark:text-red-400">Owes {money(ledger.balance, sym)}.</span>
            ) : ledger.balance < 0 ? (
              <span className="font-medium text-green-600 dark:text-green-400">
                {money(-ledger.balance, sym)} paid ahead.
              </span>
            ) : (
              <span>Up to date.</span>
            )}
          </p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`Amount (${sym}) *`} htmlFor="pay-amount">
            <Input
              id="pay-amount"
              type="number"
              step="0.01"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </Field>
          <Field label="Date received *" htmlFor="pay-date">
            <Input id="pay-date" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required />
          </Field>
        </div>
        {driver ? (
          <div className="flex flex-wrap gap-1.5">
            {[1, 2, 4].map((w) => (
              <Button
                key={w}
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setAmount(String(driver.weekly_rent * w))}
              >
                {w} week{w > 1 ? "s" : ""}
              </Button>
            ))}
            {ledger && ledger.balance > 0 ? (
              <Button type="button" variant="outline" size="xs" onClick={() => setAmount(String(ledger.balance))}>
                Full balance
              </Button>
            ) : null}
          </div>
        ) : null}
        <Field label="Method">
          <SimpleSelect
            value={method}
            onChange={(v) => setMethod(v as CarPaymentMethod)}
            options={Object.entries(CAR_PAYMENT_METHOD_LABELS).map(([value, label]) => ({ value, label }))}
          />
        </Field>
        <Field label="Notes" htmlFor="pay-notes">
          <Input id="pay-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : "Record payment"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

// ---------------------------------------------------------------------------
// Add / edit cost (investment, repair, maintenance, expense)
// ---------------------------------------------------------------------------

type CostDialogProps = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  cars: Car[];
  initial?: CarCost | null;
  defaultCarId?: string;
  defaultType?: CarCostType;
  sym: string;
  onSaved: () => void;
};

export function CostDialog(props: CostDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-lg">{props.open ? <CostForm {...props} /> : null}</DialogContent>
    </Dialog>
  );
}

function CostForm({
  onOpenChange,
  cars,
  initial,
  defaultCarId,
  defaultType = "repair",
  sym,
  onSaved,
}: CostDialogProps) {
  const [type, setType] = useState<CarCostType>(initial?.type ?? defaultType);
  const [category, setCategory] = useState(initial?.category ?? CAR_COST_CATEGORIES[defaultType][0].value);
  const [carId, setCarId] = useState(initial ? (initial.car_id ?? "fleet") : (defaultCarId ?? cars[0]?.id ?? "fleet"));
  const [description, setDescription] = useState(initial?.description ?? "");
  const [amount, setAmount] = useState(initial ? String(initial.amount) : "");
  const [date, setDate] = useState(initial?.date ?? todayIso());
  const [vendor, setVendor] = useState(initial?.vendor ?? "");
  const [odometer, setOdometer] = useState(initial?.odometer != null ? String(initial.odometer) : "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [saving, setSaving] = useState(false);

  const categoryOptions = CAR_COST_CATEGORIES[type];
  const carOptions = [
    ...cars.map((c) => ({ value: c.id, label: carDisplayName(c) })),
    { value: "fleet", label: "Whole fleet (overhead)" },
  ];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const body = {
      type,
      category,
      car_id: carId === "fleet" ? null : carId,
      description,
      amount: Number(amount),
      date,
      vendor,
      odometer: odometer === "" ? null : Number(odometer),
      notes,
    };
    const ok = initial
      ? await send(`/api/cars/costs/${initial.id}`, "PATCH", body)
      : await send("/api/cars/costs", "POST", body);
    setSaving(false);
    if (ok) {
      toast.success(initial ? "Cost updated" : "Cost added");
      onOpenChange(false);
      onSaved();
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{initial ? "Edit cost" : "Add cost"}</DialogTitle>
        <DialogDescription>
          Investment = one-off capital (conversion, plate fee, equipment). Repairs, maintenance and running expenses
          reduce operating profit.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type *">
            <SimpleSelect
              value={type}
              onChange={(v) => {
                const t = v as CarCostType;
                setType(t);
                setCategory(CAR_COST_CATEGORIES[t][0].value);
              }}
              options={Object.entries(CAR_COST_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
            />
          </Field>
          <Field label="Category">
            <SimpleSelect
              value={categoryOptions.some((c) => c.value === category) ? category : "other"}
              onChange={setCategory}
              options={categoryOptions}
            />
          </Field>
        </div>
        <Field label="Car *">
          <SimpleSelect value={carId} onChange={setCarId} options={carOptions} />
        </Field>
        <Field label="Description *" htmlFor="cost-desc">
          <Input id="cost-desc" value={description} onChange={(e) => setDescription(e.target.value)} required />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`Amount (${sym}) *`} htmlFor="cost-amount">
            <Input
              id="cost-amount"
              type="number"
              step="0.01"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </Field>
          <Field label="Date *" htmlFor="cost-date">
            <Input id="cost-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Garage / supplier" htmlFor="cost-vendor">
            <Input id="cost-vendor" value={vendor} onChange={(e) => setVendor(e.target.value)} />
          </Field>
          <Field label="Mileage at the time" htmlFor="cost-odo">
            <Input id="cost-odo" type="number" min="0" value={odometer} onChange={(e) => setOdometer(e.target.value)} />
          </Field>
        </div>
        <Field label="Notes" htmlFor="cost-notes">
          <Input id="cost-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : initial ? "Save changes" : "Add cost"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

// ---------------------------------------------------------------------------
// Assign a (new) driver
// ---------------------------------------------------------------------------

type AssignDialogProps = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  car: Car;
  current: CarAssignment | null;
  sym: string;
  onSaved: () => void;
};

export function AssignDriverDialog(props: AssignDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-lg">{props.open ? <AssignDriverForm {...props} /> : null}</DialogContent>
    </Dialog>
  );
}

function AssignDriverForm({ onOpenChange, car, current, sym, onSaved }: AssignDialogProps) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [licence, setLicence] = useState("");
  const [start, setStart] = useState(todayIso());
  const [rent, setRent] = useState(String(current?.weekly_rent || car.default_weekly_rent || ""));
  const [deposit, setDeposit] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const ok = await send(`/api/cars/${car.id}/drivers`, "POST", {
      action: "assign",
      driver_name: name,
      driver_phone: phone,
      driver_email: email,
      licence_number: licence,
      start_date: start,
      weekly_rent: Number(rent),
      deposit: Number(deposit) || 0,
      notes,
    });
    setSaving(false);
    if (ok) {
      toast.success(`${name} assigned to ${carDisplayName(car)}`);
      onOpenChange(false);
      onSaved();
    }
  }

  let endNote = "";
  if (current && start) {
    try {
      endNote = format(subDays(parseISO(start), 1), "d MMM yyyy");
    } catch {}
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{current ? "Change driver" : "Assign driver"}</DialogTitle>
        <DialogDescription>
          {current
            ? `${current.driver_name}'s rental will end on ${endNote || "the day before"}. Their balance is kept.`
            : "Rent is due weekly from the start date."}
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Driver name *" htmlFor="drv-name">
            <Input id="drv-name" value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>
          <Field label="Phone" htmlFor="drv-phone">
            <Input id="drv-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Email" htmlFor="drv-email">
            <Input id="drv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Driver / badge licence no." htmlFor="drv-lic">
            <Input id="drv-lic" value={licence} onChange={(e) => setLicence(e.target.value)} />
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Start date *" htmlFor="drv-start">
            <Input id="drv-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} required />
          </Field>
          <Field label={`Weekly rent (${sym}) *`} htmlFor="drv-rent">
            <Input
              id="drv-rent"
              type="number"
              step="0.01"
              min="0"
              value={rent}
              onChange={(e) => setRent(e.target.value)}
              required
            />
          </Field>
          <Field label={`Deposit (${sym})`} htmlFor="drv-dep">
            <Input
              id="drv-dep"
              type="number"
              step="0.01"
              min="0"
              value={deposit}
              onChange={(e) => setDeposit(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Notes" htmlFor="drv-notes">
          <Input id="drv-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : current ? "Change driver" : "Assign driver"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}

// ---------------------------------------------------------------------------
// End current driver (car becomes vacant)
// ---------------------------------------------------------------------------

type EndDialogProps = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  car: Car;
  assignment: CarAssignment | null;
  payments: CarPayment[];
  sym: string;
  onSaved: () => void;
};

export function EndDriverDialog(props: EndDialogProps) {
  if (!props.assignment) return null;
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-md">{props.open ? <EndDriverForm {...props} /> : null}</DialogContent>
    </Dialog>
  );
}

function EndDriverForm({ onOpenChange, car, assignment, payments, sym, onSaved }: EndDialogProps) {
  const [end, setEnd] = useState(todayIso());
  const [depositReturned, setDepositReturned] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!assignment) return null;
  let projected = null;
  try {
    projected = driverLedger(assignment, payments, parseISO(end || todayIso()));
  } catch {}

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!assignment) return;
    setSaving(true);
    const ok = await send(`/api/cars/${car.id}/drivers`, "POST", {
      action: "end",
      assignment_id: assignment.id,
      end_date: end,
      deposit_returned: depositReturned,
    });
    setSaving(false);
    if (ok) {
      toast.success(`${assignment.driver_name}'s rental ended`);
      onOpenChange(false);
      onSaved();
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>End {assignment.driver_name}&apos;s rental</DialogTitle>
        <DialogDescription>{carDisplayName(car)} will show as vacant after this date.</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Last day *" htmlFor="end-date">
          <Input
            id="end-date"
            type="date"
            min={assignment.start_date}
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            required
          />
        </Field>
        {projected ? (
          <p className="rounded-md bg-muted/50 px-3 py-2 text-xs">
            {projected.weeksDue} week{projected.weeksDue === 1 ? "" : "s"} charged, {money(projected.paid, sym)} paid.{" "}
            {projected.balance > 0 ? (
              <span className="font-medium text-red-600 dark:text-red-400">
                Still owes {money(projected.balance, sym)}
                {assignment.deposit > 0 ? ` (deposit held: ${money(assignment.deposit, sym)})` : ""}.
              </span>
            ) : (
              <span className="font-medium text-green-600 dark:text-green-400">Nothing owed.</span>
            )}
          </p>
        ) : null}
        {assignment.deposit > 0 ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={depositReturned}
              onChange={(e) => setDepositReturned(e.target.checked)}
            />
            Deposit of {money(assignment.deposit, sym)} returned
          </label>
        ) : null}
        <DialogFooter>
          <Button type="submit" variant="destructive" disabled={saving}>
            {saving ? "Saving…" : "End rental"}
          </Button>
        </DialogFooter>
      </form>
    </>
  );
}
