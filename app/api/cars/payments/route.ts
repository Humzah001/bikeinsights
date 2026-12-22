import { NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/api-session";
import * as carDb from "@/lib/db-cars";
import { carApiError, readJsonBody } from "@/lib/car-api";
import { addDays } from "date-fns";
import { assignmentForPaymentDate, rentWeeks } from "@/lib/car-calc";

/**
 * Record rent collected; links to the driver renting the car on that date.
 * With `assignment_id` + `due_on` it is for that rental week, and is refused if the week is already received.
 */
export async function POST(request: Request) {
  const auth = await requireModuleApi("cars");
  if (!auth.ok) return auth.response;
  const body = await readJsonBody(request);
  if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const parsed = carDb.parsePaymentInput(body);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const carId = String(parsed.car_id);
    const car = await carDb.getCarById(auth.tenantId, carId);
    if (!car) return NextResponse.json({ error: "Car not found" }, { status: 404 });
    const assignments = await carDb.getAssignmentsForCar(auth.tenantId, carId);
    const requested =
      typeof body.assignment_id === "string" ? assignments.find((a) => a.id === body.assignment_id) : null;
    const linked = requested ?? assignmentForPaymentDate(assignments, carId, String(parsed.paid_on));
    const dueOn = requested && typeof body.due_on === "string" ? body.due_on : null;
    if (requested && dueOn) {
      const existing = await carDb.getPaymentsForAssignment(auth.tenantId, requested.id);
      // A day ahead, so a week that has just started for the user counts even if the server clock is behind.
      const week = rentWeeks(requested, existing, addDays(new Date(), 1)).find((w) => w.dueOn === dueOn);
      if (!week) return NextResponse.json({ error: "That week is not part of this rental" }, { status: 400 });
      if (week.left <= 0) {
        return NextResponse.json({ error: "This week's rent is already received" }, { status: 409 });
      }
    }
    const created = await carDb.createPayment(auth.tenantId, {
      ...parsed,
      ...(dueOn ? { due_on: dueOn } : {}),
      assignment_id: linked?.id ?? null,
      driver_name: linked?.driver_name ?? "",
    });
    return NextResponse.json(created);
  } catch (e) {
    return carApiError(e, "Could not record the payment");
  }
}
