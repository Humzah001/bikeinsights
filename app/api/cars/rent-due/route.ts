import { NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/api-session";
import * as carDb from "@/lib/db-cars";
import { carApiError } from "@/lib/car-api";
import { pendingRentWeeks } from "@/lib/car-calc";

/** Number of rental weeks whose rent is still pending (sidebar reminder). */
export async function GET() {
  const auth = await requireModuleApi("cars");
  if (!auth.ok) return auth.response;
  try {
    const { assignments, payments } = await carDb.getCarFleetData(auth.tenantId);
    return NextResponse.json({ count: pendingRentWeeks(assignments, payments, new Date()).length });
  } catch (e) {
    return carApiError(e, "Could not check pending rent");
  }
}
