import { addWeeks, format, isBefore, parseISO, startOfDay } from "date-fns";
import * as db from "@/lib/db";
import type { Rental, RentalStatus } from "@/lib/types";
import { calculateTotalAmount, calculateWeeks } from "@/lib/calculations";

export type RentalLike = Pick<
  Rental,
  "id" | "bike_id" | "start_date" | "end_date" | "weeks" | "weekly_rate" | "total_amount" | "amount_paid" | "payment_status" | "status"
>;

const OPEN_STATUSES: RentalStatus[] = ["active", "overdue", "inactive"];

export function rentalIsFullyPaid(rental: RentalLike): boolean {
  if (rental.payment_status === "paid") return true;
  const total = Number(rental.total_amount || 0);
  const paid = Number(rental.amount_paid || 0);
  return total > 0 && paid >= total - 0.001;
}

/** Contract end date is today or in the past. */
export function rentalContractEndReached(rental: Pick<Rental, "end_date">, asOf = new Date()): boolean {
  const end = startOfDay(parseISO(rental.end_date));
  const today = startOfDay(asOf);
  return !isBefore(today, end);
}

export function canAutoCompleteRental(rental: RentalLike, asOf = new Date()): boolean {
  if (rental.status === "completed") return false;
  if (!OPEN_STATUSES.includes(rental.status as RentalStatus)) return false;
  return rentalIsFullyPaid(rental) && rentalContractEndReached(rental, asOf);
}

export function canExtendRentalAgreement(rental: RentalLike): boolean {
  return OPEN_STATUSES.includes(rental.status as RentalStatus);
}

export function canCompleteContractEarly(rental: RentalLike): boolean {
  return OPEN_STATUSES.includes(rental.status as RentalStatus);
}

/** New end date when extending by whole weeks from the current contract end. */
export function extendedEndDateFromWeeks(currentEndDate: string, extraWeeks: number): string {
  const end = startOfDay(parseISO(currentEndDate));
  return format(addWeeks(end, extraWeeks), "yyyy-MM-dd");
}

export function applyContractEndDateChange(
  rental: Pick<Rental, "start_date" | "end_date" | "weekly_rate">,
  newEndDate: string
): Pick<Rental, "end_date" | "weeks" | "total_amount"> {
  const weeks = String(calculateWeeks(rental.start_date, newEndDate));
  const total_amount = String(
    calculateTotalAmount(rental.start_date, newEndDate, Number(rental.weekly_rate || 0))
  );
  return { end_date: newEndDate, weeks, total_amount };
}

/** Mark contract finished and free the bike. */
export async function completeRentalContract(tenantId: string, rental: RentalLike): Promise<void> {
  await db.updateRental(tenantId, rental.id, { status: "completed" });
  await db.deleteNotificationsByRentalId(tenantId, rental.id);
  const bike = await db.getBikeById(tenantId, rental.bike_id);
  if (bike && bike.status === "rented") {
    await db.updateBike(tenantId, rental.bike_id, { status: "available" });
  }
}

/** Auto-complete rentals whose contract end has passed and rent is fully collected. */
export async function ensureAutoCompletedRentals(tenantId: string, asOf = new Date()): Promise<number> {
  const rentals = await db.getRentals(tenantId);
  let count = 0;
  for (const r of rentals) {
    if (!canAutoCompleteRental(r, asOf)) continue;
    await completeRentalContract(tenantId, r);
    count++;
  }
  return count;
}

/** After extending end date, reopen an overdue contract if the new end is still in the future. */
export function statusAfterExtend(
  currentStatus: RentalStatus,
  newEndDate: string,
  asOf = new Date()
): RentalStatus | undefined {
  if (currentStatus !== "overdue") return undefined;
  const end = startOfDay(parseISO(newEndDate));
  const today = startOfDay(asOf);
  if (isBefore(today, end)) return "active";
  return undefined;
}
