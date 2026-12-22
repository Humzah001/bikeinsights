"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Phone, Plus, Search, UserMinus, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { KPICard } from "@/components/dashboard/KPICard";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTenantPreferences } from "@/components/tenant/TenantPreferencesProvider";
import { FleetLoadState, SimpleSelect, fmtDate, money, todayIso, useCarFleet } from "@/components/cars/shared";
import { AssignDriverDialog, EditRentalDialog, EndDriverDialog } from "@/components/cars/dialogs";
import { WeeklyRent } from "@/components/cars/WeeklyRent";
import { carDisplayName, type CarAssignment } from "@/lib/car-types";
import { driverLedger, rentalState, toDate, type RentalState } from "@/lib/car-calc";
import { userFacingApiError } from "@/lib/user-facing-error";

const STATE_LABEL: Record<RentalState, string> = {
  active: "Active",
  ending: "Ending",
  upcoming: "Upcoming",
  ended: "Ended",
};

const STATE_CLASS: Record<RentalState, string> = {
  active: "bg-green-500/20 text-green-700 dark:text-green-400",
  ending: "bg-amber-500/20 text-amber-700 dark:text-amber-400",
  upcoming: "bg-blue-500/15 text-blue-700 dark:text-blue-400",
  ended: "bg-muted text-muted-foreground",
};

const STATE_ORDER: RentalState[] = ["active", "ending", "upcoming", "ended"];

export default function CarRentalsPage() {
  const { currencySymbol } = useTenantPreferences();
  const sym = currencySymbol || "£";
  const { data, loading, error, reload } = useCarFleet();
  const [q, setQ] = useState("");
  const [show, setShow] = useState("open");
  const [newOpen, setNewOpen] = useState(false);
  const [newCarId, setNewCarId] = useState<string | null>(null);
  const [ending, setEnding] = useState<CarAssignment | null>(null);
  const [editing, setEditing] = useState<CarAssignment | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const today = todayIso();
  const carById = useMemo(() => new Map(data.cars.map((c) => [c.id, c])), [data.cars]);

  const rentals = useMemo(
    () =>
      data.assignments
        .map((a) => ({ a, state: rentalState(a, today), l: driverLedger(a, data.payments, toDate(today)) }))
        .sort(
          (x, y) =>
            STATE_ORDER.indexOf(x.state) - STATE_ORDER.indexOf(y.state) ||
            y.a.start_date.localeCompare(x.a.start_date),
        ),
    [data, today],
  );

  const running = rentals.filter((r) => r.state === "active" || r.state === "ending");
  const upcoming = rentals.filter((r) => r.state === "upcoming");
  const busyCars = new Set(running.map((r) => r.a.car_id));
  const vacant = data.cars.filter((c) => c.status === "active" && !busyCars.has(c.id));

  const needle = q.trim().toLowerCase();
  const visible = rentals.filter(({ a, state }) => {
    if (show === "open" ? state === "ended" : show !== "all" && state !== show) return false;
    if (!needle) return true;
    const car = carById.get(a.car_id);
    return [a.driver_name, a.driver_phone, car ? carDisplayName(car) : "", car?.registration_number, car?.plate_number]
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });

  function openNew(carId: string | null) {
    setNewCarId(carId);
    setNewOpen(true);
  }

  async function post(a: CarAssignment, body: Record<string, unknown>, done: string) {
    setBusyId(a.id);
    try {
      const res = await fetch(`/api/cars/${a.car_id}/drivers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, assignment_id: a.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(userFacingApiError(json?.error, "Could not save"));
        return;
      }
      toast.success(done);
      await reload();
    } catch {
      toast.error("Something went wrong");
    } finally {
      setBusyId(null);
    }
  }

  const state = FleetLoadState({ title: "Taxi rentals", loading, error });
  if (state) return state;

  const endingCar = ending ? carById.get(ending.car_id) : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold">Taxi rentals</h1>
          <p className="text-sm text-muted-foreground">Start a rental, remove a driver, or hand over to the next one.</p>
        </div>
        <Button onClick={() => openNew(null)} disabled={data.cars.length === 0}>
          <Plus className="mr-1 h-4 w-4" /> New rental
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KPICard title="Active rentals" value={running.length} subtitle={`${data.cars.length} taxis in system`} />
        <KPICard
          title="Weekly rent"
          value={money(
            running.reduce((s, r) => s + r.a.weekly_rent, 0),
            sym,
          )}
          subtitle="From active rentals"
          variant="positive"
        />
        <KPICard title="Upcoming" value={upcoming.length} subtitle="Booked, not started" />
        <KPICard
          title="Vacant taxis"
          value={vacant.length}
          subtitle="In service, no driver"
          variant={vacant.length > 0 ? "warning" : "positive"}
        />
      </div>

      <WeeklyRent data={data} sym={sym} onChanged={reload} />

      {data.cars.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Add a taxi first, then you can rent it out.{" "}
            <Link href="/cars/new" className="text-primary hover:underline">
              Add taxi
            </Link>
          </CardContent>
        </Card>
      ) : null}

      {vacant.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Vacant taxis</CardTitle>
            <CardDescription>Ready for a driver.</CardDescription>
          </CardHeader>
          <CardContent className="divide-y">
            {vacant.map((c) => {
              const next = upcoming.filter((r) => r.a.car_id === c.id).at(-1);
              return (
                <div key={c.id} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <Link href={`/cars/${c.id}`} className="font-medium text-primary hover:underline">
                      {carDisplayName(c)}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground">
                      {next
                        ? `${next.a.driver_name} starts ${fmtDate(next.a.start_date)}`
                        : [c.registration_number, c.default_weekly_rent ? `${money(c.default_weekly_rent, sym)}/wk` : ""]
                            .filter(Boolean)
                            .join(" · ")}
                    </p>
                  </div>
                  {next ? null : (
                    <Button size="sm" variant="outline" onClick={() => openNew(c.id)}>
                      <UserPlus className="mr-1 h-3.5 w-3.5" /> Start rental
                    </Button>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Rentals</CardTitle>
          <CardDescription>Each rental runs until you remove the driver.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search driver, phone, taxi…"
                className="pl-8"
              />
            </div>
            <SimpleSelect
              value={show}
              onChange={setShow}
              options={[
                { value: "open", label: "Current & upcoming" },
                { value: "active", label: "Active" },
                { value: "ending", label: "Ending" },
                { value: "upcoming", label: "Upcoming" },
                { value: "ended", label: "Ended" },
                { value: "all", label: "All rentals" },
              ]}
            />
          </div>
          <div className="overflow-x-auto rounded-md border">
            <Table className="min-w-[900px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Driver</TableHead>
                  <TableHead>Taxi</TableHead>
                  <TableHead>Start</TableHead>
                  <TableHead>Last day</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Rent/wk</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map(({ a, state: s, l }) => {
                  const car = carById.get(a.car_id);
                  const hasNext = upcoming.some((r) => r.a.car_id === a.car_id);
                  return (
                    <TableRow key={a.id}>
                      <TableCell>
                        <p className="font-medium">{a.driver_name}</p>
                        {a.driver_phone ? (
                          <a
                            href={`tel:${a.driver_phone}`}
                            className="flex items-center gap-1 text-xs text-primary hover:underline"
                          >
                            <Phone className="h-3 w-3" /> {a.driver_phone}
                          </a>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <Link href={`/cars/${a.car_id}`} className="text-primary hover:underline">
                          {car ? carDisplayName(car) : "—"}
                        </Link>
                      </TableCell>
                      <TableCell>{fmtDate(a.start_date)}</TableCell>
                      <TableCell>{fmtDate(a.end_date)}</TableCell>
                      <TableCell>
                        <Badge className={STATE_CLASS[s]}>{STATE_LABEL[s]}</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{money(a.weekly_rent, sym)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {l.balance > 0.009 ? (
                          <span className="font-semibold text-red-600 dark:text-red-400">
                            Owes {money(l.balance, sym)}
                          </span>
                        ) : l.balance < -0.009 ? (
                          <span className="text-green-600 dark:text-green-400">{money(-l.balance, sym)} ahead</span>
                        ) : (
                          <span className="text-muted-foreground">{s === "upcoming" ? "—" : "Paid up"}</span>
                        )}
                        {a.deposit > 0 ? (
                          <span className="block text-xs text-muted-foreground">
                            {money(a.deposit, sym)} deposit {a.deposit_returned ? "returned" : "held"}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Button size="sm" variant="outline" onClick={() => setEditing(a)}>
                            Edit
                          </Button>
                          {s === "active" || s === "ending" ? (
                            <>
                              {hasNext ? null : (
                                <Button size="sm" variant="outline" onClick={() => openNew(a.car_id)}>
                                  <UserPlus className="mr-1 h-3.5 w-3.5" /> Next driver
                                </Button>
                              )}
                              <Button size="sm" variant="outline" onClick={() => setEnding(a)}>
                                <UserMinus className="mr-1 h-3.5 w-3.5" /> Remove
                              </Button>
                            </>
                          ) : null}
                          {s === "ending" && !hasNext ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === a.id}
                              onClick={() => void post(a, { action: "reopen" }, `${a.driver_name} stays on`)}
                            >
                              Keep driver
                            </Button>
                          ) : null}
                          {s === "upcoming" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === a.id}
                              onClick={() => {
                                if (confirm(`Cancel ${a.driver_name}'s upcoming rental?`))
                                  void post(a, { action: "delete" }, "Upcoming rental cancelled");
                              }}
                            >
                              Cancel
                            </Button>
                          ) : null}
                          {s === "ended" && a.deposit > 0 && !a.deposit_returned ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === a.id}
                              onClick={() => {
                                if (confirm(`Mark ${money(a.deposit, sym)} deposit as returned to ${a.driver_name}?`))
                                  void post(a, { action: "update", deposit_returned: true }, "Deposit marked returned");
                              }}
                            >
                              Return deposit
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {visible.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                      {data.assignments.length === 0 ? "No taxi rentals yet." : "No rentals match."}
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <AssignDriverDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        car={newCarId ? (carById.get(newCarId) ?? null) : null}
        cars={data.cars}
        assignments={data.assignments}
        sym={sym}
        onSaved={reload}
      />
      {ending && endingCar ? (
        <EndDriverDialog
          open
          onOpenChange={(v) => {
            if (!v) setEnding(null);
          }}
          car={endingCar}
          assignment={ending}
          payments={data.payments}
          sym={sym}
          onSaved={reload}
          onAddNext={() => openNew(ending.car_id)}
        />
      ) : null}
      <EditRentalDialog
        assignment={editing}
        car={editing ? carById.get(editing.car_id) : undefined}
        onClose={() => setEditing(null)}
        sym={sym}
        onSaved={reload}
      />
    </div>
  );
}
