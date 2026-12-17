import { NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/api-session";
import * as carDb from "@/lib/db-cars";
import { carApiError } from "@/lib/car-api";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireModuleApi("cars");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  try {
    await carDb.deletePayment(auth.tenantId, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return carApiError(e, "Could not delete the payment");
  }
}
