import { getTenantAuthOrRedirect } from "@/lib/auth-server";
import { MODULE_LABELS } from "@/lib/modules";
import { AccountClient } from "./AccountClient";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const ctx = await getTenantAuthOrRedirect();
  return (
    <AccountClient email={ctx.email ?? ""} role={ctx.role} dashboards={ctx.modules.map((m) => MODULE_LABELS[m])} />
  );
}
