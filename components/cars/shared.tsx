"use client";

import { useCallback, useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { AlertTriangle } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { userFacingApiError } from "@/lib/user-facing-error";
import { CAR_STATUS_LABELS, type CarFleetData, type CarStatus } from "@/lib/car-types";

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function money(n: number, sym: string, decimals = 0): string {
  const v = Number.isFinite(n) ? n : 0;
  const abs = Math.abs(v).toLocaleString("en-GB", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${v < 0 ? "-" : ""}${sym}${abs}`;
}

/** Compact axis label: £12k, £1.2m. */
export function moneyShort(n: number, sym: string): string {
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (a >= 1_000_000) return `${sign}${sym}${(a / 1_000_000).toFixed(1)}m`;
  if (a >= 10_000) return `${sign}${sym}${Math.round(a / 1000)}k`;
  if (a >= 1000) return `${sign}${sym}${(a / 1000).toFixed(1)}k`;
  return `${sign}${sym}${Math.round(a)}`;
}

export function fmtDate(iso: string | null | undefined, pattern = "d MMM yyyy"): string {
  if (!iso) return "—";
  try {
    return format(parseISO(iso), pattern);
  } catch {
    return iso;
  }
}

export function todayIso(): string {
  return format(new Date(), "yyyy-MM-dd");
}

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

// ---------------------------------------------------------------------------
// SimpleSelect — Select that shows labels (base-ui needs `items` for that)
// ---------------------------------------------------------------------------

export type Option = { value: string; label: string };

export function SimpleSelect({
  value,
  onChange,
  options,
  placeholder,
  className,
  id,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  placeholder?: string;
  className?: string;
  id?: string;
  disabled?: boolean;
}) {
  return (
    <Select
      value={value}
      items={options}
      onValueChange={(v) => {
        if (v != null) onChange(String(v));
      }}
      disabled={disabled}
    >
      <SelectTrigger id={id} className={cn("w-full min-w-0", className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="max-h-[min(360px,70vh)]">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------

/** Fired whenever taxi data was (re)loaded, so the sidebar can refresh its pending-rent badge. */
export const FLEET_CHANGED_EVENT = "taxi-fleet-changed";

export const EMPTY_FLEET: CarFleetData = { cars: [], assignments: [], payments: [], costs: [] };

export function useCarFleet() {
  const [data, setData] = useState<CarFleetData>(EMPTY_FLEET);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/cars", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(userFacingApiError(json?.error, "Could not load your taxis."));
        return;
      }
      setError(null);
      setData({
        cars: json.cars ?? [],
        assignments: json.assignments ?? [],
        payments: json.payments ?? [],
        costs: json.costs ?? [],
      });
      window.dispatchEvent(new Event(FLEET_CHANGED_EVENT));
    } catch {
      setError("Could not load your taxis. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, loading, error, reload };
}

export function FleetLoadState({ title, loading, error }: { title: string; loading: boolean; error: string | null }) {
  if (loading) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">{title}</h1>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-xl bg-muted" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">{title}</h1>
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Something went wrong</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      </div>
    );
  }
  return null;
}

// ---------------------------------------------------------------------------
// Badges
// ---------------------------------------------------------------------------

const STATUS_CLASS: Record<CarStatus, string> = {
  active: "bg-green-500/20 text-green-700 dark:text-green-400",
  off_road: "bg-amber-500/20 text-amber-700 dark:text-amber-400",
  sold: "bg-muted text-muted-foreground",
  retired: "bg-muted text-muted-foreground",
};

export function CarStatusBadge({ status }: { status: CarStatus }) {
  return <Badge className={STATUS_CLASS[status]}>{CAR_STATUS_LABELS[status]}</Badge>;
}

export function DriverBadge({ name }: { name: string | null | undefined }) {
  return name ? (
    <Badge className="bg-blue-500/15 text-blue-700 dark:text-blue-400">{name}</Badge>
  ) : (
    <Badge className="bg-red-500/15 text-red-700 dark:text-red-400">Vacant</Badge>
  );
}

/** Thin progress bar for licensed-life usage. */
export function LifeBar({ pct, className }: { pct: number; className?: string }) {
  const p = Math.min(100, Math.max(0, pct));
  const tone = p >= 90 ? "bg-red-500" : p >= 75 ? "bg-amber-500" : "bg-green-500";
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}>
      <div className={cn("h-full rounded-full", tone)} style={{ width: `${p}%` }} />
    </div>
  );
}

export function SignedMoney({ value, sym, className }: { value: number; sym: string; className?: string }) {
  return (
    <span
      className={cn(
        "tabular-nums",
        value > 0 && "text-green-600 dark:text-green-400",
        value < 0 && "text-red-600 dark:text-red-400",
        className,
      )}
    >
      {money(value, sym)}
    </span>
  );
}
