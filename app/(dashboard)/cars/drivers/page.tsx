"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { endOfMonth, endOfWeek, format, startOfMonth, startOfWeek, subMonths } from "date-fns";
import { toast } from "sonner";
import { Banknote, MessageSquare, Phone, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { KPICard } from "@/components/dashboard/KPICard";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTenantPreferences } from "@/components/tenant/TenantPreferencesProvider";
import { FleetLoadState, SimpleSelect, fmtDate, money, useCarFleet } from "@/components/cars/shared";
import { RecordPaymentDialog } from "@/components/cars/dialogs";
import { CAR_PAYMENT_METHOD_LABELS, carDisplayName } from "@/lib/car-types";
import { driverLedger, inRange } from "@/lib/car-calc";
import { userFacingApiError } from "@/lib/user-facing-error";

export default function CarDriversPage() {
  const { currencySymbol, businessName } = useTenantPreferences();
  const sym = currencySymbol || "£";
  const { data, loading, error, reload } = useCarFleet();
  const [show, setShow] = useState("current");
  const [q, setQ] = useState("");
  const [payMonth, setPayMonth] = useState(format(new Date(), "yyyy-MM"));
  const [payCar, setPayCar] = useState("all");
  const [payOpen, setPayOpen] = useState(false);
  const [payCarId, setPayCarId] = useState<string | undefined>(undefined);
  const [payAssignmentId, setPayAssignmentId] = useState<string | undefined>(undefined);

  const now = useMemo(() => new Date(), []);
  const carById = useMemo(() => new Map(data.cars.map((c) => [c.id, c])), [data.cars]);

  const ledgers = useMemo(
    () =>
      data.assignments
        .map((a) => ({ a, l: driverLedger(a, data.payments, now) }))
        .sort((x, y) => y.l.balance - x.l.balance || x.a.driver_name.localeCompare(y.a.driver_name)),
    [data, now],
  );

  const visible = ledgers.filter(({ a, l }) => {
    const isCurrent = a.end_date == null || a.end_date >= format(now, "yyyy-MM-dd");
    if (show === "current" && !isCurrent) return false;
    if (show === "past" && isCurrent) return false;
    if (show === "owing" && !(l.balance > 0.009)) return false;
    const needle = q.trim().toLowerCase();
    if (needle) {
      const car = carById.get(a.car_id);
      const hay = [a.driver_name, a.driver_phone, car ? carDisplayName(car) : "", car?.registration_number ?? ""]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  const totalArrears = ledgers.reduce((s, r) => s + Math.max(0, r.l.balance), 0);
  const currentDrivers = ledgers.filter(({ a }) => a.end_date == null || a.end_date >= format(now, "yyyy-MM-dd"));
  const weekStart = startOfWeek(now, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(now, { weekStartsOn: 1 });
  const collectedWeek = data.payments
    .filter((p) => inRange(p.paid_on, weekStart, weekEnd))
    .reduce((s, p) => s + p.amount, 0);
  const expectedWeek = currentDrivers.reduce((s, { a }) => s + a.weekly_rent, 0);
  const monthStart = startOfMonth(now);
  const collectedMonth = data.payments
    .filter((p) => inRange(p.paid_on, monthStart, endOfMonth(now)))
    .reduce((s, p) => s + p.amount, 0);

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

  const payments = useMemo(() => {
    return data.payments.filter((p) => {
      if (payCar !== "all" && p.car_id !== payCar) return false;
      if (payMonth !== "all" && !p.paid_on.startsWith(payMonth)) return false;
      return true;
    });
  }, [data.payments, payCar, payMonth]);
  const paymentsTotal = payments.reduce((s, p) => s + p.amount, 0);

  function reminderHref(phone: string, name: string, balance: number, carLabel: string): string {
    const body = `Hi ${name.split(" ")[0]}, a reminder that ${money(balance, sym, 2)} rent is outstanding for ${carLabel}. Thanks${
      businessName ? ` — ${businessName}` : ""
    }`;
    return `sms:${phone.replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(body)}`;
  }

  async function deletePayment(id: string) {
    if (!confirm("Delete this payment?")) return;
    const res = await fetch(`/api/cars/payments/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      toast.error(userFacingApiError(j?.error, "Could not delete"));
      return;
    }
    toast.success("Payment deleted");
    void reload();
  }

  const state = FleetLoadState({ title: "Drivers & rent", loading, error });
  if (state) return state;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Drivers & rent</h1>
          <p className="text-sm text-muted-foreground">Who owes what, and every rent payment received.</p>
        </div>
        <Button
          onClick={() => {
            setPayCarId(undefined);
            setPayAssignmentId(undefined);
            setPayOpen(true);
          }}
          disabled={data.cars.length === 0}
        >
          <Banknote className="mr-1 h-4 w-4" /> Record rent
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KPICard
          title="Rent owed to you"
          value={money(totalArrears, sym)}
          subtitle={`${ledgers.filter((r) => r.l.balance > 0.009).length} driver(s) owing`}
          variant={totalArrears > 0 ? "warning" : "positive"}
        />
        <KPICard
          title="Collected this week"
          value={money(collectedWeek, sym)}
          subtitle={`of ${money(expectedWeek, sym)} expected weekly rent`}
        />
        <KPICard
          title="Collected this month"
          value={money(collectedMonth, sym)}
          subtitle={format(now, "MMMM yyyy")}
          variant="positive"
        />
        <KPICard title="Active drivers" value={currentDrivers.length} subtitle={`${data.cars.length} cars in system`} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Driver balances</CardTitle>
          <CardDescription>Rent is charged weekly in advance from each driver&apos;s start date.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search driver, phone, car…"
                className="pl-8"
              />
            </div>
            <SimpleSelect
              value={show}
              onChange={setShow}
              options={[
                { value: "current", label: "Current drivers" },
                { value: "owing", label: "Anyone owing" },
                { value: "past", label: "Past drivers" },
                { value: "all", label: "Everyone" },
              ]}
            />
          </div>
          <div className="overflow-x-auto rounded-md border">
            <Table className="min-w-[860px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Driver</TableHead>
                  <TableHead>Car</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Rent/wk</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead>Last paid</TableHead>
                  <TableHead className="w-[120px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map(({ a, l }) => {
                  const car = carById.get(a.car_id);
                  const carLabel = car ? carDisplayName(car) : "car";
                  return (
                    <TableRow key={a.id}>
                      <TableCell>
                        <p className="font-medium">{a.driver_name}</p>
                        {a.driver_phone ? (
                          <a
                            href={`tel:${a.driver_phone}`}
                            className="flex items-center gap-1 text-xs text-primary hover:underline"
                          >
                            <Phone className="h-3 w-3" /> {a.driver_phone}
                          </a>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Link href={`/cars/${a.car_id}`} className="text-primary hover:underline">
                          {carLabel}
                        </Link>
                      </TableCell>
                      <TableCell className="text-xs">
                        {fmtDate(a.start_date)} – {a.end_date ? fmtDate(a.end_date) : "now"}
                        <p className="text-muted-foreground">{l.weeksDue} weeks</p>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{money(a.weekly_rent, sym)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(l.paid, sym)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {l.balance > 0.009 ? (
                          <span className="font-semibold text-red-600 dark:text-red-400">
                            {money(l.balance, sym)}
                            <span className="block text-xs font-normal">{l.weeksBehind.toFixed(1)} wk behind</span>
                          </span>
                        ) : l.balance < -0.009 ? (
                          <span className="text-green-600 dark:text-green-400">{money(-l.balance, sym)} ahead</span>
                        ) : (
                          <span className="text-muted-foreground">Paid up</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">{fmtDate(l.lastPaidOn)}</TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setPayCarId(a.car_id);
                              setPayAssignmentId(a.id);
                              setPayOpen(true);
                            }}
                          >
                            Record rent
                          </Button>
                          {a.driver_phone && l.balance > 0.009 ? (
                            <Button size="icon-sm" variant="ghost" asChild>
                              <a
                                href={reminderHref(a.driver_phone, a.driver_name, l.balance, carLabel)}
                                aria-label="Text a reminder"
                              >
                                <MessageSquare className="h-3.5 w-3.5" />
                              </a>
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {visible.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                      {data.assignments.length === 0
                        ? "No drivers yet — create a rental from the Rentals page."
                        : "No drivers match."}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Payments received</CardTitle>
          <CardDescription>
            {payments.length} payment{payments.length === 1 ? "" : "s"} · {money(paymentsTotal, sym, 2)}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2 lg:w-1/2">
            <SimpleSelect value={payMonth} onChange={setPayMonth} options={monthOptions} />
            <SimpleSelect
              value={payCar}
              onChange={setPayCar}
              options={[
                { value: "all", label: "All cars" },
                ...data.cars.map((c) => ({ value: c.id, label: carDisplayName(c) })),
              ]}
            />
          </div>
          <div className="overflow-x-auto rounded-md border">
            <Table className="min-w-[640px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Car</TableHead>
                  <TableHead>Driver</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="w-[50px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((p) => {
                  const car = carById.get(p.car_id);
                  return (
                    <TableRow key={p.id}>
                      <TableCell>{fmtDate(p.paid_on)}</TableCell>
                      <TableCell>
                        <Link href={`/cars/${p.car_id}`} className="text-primary hover:underline">
                          {car ? carDisplayName(car) : "—"}
                        </Link>
                      </TableCell>
                      <TableCell>{p.driver_name || "—"}</TableCell>
                      <TableCell>{CAR_PAYMENT_METHOD_LABELS[p.method]}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(p.amount, sym, 2)}</TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="text-destructive"
                          onClick={() => deletePayment(p.id)}
                          aria-label="Delete payment"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {payments.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      No payments in this view.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <RecordPaymentDialog
        open={payOpen}
        onOpenChange={setPayOpen}
        cars={data.cars}
        assignments={data.assignments}
        payments={data.payments}
        defaultCarId={payCarId}
        assignmentId={payAssignmentId}
        sym={sym}
        onSaved={reload}
      />
    </div>
  );
}
