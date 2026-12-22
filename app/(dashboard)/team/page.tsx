import { requireOwnerOrRedirect } from "@/lib/auth-server";
import { TeamClient } from "./TeamClient";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
  await requireOwnerOrRedirect();
  return <TeamClient />;
}
