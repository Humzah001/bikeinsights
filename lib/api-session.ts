import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { ALL_MODULES, type AppModule } from "@/lib/modules";

export type ApiTenantAuth =
  | {
      ok: true;
      tenantId: string;
      userId: string;
      isPlatformAdmin: boolean;
      role: "owner" | "member";
      modules: AppModule[];
    }
  | { ok: false; response: NextResponse };

export async function requireTenantApi(): Promise<ApiTenantAuth> {
  const session = await getSession();
  if (!session.isLoggedIn || !session.tenantId || !session.userId) {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  const isPlatformAdmin = session.isPlatformAdmin ?? false;
  const role = session.role ?? "member";
  return {
    ok: true,
    tenantId: session.tenantId,
    userId: session.userId,
    isPlatformAdmin,
    role,
    modules: isPlatformAdmin || role === "owner" ? [...ALL_MODULES] : (session.modules ?? [...ALL_MODULES]),
  };
}

/** Tenant session that has been granted `module` (middleware enforces this too; this is defence in depth). */
export async function requireModuleApi(module: AppModule): Promise<ApiTenantAuth> {
  const base = await requireTenantApi();
  if (!base.ok) return base;
  if (!base.modules.includes(module)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "You do not have access to this area." }, { status: 403 }),
    };
  }
  return base;
}

/** Workspace owner (or platform admin) — team management. */
export async function requireOwnerApi(): Promise<ApiTenantAuth> {
  const base = await requireTenantApi();
  if (!base.ok) return base;
  if (base.role !== "owner" && !base.isPlatformAdmin) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Only the workspace owner can do this." }, { status: 403 }),
    };
  }
  return base;
}

export async function requirePlatformAdminApi(): Promise<ApiTenantAuth> {
  const base = await requireTenantApi();
  if (!base.ok) return base;
  if (!base.isPlatformAdmin) {
    return { ok: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return base;
}
