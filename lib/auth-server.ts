import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { ALL_MODULES, homeForModules, type AppModule } from "@/lib/modules";

export interface TenantAuthContext {
  userId: string;
  email?: string;
  tenantId: string;
  role: "owner" | "member";
  isPlatformAdmin: boolean;
  modules: AppModule[];
}

export async function getTenantAuthOrRedirect(): Promise<TenantAuthContext> {
  const session = await getSession();
  if (!session.isLoggedIn || !session.tenantId || !session.userId) {
    redirect("/login");
  }
  const isPlatformAdmin = session.isPlatformAdmin ?? false;
  const role = session.role ?? "member";
  return {
    userId: session.userId,
    email: session.email,
    tenantId: session.tenantId,
    role,
    isPlatformAdmin,
    modules: isPlatformAdmin || role === "owner" ? [...ALL_MODULES] : (session.modules ?? [...ALL_MODULES]),
  };
}

export async function requireModuleOrRedirect(module: AppModule): Promise<TenantAuthContext> {
  const ctx = await getTenantAuthOrRedirect();
  if (!ctx.modules.includes(module)) {
    redirect(homeForModules(ctx.modules));
  }
  return ctx;
}

export async function requireOwnerOrRedirect(): Promise<TenantAuthContext> {
  const ctx = await getTenantAuthOrRedirect();
  if (ctx.role !== "owner" && !ctx.isPlatformAdmin) {
    redirect(homeForModules(ctx.modules));
  }
  return ctx;
}

export async function requirePlatformAdminOrRedirect(): Promise<TenantAuthContext> {
  const ctx = await getTenantAuthOrRedirect();
  if (!ctx.isPlatformAdmin) {
    redirect("/dashboard");
  }
  return ctx;
}
