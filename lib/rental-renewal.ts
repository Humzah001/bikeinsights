import { addDays, differenceInDays, format, isBefore, max, parseISO, startOfDay } from "date-fns";
import type { Rental, RentalStatus } from "@/lib/types";
import { getDefaultRentCollectionDate } from "@/lib/calculations";

/** Start a new contract with the same customer — not while an unpaid active rental is still open. */
export function canRenewRental(rental: Pick<Rental, "status">): boolean {
  const s = rental.status as RentalStatus;
  return s === "completed" || s === "inactive" || s === "overdue";
}

export type RenewalPrefill = {
  bike_id: string;
  customer_name: string;
  customer_phone: string;
  customer_email: string;
  weekly_rate: string;
  start_date: string;
  end_date: string;
  rent_collection_date: string;
  deposit_amount: string;
  notes: string;
  source_rental_id: string;
  /** True when the previous deposit was not marked refunded. */
  deposit_still_held: boolean;
};

/** Prefill fields for a follow-on rental with the same customer and bike. */
export function buildRenewalPrefill(source: Rental, asOf = new Date()): RenewalPrefill {
  const prevStart = startOfDay(parseISO(source.start_date));
  const prevEnd = startOfDay(parseISO(source.end_date));
  const today = startOfDay(asOf);
  const dayAfterPrevEnd = addDays(prevEnd, 1);
  const newStart = max([dayAfterPrevEnd, today]);

  const durationDays = Math.max(1, differenceInDays(prevEnd, prevStart));
  const newEnd = addDays(newStart, durationDays);
  const startStr = format(newStart, "yyyy-MM-dd");

  const depositStillHeld =
    Number(source.deposit_amount || 0) > 0 && source.deposit_refunded !== "true";

  const prevNotes = source.notes?.trim();
  const notes = `Renewal after rental ${source.id}${prevNotes ? ` · Previous: ${prevNotes}` : ""}`;

  return {
    bike_id: source.bike_id,
    customer_name: source.customer_name,
    customer_phone: source.customer_phone ?? "",
    customer_email: source.customer_email ?? "",
    weekly_rate: source.weekly_rate,
    start_date: startStr,
    end_date: format(newEnd, "yyyy-MM-dd"),
    rent_collection_date: getDefaultRentCollectionDate(startStr),
    deposit_amount: depositStillHeld ? "0" : String(Number(source.deposit_amount || 0) || ""),
    notes,
    source_rental_id: source.id,
    deposit_still_held: depositStillHeld,
  };
}

export function renewalAddHref(sourceRentalId: string): string {
  return `/rentals/add?renew_from=${encodeURIComponent(sourceRentalId)}`;
}
