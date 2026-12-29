"use client";

import { phoneMatches } from "@/lib/customer-phone";
import * as React from "react";
import Link from "next/link";
import { ChevronDown, KeyRound, MessageCircle, Pencil, Phone, Plus, Search, Trash2, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/components/ui/toaster";
import { JoinRequests } from "@/components/staff/team/JoinRequests";
import { StaffPageHeader, type ShellEmployee } from "@/components/staff/StaffShell";
import { RESPONSIBILITIES, ROLE_LABELS, WORK_TYPE_LABELS, canManageTeam, type StaffRole, type WorkType } from "@/lib/staff/access";
import { T } from "@/lib/staff/labels";
import { cn, formatILS } from "@/lib/utils";
import { OPS } from "@/lib/staff/ops/labels";
import { opsFetch } from "@/lib/staff/ops/client";
import { OPS_WORK_TYPES, WORK_TYPES, isLocked, isOpsManageable } from "@/lib/staff/ops/team";
import type { TeamMember, TeamMemberOwnerView } from "@/lib/staff/ops/types";
import { telLink, whatsappLink } from "@/lib/staff/work/links";
import { formatPhone } from "@/lib/shop";
import { Box, Chip, Muted, Pill, Quiet } from "@/components/staff/ui/kit";
import { IconButton } from "@/components/staff/ui/IconButton";
import { OpenRow } from "@/components/staff/ui/OpenRow";
import { ConfirmDialog, ErrorBlock, Field, FormError, FormSheet, useOpsData } from "./common";

type Responsibility = Exclude<StaffRole, "worker">;

const RESPONSIBILITY_HINTS: Record<Responsibility, string> = {
  owner: "רואה ומשנה הכל: כסף, שכר, מוצרים והגדרות",
  ops_manager: "שיבוץ, רשימה לספק, חלוקה לדוכנים ושטח בשישי",
  customer_manager: "הלקוחות שולחים לוואטסאפ שלו את ההזמנה, והוא מאשר. אחד בלבד",
  marketing: "הלקוחות שולחים לוואטסאפ שלו את ההזמנה, והוא מאשר. אחד בלבד",
};

/** From this many people on there is a search field. */
const SEARCH_FROM = 9;

/** "מנהל תפעול · מוכר בדוכן", or "עובד" when there is neither. */
function jobsText(m: { role: StaffRole; roles?: Responsibility[]; work_types: WorkType[] }): string {
  const list = m.roles?.length ? m.roles : m.role === "worker" ? [] : [m.role as Responsibility];
  const words = [...list.map((r) => ROLE_LABELS[r]), ...m.work_types.map((w) => WORK_TYPE_LABELS[w])];
  return Array.from(new Set(words)).join(" · ") || ROLE_LABELS.worker;
}

/** By name, phone or job ("מוכר"). */
function matches(m: Member, query: string): boolean {
  return `${m.full_name} ${jobsText(m)}`.toLowerCase().includes(query.toLowerCase()) || phoneMatches(m.phone, query);
}

type Member = TeamMember & Partial<Omit<TeamMemberOwnerView, keyof TeamMember>>;
type TeamResponse = { employees: Member[]; canManage: boolean; meId: string };

/** Current pay, read only. It is set on the pay page (/staff/payroll). */
function payText(m: Member): string {
  if (m.role === "owner") return "—";
  const resp = m.responsibility_pay ? `על האחריות ${formatILS(m.responsibility_pay)} לשבוע` : "";
  if (!m.pay_type) return resp || OPS.noPay;
  const rate = `${T.payType[m.pay_type]} · ${formatILS(m.pay_rate ?? 0)}`;
  return resp ? `${rate} · ${resp}` : rate;
}

export function TeamView({ me }: { me: ShellEmployee }) {
  const { data, error, loading, reload, setData } = useOpsData<TeamResponse>("/api/staff/team", (u) => opsFetch(u));
  const [showInactive, setShowInactive] = React.useState(false);
  const [editing, setEditing] = React.useState<Member | "new" | null>(null);
  const { toast } = useToast();
  // The server decides what data comes back; this only picks which controls to show.
  const canManage = canManageTeam(me) && (data?.canManage ?? true);
  // Shift managers add and edit stall sellers and couriers (no pay, no role changes).
  const isOps = me.role === "ops_manager";
  const canAdd = canManage || isOps;
  const canEdit = (m: Member) => canManage || (isOps && isOpsManageable(m));

  const [query, setQuery] = React.useState("");
  /** The row that is open, one at a time. */
  const [openId, setOpenId] = React.useState<string | null>(null);

  const all = data?.employees ?? [];
  const q = query.trim();
  const found = q ? all.filter((m) => matches(m, q)) : all;
  const active = found.filter((m) => m.is_active);
  const inactive = canAdd ? found.filter((m) => !m.is_active) : [];
  // A search looks at everyone, also in the folded group.
  const inactiveOpen = showInactive || q !== "";
  const activeCount = all.filter((m) => m.is_active).length;

  function upsertLocal(m: Member) {
    setData((d) => {
      if (!d) return d;
      const exists = d.employees.some((e) => e.id === m.id);
      const employees = exists ? d.employees.map((e) => (e.id === m.id ? m : e)) : [...d.employees, m];
      employees.sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.full_name.localeCompare(b.full_name, "he"));
      return { ...d, employees };
    });
  }

  async function unlock(m: Member) {
    try {
      const res = await opsFetch<{ employee: Member }>(`/api/staff/team/${m.id}`, { method: "PATCH", body: { unlock: true } });
      upsertLocal(res.employee);
      toast({ title: OPS.unlocked, variant: "success" });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    }
  }

  const row = (m: Member) => (
    <PersonRow
      key={m.id}
      m={m}
      isMe={m.id === me.id}
      open={openId === m.id}
      onToggle={() => setOpenId(openId === m.id ? null : m.id)}
      pay={canManage && canEdit(m) ? payText(m) : null}
      onEdit={canEdit(m) ? () => setEditing(m) : undefined}
      onUnlock={canEdit(m) && isLocked({ locked_until: m.locked_until ?? null }) ? () => void unlock(m) : undefined}
    />
  );

  return (
    <div>
      <StaffPageHeader title={T.employees} />

      <div className="flex flex-col gap-2 lg:max-w-3xl">
        {canManage && <JoinRequests onApproved={() => void reload()} />}

        <div className="flex min-h-11 items-center gap-2">
          <div className="min-w-0 flex-1">
            {data && all.length >= SEARCH_FROM ? (
              <label className="relative block">
                <Search className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  type="search"
                  className="rounded-full pr-10 text-base"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="שם, טלפון או תפקיד"
                  aria-label="חיפוש עובד לפי שם, טלפון או תפקיד"
                />
              </label>
            ) : (
              data && activeCount > 0 && <Muted className="px-1">{activeCount === 1 ? "עובד אחד" : `${activeCount} עובדים`}</Muted>
            )}
          </div>
          {canAdd && (
            <IconButton label={OPS.addEmployee} className="bg-primary text-white [&>span]:left-0 [&>span]:translate-x-0" onClick={() => setEditing("new")}>
              <Plus className="size-5" aria-hidden="true" />
            </IconButton>
          )}
        </div>

        {loading && !data ? (
          <Quiet>{T.loading}</Quiet>
        ) : error && !data ? (
          <ErrorBlock message={error} onRetry={reload} />
        ) : active.length + inactive.length === 0 ? (
          <Quiet>{q ? "לא נמצא עובד כזה" : OPS.noEmployees}</Quiet>
        ) : (
          <Box className="py-1">
            {active.length > 0 && <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-10">{active.map(row)}</div>}
            {inactive.length > 0 && (
              <div className={cn(active.length > 0 && "border-t border-line")}>
                <button
                  type="button"
                  aria-expanded={inactiveOpen}
                  disabled={q !== ""}
                  onClick={() => setShowInactive((v) => !v)}
                  className="flex min-h-12 w-full items-center justify-between gap-2 text-start text-sm text-muted-foreground"
                >
                  <span>לא פעילים · {inactive.length}</span>
                  <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 transition-transform", inactiveOpen && "rotate-180")} />
                </button>
                {inactiveOpen && <div className="border-t border-line lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-10">{inactive.map(row)}</div>}
              </div>
            )}
          </Box>
        )}
      </div>

      {canAdd && editing && (
        <EmployeeForm
          limited={!canManage}
          ordersNow={all.find((m) => m.is_active && (m.roles as string[] | undefined)?.includes("customer_manager")) ?? null}
          key={editing === "new" ? "new" : editing.id}
          member={editing === "new" ? null : editing}
          isMe={editing !== "new" && editing.id === me.id}
          onClose={() => setEditing(null)}
          onSaved={(m) => {
            upsertLocal(m);
            // The orders manager is one: the one before may have changed too.
            if (canManage) void reload();
            setEditing(null);
            toast({ title: T.saved, variant: "success" });
          }}
          onDeleted={(id) => {
            setData((d) => (d ? { ...d, employees: d.employees.filter((e) => e.id !== id) } : d));
            setEditing(null);
            toast({ title: "העובד נמחק", variant: "success" });
          }}
        />
      )}
    </div>
  );
}

const ICON = "inline-flex size-11 shrink-0 items-center justify-center rounded-full transition hover:bg-accent active:opacity-70";

/** One worker, one line: name, jobs, a call icon. Open: phone, WhatsApp, pay and the pencil. */
function PersonRow({
  m,
  isMe,
  open,
  onToggle,
  pay,
  onEdit,
  onUnlock,
}: {
  m: Member;
  isMe: boolean;
  open: boolean;
  onToggle: () => void;
  /** null: not for this viewer. */
  pay: string | null;
  onEdit?: () => void;
  /** Only while the account is locked. */
  onUnlock?: () => void;
}) {
  const wa = m.phone ? whatsappLink(m.phone) : null;
  const locked = isLocked({ locked_until: m.locked_until ?? null });
  return (
    <OpenRow
      title={
        <>
          <span className={cn(!m.is_active && "text-muted-foreground")}>{m.full_name}</span>
          {isMe && <span className="text-sm text-muted-foreground"> (את/ה)</span>}
        </>
      }
      sub={<span className={cn(open && "whitespace-normal")}>{jobsText(m)}</span>}
      end={locked && <Pill tone="warn">{OPS.locked}</Pill>}
      open={open}
      onToggle={onToggle}
      actions={
        m.phone && (
          // The icon itself lines up with the edge of the text above and below.
          <a href={telLink(m.phone)} aria-label={`להתקשר ל${m.full_name}`} className={cn(ICON, "-me-3.5 -ms-1")}>
            <Phone className="size-4" aria-hidden="true" />
          </a>
        )
      }
    >
      <div className="flex min-h-11 items-center gap-1">
        <div className="min-w-0 flex-1 text-sm">
          {m.phone ? (
            <bdi dir="ltr" className="tabular-nums">
              {formatPhone(m.phone)}
            </bdi>
          ) : (
            <span className="text-muted-foreground">אין טלפון</span>
          )}
          {!m.is_active && <span className="text-muted-foreground"> · {OPS.inactive}</span>}
          {pay && (
            <span className="block break-words text-muted-foreground">
              {T.payroll}: {pay}
            </span>
          )}
        </div>
        {onUnlock && (
          <IconButton label={OPS.unlock} className="hover:bg-accent" onClick={onUnlock}>
            <Unlock className="size-4" aria-hidden="true" />
          </IconButton>
        )}
        {wa && (
          <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={`וואטסאפ ל${m.full_name}`} className={ICON}>
            <MessageCircle className="size-4" aria-hidden="true" />
          </a>
        )}
        {onEdit && (
          <IconButton label={T.edit} className="-me-3.5 hover:bg-accent" onClick={onEdit}>
            <Pencil className="size-4" aria-hidden="true" />
          </IconButton>
        )}
      </div>
    </OpenRow>
  );
}

function EmployeeForm({
  member,
  isMe,
  limited = false,
  ordersNow = null,
  onClose,
  onSaved,
  onDeleted,
}: {
  member: Member | null;
  isMe: boolean;
  /** Shift manager: stall sellers and couriers only, no role or pay. */
  limited?: boolean;
  /** Who the orders manager is now: it is one person. */
  ordersNow?: Member | null;
  onClose: () => void;
  onSaved: (m: Member) => void;
  onDeleted: (id: string) => void;
}) {
  const isNew = member === null;
  const [fullName, setFullName] = React.useState(member?.full_name ?? "");
  const [phone, setPhone] = React.useState(member?.phone ?? "");
  // The old "marketing" is the customer manager now.
  const [roles, setRoles] = React.useState<Responsibility[]>(
    Array.from(new Set((member?.roles ?? []).map((r) => (r === "marketing" ? "customer_manager" : r)))) as Responsibility[],
  );
  const [workTypes, setWorkTypes] = React.useState<WorkType[]>(member?.work_types ?? []);
  const [active, setActive] = React.useState(member?.is_active ?? true);
  // A new supply runner gets their pay right away (not from the weekly budget).
  const [changePin, setChangePin] = React.useState(isNew);
  const [pin, setPin] = React.useState("");
  const [pin2, setPin2] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  const isOwnerRole = roles.includes("owner");
  const workTypeOptions = limited ? OPS_WORK_TYPES : WORK_TYPES;

  function toggleWork(w: WorkType, on: boolean) {
    // A new driver is also the folder by default (owner, 2026-12-19).
    setWorkTypes((cur) => (on ? Array.from(new Set([...cur, w, ...(w === "supply_runner" ? (["folder"] as WorkType[]) : [])])) : cur.filter((x) => x !== w)));
  }

  function toggleRole(r: Responsibility, on: boolean) {
    setRoles((cur) => (on ? Array.from(new Set([...cur, r])) : cur.filter((x) => x !== r)));
  }

  async function remove() {
    setDeleting(true);
    try {
      await opsFetch(`/api/staff/team/${member!.id}`, { method: "DELETE" });
      onDeleted(member!.id);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : T.saveError);
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (fullName.trim().length < 2) return setErr("כתבו שם מלא (לפחות 2 תווים)");
    if (changePin) {
      if (!/^\d{4,8}$/.test(pin)) return setErr(OPS.pinFormat);
      if (pin !== pin2) return setErr(OPS.pinMismatch);
    }
    if (limited && workTypes.length === 0) return setErr("בחרו מוכר בדוכן, שליח, איסוף מהספק או מקפל.");

    const body: Record<string, unknown> = {
      full_name: fullName.trim(),
      phone: phone.trim(),
      roles: limited ? [] : roles,
      work_types: workTypes,
      is_active: active,
    };
    if (changePin) {
      body.pin = pin;
      body.pin_confirm = pin2;
    }

    setBusy(true);
    try {
      const res = await opsFetch<{ employee: Member }>(isNew ? "/api/staff/team" : `/api/staff/team/${member!.id}`, {
        method: isNew ? "POST" : "PATCH",
        body,
      });
      onSaved(res.employee);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : T.saveError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <FormSheet
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={isNew ? OPS.addEmployee : OPS.editEmployee}
      footer={
        // One line on a phone too: save first, delete as a quiet icon at the end.
        <div className="flex w-full items-center gap-2 sm:justify-start">
          <Button className="h-11 min-w-0 flex-1 sm:flex-none sm:px-8" type="submit" form="employee-form" disabled={busy}>
            {busy ? T.saving : T.save}
          </Button>
          <Button variant="outline" className="h-11" onClick={onClose} disabled={busy}>
            {T.cancel}
          </Button>
          {!isNew && !isMe && (
            <IconButton
              label="מחיקת עובד"
              className="ms-auto text-destructive hover:bg-destructive/10 disabled:opacity-50 [&>span]:left-0 [&>span]:translate-x-0"
              onClick={() => setConfirmDelete(true)}
              disabled={busy || deleting}
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </IconButton>
          )}
        </div>
      }
    >
      <form id="employee-form" onSubmit={submit} className="space-y-4">
        <Field label={OPS.fullName} htmlFor="emp-name">
          <Input id="emp-name" className="text-base" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="off" />
        </Field>
        <Field label={OPS.phone} htmlFor="emp-phone" hint="איתו נכנסים למערכת.">
          <Input
            id="emp-phone"
            className="text-base"
            dir="ltr"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="050-1234567"
            autoComplete="off"
          />
        </Field>
        {!limited && (
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">
              אחריות <span className="font-normal text-muted-foreground">· אפשר גם בלי</span>
            </legend>
            <Box className="py-0">
              {RESPONSIBILITIES.map((r) => {
                const lockSelf = isMe && r === "owner" && roles.includes("owner");
                return (
                  <label key={r} className="flex min-h-[52px] cursor-pointer items-center justify-between gap-3 border-b border-line py-1.5 last:border-b-0">
                    <span className="min-w-0">
                      <span className="block">{ROLE_LABELS[r]}</span>
                      <span className="block text-[13px] leading-snug text-muted-foreground">
                        {lockSelf
                          ? "אי אפשר להוריד מעצמך"
                          : r === "customer_manager" && ordersNow && ordersNow.id !== member?.id
                            ? roles.includes(r)
                              ? `התפקיד יעבור לכאן מ${ordersNow.full_name}`
                              : `עכשיו: ${ordersNow.full_name}. אחד בלבד`
                            : RESPONSIBILITY_HINTS[r]}
                      </span>
                    </span>
                    <Checkbox checked={roles.includes(r)} disabled={lockSelf} onCheckedChange={(v) => toggleRole(r, v === true)} />
                  </label>
                );
              })}
            </Box>
          </fieldset>
        )}

        <fieldset>
          <legend className="text-sm font-medium">{OPS.workTypes}</legend>
          <div className="flex flex-wrap gap-x-1.5">
            {workTypeOptions.map((w) => (
              <Chip key={w} on={workTypes.includes(w)} onClick={() => toggleWork(w, !workTypes.includes(w))}>
                {WORK_TYPE_LABELS[w]}
              </Chip>
            ))}
          </div>
          {!limited && <p className="text-[13px] text-muted-foreground">מנהלים יכולים לקבל כל משמרת גם בלי סימון.</p>}
        </fieldset>

        <p className="text-[13px] text-muted-foreground">
          {limited ? (
            "השכר על דוכן ומשלוחים נקבע מהתקציב השבועי. את השכר על איסוף מהספק ופירוק דוכנים קובעים הבעלים בכסף ← שכר."
          ) : isOwnerRole ? (
            OPS.ownersNotPaid
          ) : (
            <>
              את השכר קובעים ב
              <Link href="/staff/payroll" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-2">
                דף שכר
              </Link>
            </>
          )}
        </p>

        <Box className="py-0">
          <label className="flex min-h-[52px] items-center justify-between gap-3 border-b border-line">
            <span>
              {OPS.active}
              {isMe && <span className="block text-[13px] text-muted-foreground">אי אפשר להפוך את עצמך ללא פעיל</span>}
            </span>
            <Switch checked={active} disabled={isMe} onCheckedChange={setActive} />
          </label>

          {!isNew && !changePin ? (
            <button type="button" className="flex min-h-[52px] w-full items-center justify-between gap-3 text-start" onClick={() => setChangePin(true)}>
              {OPS.setPin}
              <KeyRound className="size-4 text-muted-foreground" aria-hidden="true" />
            </button>
          ) : (
            <div className="space-y-2 py-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label={isNew ? "קוד כניסה" : OPS.newPin} htmlFor="emp-pin">
                  <Input
                    id="emp-pin"
                    className="text-base"
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    dir="ltr"
                    maxLength={8}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
                  />
                </Field>
                <Field label={OPS.newPinAgain} htmlFor="emp-pin2">
                  <Input
                    id="emp-pin2"
                    className="text-base"
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    dir="ltr"
                    maxLength={8}
                    value={pin2}
                    onChange={(e) => setPin2(e.target.value.replace(/\D/g, ""))}
                  />
                </Field>
              </div>
              <p className="text-[13px] text-muted-foreground">{OPS.pinHint}</p>
            </div>
          )}
        </Box>

        <FormError message={err} />
      </form>
    </FormSheet>
    <ConfirmDialog
      open={confirmDelete}
      title={`למחוק את ${member?.full_name ?? ""}?`}
      description="העובד יוסר מכל הרשימות ולא יוכל להתחבר. משמרות עתידיות שלו יימחקו. משמרות שכבר עברו, שכר ומכירות נשמרים בהיסטוריה."
      confirmLabel="מחיקה"
      busy={deleting}
      onConfirm={remove}
      onCancel={() => setConfirmDelete(false)}
    />
    </>
  );
}
