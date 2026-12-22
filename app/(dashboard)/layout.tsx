import { DashboardShell } from "@/components/layout/DashboardShell";
import { getSession } from "@/lib/session";
import { ALL_MODULES } from "@/lib/modules";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  const showPlatformAdmin = Boolean(session.isLoggedIn && session.isPlatformAdmin);
  const isOwner = Boolean(session.isPlatformAdmin || session.role === "owner");
  const modules = isOwner ? ALL_MODULES : (session.modules ?? ALL_MODULES);

  return (
    <DashboardShell showPlatformAdmin={showPlatformAdmin} modules={modules} isOwner={isOwner}>
      {children}
    </DashboardShell>
  );
}
