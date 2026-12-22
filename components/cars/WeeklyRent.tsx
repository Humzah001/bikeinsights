"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Check, CircleCheck, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { rentWeeks, type RentWeek } from "@/lib/car-calc";
import { carDisplayName, type CarFleetData } from "@/lib/car-types";
import { userFacingApiError } from "@/lib/user-facing-error";
import { RecordPaymentDialog } from "./dialogs";
import { fmtDate, money, todayIso } from "./shared";

const keyOf = (w: RentWeek) => `${w.assignment.id}:${w.dueOn}`;

/** Rent week by week: what is pending now, what is overdue, and one tap to mark each week received. */
export function WeeklyRent({
  data,
  carIds,
  sym,
  onChanged,
  showHistory = false,
}: {
  data: CarFleetData;
  carIds?: Set<string> | null;
  sym: string;
  onChanged: () => Promise<void>;
  /** Also list earlier weeks that were received. */
  showHistory?: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [other, setOther] = useState<RentWeek | null>(null);

  const carById = new Map(data.cars.map((c) => [c.id, c]));
  const weeks = data.assignments
    .filter((a) => !carIds || carIds.has(a.car_id))
    .flatMap((a) => rentWeeks(a, data.payments, new Date()));
  if (weeks.length === 0) return null;

  const current = weeks
    .filter((w) => w.isCurrent)
    .sort((a, b) => Number(a.left <= 0) - Number(b.left <= 0) || a.dueOn.localeCompare(b.dueOn));
  const overdue = weeks.filter((w) => !w.isCurrent && w.left > 0).sort((a, b) => a.dueOn.localeCompare(b.dueOn));
  const received = weeks.filter((w) => !w.isCurrent && w.left <= 0).sort((a, b) => b.dueOn.localeCompare(a.dueOn));
  const pending = [...current.filter((w) => w.left > 0), ...overdue];
  const total = pending.reduce((s, w) => s + w.left, 0);

  async function undo(id: string) {
    const res = await fetch(`/api/cars/payments/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) toast.error("Could not undo");
    else toast.success("Set back to pending");
    await onChanged();
  }

  async function markReceived(w: RentWeek) {
    setBusy(keyOf(w));
    try {
      const res = await fetch("/api/cars/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          car_id: w.assignment.car_id,
          assignment_id: w.assignment.id,
          due_on: w.dueOn,
          amount: w.left,
          paid_on: todayIso(),
          method: "cash",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(userFacingApiError(json?.error, "Could not save"));
      } else {
        toast.success(`${money(w.left, sym)} received from ${w.assignment.driver_name}`, {
          duration: 8000,
          action: { label: "Undo", onClick: () => void undo(String(json.id)) },
        });
      }
      await onChanged();
    } catch {
      toast.error("Something went wrong");
    } finally {
      setBusy(null);
    }
  }

  const row = (w: RentWeek) => {
    const car = carById.get(w.assignment.car_id);
    const done = w.left <= 0;
    return (
      <li key={keyOf(w)} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="font-medium">
            {w.assignment.driver_name}
            <span className="font-normal text-muted-foreground"> · {car ? carDisplayName(car) : "Taxi"}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            Week {w.week}: {fmtDate(w.dueOn, "d MMM")} – {fmtDate(w.lastDay, "d MMM yyyy")}
            {!done && w.paid > 0 ? ` · ${money(w.paid, sym)} of ${money(w.amount, sym)} received` : ""}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="font-semibold tabular-nums">{money(done ? w.amount : w.left, sym)}</span>
          {done ? (
            <Badge className="bg-green-500/20 text-green-700 dark:text-green-400">
              <Check className="mr-1 h-3 w-3" /> Received {fmtDate(w.paidOn, "d MMM")}
            </Badge>
          ) : (
            <>
              <Badge
                className={
                  w.isCurrent
                    ? "bg-amber-500/20 text-amber-700 dark:text-amber-400"
                    : "bg-red-500/15 text-red-700 dark:text-red-400"
                }
              >
                {w.isCurrent ? "Pending" : "Overdue"}
              </Badge>
              <Button size="sm" disabled={busy != null} onClick={() => void markReceived(w)} className="print:hidden">
                <Check className="mr-1 h-3.5 w-3.5" /> {busy === keyOf(w) ? "Saving…" : "Received"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy != null}
                onClick={() => setOther(w)}
                className="print:hidden"
              >
                Different amount
              </Button>
            </>
          )}
        </div>
      </li>
    );
  };

  const section = (title: string, list: RentWeek[]) =>
    list.length > 0 ? (
      <div>
        <p className="text-sm font-medium">{title}</p>
        <ul className="max-h-96 divide-y overflow-y-auto">{list.map(row)}</ul>
      </div>
    ) : null;

  return (
    <Card className={pending.length > 0 ? "border-amber-500/40" : undefined}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {pending.length > 0 ? (
            <Clock className="h-4 w-4 text-amber-500" />
          ) : (
            <CircleCheck className="h-4 w-4 text-green-600" />
          )}
          Weekly rent
        </CardTitle>
        <CardDescription>
          {pending.length > 0
            ? `${pending.length} week${pending.length === 1 ? "" : "s"} pending · ${money(total, sym)} to collect`
            : "All rent received."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {section("This week", current)}
        {section("Earlier weeks not received", overdue)}
        {showHistory ? section("Earlier weeks received", received) : null}
      </CardContent>
      <RecordPaymentDialog
        open={other != null}
        onOpenChange={(v) => {
          if (!v) setOther(null);
        }}
        cars={data.cars}
        assignments={data.assignments}
        payments={data.payments}
        defaultCarId={other?.assignment.car_id}
        assignmentId={other?.assignment.id}
        dueOn={other?.dueOn}
        sym={sym}
        onSaved={() => void onChanged()}
      />
    </Card>
  );
}
