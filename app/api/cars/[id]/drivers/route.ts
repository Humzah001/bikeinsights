import { NextResponse } from "next/server";
import { format, parseISO, subDays } from "date-fns";
import { requireModuleApi } from "@/lib/api-session";
import * as carDb from "@/lib/db-cars";
import { carApiError, readJsonBody } from "@/lib/car-api";

type Ctx = { params: Promise<{ id: string }> };

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Driver changes for one car.
 * - `{ action: "assign", driver_name, start_date, weekly_rent, … }` ends the current driver the day before and starts the new one.
 * - `{ action: "end", assignment_id, end_date }` car becomes vacant.
 * - `{ action: "update", assignment_id, weekly_rent?, deposit_returned?, driver_phone?, notes? }`
 * - `{ action: "delete", assignment_id }` remove a mistaken entry (payments stay, unlinked).
 */
export async function POST(request: Request, { params }: Ctx) {
  const auth = await requireModuleApi("cars");
  if (!auth.ok) return auth.response;
  const { id: carId } = await params;
  const body = await readJsonBody(request);
  if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  try {
    const car = await carDb.getCarById(auth.tenantId, carId);
    if (!car) return NextResponse.json({ error: "Car not found" }, { status: 404 });
    const assignments = await carDb.getAssignmentsForCar(auth.tenantId, carId);
    const action = body.action;

    if (action === "assign") {
      const parsed = carDb.parseAssignmentInput(body);
      if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
      const start = String(parsed.start_date);
      const open = assignments.filter((a) => a.end_date == null || a.end_date >= start);
      for (const a of open) {
        if (a.start_date >= start) {
          return NextResponse.json(
            { error: `${a.driver_name} starts on or after ${start}. End or remove that entry first.` },
            { status: 400 },
          );
        }
        await carDb.updateAssignment(auth.tenantId, a.id, {
          end_date: format(subDays(parseISO(start), 1), "yyyy-MM-dd"),
        });
      }
      const created = await carDb.createAssignment(auth.tenantId, carId, parsed);
      if (car.status === "off_road") await carDb.updateCar(auth.tenantId, carId, { status: "active" });
      return NextResponse.json(created);
    }

    const assignmentId = typeof body.assignment_id === "string" ? body.assignment_id : "";
    const target = assignments.find((a) => a.id === assignmentId);
    if (!target) return NextResponse.json({ error: "Driver entry not found" }, { status: 404 });

    if (action === "end") {
      const end = typeof body.end_date === "string" && ISO.test(body.end_date) ? body.end_date : "";
      if (!end) return NextResponse.json({ error: "End date is required" }, { status: 400 });
      if (end < target.start_date) {
        return NextResponse.json({ error: "End date cannot be before the start date" }, { status: 400 });
      }
      const patch: Parameters<typeof carDb.updateAssignment>[2] = { end_date: end };
      if (typeof body.deposit_returned === "boolean") patch.deposit_returned = body.deposit_returned;
      return NextResponse.json(await carDb.updateAssignment(auth.tenantId, target.id, patch));
    }

    if (action === "update") {
      const patch: Parameters<typeof carDb.updateAssignment>[2] = {};
      if (body.weekly_rent !== undefined) {
        const n = Number(body.weekly_rent);
        if (!Number.isFinite(n) || n <= 0) {
          return NextResponse.json({ error: "Weekly rent must be greater than zero" }, { status: 400 });
        }
        patch.weekly_rent = Math.round(n * 100) / 100;
      }
      if (typeof body.deposit_returned === "boolean") patch.deposit_returned = body.deposit_returned;
      if (typeof body.driver_phone === "string") patch.driver_phone = body.driver_phone.trim().slice(0, 40);
      if (typeof body.notes === "string") patch.notes = body.notes.trim().slice(0, 2000);
      return NextResponse.json(await carDb.updateAssignment(auth.tenantId, target.id, patch));
    }

    if (action === "delete") {
      await carDb.deleteAssignment(auth.tenantId, target.id);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return carApiError(e, "Could not update the driver");
  }
}
