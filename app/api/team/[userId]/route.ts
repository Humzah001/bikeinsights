import { NextResponse } from "next/server";
import { requireOwnerApi } from "@/lib/api-session";
import * as platformDb from "@/lib/db-platform";
import { generateTempPassword, hashPassword } from "@/lib/password";
import { parseModulesInput } from "@/lib/modules";
import { readJsonBody } from "@/lib/car-api";
import { deleteAuthUserByEmail } from "@/lib/supabase-auth-admin";

type Ctx = { params: Promise<{ userId: string }> };

async function loadEditableMember(tenantId: string, actingUserId: string, userId: string) {
  if (userId === actingUserId) return { error: "You cannot change your own access here.", status: 400 } as const;
  const membership = await platformDb.getMembership(tenantId, userId);
  if (!membership) return { error: "Team member not found.", status: 404 } as const;
  if (membership.role === "owner") return { error: "Owners always have full access.", status: 400 } as const;
  const user = await platformDb.getAppUserById(userId);
  if (!user) return { error: "Team member not found.", status: 404 } as const;
  if (user.is_platform_admin) return { error: "Platform admins cannot be changed here.", status: 400 } as const;
  return { membership, user } as const;
}

/** `{ modules: [...] }` changes dashboards; `{ resetPassword: true }` issues a new temporary password. */
export async function PATCH(request: Request, { params }: Ctx) {
  const auth = await requireOwnerApi();
  if (!auth.ok) return auth.response;
  const { userId } = await params;
  const body = await readJsonBody(request);
  if (!body) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  try {
    const m = await loadEditableMember(auth.tenantId, auth.userId, userId);
    if ("error" in m) return NextResponse.json({ error: m.error }, { status: m.status });

    if (body.modules !== undefined) {
      const modules = parseModulesInput(body.modules);
      if (!modules) return NextResponse.json({ error: "Choose at least one dashboard." }, { status: 400 });
      await platformDb.setTenantMemberModules(auth.tenantId, userId, modules);
      return NextResponse.json({ ok: true, modules });
    }

    if (body.resetPassword === true) {
      const memberships = await platformDb.listTenantMembershipsForUser(userId);
      if (memberships.some((x) => x.tenant_id !== auth.tenantId)) {
        return NextResponse.json(
          { error: "This person also uses their login in another workspace, so only they can change their password." },
          { status: 403 },
        );
      }
      const password = generateTempPassword();
      await platformDb.updateAppUser(userId, { password_hash: hashPassword(password) });
      return NextResponse.json({ ok: true, credentials: { email: m.user.email, password } });
    }

    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  } catch (e) {
    console.error(e);
    if (String((e as { message?: string })?.message ?? "").includes("modules")) {
      return NextResponse.json(
        { error: "Dashboard access is not set up yet. Run migration 020 in your database, then try again." },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "Could not update this person" }, { status: 500 });
  }
}

/** Remove from the workspace; deletes the login entirely if they belong nowhere else. */
export async function DELETE(_request: Request, { params }: Ctx) {
  const auth = await requireOwnerApi();
  if (!auth.ok) return auth.response;
  const { userId } = await params;
  try {
    const m = await loadEditableMember(auth.tenantId, auth.userId, userId);
    if ("error" in m) return NextResponse.json({ error: m.error }, { status: m.status });
    await platformDb.removeTenantMember(auth.tenantId, userId);
    const remaining = await platformDb.listTenantMembershipsForUser(userId);
    if (remaining.length === 0) {
      await deleteAuthUserByEmail(m.user.email);
      await platformDb.deleteAppUser(userId);
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Could not remove this person" }, { status: 500 });
  }
}
