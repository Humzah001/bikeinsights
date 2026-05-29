"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { BackNavButton } from "@/components/navigation/BackNavButton";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RentalStatusBadge, PaymentStatusBadge } from "@/components/rentals/PaymentStatusBadge";
import { toast } from "sonner";
import type { Rental, RentalStatus } from "@/lib/types";

import {
  getWeeksPaid,
  getAmountRemaining,
  getWeeksWithPendingRent,
  getNextUpcomingRentWeek,
  getRentDueDateForWeek,
  getDefaultRentCollectionDate,
  canRecordWeeklyRentPayment,
  formatCurrency,
} from "@/lib/calculations";
import {
  applyContractEndDateChange,
  canCompleteContractEarly,
  canExtendRentalAgreement,
  extendedEndDateFromWeeks,
  rentalContractEndReached,
  rentalIsFullyPaid,
} from "@/lib/rental-lifecycle";
import { canRenewRental, renewalAddHref } from "@/lib/rental-renewal";
import { format } from "date-fns";
import { ArrowLeft } from "lucide-react";
import { useTenantPreferences } from "@/components/tenant/TenantPreferencesProvider";
import { userFacingThrownError } from "@/lib/user-facing-error";

export default function RentalDetailPage() {
  const params = useParams();
  const id = params.id as string;
  const router = useRouter();
  const { currencySymbol } = useTenantPreferences();
  const sym = currencySymbol || "£";
  const [rental, setRental] = useState<Rental | null>(null);
  const [loading, setLoading] = useState(true);
  const [actioning, setActioning] = useState(false);
  const [manualAmount, setManualAmount] = useState("");
  const [extendWeeks, setExtendWeeks] = useState("2");

  useEffect(() => {
    fetch(`/api/rentals/${id}`)
      .then((r) => r.json())
      .then(setRental)
      .catch(() => toast.error("Failed to load rental"))
      .finally(() => setLoading(false));
  }, [id]);

  const rentSchedule = useMemo(() => {
    if (!rental) return null;
    return {
      start_date: rental.start_date,
      weeks: rental.weeks,
      weekly_rate: rental.weekly_rate,
      amount_paid: rental.amount_paid,
      rent_collection_date: rental.rent_collection_date,
    };
  }, [rental]);

  const weeklyCollectGate = useMemo(() => {
    if (!rentSchedule) return { ok: false as const, reason: "" };
    return canRecordWeeklyRentPayment(rentSchedule, new Date());
  }, [rentSchedule]);

  const extendPreview = useMemo(() => {
    if (!rental) return null;
    const weeks = Number(extendWeeks);
    if (!Number.isFinite(weeks) || weeks < 1) return null;
    const newEnd = extendedEndDateFromWeeks(rental.end_date, weeks);
    const patch = applyContractEndDateChange(rental, newEnd);
    return {
      newEnd,
      weeks: patch.weeks,
      total: Number(patch.total_amount),
      extraDue: Math.max(0, Number(patch.total_amount) - Number(rental.amount_paid || 0)),
    };
  }, [rental, extendWeeks]);

  const contractEndReached = rental ? rentalContractEndReached(rental) : false;
  const fullyPaid = rental ? rentalIsFullyPaid(rental) : false;
  const canExtend = rental ? canExtendRentalAgreement(rental) : false;
  const canCompleteEarly = rental ? canCompleteContractEarly(rental) : false;
  const canRenew = rental ? canRenewRental(rental) : false;

  async function completeContractEarly() {
    if (
      !confirm(
        "End this contract early? The bike will be marked available. Any unpaid rent stays on the record until you collect or adjust it."
      )
    ) {
      return;
    }
    setActioning(true);
    try {
      const res = await fetch(`/api/rentals/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ complete_contract_early: true }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error((data as { error?: string }).error || "Failed");
      }
      const updated = await res.json();
      toast.success("Contract completed early — bike marked available");
      setRental(updated);
      router.refresh();
    } catch (e) {
      toast.error(userFacingThrownError(e, "Could not complete contract"));
    } finally {
      setActioning(false);
    }
  }

  async function extendAgreement() {
    const weeks = Number(extendWeeks);
    if (!Number.isFinite(weeks) || weeks < 1 || !Number.isInteger(weeks)) {
      toast.error("Choose a valid number of weeks to add");
      return;
    }
    setActioning(true);
    try {
      const res = await fetch(`/api/rentals/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ extend_weeks: weeks }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error((data as { error?: string }).error || "Failed");
      }
      const updated = await res.json();
      toast.success(`Agreement extended by ${weeks} week${weeks === 1 ? "" : "s"}`);
      setRental(updated);
      router.refresh();
    } catch (e) {
      toast.error(userFacingThrownError(e, "Could not extend agreement"));
    } finally {
      setActioning(false);
    }
  }

  function paymentSuccessMessage(updated: Rental): string {
    if (updated.status === "completed") {
      return "Full payment recorded — contract ended and bike marked available";
    }
    if (updated.payment_status === "paid") {
      return "Full payment recorded — rental deactivated (no rent-due alerts)";
    }
    const weeksPaid = getWeeksPaid(Number(updated.amount_paid), Number(updated.weekly_rate));
    return `Week ${weeksPaid} payment recorded (${formatCurrency(Number(updated.weekly_rate), sym)})`;
  }

  async function markPaid() {
    setActioning(true);
    try {
      const res = await fetch(`/api/rentals/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payment_status: "paid",
          collected_on: format(new Date(), "yyyy-MM-dd"),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error((data as { error?: string }).error || "Failed");
      }
      const updated = await res.json();
      toast.success(paymentSuccessMessage(updated));
      setRental(updated);
      router.refresh();
    } catch (e) {
      toast.error(userFacingThrownError(e, "Could not update rental"));
    } finally {
      setActioning(false);
    }
  }

  async function recordWeeklyPayment() {
    setActioning(true);
    try {
      const res = await fetch(`/api/rentals/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          record_weekly_payment: true,
          collected_on: format(new Date(), "yyyy-MM-dd"),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error((data as { error?: string }).error || "Failed");
      }
      const updated = await res.json();
      setRental(updated);
      toast.success(paymentSuccessMessage(updated));
      router.refresh();
    } catch (e) {
      toast.error(userFacingThrownError(e, "Could not record payment"));
    } finally {
      setActioning(false);
    }
  }

  async function sendReminder() {
    setActioning(true);
    try {
      const res = await fetch("/api/notify/reminder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rental_id: id }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const errMsg =
          typeof (data as { error?: unknown }).error === "string"
            ? (data as { error: string }).error
            : "Failed";
        throw new Error(errMsg);
      }
      toast.success("Reminder email sent");
    } catch (e) {
      toast.error(userFacingThrownError(e, "Could not send reminder"));
    } finally {
      setActioning(false);
    }
  }

  async function addManualPayment() {
    const n = Number(manualAmount);
    if (!Number.isFinite(n) || n <= 0) {
      toast.error("Enter a positive amount");
      return;
    }
    setActioning(true);
    try {
      const res = await fetch(`/api/rentals/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          add_amount_paid: n,
          collected_on: format(new Date(), "yyyy-MM-dd"),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error((data as { error?: string }).error || "Failed");
      }
      const updated = await res.json();
      setRental(updated);
      setManualAmount("");
      if (updated.payment_status === "paid") {
        toast.success(paymentSuccessMessage(updated));
      } else {
        toast.success(`Recorded ${formatCurrency(n, sym)}`);
      }
      router.refresh();
    } catch (e) {
      toast.error(userFacingThrownError(e, "Could not record payment"));
    } finally {
      setActioning(false);
    }
  }

  async function markDepositRefunded() {
    setActioning(true);
    try {
      const res = await fetch(`/api/rentals/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deposit_refunded: true }),
      });
      if (!res.ok) throw new Error("Failed");
      const updated = await res.json();
      setRental(updated);
      toast.success("Deposit marked as refunded");
      router.refresh();
    } catch {
      toast.error("Failed to update");
    } finally {
      setActioning(false);
    }
  }

  async function handleDelete() {
    if (!confirm("Delete this rental? The bike will be set back to available if it was rented.")) return;
    setActioning(true);
    try {
      const res = await fetch(`/api/rentals/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed");
      toast.success("Rental deleted");
      router.push("/rentals");
      router.refresh();
    } catch {
      toast.error("Failed to delete rental");
    } finally {
      setActioning(false);
    }
  }

  if (loading || !rental) {
    return (
      <div className="space-y-4">
        <BackNavButton href="/rentals">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Rentals
        </BackNavButton>
        <div className="h-64 animate-pulse rounded-lg bg-muted" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <BackNavButton href="/rentals">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Rentals
          </BackNavButton>
          <h1 className="text-2xl font-bold">Rental: {rental.bike_name}</h1>
          <RentalStatusBadge status={rental.status as RentalStatus} />
          <PaymentStatusBadge status={rental.payment_status} />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <p className="text-sm text-muted-foreground">Bike</p>
            <Link href={`/bikes/${rental.bike_id}`} className="font-medium text-primary hover:underline">
              {rental.bike_name}
            </Link>
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Customer</p>
            <p className="font-medium">{rental.customer_name}</p>
            {rental.customer_phone && (
              <a href={`tel:${rental.customer_phone}`} className="text-primary hover:underline">
                {rental.customer_phone}
              </a>
            )}
            {rental.customer_email && (
              <a href={`mailto:${rental.customer_email}`} className="block text-primary hover:underline">
                {rental.customer_email}
              </a>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-sm text-muted-foreground">Start date</p>
              <p>{rental.start_date}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">End date</p>
              <p>{rental.end_date}</p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <p className="text-sm text-muted-foreground">Weeks</p>
              <p>{rental.weeks}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Weekly rate</p>
              <p>{formatCurrency(Number(rental.weekly_rate), sym)}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Total amount</p>
              <p className="font-semibold">{formatCurrency(Number(rental.total_amount), sym)}</p>
            </div>
          </div>
          {Number(rental.deposit_amount || 0) > 0 && (
            <div className="rounded-lg border border-dashed p-4">
              <p className="text-sm font-medium text-muted-foreground">Security deposit</p>
              <p className="mt-1 font-semibold">{formatCurrency(Number(rental.deposit_amount), sym)} held — return to customer when the bike is back</p>
              {rental.deposit_refunded === "true" ? (
                <p className="mt-2 text-sm text-green-600 dark:text-green-400">Deposit marked as refunded</p>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">Mark as refunded after you pay the deposit back.</p>
              )}
            </div>
          )}
          <div className="rounded-lg border bg-muted/40 p-4">
            <p className="text-sm font-medium text-muted-foreground">Weekly rent schedule</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Week 1 due:{" "}
              {rental.rent_collection_date && rental.rent_collection_date.trim() !== ""
                ? rental.rent_collection_date
                : `${getDefaultRentCollectionDate(rental.start_date)} (first Tuesday on or after start)`}
              . Later weeks are every 7 days.
            </p>
            <p className="mt-1 text-lg font-semibold">
              {formatCurrency(Number(rental.amount_paid || 0), sym)} of {formatCurrency(Number(rental.total_amount), sym)} paid
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                ({getWeeksPaid(Number(rental.amount_paid || 0), Number(rental.weekly_rate))} of {rental.weeks} weeks)
              </span>
            </p>
            {rental.payment_status !== "paid" && (
              <p className="mt-1 text-sm text-amber-600 dark:text-amber-400">
                {formatCurrency(getAmountRemaining(Number(rental.total_amount), Number(rental.amount_paid || 0)), sym)}{" "}
                remaining
              </p>
            )}
            {rental.status === "inactive" && rental.payment_status === "paid" && (
              <p className="mt-2 text-sm text-muted-foreground">
                Fully paid — no rent-due alerts.
                {contractEndReached
                  ? " Contract end date has passed; this rental will be marked complete automatically."
                  : " When the contract end date passes, it will be marked complete and the bike freed automatically."}
              </p>
            )}
            {fullyPaid && contractEndReached && rental.status !== "completed" && rental.status !== "inactive" && (
              <p className="mt-2 text-sm text-green-600 dark:text-green-400">
                Contract end reached and rent fully collected — completing automatically on next sync or when you record the final payment.
              </p>
            )}
            {rental.payment_status !== "paid" && rental.status !== "inactive" && rentSchedule && (() => {
              const today = new Date();
              const overdueWeeks = getWeeksWithPendingRent(rentSchedule, today);
              const upcoming = getNextUpcomingRentWeek(rentSchedule, today);
              if (overdueWeeks.length === 0 && !upcoming) return null;
              return (
                <p className="mt-2 text-sm text-muted-foreground">
                  {overdueWeeks.length > 0 && (
                    <span className="text-red-600 dark:text-red-400">
                      Week{overdueWeeks.length > 1 ? "s" : ""} {overdueWeeks.join(", ")} overdue
                      {overdueWeeks.length > 0 &&
                        ` (was due ${overdueWeeks.map((w) => format(getRentDueDateForWeek(rentSchedule, w), "EEE d MMM")).join(", ")})`}.
                    </span>
                  )}
                  {overdueWeeks.length > 0 && upcoming && " "}
                  {upcoming && (
                    <span>
                      Next due: Week {upcoming.weekNum} – {format(upcoming.dueDate, "EEE d MMM yyyy")}.
                    </span>
                  )}
                </p>
              );
            })()}
          </div>
          {rental.payment_status !== "paid" && rental.status !== "inactive" && (
            <div className="flex flex-wrap items-end gap-2 rounded-lg border p-4">
              <div className="space-y-2">
                <p className="text-sm font-medium text-muted-foreground">Record other payment</p>
                <div className="flex flex-wrap gap-2">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder={`Amount (${sym})`}
                    className="w-36"
                    value={manualAmount}
                    onChange={(e) => setManualAmount(e.target.value)}
                  />
                  <Button type="button" variant="secondary" onClick={addManualPayment} disabled={actioning}>
                    Add amount
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Use for ad-hoc amounts (not tied to the weekly collection date rules).
                </p>
              </div>
            </div>
          )}
          {canExtend && (
            <div className="rounded-lg border border-dashed p-4 space-y-3">
              <div>
                <p className="text-sm font-semibold text-foreground">Extend agreement</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Push the contract end date forward. Weeks and total rent are recalculated; any rent already collected stays as-is.
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-2">
                  <p className="text-sm font-medium text-muted-foreground">Add weeks</p>
                  <Select value={extendWeeks} onValueChange={(v) => v && setExtendWeeks(v)}>
                    <SelectTrigger className="w-[140px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">1 week</SelectItem>
                      <SelectItem value="2">2 weeks</SelectItem>
                      <SelectItem value="4">4 weeks</SelectItem>
                      <SelectItem value="8">8 weeks</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button type="button" variant="secondary" onClick={extendAgreement} disabled={actioning}>
                  Extend agreement
                </Button>
              </div>
              {extendPreview ? (
                <div className="rounded-md bg-muted/50 px-3 py-2 text-sm">
                  <p>
                    New end date: <span className="font-semibold">{extendPreview.newEnd}</span> ·{" "}
                    {extendPreview.weeks} weeks · total {formatCurrency(extendPreview.total, sym)}
                  </p>
                  {extendPreview.extraDue > 0.001 ? (
                    <p className="mt-1 text-amber-600 dark:text-amber-400">
                      {formatCurrency(extendPreview.extraDue, sym)} additional rent due for the extension
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}

          {canCompleteEarly && (
            <div className="rounded-lg border p-4">
              <p className="text-sm font-semibold text-foreground">End contract early</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Use when the customer returns the bike before {rental.end_date}. The bike is marked available immediately.
              </p>
              <Button className="mt-3" variant="outline" onClick={completeContractEarly} disabled={actioning}>
                Complete contract early (bike returned)
              </Button>
            </div>
          )}

          {canRenew && (
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-4">
              <p className="text-sm font-semibold text-foreground">Renew with same customer</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Start a new rental agreement for {rental.customer_name} on {rental.bike_name}. Customer details, bike,
                and weekly rate are copied; dates default to the same length as this contract, starting after{" "}
                {rental.end_date}.
              </p>
              <Button className="mt-3" asChild>
                <Link href={renewalAddHref(rental.id)}>Renew rental</Link>
              </Button>
            </div>
          )}

          {rental.notes && (
            <div>
              <p className="text-sm text-muted-foreground">Notes</p>
              <p>{rental.notes}</p>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-4">
            {Number(rental.deposit_amount || 0) > 0 && rental.deposit_refunded !== "true" && (
              <Button variant="outline" onClick={markDepositRefunded} disabled={actioning}>
                Mark deposit refunded
              </Button>
            )}
            {rental.payment_status !== "paid" && rental.status !== "inactive" && (
              <>
                <Button
                  variant="default"
                  onClick={recordWeeklyPayment}
                  disabled={actioning || !weeklyCollectGate.ok}
                  title={!weeklyCollectGate.ok ? weeklyCollectGate.reason : undefined}
                >
                  Record weekly payment ({formatCurrency(Number(rental.weekly_rate), sym)})
                </Button>
                {!weeklyCollectGate.ok && (
                  <p className="w-full text-sm text-muted-foreground">{weeklyCollectGate.reason}</p>
                )}
                <Button variant="secondary" onClick={markPaid} disabled={actioning}>
                  Mark fully paid
                </Button>
              </>
            )}
            {rental.customer_email && rental.payment_status !== "paid" && rental.status !== "inactive" && (
              <Button variant="outline" onClick={sendReminder} disabled={actioning}>
                Send reminder email
              </Button>
            )}
            <Button variant="outline" asChild>
              <Link href={`/rentals/${id}/edit`}>Edit rental</Link>
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={actioning}
            >
              Delete rental
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
