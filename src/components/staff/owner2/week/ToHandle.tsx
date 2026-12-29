"use client";

// The top of the owner's "השבוע" (owner, 2026-12-30): what waits for them, one
// line per kind with how many. A line opens and each thing is handled right
// there; what is handled goes away by itself, and with nothing left nothing shows.

import * as React from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { UndoBar, useUndo } from "@/components/staff/ui/UndoBar";
import { Box, Btn, Chip, Muted, Pill, Warn, ils } from "@/components/staff/ui/kit";
import { Some } from "@/components/staff/ui/Some";
import { FoldRow } from "@/components/staff/owner/payroll/FlowParts";
import { OrderLine } from "@/components/staff/ops2/OrderLine";
import { ContactIcons } from "@/components/staff/team/ContactIcons";
import { JoinRequests, useApplications } from "@/components/staff/team/JoinRequests";
import { T } from "@/lib/staff/labels";
import { WORK_TYPE_LABELS } from "@/lib/staff/access";
import { PAYMENT_LABELS } from "@/lib/staff/ops/labels";
import { opsFetch } from "@/lib/staff/ops/client";
import { isDelivery, refundsOwed, waitingOrders } from "@/lib/staff/ops/orders";
import type { StaffOrder } from "@/lib/staff/ops/types";
import type { WeekPlan } from "@/lib/staff/owner/week-plan-types";
import { createWeekSender, editsBack, pickPerson, viewPlan, type PlanEdits, type SlotView } from "@/lib/staff/owner/week-plan-view";
import { offered, type Offered } from "@/lib/staff/owner/week-now";
import type { WorkRequestsResponse } from "@/lib/staff/work/friday-requests";
import { addDays } from "@/lib/staff/week";
import { formatPhone } from "@/lib/shop";

export type OrdersLite = { weekStart?: string; orders: StaffOrder[]; upcoming?: StaffOrder[]; stalls?: { id: string; name: string }[] };

/** The browser may show this page again with its data from just before the approval: don't offer those orders again. */
const KEPT_PAGE_MS = 20_000;
const justApproved = new Map<string, number>();

const what = (o: StaffOrder) => o.items.map((i) => `${i.title} ×${i.qty}`).join(", ");

function where(o: StaffOrder, data: OrdersLite): string {
  const stall = data.stalls?.find((s) => s.id === o.pickup_stall_id)?.name;
  const how = isDelivery(o) ? "משלוח" : stall ? `איסוף: ${stall}` : "איסוף";
  const later = o.for_friday && data.weekStart && o.for_friday > addDays(data.weekStart, 5) ? o.for_friday.split("-") : null;
  return later ? `${how} · לשישי ${Number(later[2])}.${Number(later[1])}` : how;
}

/** A row that only leads to a page. */
export function GoRow({ href, title, alert, children }: { href: string; title: string; /** Something to do there. */ alert?: boolean; children?: React.ReactNode }) {
  return (
    <Link href={href} className="flex min-h-[54px] items-center justify-between gap-3 border-t border-line text-[15px] transition first:border-t-0 active:opacity-70">
      <span className="shrink-0 font-medium">{title}</span>
      <span className="flex min-w-0 items-center gap-2 tabular-nums">
        <span className={alert ? "min-w-0 truncate text-attention-ink" : "min-w-0 truncate"}>{children}</span>
        <ChevronLeft className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </span>
    </Link>
  );
}

type Kind = "orders" | "askers" | "join" | "refunds";
const Count = ({ children }: { children: React.ReactNode }) => <Pill tone="wait">{children}</Pill>;

/** Something else to do that has its own page: "לשלוח הזמנה לספק", "לשלם לעובדים". */
export type Todo = { key: string; title: string; href: string; end: string };

export function ToHandle({
  orders,
  reloadOrders,
  plan,
  onPlan,
  requests,
  reloadRequests,
  applications,
  todos = [],
}: {
  orders: OrdersLite | null;
  reloadOrders: () => Promise<unknown>;
  plan: WeekPlan | null;
  onPlan: (p: WeekPlan) => void;
  requests: WorkRequestsResponse | null;
  reloadRequests: () => Promise<unknown>;
  applications: ReturnType<typeof useApplications>;
  todos?: Todo[];
}) {
  const undo = useUndo();
  /** undefined = nobody chose yet: a single kind is open by itself. */
  const [picked, setPicked] = React.useState<Kind | null | undefined>(undefined);

  // Approved here: gone at once. Fresh data from the server starts over.
  const [approved, setApproved] = React.useState<{ of: OrdersLite | null; ids: string[] }>({ of: null, ids: [] });
  const [declined, setDeclined] = React.useState<string[]>([]);
  // Orders approved just before coming back here are hidden for a short while only.
  const [, again] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    const left = Math.max(0, ...justApproved.values()) + KEPT_PAGE_MS - Date.now();
    if (left <= 0) return;
    const t = window.setTimeout(again, left + 100);
    return () => window.clearTimeout(t);
  }, [orders]);

  const hidden = (id: string) => (approved.of === orders && approved.ids.includes(id)) || Date.now() - (justApproved.get(id) ?? 0) < KEPT_PAGE_MS;
  const waiting = orders ? waitingOrders(orders).filter((o) => !hidden(o.id)) : [];
  const refunds = orders ? refundsOwed(orders) : [];
  const askers = plan && !plan.closed && requests && requests.friday === plan.friday ? offered(plan, requests.people).filter((x) => !declined.includes(x.asker.id)) : [];
  const joining = applications.data?.applications.length ?? 0;

  const kinds: Kind[] = [
    ...(waiting.length ? (["orders"] as const) : []),
    ...(askers.length ? (["askers"] as const) : []),
    ...(joining ? (["join"] as const) : []),
    ...(refunds.length ? (["refunds"] as const) : []),
  ];
  const open = picked === undefined ? (kinds.length === 1 && todos.length === 0 ? kinds[0] : null) : picked;
  const toggle = (k: Kind) => () => setPicked(open === k ? null : k);
  // The last one who joined stays on screen with what to send them, until the line is closed.
  const showJoin = joining > 0 || picked === "join";

  return (
    <>
      {(kinds.length > 0 || showJoin || todos.length > 0) && (
        <Box role="region" aria-label="לטפל" className="border-attention/40 py-0.5">
          {waiting.length > 0 && (
            <FoldRow title="הזמנות לאישור" end={<Count>{waiting.length}</Count>} open={open === "orders"} onToggle={toggle("orders")}>
              <Orders
                list={waiting}
                data={orders!}
                reload={reloadOrders}
                undo={undo}
                onDone={(id, back) =>
                  setApproved((d) => {
                    const ids = (d.of === orders ? d.ids : []).filter((x) => x !== id);
                    return { of: orders, ids: back ? ids : [...ids, id] };
                  })
                }
              />
            </FoldRow>
          )}
          {askers.length > 0 && (
            <FoldRow title="רוצים לעבוד בשישי" end={<Count>{askers.length}</Count>} open={open === "askers"} onToggle={toggle("askers")}>
              <Askers list={askers} plan={plan!} onPlan={onPlan} undo={undo} reload={reloadRequests} onDeclined={(id, on) => setDeclined((l) => (on ? [...l, id] : l.filter((x) => x !== id)))} />
            </FoldRow>
          )}
          {showJoin && (
            <FoldRow title="רוצים להצטרף לצוות" end={joining > 0 ? <Count>{joining}</Count> : undefined} open={open === "join"} onToggle={() => setPicked(open === "join" ? null : "join")}>
              <JoinRequests source={applications} onApproved={() => setPicked("join")} />
            </FoldRow>
          )}
          {refunds.length > 0 && (
            <FoldRow title="להחזיר כסף ללקוחות" end={<Count>{ils(refunds.reduce((n, o) => n + (o.refund_due ?? 0), 0))}</Count>} open={open === "refunds"} onToggle={toggle("refunds")}>
              <Some
                list={refunds}
                row={(o) => (
                  <Link key={o.id} href="/staff/orders" className="flex min-h-11 items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate">{o.customer_name || "בלי שם"}</span>
                    <span className="shrink-0 tabular-nums">{ils(o.refund_due)}</span>
                  </Link>
                )}
              />
            </FoldRow>
          )}
          {todos.map((t) => (
            <GoRow key={t.key} href={t.href} title={t.title} alert>
              {t.end}
            </GoRow>
          ))}
        </Box>
      )}
      <UndoBar state={undo} />
    </>
  );
}

type Undo = ReturnType<typeof useUndo>;

/** Website orders that wait for a payment check: one tap approves. */
function Orders({ list, data, reload, undo, onDone }: { list: StaffOrder[]; data: OrdersLite; reload: () => Promise<unknown>; undo: Undo; onDone: (id: string, back: boolean) => void }) {
  const { toast } = useToast();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);

  async function send(o: StaffOrder, action: "approve" | "unapprove") {
    setBusy(o.id);
    try {
      await opsFetch(`/api/staff/orders/${o.id}`, { method: "PATCH", body: { action } });
      const back = action === "unapprove";
      if (back) justApproved.delete(o.id);
      else justApproved.set(o.id, Date.now());
      onDone(o.id, back);
      if (!back) undo.show(`אושר ✓ · ${o.customer_name}`, () => send(o, "unapprove"));
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
      void reload();
    } finally {
      setBusy(null);
    }
  }

  return (
    <Some
      list={list}
      row={(o) => (
        <OrderLine
          key={o.id}
          name={o.customer_name}
          sub={what(o)}
          amount={o.total_amount}
          state={o.payment_method && <span className="text-muted-foreground">{PAYMENT_LABELS[o.payment_method]}</span>}
          onApprove={() => void send(o, "approve")}
          busy={busy === o.id}
          disabled={busy !== null}
          open={open === o.id}
          onToggle={() => setOpen(open === o.id ? null : o.id)}
        >
          <span className="break-words">{what(o)}</span>
          <Muted>{where(o, data)}</Muted>
          <Link href="/staff/orders" className="inline-flex min-h-11 items-center self-start underline underline-offset-2">
            לדף ההזמנות
          </Link>
        </OrderLine>
      )}
    />
  );
}

/** Who asked to work this Friday: one tap puts them in the place that is missing someone. */
function Askers({
  list,
  plan,
  onPlan,
  undo,
  reload,
  onDeclined,
}: {
  list: Offered[];
  plan: WeekPlan;
  onPlan: (p: WeekPlan) => void;
  undo: Undo;
  reload: () => Promise<unknown>;
  onDeclined: (id: string, on: boolean) => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<string | null>(null);
  const fail = (e: unknown) => toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });

  async function save(from: WeekPlan, edits: PlanEdits): Promise<WeekPlan | null> {
    const saved = await sendWeek({ plan: from, edits, good: {}, reprice: false, afterFailure: false });
    onPlan(saved.plan);
    if (!saved.notice) return saved.plan;
    toast({ title: saved.notice, variant: "error" });
    return null;
  }
  async function assign(id: string, name: string, place: SlotView) {
    setBusy(id);
    try {
      const edits = pickPerson(plan, {}, place.slot, id);
      const back = editsBack(viewPlan(plan, {}, false), Object.keys(edits));
      const saved = await save(plan, edits);
      if (saved) undo.show(`${name} ✓ ${place.slot.label}`, () => save(saved, back).catch(fail));
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }
  async function decline(id: string, name: string, on: boolean) {
    setBusy(id);
    onDeclined(id, on);
    try {
      await opsFetch("/api/staff/work-requests", { method: "PATCH", body: { friday: plan.friday, employee_id: id, declined: on } });
      if (on) undo.show(`הפעם לא · ${name}`, () => decline(id, name, false));
    } catch (e) {
      onDeclined(id, !on);
      fail(e);
      void reload();
    } finally {
      setBusy(null);
    }
  }

  return (
    <Some
      list={list}
      row={({ asker: a, best, others }) => (
        <div key={a.id} className="border-t border-line first:border-t-0">
          <div className="flex items-center gap-2.5">
            <button type="button" aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? null : a.id)} className="min-h-14 min-w-0 flex-1 py-1 text-start">
              <span className="block truncate font-medium">{a.name}</span>
              <span className="block truncate text-sm text-muted-foreground">{best ? best.slot.label : a.jobs.map((j) => WORK_TYPE_LABELS[j]).join(", ")}</span>
            </button>
            {best ? (
              <Btn small className="shrink-0" disabled={busy !== null} aria-label={`לשבץ את ${a.name}: ${best.slot.label}`} onClick={() => void assign(a.id, a.name, best)}>
                {busy === a.id ? "רגע…" : "לשבץ"}
              </Btn>
            ) : (
              <span className="shrink-0 text-sm text-muted-foreground">אין מקום חסר</span>
            )}
            <button
              type="button"
              disabled={busy !== null}
              aria-label={`הפעם לא: ${a.name}`}
              onClick={() => void decline(a.id, a.name, true)}
              className="min-h-11 shrink-0 px-1 text-sm underline underline-offset-2 disabled:opacity-50"
            >
              הפעם לא
            </button>
          </div>
          {open === a.id && (
            <div className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <bdi dir="ltr" className="tabular-nums">
                  {formatPhone(a.phone)}
                </bdi>
                <span className="-me-2">
                  <ContactIcons name={a.name} phone={a.phone} />
                </span>
              </div>
              {others.length > 0 && (
                <div role="group" aria-label={`מקום אחר ל${a.name}`} className="flex flex-wrap gap-x-1.5">
                  {others.map((s) => (
                    <Chip key={s.slot.key} on={false} onClick={() => busy === null && void assign(a.id, a.name, s)}>
                      לשבץ: {s.slot.label}
                    </Chip>
                  ))}
                </div>
              )}
              {!plan.people.some((p) => p.id === a.id) && <Warn>אי אפשר לשבץ: העובד לא רשום לעבודה הזאת</Warn>}
            </div>
          )}
        </div>
      )}
    />
  );
}

const sendWeek = createWeekSender({
  get: (week) => opsFetch<WeekPlan>(`/api/staff/payroll/week?week=${week}`),
  put: async (body) => {
    let res: Response;
    try {
      res = await fetch(`/api/staff/payroll/week?week=${body.week}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch {
      throw new Error(T.networkError);
    }
    return { status: res.status, body: await res.json().catch(() => null) };
  },
  failText: T.saveError,
});
