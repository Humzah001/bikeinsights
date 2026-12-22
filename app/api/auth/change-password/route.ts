import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireTenantApi } from "@/lib/api-session";
import * as platformDb from "@/lib/db-platform";
import { hashPassword, verifyPassword } from "@/lib/password";
import { readJsonBody } from "@/lib/car-api";

async function verifyCurrent(email: string, hash: string, password: string): Promise<boolean> {
  if (hash) return verifyPassword(password, hash);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return false;
  const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  return !error && data.user?.email?.trim().toLowerCase() === email;
}

export async function POST(request: Request) {
  const auth = await requireTenantApi();
  if (!auth.ok) return auth.response;
  const body = await readJsonBody(request);
  if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const current = typeof body.currentPassword === "string" ? body.currentPassword : "";
  const next = typeof body.newPassword === "string" ? body.newPassword : "";
  const confirm = typeof body.confirmPassword === "string" ? body.confirmPassword : "";
  if (next.length < 8)
    return NextResponse.json({ error: "New password must be at least 8 characters." }, { status: 400 });
  if (next !== confirm) return NextResponse.json({ error: "New passwords do not match." }, { status: 400 });

  try {
    const user = await platformDb.getAppUserById(auth.userId);
    if (!user) {
      return NextResponse.json(
        { error: "This login uses a shared admin password and cannot be changed here." },
        { status: 400 },
      );
    }
    if (!(await verifyCurrent(user.email, user.password_hash, current))) {
      return NextResponse.json({ error: "Current password is incorrect." }, { status: 401 });
    }
    await platformDb.updateAppUser(user.id, { password_hash: hashPassword(next) });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Could not change password" }, { status: 500 });
  }
}
