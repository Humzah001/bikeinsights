import { NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/api-session";
import * as carDb from "@/lib/db-cars";
import { carApiError, readJsonBody } from "@/lib/car-api";

export async function POST(request: Request) {
  const auth = await requireModuleApi("cars");
  if (!auth.ok) return auth.response;
  const body = await readJsonBody(request);
  if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const parsed = carDb.parseCostInput(body);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    if (parsed.car_id) {
      const car = await carDb.getCarById(auth.tenantId, String(parsed.car_id));
      if (!car) return NextResponse.json({ error: "Car not found" }, { status: 404 });
    }
    return NextResponse.json(await carDb.createCost(auth.tenantId, parsed));
  } catch (e) {
    return carApiError(e, "Could not save the cost");
  }
}
