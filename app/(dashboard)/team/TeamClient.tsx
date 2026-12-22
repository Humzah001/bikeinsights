"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Bike, Car, Copy, KeyRound, Mail, MessageCircle, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { userFacingApiError } from "@/lib/user-facing-error";
import { ALL_MODULES, MODULE_LABELS, type AppModule } from "@/lib/modules";
import { cn } from "@/lib/utils";

type Member = {
  user_id: string;
  email: string;
  display_name: string;
  phone: string;
  role: string;
  modules: AppModule[];
};

type Credentials = { email: string; password: string | null; loginUrl?: string; name?: string; existing?: boolean };

const MODULE_ICON = { bikes: Bike, cars: Car } as const;

function ModuleToggle({
  value,
  onChange,
  disabled,
}: {
  value: AppModule[];
  onChange: (v: AppModule[]) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {ALL_MODULES.map((m) => {
        const on = value.includes(m);
        const Icon = MODULE_ICON[m];
        return (
          <button
            key={m}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => {
              const next = on ? value.filter((x) => x !== m) : [...value, m];
              if (next.length === 0) {
                toast.error("Keep at least one dashboard");
                return;
              }
              onChange(ALL_MODULES.filter((x) => next.includes(x)));
            }}
            className={cn(
              "flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm transition-colors disabled:opacity-50",
              on
                ? "border-primary bg-primary/10 text-foreground"
                : "border-border text-muted-foreground hover:bg-muted",
            )}
          >
            <Icon className="h-4 w-4" />
            {MODULE_LABELS[m]}
          </button>
        );
      })}
    </div>
  );
}

function credentialsText(c: Credentials): string {
  const url = c.loginUrl ?? `${window.location.origin}/login`;
  if (!c.password) {
    return `You've been given access to our fleet dashboard.\nSign in at ${url} with ${c.email} and your existing password.`;
  }
  return `You've been given access to our fleet dashboard.\n\nSign in: ${url}\nEmail: ${c.email}\nTemporary password: ${c.password}\n\nPlease change your password after signing in (My account).`;
}

export function TeamClient() {
  const [members, setMembers] = useState<Member[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [modules, setModules] = useState<AppModule[]>(["cars"]);
  const [ownPassword, setOwnPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creds, setCreds] = useState<Credentials | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/team", { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(userFacingApiError(j?.error, "Could not load team"));
        return;
      }
      setMembers(j.members ?? []);
      setCurrentUserId(j.currentUserId ?? "");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function addPerson(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, phone, modules, password: ownPassword ? password : undefined }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(userFacingApiError(j?.error, "Could not add this person"));
        return;
      }
      setCreds({ ...j.credentials, name, existing: j.existingAccount });
      setName("");
      setEmail("");
      setPhone("");
      setPassword("");
      setOwnPassword(false);
      void load();
    } catch {
      toast.error("Something went wrong");
    } finally {
      setSaving(false);
    }
  }

  async function patch(userId: string, body: Record<string, unknown>) {
    setBusyId(userId);
    try {
      const res = await fetch(`/api/team/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(userFacingApiError(j?.error, "Could not update"));
        return null;
      }
      return j;
    } finally {
      setBusyId(null);
    }
  }

  async function changeModules(m: Member, next: AppModule[]) {
    const prev = m.modules;
    setMembers((list) => list.map((x) => (x.user_id === m.user_id ? { ...x, modules: next } : x)));
    const ok = await patch(m.user_id, { modules: next });
    if (!ok) setMembers((list) => list.map((x) => (x.user_id === m.user_id ? { ...x, modules: prev } : x)));
    else toast.success(`${m.display_name || m.email} can now see: ${next.map((x) => MODULE_LABELS[x]).join(" & ")}`);
  }

  async function resetPassword(m: Member) {
    if (!confirm(`Create a new temporary password for ${m.display_name || m.email}? Their old password stops working.`))
      return;
    const j = await patch(m.user_id, { resetPassword: true });
    if (j?.credentials) setCreds({ ...j.credentials, name: m.display_name });
  }

  async function remove(m: Member) {
    if (!confirm(`Remove ${m.display_name || m.email}? They will be signed out and lose access immediately.`)) return;
    setBusyId(m.user_id);
    try {
      const res = await fetch(`/api/team/${m.user_id}`, { method: "DELETE" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(userFacingApiError(j?.error, "Could not remove"));
        return;
      }
      toast.success("Removed");
      void load();
    } finally {
      setBusyId(null);
    }
  }

  async function copyCreds() {
    if (!creds) return;
    try {
      await navigator.clipboard.writeText(credentialsText(creds));
      toast.success("Copied — paste it into a message");
    } catch {
      toast.error("Could not copy — select the text instead");
    }
  }

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Team & access</h1>
        <p className="text-sm text-muted-foreground">
          Give people their own login and choose which dashboards they can open. Someone with only Taxis access never
          sees your bikes, and the other way round.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserPlus className="h-4 w-4" /> Add a person
          </CardTitle>
          <CardDescription>We create their login straight away and show you the details to send them.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={addPerson} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="t-name">Name *</Label>
                <Input id="t-name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="t-email">Email *</Label>
                <Input id="t-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="t-phone">Phone</Label>
                <Input id="t-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Dashboards they can open</Label>
              <ModuleToggle value={modules} onChange={setModules} />
            </div>
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={ownPassword}
                  onChange={(e) => setOwnPassword(e.target.checked)}
                />
                I&apos;ll choose their password (otherwise we generate one)
              </label>
              {ownPassword ? (
                <Input
                  type="text"
                  placeholder="At least 8 characters"
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="max-w-xs"
                  required
                />
              ) : null}
            </div>
            <Button type="submit" disabled={saving}>
              {saving ? "Creating login…" : "Create login"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>People with access</CardTitle>
          <CardDescription>Changes apply immediately, even if they are signed in.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="h-32 animate-pulse rounded-lg bg-muted" />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table className="min-w-[720px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Person</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Dashboards</TableHead>
                    <TableHead className="w-[110px]" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((m) => {
                    const locked = m.role === "owner" || m.user_id === currentUserId;
                    return (
                      <TableRow key={m.user_id}>
                        <TableCell>
                          <p className="font-medium">
                            {m.display_name || m.email}
                            {m.user_id === currentUserId ? <span className="text-muted-foreground"> (you)</span> : null}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {m.email}
                            {m.phone ? ` · ${m.phone}` : ""}
                          </p>
                        </TableCell>
                        <TableCell>
                          <Badge variant={m.role === "owner" ? "default" : "secondary"} className="capitalize">
                            {m.role}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {locked ? (
                            <span className="text-sm text-muted-foreground">All dashboards</span>
                          ) : (
                            <ModuleToggle
                              value={m.modules}
                              onChange={(v) => changeModules(m, v)}
                              disabled={busyId === m.user_id}
                            />
                          )}
                        </TableCell>
                        <TableCell>
                          {!locked ? (
                            <div className="flex gap-1">
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                title="New temporary password"
                                aria-label="Reset password"
                                disabled={busyId === m.user_id}
                                onClick={() => resetPassword(m)}
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="text-destructive"
                                title="Remove access"
                                aria-label="Remove"
                                disabled={busyId === m.user_id}
                                onClick={() => remove(m)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          ) : null}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={creds != null} onOpenChange={(v) => !v && setCreds(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{creds?.existing ? "Access granted" : "Login created"}</DialogTitle>
            <DialogDescription>
              {creds?.password
                ? "Send these details to them. The password is shown only once — they can change it under My account."
                : "They already have an account, so they sign in with their existing password."}
            </DialogDescription>
          </DialogHeader>
          {creds ? (
            <pre className="rounded-lg bg-muted p-3 text-xs whitespace-pre-wrap select-all">
              {credentialsText(creds)}
            </pre>
          ) : null}
          <DialogFooter className="flex-wrap gap-2">
            <Button variant="outline" onClick={copyCreds}>
              <Copy className="mr-1 h-4 w-4" /> Copy
            </Button>
            {creds ? (
              <>
                <Button variant="outline" asChild>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(credentialsText(creds))}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <MessageCircle className="mr-1 h-4 w-4" /> WhatsApp
                  </a>
                </Button>
                <Button variant="outline" asChild>
                  <a
                    href={`mailto:${encodeURIComponent(creds.email)}?subject=${encodeURIComponent("Your fleet dashboard login")}&body=${encodeURIComponent(credentialsText(creds))}`}
                  >
                    <Mail className="mr-1 h-4 w-4" /> Email
                  </a>
                </Button>
              </>
            ) : null}
            <Button onClick={() => setCreds(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
