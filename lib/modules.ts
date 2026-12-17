/**
 * App modules (separate dashboards inside one workspace). Members can be granted
 * any subset; owners and platform admins always get all of them.
 * Edge-safe: no Node-only imports (used by middleware).
 */
export type AppModule = "bikes" | "cars";

export const ALL_MODULES: AppModule[] = ["bikes", "cars"];

export const MODULE_LABELS: Record<AppModule, string> = {
  bikes: "Bikes",
  cars: "Taxis",
};

export const MODULE_HOME: Record<AppModule, string> = {
  bikes: "/dashboard",
  cars: "/cars",
};

const BIKE_PAGE_PREFIXES = [
  "/dashboard",
  "/bikes",
  "/fleet-qr",
  "/rentals",
  "/collected-rent",
  "/repairs",
  "/expenses",
  "/analytics",
  "/notifications",
  "/settings",
];

const BIKE_API_PREFIXES = [
  "/api/bikes",
  "/api/rentals",
  "/api/repairs",
  "/api/expenses",
  "/api/notifications",
  "/api/notify",
  "/api/upload",
];

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** Which module a dashboard path or API belongs to; null = shared (team, account, auth, settings API…). */
export function moduleForPath(path: string): AppModule | null {
  if (matchesPrefix(path, "/cars") || matchesPrefix(path, "/api/cars")) return "cars";
  if (BIKE_PAGE_PREFIXES.some((p) => matchesPrefix(path, p))) return "bikes";
  if (BIKE_API_PREFIXES.some((p) => matchesPrefix(path, p))) return "bikes";
  return null;
}

/** Owner-only areas (team management). */
export function isOwnerOnlyPath(path: string): boolean {
  return matchesPrefix(path, "/team") || matchesPrefix(path, "/api/team");
}

/**
 * Parse a modules value from the DB or a session.
 * `null`/`undefined` (legacy rows, migration not yet applied, old cookies) = all modules.
 */
export function normalizeModules(raw: unknown): AppModule[] {
  if (raw == null) return [...ALL_MODULES];
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === "string") {
    list = raw
      .replace(/[{}]/g, "")
      .split(",")
      .map((s) => s.trim());
  }
  const out = ALL_MODULES.filter((m) => list.includes(m));
  return out;
}

/** Strict parse for user input: must be a non-empty subset. */
export function parseModulesInput(raw: unknown): AppModule[] | null {
  if (!Array.isArray(raw)) return null;
  const out = ALL_MODULES.filter((m) => raw.includes(m));
  return out.length > 0 ? out : null;
}

export function homeForModules(mods: AppModule[]): string {
  if (mods.includes("bikes")) return MODULE_HOME.bikes;
  if (mods.includes("cars")) return MODULE_HOME.cars;
  return "/account";
}
