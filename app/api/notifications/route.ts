import { NextResponse } from "next/server";
import * as db from "@/lib/db";
import { requireModuleApi } from "@/lib/api-session";

export async function GET() {
  const auth = await requireModuleApi("bikes");
  if (!auth.ok) return auth.response;
  const data = await db.getNotifications(auth.tenantId);
  return NextResponse.json(data);
}
