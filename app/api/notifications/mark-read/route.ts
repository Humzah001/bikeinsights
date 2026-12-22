import { NextResponse } from "next/server";
import { markAllNotificationsRead } from "@/lib/notifications";
import { requireModuleApi } from "@/lib/api-session";

export async function POST() {
  const auth = await requireModuleApi("bikes");
  if (!auth.ok) return auth.response;
  await markAllNotificationsRead(auth.tenantId);
  return NextResponse.json({ ok: true });
}
