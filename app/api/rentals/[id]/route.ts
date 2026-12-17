import { NextRequest, NextResponse } from "next/server";
import * as db from "@/lib/db";
import type { Rental } from "@/lib/types";
import {
  calculateWeeks,
  calculateTotalAmount,
  canRecordWeeklyRentPayment,
  formatRentWeekDueDate,
  getWeeksPaid,
} from "@/lib/calculations";
import { resolveCollectedOn } from "@/lib/resolve-collected-on";
import { requireModuleApi } from "@/lib/api-session";
import {
  applyContractEndDateChange,
  canAutoCompleteRental,
  canCompleteContractEarly,
  canExtendRentalAgreement,
  extendedEndDateFromWeeks,
  rentalContractEndReached,
  statusAfterExtend,
} from "@/lib/rental-lifecycle";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireModuleApi("bikes");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const rental = await db.getRentalById(auth.tenantId, id);
  if (!rental) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(rental);
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireModuleApi("bikes");
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const rental = await db.getRentalById(auth.tenantId, id);
    if (!rental) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const body = await request.json();
    const collectedOn = resolveCollectedOn(body);
    const updates: Rental = {
      ...rental,
      deposit_amount: rental.deposit_amount ?? "0",
      deposit_refunded: rental.deposit_refunded ?? "false",
      rent_collection_date: rental.rent_collection_date ?? "",
    };

    if (body.start_date != null) updates.start_date = body.start_date;
    if (body.end_date != null) updates.end_date = body.end_date;

    if (body.extend_weeks != null || body.new_end_date != null) {
      if (!canExtendRentalAgreement(rental)) {
        return NextResponse.json({ error: "This rental cannot be extended" }, { status: 400 });
      }
      let newEnd = "";
      if (body.extend_weeks != null) {
        const extra = Number(body.extend_weeks);
        if (!Number.isFinite(extra) || extra < 1 || extra > 104 || !Number.isInteger(extra)) {
          return NextResponse.json({ error: "extend_weeks must be a whole number from 1 to 104" }, { status: 400 });
        }
        newEnd = extendedEndDateFromWeeks(updates.end_date, extra);
      } else {
        newEnd = String(body.new_end_date).trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(newEnd)) {
          return NextResponse.json({ error: "new_end_date must be YYYY-MM-DD" }, { status: 400 });
        }
        if (newEnd <= updates.end_date) {
          return NextResponse.json(
            { error: "New end date must be after the current contract end date" },
            { status: 400 }
          );
        }
      }
      const extended = applyContractEndDateChange(updates, newEnd);
      updates.end_date = extended.end_date;
      updates.weeks = extended.weeks;
      updates.total_amount = extended.total_amount;
      const reopened = statusAfterExtend(rental.status as import("@/lib/types").RentalStatus, newEnd);
      if (reopened) updates.status = reopened;
    }

    if (body.weekly_rate != null) updates.weekly_rate = String(body.weekly_rate);
    if (body.customer_name != null) updates.customer_name = body.customer_name;
    if (body.customer_phone != null) updates.customer_phone = body.customer_phone;
    if (body.customer_email != null) updates.customer_email = body.customer_email;
    if (body.notes != null) updates.notes = body.notes;
    if (body.deposit_amount != null) updates.deposit_amount = String(Number(body.deposit_amount) || 0);
    if (body.deposit_refunded === true || body.deposit_refunded === "true") updates.deposit_refunded = "true";
    if (body.deposit_refunded === false || body.deposit_refunded === "false") updates.deposit_refunded = "false";
    if (body.payment_status != null) updates.payment_status = body.payment_status;
    if (body.rent_collection_date != null) {
      updates.rent_collection_date = String(body.rent_collection_date).trim();
    }

    updates.weeks = String(calculateWeeks(updates.start_date, updates.end_date));
    updates.total_amount = String(
      calculateTotalAmount(updates.start_date, updates.end_date, Number(updates.weekly_rate))
    );

    if (body.record_weekly_payment === true) {
      const gate = canRecordWeeklyRentPayment(
        {
          start_date: updates.start_date,
          weeks: updates.weeks,
          weekly_rate: updates.weekly_rate,
          amount_paid: updates.amount_paid,
          rent_collection_date: updates.rent_collection_date,
        },
        new Date()
      );
      if (!gate.ok) return NextResponse.json({ error: gate.reason }, { status: 400 });
      const paidBefore = Number(updates.amount_paid || 0);
      const rate = Number(updates.weekly_rate) || 0;
      const weekNum = getWeeksPaid(paidBefore, rate) + 1;
      updates.amount_paid = String(paidBefore + rate);
      const dueForWeek = formatRentWeekDueDate(
        {
          start_date: updates.start_date,
          weeks: updates.weeks,
          weekly_rate: updates.weekly_rate,
          rent_collection_date: updates.rent_collection_date,
        },
        weekNum
      );
      await db.createRentalPayment(auth.tenantId, {
        rental_id: id,
        amount: String(rate),
        ...(dueForWeek ? { due_on: dueForWeek } : {}),
        collected_on: collectedOn,
        week_number: weekNum,
        payment_type: "weekly",
      });
    }

    if (body.add_amount_paid != null) {
      const add = Number(body.add_amount_paid);
      if (!Number.isFinite(add) || add <= 0) {
        return NextResponse.json({ error: "add_amount_paid must be a positive number" }, { status: 400 });
      }
      const paidBeforeManual = Number(updates.amount_paid || 0);
      const rateManual = Number(updates.weekly_rate) || 0;
      const weekForManual =
        rateManual > 0 ? getWeeksPaid(paidBeforeManual, rateManual) + 1 : null;
      const dueManual =
        weekForManual != null
          ? formatRentWeekDueDate(
              {
                start_date: updates.start_date,
                weeks: updates.weeks,
                weekly_rate: updates.weekly_rate,
                rent_collection_date: updates.rent_collection_date,
              },
              weekForManual
            )
          : null;
      updates.amount_paid = String(paidBeforeManual + add);
      await db.createRentalPayment(auth.tenantId, {
        rental_id: id,
        amount: String(add),
        ...(dueManual ? { due_on: dueManual } : {}),
        collected_on: collectedOn,
        week_number: null,
        payment_type: "manual",
      });
    }

    if (body.payment_status === "paid") {
      const beforeSettlement = Number(updates.amount_paid || 0);
      const totalStr = updates.total_amount;
      const totalNumForSettlement = Number(totalStr);
      updates.amount_paid = updates.total_amount;
      const delta = totalNumForSettlement - beforeSettlement;
      if (delta > 0.001) {
        const rateSettle = Number(updates.weekly_rate) || 0;
        const weekForSettle =
          rateSettle > 0 ? getWeeksPaid(beforeSettlement, rateSettle) + 1 : null;
        const dueSettle =
          weekForSettle != null
            ? formatRentWeekDueDate(
                {
                  start_date: updates.start_date,
                  weeks: updates.weeks,
                  weekly_rate: updates.weekly_rate,
                  rent_collection_date: updates.rent_collection_date,
                },
                weekForSettle
              )
            : null;
        await db.createRentalPayment(auth.tenantId, {
          rental_id: id,
          amount: String(Math.round(delta * 100) / 100),
          ...(dueSettle ? { due_on: dueSettle } : {}),
          collected_on: collectedOn,
          week_number: null,
          payment_type: "settlement",
        });
      }
    }

    if (
      body.amount_paid != null &&
      body.record_weekly_payment !== true &&
      body.add_amount_paid == null &&
      body.payment_status !== "paid"
    ) {
      const beforeAdj = Number(updates.amount_paid || 0);
      const target = Number(body.amount_paid);
      if (Number.isFinite(target) && target > beforeAdj + 0.001) {
        const rateAdj = Number(updates.weekly_rate) || 0;
        const weekForAdj = rateAdj > 0 ? getWeeksPaid(beforeAdj, rateAdj) + 1 : null;
        const dueAdj =
          weekForAdj != null
            ? formatRentWeekDueDate(
                {
                  start_date: updates.start_date,
                  weeks: updates.weeks,
                  weekly_rate: updates.weekly_rate,
                  rent_collection_date: updates.rent_collection_date,
                },
                weekForAdj
              )
            : null;
        await db.createRentalPayment(auth.tenantId, {
          rental_id: id,
          amount: String(Math.round((target - beforeAdj) * 100) / 100),
          ...(dueAdj ? { due_on: dueAdj } : {}),
          collected_on: collectedOn,
          week_number: null,
          payment_type: "adjustment",
        });
      }
      updates.amount_paid = String(body.amount_paid);
    }

    const totalNum = Number(updates.total_amount);
    let paidNum = Math.max(0, Number(updates.amount_paid || 0));
    if (totalNum >= 0 && paidNum > totalNum) paidNum = totalNum;
    updates.amount_paid = String(paidNum);

    const isFullyPaid = totalNum > 0 && paidNum >= totalNum;

    if (isFullyPaid) {
      updates.payment_status = "paid";
      updates.amount_paid = String(totalNum);
      await db.deleteNotificationsByRentalId(auth.tenantId, id);
    } else {
      if (body.payment_status != null) {
        updates.payment_status = body.payment_status;
      } else if (paidNum > 0) {
        updates.payment_status = "partial";
      } else {
        updates.payment_status = "pending";
      }
    }

    const wantsEarlyComplete =
      body.status === "completed" || body.complete_contract_early === true;

    if (wantsEarlyComplete) {
      if (!canCompleteContractEarly(rental)) {
        return NextResponse.json({ error: "This rental cannot be completed" }, { status: 400 });
      }
      updates.status = "completed";
      const bike = await db.getBikeById(auth.tenantId, rental.bike_id);
      if (bike) await db.updateBike(auth.tenantId, rental.bike_id, { status: "available" });
      await db.deleteNotificationsByRentalId(auth.tenantId, id);
    } else if (canAutoCompleteRental(updates)) {
      updates.status = "completed";
      const bike = await db.getBikeById(auth.tenantId, rental.bike_id);
      if (bike && bike.status === "rented") {
        await db.updateBike(auth.tenantId, rental.bike_id, { status: "available" });
      }
      await db.deleteNotificationsByRentalId(auth.tenantId, id);
    } else if (isFullyPaid) {
      updates.status = "inactive";
    } else if (updates.status === "inactive") {
      updates.status = "active";
    } else if (body.status != null) {
      updates.status = body.status;
    }

    const updated = await db.updateRental(auth.tenantId, id, updates);
    return NextResponse.json(updated);
  } catch (err) {
    throw err;
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireModuleApi("bikes");
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const rental = await db.getRentalById(auth.tenantId, id);
  if (!rental) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await db.deleteRental(auth.tenantId, id);

  if (rental.status === "active" || rental.status === "overdue" || rental.status === "inactive") {
    const bike = await db.getBikeById(auth.tenantId, rental.bike_id);
    if (bike) await db.updateBike(auth.tenantId, rental.bike_id, { status: "available" });
  }

  return NextResponse.json({ ok: true });
}
