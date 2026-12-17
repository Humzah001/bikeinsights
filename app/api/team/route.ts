import { NextResponse } from "next/server";
import { requireOwnerApi } from "@/lib/api-session";
import * as platformDb from "@/lib/db-platform";
import { generateTempPassword, hashPassword } from "@/lib/password";
import { parseModulesInput } from "@/lib/modules";
import { readJsonBody } from "@/lib/car-api";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function loginUrl(request: Request): string {
  const base = process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin;
  return `${base.replace(/\/$/, "")}/login`;
}

export async function GET() {
  const auth = await requireOwnerApi();
  if (!auth.ok) return auth.response;
  try {
    const members = await platformDb.listMembersWithEmails(auth.tenantId);
    return NextResponse.json({
      currentUserId: auth.userId,
      members: members.map((m) => ({
        user_id: m.user_id,
        email: m.email,
        display_name: m.display_name,
        phone: m.phone,
        role: m.role,
        modules: m.modules,
      })),
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Could not load team" }, { status: 500 });
  }
}

/**
 * Owner adds a person and chooses which dashboards they see.
 * New emails get an account with a temporary password that is returned once so the owner can share it.
 */
export async function POST(request: Request) {
  const auth = await requireOwnerApi();
  if (!auth.ok) return auth.response;
  const body = await readJsonBody(request);
  if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  const phone = typeof body.phone === "string" ? body.phone.trim().slice(0, 40) : "";
  const modules = parseModulesInput(body.modules);
  const customPassword = typeof body.password === "string" ? body.password : "";

  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  if (name.length < 2) return NextResponse.json({ error: "Enter the person's name." }, { status: 400 });
  if (!modules) return NextResponse.json({ error: "Choose at least one dashboard." }, { status: 400 });
  if (customPassword && customPassword.length < 8) {
    return NextResponse.json({ error: "Password must be at least 8 characters." }, { status: 400 });
  }

  try {
    let user = await platformDb.getAppUserByEmail(email);
    if (user) {
      if (user.is_platform_admin) {
        return NextResponse.json({ error: "This email cannot be added to a team." }, { status: 400 });
      }
      const existing = await platformDb.getMembership(auth.tenantId, user.id);
      if (existing) {
        return NextResponse.json(
          { error: "This person is already on your team. Change their access in the list below." },
          { status: 409 },
        );
      }
      await platformDb.addTenantMember(auth.tenantId, user.id, "member", modules);
      return NextResponse.json({
        ok: true,
        existingAccount: true,
        credentials: { email, password: null, loginUrl: loginUrl(request) },
      });
    }

    const password = customPassword || generateTempPassword();
    user = await platformDb.createAppUser({
      email,
      password_hash: hashPassword(password),
      display_name: name,
      phone,
      is_platform_admin: false,
    });
    try {
      await platformDb.addTenantMember(auth.tenantId, user.id, "member", modules);
    } catch (e) {
      await platformDb.deleteAppUser(user.id).catch(() => {});
      throw e;
    }
    return NextResponse.json({
      ok: true,
      existingAccount: false,
      credentials: { email, password, loginUrl: loginUrl(request) },
    });
  } catch (e) {
    console.error(e);
    const msg = String((e as { message?: string })?.message ?? "");
    if (msg.includes("modules")) {
      return NextResponse.json(
        { error: "Dashboard access is not set up yet. Run migration 020 in your database, then try again." },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: "Could not add this person" }, { status: 500 });
  }
}
