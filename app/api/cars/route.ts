import { NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/api-session";
import * as carDb from "@/lib/db-cars";
import { carApiError, readJsonBody } from "@/lib/car-api";

export async function GET() {
  const auth = await requireModuleApi("cars");
  if (!auth.ok) return auth.response;
  try {
    return NextResponse.json(await carDb.getCarFleetData(auth.tenantId));
  } catch (e) {
    return carApiError(e, "Could not load taxis");
  }
}

/** Create a car; optional `driver` object assigns the first driver in the same request. */
export async function POST(request: Request) {
  const auth = await requireModuleApi("cars");
  if (!auth.ok) return auth.response;
  const body = await readJsonBody(request);
  if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const parsed = carDb.parseCarInput(body);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  let driverFields: Record<string, unknown> | null = null;
  if (body.driver && typeof body.driver === "object") {
    const d = body.driver as Record<string, unknown>;
    if (typeof d.driver_name === "string" && d.driver_name.trim()) {
      const p = carDb.parseAssignmentInput(d);
      if ("error" in p) return NextResponse.json({ error: p.error }, { status: 400 });
      driverFields = p;
    }
  }

  try {
    const car = await carDb.createCar(auth.tenantId, parsed);
    if (driverFields) {
      await carDb.createAssignment(auth.tenantId, car.id, driverFields);
    }
    return NextResponse.json(car);
  } catch (e) {
    return carApiError(e, "Could not add the car");
  }
}
