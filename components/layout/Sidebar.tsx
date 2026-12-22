"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  Bike,
  Calendar,
  Wrench,
  Wallet,
  BarChart3,
  Banknote,
  Bell,
  Settings,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  AlertCircle,
  Shield,
  QrCode,
  Car,
  TrendingUp,
  Calculator,
  UserCog,
  KeyRound,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useSidebar } from "./DashboardShell";
import { FLEET_CHANGED_EVENT } from "@/components/cars/shared";
import { MODULE_HOME, MODULE_LABELS, moduleForPath, type AppModule } from "@/lib/modules";

type NavItem = { href: string; label: string; icon: LucideIcon; exact?: boolean };

const BIKE_NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/bikes", label: "Bikes", icon: Bike },
  { href: "/fleet-qr", label: "Available bikes QR", icon: QrCode },
  { href: "/rentals", label: "Rentals", icon: Calendar },
  { href: "/collected-rent", label: "Collected rent", icon: Banknote },
  { href: "/rentals/pending", label: "Pending Payments", icon: AlertCircle },
  { href: "/repairs", label: "Repairs", icon: Wrench },
  { href: "/expenses", label: "Expenses", icon: Wallet },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/settings", label: "Settings", icon: Settings },
];

const CAR_NAV: NavItem[] = [
  { href: "/cars", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { href: "/cars/fleet", label: "Taxis", icon: Car },
  { href: "/cars/rentals", label: "Rentals", icon: Calendar },
  { href: "/cars/drivers", label: "Drivers & rent", icon: Banknote },
  { href: "/cars/costs", label: "Costs & repairs", icon: Wrench },
  { href: "/cars/predict", label: "Profit prediction", icon: Calculator },
  { href: "/cars/forecast", label: "Forecast", icon: TrendingUp },
];

const MODULE_ICON: Record<AppModule, LucideIcon> = { bikes: Bike, cars: Car };
const MODULE_TITLE: Record<AppModule, string> = { bikes: "My Bike Insights", cars: "My Taxi Insights" };
const LAST_MODULE_KEY = "bikeinsights-last-module";

function subscribeStorage(cb: () => void) {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
}

function readLastModule(): AppModule | null {
  try {
    const v = localStorage.getItem(LAST_MODULE_KEY);
    return v === "bikes" || v === "cars" ? v : null;
  } catch {
    return null;
  }
}

/** Rental weeks still waiting for rent; refreshes when taxi data changes or the tab regains focus. */
function usePendingRent(enabled: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = async () => {
      try {
        const res = await fetch("/api/cars/rent-due", { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (live) setCount(Number(json.count) || 0);
      } catch {}
    };
    void load();
    window.addEventListener(FLEET_CHANGED_EVENT, load);
    window.addEventListener("focus", load);
    return () => {
      live = false;
      window.removeEventListener(FLEET_CHANGED_EVENT, load);
      window.removeEventListener("focus", load);
    };
  }, [enabled]);
  return enabled ? count : 0;
}

function PendingBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        "rounded-full bg-red-600 px-1.5 text-[10px] leading-4 font-semibold text-white tabular-nums",
        className,
      )}
      title={`${count} week${count === 1 ? "" : "s"} of taxi rent pending`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

function isActive(pathname: string, item: NavItem, all: NavItem[]): boolean {
  if (item.exact) return pathname === item.href;
  if (pathname !== item.href && !pathname.startsWith(`${item.href}/`)) return false;
  // Prefer the most specific match (e.g. /rentals/pending over /rentals).
  return !all.some(
    (o) =>
      o.href !== item.href &&
      o.href.startsWith(item.href) &&
      (pathname === o.href || pathname.startsWith(`${o.href}/`)),
  );
}

export function Sidebar({
  showPlatformAdmin,
  modules,
  isOwner,
}: {
  showPlatformAdmin?: boolean;
  modules: AppModule[];
  isOwner: boolean;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const { setSidebarOpen, sidebarOpen } = useSidebar();
  const pathModule = moduleForPath(pathname);
  const lastModule = useSyncExternalStore(subscribeStorage, readLastModule, () => null);

  // Remember the last module so shared pages (team, account) keep the same sidebar.
  useEffect(() => {
    if (!pathModule) return;
    try {
      localStorage.setItem(LAST_MODULE_KEY, pathModule);
    } catch {}
  }, [pathModule]);

  const fallback: AppModule = modules.includes("bikes") ? "bikes" : "cars";
  let active: AppModule = pathModule ?? (lastModule && modules.includes(lastModule) ? lastModule : fallback);
  if (!modules.includes(active)) active = fallback;

  const pendingRent = usePendingRent(modules.includes("cars"));

  const nav = active === "cars" ? CAR_NAV : BIKE_NAV;
  const shared: NavItem[] = [
    ...(isOwner ? [{ href: "/team", label: "Team & access", icon: UserCog }] : []),
    { href: "/account", label: "My account", icon: KeyRound },
  ];
  const BrandIcon = MODULE_ICON[active];

  const linkClass = (on: boolean) =>
    cn(
      "flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
      on ? "bg-sidebar-accent text-sidebar-accent-foreground" : "hover:bg-sidebar-accent/50",
    );

  return (
    <aside
      className={cn(
        "flex flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 print:hidden",
        "fixed inset-y-0 left-0 z-40 w-56 lg:relative lg:z-auto",
        collapsed ? "lg:w-[52px]" : "lg:w-56",
        sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
      )}
    >
      <div className="flex h-14 items-center border-b border-sidebar-border px-3">
        {!collapsed && (
          <Link
            href={MODULE_HOME[active]}
            className="flex items-center gap-2 font-semibold"
            onClick={() => setSidebarOpen(false)}
          >
            <BrandIcon className="h-6 w-6 text-primary" />
            <span className="leading-tight">{MODULE_TITLE[active]}</span>
          </Link>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="ml-auto hidden lg:flex"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </Button>
      </div>

      {modules.length > 1 ? (
        <div className={cn("border-b border-sidebar-border p-2", collapsed && "lg:px-1")}>
          <div
            role="tablist"
            aria-label="Switch dashboard"
            className={cn(
              "grid gap-1 rounded-lg bg-sidebar-accent/40 p-1",
              collapsed ? "lg:grid-cols-1" : "grid-cols-2",
            )}
          >
            {modules.map((m) => {
              const Icon = MODULE_ICON[m];
              const on = m === active;
              return (
                <Link
                  key={m}
                  role="tab"
                  aria-selected={on}
                  href={MODULE_HOME[m]}
                  onClick={() => setSidebarOpen(false)}
                  title={MODULE_LABELS[m]}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
                    on
                      ? "bg-background text-foreground shadow-sm"
                      : "text-sidebar-foreground/70 hover:text-sidebar-foreground",
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {!collapsed && <span>{MODULE_LABELS[m]}</span>}
                  {m === "cars" && active !== "cars" ? <PendingBadge count={pendingRent} /> : null}
                </Link>
              );
            })}
          </div>
        </div>
      ) : null}

      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {nav.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setSidebarOpen(false)}
              className={linkClass(isActive(pathname, item, nav))}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span>{item.label}</span>}
              {item.href === "/cars/rentals" ? <PendingBadge count={pendingRent} className="ml-auto" /> : null}
            </Link>
          );
        })}

        <div className="my-2 border-t border-sidebar-border" />
        {shared.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setSidebarOpen(false)}
              className={linkClass(pathname === item.href || pathname.startsWith(`${item.href}/`))}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span>{item.label}</span>}
            </Link>
          );
        })}
        {showPlatformAdmin ? (
          <Link
            href="/platform-admin"
            onClick={() => setSidebarOpen(false)}
            className={linkClass(pathname.startsWith("/platform-admin"))}
          >
            <Shield className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Platform admin</span>}
          </Link>
        ) : null}
      </nav>
      <div className={cn("mt-auto border-t border-sidebar-border p-2", collapsed && "flex justify-center")}>
        <ThemeToggle
          className={cn(
            "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            collapsed && "size-9",
          )}
          align="start"
        />
      </div>
    </aside>
  );
}
