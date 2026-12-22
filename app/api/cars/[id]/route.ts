import { NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/api-session";
import * as carDb from "@/lib/db-cars";
import { carApiError, readJsonBody } from "@/lib/car-api";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  const auth = await requireModuleApi("cars");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  try {
    const car = await carDb.getCarById(auth.tenantId, id);
    if (!car) return NextResponse.json({ error: "Car not found" }, { status: 404 });
    return NextResponse.json(car);
  } catch (e) {
    return carApiError(e, "Could not load the car");
  }
}

export async function PATCH(request: Request, { params }: Ctx) {
  const auth = await requireModuleApi("cars");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const body = await readJsonBody(request);
  if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const parsed = carDb.parseCarInput(body, true);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const existing = await carDb.getCarById(auth.tenantId, id);
    if (!existing) return NextResponse.json({ error: "Car not found" }, { status: 404 });
    return NextResponse.json(await carDb.updateCar(auth.tenantId, id, parsed));
  } catch (e) {
    return carApiError(e, "Could not update the car");
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const auth = await requireModuleApi("cars");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  try {
    await carDb.deleteCar(auth.tenantId, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return carApiError(e, "Could not delete the car");
  }
}
