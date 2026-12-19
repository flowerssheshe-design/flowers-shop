"use client";

// The ops manager's "צוות" tab (demo boards "מנהל תפעול" 3 and "– משימות"
// "עובד חדש"): the team with a delete on each line, and a new employee with
// name, phone, job and login code. Pay is the owner's (not here), and there
// is no link to the settings.

import * as React from "react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, Line, Muted, Pill, Quiet } from "@/components/staff/ui/kit";
import { opsFetch } from "@/lib/staff/ops/client";
import type { TeamMember } from "@/lib/staff/ops/types";
import { T } from "@/lib/staff/labels";
import { useJson } from "./OpsWeek";

type Job = "stall_seller" | "supply_runner" | "folder" | "courier" | "orders";
const JOBS: { key: Job; label: string }[] = [
  { key: "stall_seller", label: "מוכר" },
  { key: "supply_runner", label: "נהג" },
  { key: "folder", label: "מקפל" },
  { key: "courier", label: "שליח" },
  { key: "orders", label: "אחראי הזמנות" },
];

function jobLabel(e: TeamMember): string {
  const parts: string[] = [];
  if (e.roles.includes("owner")) parts.push("בעלים");
  if (e.roles.includes("ops_manager")) parts.push("מנהל תפעול");
  if (e.roles.includes("customer_manager") || e.roles.includes("marketing")) parts.push("אחראי הזמנות");
  if (e.work_types.includes("stall_seller")) parts.push("מוכר");
  if (e.work_types.includes("supply_runner")) parts.push("נהג");
  if (e.work_types.includes("folder")) parts.push("מקפל");
  if (e.work_types.includes("courier")) parts.push("שליח");
  return parts.join(", ") || "עובד";
}

const manageable = (e: TeamMember) => !e.roles.some((r) => r === "owner" || r === "ops_manager");

export function OpsTeam({ meId }: { meId: string }) {
  const { toast } = useToast();
  const { data, error, reload } = useJson<{ employees: TeamMember[] }>("/api/staff/team");
  const [adding, setAdding] = React.useState(false);
  const [arm, setArm] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!arm) return;
    const t = window.setTimeout(() => setArm(null), 3000);
    return () => window.clearTimeout(t);
  }, [arm]);

  if (adding)
    return (
      <NewEmployee
        onBack={() => setAdding(false)}
        onSaved={() => {
          setAdding(false);
          void reload();
        }}
      />
    );

  async function remove(e: TeamMember) {
    setBusy(e.id);
    try {
      await opsFetch(`/api/staff/team/${e.id}`, { method: "DELETE" });
      toast({ title: `${e.full_name} נמחק`, variant: "success" });
      void reload();
    } catch (err) {
      toast({ title: err instanceof Error ? err.message : T.saveError, variant: "error" });
    } finally {
      setBusy(null);
    }
  }

  const people = (data?.employees ?? []).filter((e) => e.is_active);
  return (
    <>
      <StaffPageHeader title="צוות" />
      <div className="flex flex-col gap-2.5">
        <Btn onClick={() => setAdding(true)} className="lg:self-start">+ עובד חדש</Btn>
        {error && <Quiet>{error}</Quiet>}
        {data && (
          <Box className="py-1 lg:grid lg:grid-cols-2 lg:gap-x-8">
            {people.map((e) => (
              <Line key={e.id}>
                <div className="min-w-0">
                  <div className="truncate">{e.full_name}</div>
                  <Muted>
                    {jobLabel(e)} · <span dir="ltr">{e.phone}</span>
                  </Muted>
                </div>
                {manageable(e) && e.id !== meId && (
                  <button
                    type="button"
                    disabled={busy === e.id}
                    onClick={() => (arm === e.id ? (setArm(null), void remove(e)) : setArm(e.id))}
                    className={arm === e.id ? "min-h-11 rounded-lg bg-[#7A3A2A] px-3 text-sm text-white" : "min-h-11 px-2 text-sm text-[#7A3A2A] underline underline-offset-2"}
                  >
                    {arm === e.id ? "למחוק?" : "מחק"}
                  </button>
                )}
              </Line>
            ))}
          </Box>
        )}
      </div>
    </>
  );
}

function randomCode(): string {
  const a = new Uint32Array(1);
  window.crypto.getRandomValues(a);
  return String(1000 + (a[0] % 9000));
}

function NewEmployee({ onBack, onSaved }: { onBack: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [jobs, setJobs] = React.useState<Set<Job>>(new Set(["stall_seller"]));
  const [code, setCode] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => setCode(randomCode()), []);

  const ready = name.trim().length >= 2 && phone.trim().length >= 9 && jobs.size > 0 && code.length >= 4;

  async function save() {
    setSaving(true);
    try {
      const work = Array.from(jobs).filter((j) => j !== "orders");
      const orders = jobs.has("orders");
      await opsFetch("/api/staff/team", {
        method: "POST",
        body: {
          full_name: name.trim(),
          phone: phone.trim(),
          ...(orders ? { roles: ["customer_manager"] } : { role: "worker" }),
          work_types: work,
          pin: code,
          pin_confirm: code,
        },
      });
      toast({ title: `${name.trim()} נוסף. הקוד: ${code}`, variant: "success" });
      onSaved();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  const field = "min-h-12 w-full rounded-xl border border-border bg-card px-3.5 text-[15px] outline-none focus:border-[#1E2934]";
  return (
    <>
      <StaffPageHeader title="עובד חדש" onBack={onBack} refresh={false} />
      <form
        className="flex min-h-[60vh] flex-col gap-2 lg:min-h-0 lg:max-w-xl"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !saving) void save();
        }}
      >
        <Muted>שם</Muted>
        <input className={field} value={name} onChange={(e) => setName(e.target.value)} aria-label="שם" autoComplete="off" />
        <Muted>טלפון</Muted>
        <input className={field} value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="טלפון" inputMode="tel" dir="ltr" />
        <Muted>תפקיד</Muted>
        <div className="flex flex-wrap gap-1.5">
          {JOBS.map((j) => (
            <button
              key={j.key}
              type="button"
              aria-pressed={jobs.has(j.key)}
              className="inline-flex min-h-11 items-center"
              onClick={() =>
                setJobs((s) => {
                  const n = new Set(s);
                  if (n.has(j.key)) n.delete(j.key);
                  else {
                    n.add(j.key);
                    // A driver is also the folder by default (owner, 2026-12-19).
                    if (j.key === "supply_runner") n.add("folder");
                  }
                  return n;
                })
              }
            >
              <Pill tone={jobs.has(j.key) ? "ink" : "grey"} className="min-h-9 px-3.5 text-sm">
                {j.label}
              </Pill>
            </button>
          ))}
        </div>
        <Muted>קוד כניסה</Muted>
        <input
          className={`${field} font-medium tracking-widest`}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 8))}
          aria-label="קוד כניסה"
          inputMode="numeric"
          dir="ltr"
        />
        <div className="flex-1" />
        <Btn type="submit" disabled={saving || !ready}>
          {saving ? "שומר…" : "הוסף עובד"}
        </Btn>
      </form>
    </>
  );
}
