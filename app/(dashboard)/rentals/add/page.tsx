"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { BackNavButton } from "@/components/navigation/BackNavButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { calculateWeeks, calculateTotalAmount, getDefaultRentCollectionDate, formatCurrency } from "@/lib/calculations";
import type { Bike, Rental } from "@/lib/types";
import { buildRenewalPrefill, canRenewRental } from "@/lib/rental-renewal";
import { format } from "date-fns";
import { useTenantPreferences } from "@/components/tenant/TenantPreferencesProvider";
import { userFacingThrownError } from "@/lib/user-facing-error";

const schema = z.object({
  bike_id: z.string().min(1, "Select a bike"),
  customer_name: z.string().min(1, "Customer name required"),
  customer_phone: z.string(),
  customer_email: z.string(),
  start_date: z.string().min(1, "Start date required"),
  end_date: z.string().min(1, "End date required"),
  weekly_rate: z.string(),
  payment_status: z.enum(["paid", "pending", "partial"]),
  initial_rent_collected: z.string(),
  rent_collection_date: z.string(),
  deposit_amount: z.string(),
  notes: z.string(),
});

type FormData = z.infer<typeof schema>;

function AddRentalForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedBikeId = searchParams.get("bike_id");
  const renewFromId = searchParams.get("renew_from");
  const { defaultWeeklyRate, loading: prefsLoading, currencySymbol } = useTenantPreferences();
  const sym = currencySymbol || "£";
  const [bikes, setBikes] = useState<Bike[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [renewSource, setRenewSource] = useState<Rental | null>(null);
  const [renewDepositHeld, setRenewDepositHeld] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      payment_status: "pending",
      weekly_rate: "",
      initial_rent_collected: "",
      rent_collection_date: "",
      deposit_amount: "",
    },
  });

  const startDate = watch("start_date");
  const endDate = watch("end_date");
  const weeklyRate = watch("weekly_rate");
  const bikeId = watch("bike_id");

  const weeks =
    startDate && endDate
      ? calculateWeeks(startDate, endDate)
      : 0;
  const totalAmount =
    startDate && endDate && weeklyRate
      ? calculateTotalAmount(startDate, endDate, Number(weeklyRate))
      : 0;

  useEffect(() => {
    fetch("/api/bikes")
      .then((r) => r.json())
      .then((data: Bike[]) => {
        setBikes(data.filter((b) => b.status === "available"));
        if (preselectedBikeId && !renewFromId) {
          const b = data.find((x) => x.id === preselectedBikeId);
          if (b) {
            setValue("bike_id", b.id);
            setValue("weekly_rate", b.weekly_rate || "");
          }
        }
      })
      .catch(() => {});
  }, [preselectedBikeId, renewFromId, setValue]);

  useEffect(() => {
    if (!renewFromId) return;
    let cancelled = false;
    Promise.all([
      fetch(`/api/rentals/${renewFromId}`).then(async (r) => {
        if (!r.ok) throw new Error("not found");
        return r.json() as Promise<Rental>;
      }),
      fetch("/api/bikes").then((r) => r.json()) as Promise<Bike[]>,
    ])
      .then(([rental, allBikes]) => {
        if (cancelled) return;
        if (!canRenewRental(rental)) {
          toast.error("This rental is still active — complete or extend it before starting a renewal");
          router.push(`/rentals/${renewFromId}`);
          return;
        }
        setRenewSource(rental);
        const prefill = buildRenewalPrefill(rental);
        setRenewDepositHeld(prefill.deposit_still_held);
        setValue("bike_id", prefill.bike_id);
        setValue("customer_name", prefill.customer_name);
        setValue("customer_phone", prefill.customer_phone);
        setValue("customer_email", prefill.customer_email);
        setValue("weekly_rate", prefill.weekly_rate);
        setValue("start_date", prefill.start_date);
        setValue("end_date", prefill.end_date);
        setValue("rent_collection_date", prefill.rent_collection_date);
        setValue("deposit_amount", prefill.deposit_amount);
        setValue("notes", prefill.notes);
        setValue("payment_status", "pending");
        setValue("initial_rent_collected", "");

        const available = allBikes.filter((b) => b.status === "available");
        const renewBike = allBikes.find((b) => b.id === rental.bike_id);
        if (renewBike && !available.some((b) => b.id === renewBike.id)) {
          setBikes([...available, renewBike]);
        } else {
          setBikes(available);
        }
      })
      .catch(() => {
        if (!cancelled) toast.error("Could not load rental to renew");
      });
    return () => {
      cancelled = true;
    };
  }, [renewFromId, router, setValue]);

  useEffect(() => {
    if (renewFromId) return;
    if (bikeId && !weeklyRate && !prefsLoading) {
      const b = bikes.find((x) => x.id === bikeId);
      const fromBike = b?.weekly_rate?.trim();
      if (fromBike) setValue("weekly_rate", fromBike);
      else setValue("weekly_rate", String(defaultWeeklyRate));
    }
  }, [bikeId, bikes, weeklyRate, setValue, defaultWeeklyRate, prefsLoading]);

  useEffect(() => {
    if (renewFromId || !startDate) return;
    setValue("rent_collection_date", getDefaultRentCollectionDate(startDate));
  }, [startDate, setValue, renewFromId]);

  async function onSubmit(data: FormData) {
    setSubmitting(true);
    try {
      const bike = bikes.find((b) => b.id === data.bike_id);
      const res = await fetch("/api/rentals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bike_id: data.bike_id,
          bike_name: bike?.name ?? "",
          customer_name: data.customer_name,
          customer_phone: data.customer_phone,
          customer_email: data.customer_email || "",
          start_date: data.start_date,
          end_date: data.end_date,
          weekly_rate: Number(data.weekly_rate),
          payment_status: data.payment_status,
          initial_rent_collected: data.initial_rent_collected ? Number(data.initial_rent_collected) : 0,
          rent_collection_date: data.rent_collection_date || "",
          deposit_amount: data.deposit_amount ? Number(data.deposit_amount) : 0,
          notes: data.notes,
          collected_on: format(new Date(), "yyyy-MM-dd"),
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to create rental");
      }
      const rental = await res.json();
      toast.success(renewFromId ? "Renewal rental created" : "Rental created");
      router.push(`/rentals/${rental.id}`);
      router.refresh();
    } catch (e) {
      toast.error(userFacingThrownError(e, "Could not create rental"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <BackNavButton href="/rentals">
        <ArrowLeft className="mr-2 h-4 w-4" />
        Back to rentals
      </BackNavButton>
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>{renewFromId ? "Renew rental" : "New rental"}</CardTitle>
          <CardDescription>
            {renewFromId && renewSource ? (
              <>
                New agreement for <span className="font-medium text-foreground">{renewSource.customer_name}</span> on{" "}
                <span className="font-medium text-foreground">{renewSource.bike_name}</span> — same customer and bike as
                rental {renewSource.id}. Adjust dates or rate if needed.
              </>
            ) : (
              "Create a new rental. Only available bikes are listed."
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {renewDepositHeld ? (
            <p className="mb-4 rounded-lg border border-dashed bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              The previous rental still has a security deposit on record (not marked refunded). Deposit for this renewal
              is set to 0 — only add one if you need to collect again.
            </p>
          ) : null}
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-2">
              <Label>Bike *</Label>
              <Select
                value={bikeId || undefined}
                onValueChange={(v) => setValue("bike_id", v ?? "")}
                disabled={!!renewFromId}
              >
                <SelectTrigger className="w-full min-w-[200px]">
                  <SelectValue placeholder="Select bike" />
                </SelectTrigger>
                <SelectContent className="min-w-[280px]">
                  {bikes.length === 0 ? (
                    <SelectItem value="__none__" disabled className="pointer-events-none">
                      No available bikes. Add a bike first from the Bikes page.
                    </SelectItem>
                  ) : (
                    bikes.map((b) => (
                      <SelectItem key={b.id} value={b.id}>
                        {b.name} — {formatCurrency(Number(b.weekly_rate || 0), sym)}/week
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              {errors.bike_id && (
                <p className="text-sm text-destructive">{errors.bike_id.message}</p>
              )}
              {bikes.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  <Link href="/bikes/add" className="text-primary hover:underline">
                    Add your first bike →
                  </Link>
                </p>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="customer_name">Customer name *</Label>
                <Input id="customer_name" {...register("customer_name")} />
                {errors.customer_name && (
                  <p className="text-sm text-destructive">{errors.customer_name.message}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="customer_phone">Phone</Label>
                <Input id="customer_phone" {...register("customer_phone")} />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="customer_email">Email</Label>
              <Input id="customer_email" type="email" {...register("customer_email")} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="start_date">Start date *</Label>
                <Input id="start_date" type="date" {...register("start_date")} />
                {errors.start_date && (
                  <p className="text-sm text-destructive">{errors.start_date.message}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="end_date">End date *</Label>
                <Input id="end_date" type="date" {...register("end_date")} />
                {errors.end_date && (
                  <p className="text-sm text-destructive">{errors.end_date.message}</p>
                )}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label htmlFor="weekly_rate">Weekly rate ({sym})</Label>
                <Input
                  id="weekly_rate"
                  type="number"
                  step="0.01"
                  {...register("weekly_rate")}
                />
              </div>
              <div className="space-y-2">
                <Label>Weeks</Label>
                <Input value={weeks} readOnly className="bg-muted" />
              </div>
              <div className="space-y-2">
                <Label>Total amount</Label>
                <Input value={formatCurrency(totalAmount, sym)} readOnly className="bg-muted" />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="rent_collection_date">First rent due date</Label>
              <Input id="rent_collection_date" type="date" {...register("rent_collection_date")} />
              <p className="text-xs text-muted-foreground">
                Week 1 rent is due on this date; week 2 is +7 days, and so on. Defaults to the first Tuesday on or after the start date — change if you collect on another day.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="initial_rent_collected">Rent collected now ({sym})</Label>
              <Input
                id="initial_rent_collected"
                type="number"
                step="0.01"
                min="0"
                placeholder="0"
                {...register("initial_rent_collected")}
              />
              <p className="text-xs text-muted-foreground">
                Amount you are receiving at sign-up (counts toward the contract total). Leave 0 if nothing yet.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Payment status</Label>
              <Select
                value={watch("payment_status")}
                onValueChange={(v) => setValue("payment_status", v as FormData["payment_status"])}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="partial">Partial</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="deposit_amount">Security deposit ({sym})</Label>
              <Input
                id="deposit_amount"
                type="number"
                step="0.01"
                min="0"
                placeholder="0 if none"
                {...register("deposit_amount")}
              />
              <p className="text-xs text-muted-foreground">
                Amount you hold and return when the customer brings the bike back.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="notes">Notes</Label>
              <Input id="notes" {...register("notes")} />
            </div>
            <div className="flex gap-2">
              <Button type="submit" disabled={submitting}>
                {submitting ? "Creating…" : renewFromId ? "Create renewal" : "Create rental"}
              </Button>
              {renewFromId ? (
                <Button type="button" variant="outline" asChild>
                  <Link href={`/rentals/${renewFromId}`}>Cancel</Link>
                </Button>
              ) : (
                <Button type="button" variant="outline" asChild>
                  <Link href="/rentals">Cancel</Link>
                </Button>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default function AddRentalPage() {
  return (
    <Suspense fallback={<div className="p-6">Loading…</div>}>
      <AddRentalForm />
    </Suspense>
  );
}
