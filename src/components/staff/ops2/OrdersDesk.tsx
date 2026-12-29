"use client";

// The order approver's screen (demo board "אחראי הזמנות"): one list for the
// week with search, a week picker and a filter sheet; an order opens to
// approve, edit or cancel; "+ הזמנה חדשה" for an existing customer or one
// without an account; Friday's "לבקש בכל זאת" requests with what each stall
// still has and a call to its seller.

import { phoneMatches } from "@/lib/customer-phone";
import * as React from "react";
import { usePreloaded, useSkipFirstLoad } from "@/components/staff/Preload";
import { MessageCircle, Pencil, SlidersHorizontal } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, CallLink, Chip, Line, Muted, Pill, Quiet, Sheet, Warn, ils } from "@/components/staff/ui/kit";
import { cn } from "@/lib/utils";
import { SITE_URL } from "@/lib/constants";
import { copyText } from "@/lib/copy-text";
import { addDays } from "@/lib/staff/week";
import { opsFetch } from "@/lib/staff/ops/client";
import { orderNumber } from "@/lib/order-number";
import { hoursWaiting, isLateUnpaid, payReminderText, waitingLabel } from "@/lib/staff/ops/unpaid";
import { IconButton } from "@/components/staff/ui/IconButton";
import { OrderLine } from "./OrderLine";
import { OrderEdit } from "./OrderEdit";
import { NewOrder } from "./NewOrder";
import { UndoBar, useUndo } from "@/components/staff/ui/UndoBar";
import { StallPushToggle } from "@/components/staff/work/StallPushToggle";
import type { StaffOrder } from "@/lib/staff/ops/types";
import {
  REQUEST_REPLY_LABELS,
  regularNudgeText,
  thankYouList,
  thankYouText,
  requestReplyText,
  whatsAppLink,
  type RequestReply,
  type StockRequest,
} from "@/lib/stock-requests";
import { T } from "@/lib/staff/labels";

type StallOpt = { id: string; name: string; is_pickup_point: boolean; is_delivery_point: boolean };
type OrdersData = { stalls: StallOpt[]; weekStart: string; weekEnd: string; isCurrentWeek: boolean; orders: StaffOrder[]; upcoming: StaffOrder[]; myLink?: string | null };
type ReqStall = { id: string; name: string; seller: { name: string; phone: string | null } | null; left: Record<string, number> };
type ReqData = { requests: StockRequest[]; stalls?: ReqStall[]; missing?: string };

/** Israel day of the week now: 6 = Saturday (the thank-you goes out after Friday). */
function israelWeekdayNow(): number {
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", weekday: "short" }).format(new Date());
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(day);
}
type Regular = { name: string; phone: string; can_message?: boolean };

type State = "pending" | "approved" | "requests" | "refund" | "cancelled";
type Filter = { state: State | null; how: "delivery" | "pickup" | null; stall: string | null };
const NO_FILTER: Filter = { state: null, how: null, stall: null };

const PAY: Record<string, string> = { bit: "ביט", paybox: "פייבוקס", cash: "מזומן" };
const short = (iso: string) => {
  const [, m, d] = iso.split("-");
  return `${Number(d)}.${Number(m)}`;
};
const range = (a: string, b: string) => {
  const [, am, ad] = a.split("-");
  const [, bm, bd] = b.split("-");
  return am === bm ? `${Number(ad)}–${Number(bd)}.${Number(bm)}` : `${short(a)}–${short(b)}`;
};
const stallShort = (n: string) => n.replace(/^דוכן\s+/, "");
const isDelivery = (o: StaffOrder) => (o.fulfillment_type ?? o.delivery_type) === "delivery";
const needsRefund = (o: StaffOrder) => o.refund_due !== null && !o.refunded_at;
const itemsLine = (o: StaffOrder) => o.items.map((i) => `${i.qty} × ${i.title}`).join(", ");

function where(o: StaffOrder, stalls: StallOpt[]): string {
  if (isDelivery(o)) return "משלוח";
  const s = stalls.find((x) => x.id === o.pickup_stall_id);
  return s ? `איסוף ${stallShort(s.name)}` : "איסוף";
}

function stateOf(o: StaffOrder): State {
  if (needsRefund(o)) return "refund";
  if (o.status === "pending_payment") return "pending";
  if (o.status === "cancelled") return "cancelled";
  return "approved";
}

function StatePill({ o, canApprove }: { o: StaffOrder; canApprove: boolean }) {
  if (needsRefund(o)) return <Pill tone="warn">להחזיר {ils(o.refund_due ?? 0)}</Pill>;
  if (o.status === "pending_payment")
    return !canApprove ? <Pill>מחכה לאישור</Pill> : isLateUnpaid(o) ? <Pill tone="warn">מחכה {waitingLabel(hoursWaiting(o.created_at))}</Pill> : <Pill tone="wait">צריך אישור</Pill>;
  if (o.status === "cancelled") return <Pill>{o.refunded_at ? "בוטל · הוחזר" : "בוטל"}</Pill>;
  if (o.status === "completed") return <Pill tone="ok">נמסר</Pill>;
  return <Pill tone="ok">מאושר</Pill>;
}

function useLoad<D>(url: string | null) {
  // Starts from the data the page sent along, if any (no fetch at first).
  const initial = usePreloaded<D>(url);
  const skipFirst = useSkipFirstLoad(initial);
  const [data, setData] = React.useState<D | null>(initial?.data ?? null);
  const [error, setError] = React.useState<string | null>(null);
  const reload = React.useCallback(async () => {
    if (!url) return;
    try {
      setData(await opsFetch<D>(url));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : T.loadError);
    }
  }, [url]);
  React.useEffect(() => {
    if (skipFirst(url) === "skip") return;
    void reload();
  }, [reload, skipFirst, url]);
  return { data, error, reload, setData };
}

/** canApprove: may this person approve payments (decided by the page, checked by the server). */
export function OrdersDesk({ canApprove }: { canApprove: boolean }) {
  const { toast } = useToast();
  const undo = useUndo();
  const [week, setWeek] = React.useState<string | null>(null);
  const orders = useLoad<OrdersData>(`/api/staff/orders${week ? `?week=${week}` : ""}`);
  const reqs = useLoad<ReqData>("/api/staff/stock-requests");
  // §5.6: regular customers who haven't ordered for this Friday yet.
  const regulars = useLoad<{ regulars: Regular[]; total?: number; sender?: string }>("/api/staff/orders/regulars");
  const [showRegulars, setShowRegulars] = React.useState(false);
  const [showThanks, setShowThanks] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [filter, setFilter] = React.useState<Filter>(NO_FILTER);
  const [sheet, setSheet] = React.useState(false);
  /** The order's own page. */
  const [open, setOpen] = React.useState<string | null>(null);
  /** The row whose details are open in the list, one at a time. */
  const [row, setRow] = React.useState<string | null>(null);
  const [req, setReq] = React.useState<StockRequest | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);

  const d = orders.data;
  const thanks = React.useMemo(() => thankYouList((d?.orders ?? []).filter((o) => !o.no_messages)), [d?.orders]);
  const all = React.useMemo(() => {
    if (!d) return [];
    const seen = new Set(d.orders.map((o) => o.id));
    const list = [...d.orders, ...(d.isCurrentWeek ? d.upcoming.filter((o) => !seen.has(o.id)) : [])];
    // What waits for approval first, the longest wait on top; the rest as before.
    const waiting = list.filter((o) => stateOf(o) === "pending").sort((a, b) => a.created_at.localeCompare(b.created_at));
    return [...waiting, ...list.filter((o) => stateOf(o) !== "pending")];
  }, [d]);
  const openReqs = (reqs.data?.requests ?? []).filter((r) => r.status === "open");

  const match = React.useCallback(
    (o: StaffOrder, f: Filter) => {
      if (f.state && f.state !== "requests" && stateOf(o) !== f.state) return false;
      if (f.how && (f.how === "delivery") !== isDelivery(o)) return false;
      if (f.stall && o.pickup_stall_id !== f.stall) return false;
      const s = q.trim().toLowerCase();
      if (!s) return true;
      const digits = s.replace(/\D/g, "");
      return (
        o.customer_name.toLowerCase().includes(s) ||
        phoneMatches(o.customer_phone, s) ||
        (digits.length === 5 && orderNumber(o.id) === digits) ||
        o.items.some((i) => i.title.toLowerCase().includes(s))
      );
    },
    [q],
  );
  const reqMatch = (r: StockRequest, f: Filter) => {
    if (f.state && f.state !== "requests") return false;
    if (f.how && f.how !== r.fulfillment) return false;
    if (f.stall && r.stall_id !== f.stall) return false;
    const s = q.trim().toLowerCase();
    return !s || r.customer_name.toLowerCase().includes(s) || r.product_title.toLowerCase().includes(s) || r.customer_phone.includes(s);
  };
  const shown = filter.state === "requests" ? [] : all.filter((o) => match(o, filter) && (filter.state === "cancelled" || o.status !== "cancelled" || needsRefund(o)));
  const shownReqs = d?.isCurrentWeek ? openReqs.filter((r) => reqMatch(r, filter)) : [];
  const filtered = filter.state || filter.how || filter.stall;
  const count = (f: Filter) =>
    f.state === "requests"
      ? openReqs.filter((r) => reqMatch(r, f)).length
      : all.filter((o) => match(o, f) && (f.state === "cancelled" || o.status !== "cancelled" || needsRefund(o))).length;

  async function act(o: StaffOrder, action: "approve" | "cancel" | "unapprove") {
    setBusy(o.id);
    try {
      await opsFetch(`/api/staff/orders/${o.id}`, { method: "PATCH", body: { action } });
      // One tap approves; a mistake is one tap back.
      if (action === "approve") undo.show(`אושר ✓ · ${o.customer_name}`, () => act(o, "unapprove"));
      else toast({ title: action === "cancel" ? "ההזמנה בוטלה" : "האישור בוטל", variant: "success" });
      await orders.reload();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(null);
    }
  }

  const current = all.find((o) => o.id === open);
  if (current && d)
    return (
      <OrderPage
        o={current}
        canApprove={canApprove}
        stalls={d.stalls}
        onBack={() => setOpen(null)}
        onChanged={() => void orders.reload()}
      />
    );
  if (creating && d)
    return (
      <NewOrder
        stalls={d.stalls}
        weekStart={d.weekStart}
        onBack={() => setCreating(false)}
        onSaved={() => {
          setCreating(false);
          void orders.reload();
        }}
      />
    );

  const pendingCount = all.filter((o) => stateOf(o) === "pending").length;
  const sub = !d
    ? undefined
    : filter.state === "pending"
      ? `${pendingCount} ${canApprove ? "צריכות אישור" : "מחכות לאישור"}`
      : `${all.filter((o) => o.status !== "cancelled").length} הזמנות השבוע`;

  return (
    <>
      <StaffPageHeader title="הזמנות" sub={sub} />
      <div className="flex min-h-[70vh] flex-col gap-2.5">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="חיפוש: שם, טלפון, זר, מספר הזמנה"
          aria-label="חיפוש"
          className="min-h-12 w-full rounded-xl border border-border bg-card px-3.5 text-[15px] outline-none focus:border-primary"
        />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Muted>שבוע</Muted>
            {d && (
              <div className="flex items-center font-medium">
                <button type="button" aria-label="שבוע קודם" className="min-h-11 min-w-9 text-lg" onClick={() => setWeek(addDays(d.weekStart, -7))}>
                  ‹
                </button>
                <span dir="ltr">{range(d.weekStart, d.weekEnd)}</span>
                <button type="button" aria-label="שבוע הבא" className="min-h-11 min-w-9 text-lg" onClick={() => setWeek(addDays(d.weekStart, 7))}>
                  ›
                </button>
                {!d.isCurrentWeek && (
                  <button type="button" className="min-h-11 text-sm underline underline-offset-2" onClick={() => setWeek(null)}>
                    השבוע
                  </button>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSheet(true)}
            className={cn(
              "flex min-h-11 items-center gap-1.5 rounded-[10px] border px-3 text-sm",
              filtered ? "border-primary bg-primary text-white" : "border-border bg-card",
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            סינון
          </button>
        </div>

        <StallPushToggle manager />
        {d?.myLink && <MyLinkRow slug={d.myLink} />}

        {d?.isCurrentWeek && regulars.data && (
          // Always here, so it is easy to find; opens only when there is someone on it.
          <Box className="py-1">
            <button
              type="button"
              className="block w-full text-start"
              disabled={regulars.data.regulars.length === 0}
              onClick={() => setShowRegulars(true)}
            >
              <Line>
                <span>קבועים שלא הזמינו השבוע</span>
                {regulars.data.regulars.length > 0 ? (
                  <Pill tone="wait">{regulars.data.regulars.length}</Pill>
                ) : (regulars.data.total ?? 0) > 0 ? (
                  <Muted>כולם הזמינו</Muted>
                ) : (
                  <Muted>אין עדיין לקוחות קבועים</Muted>
                )}
              </Line>
            </button>
          </Box>
        )}

        {d && (!d.isCurrentWeek || israelWeekdayNow() === 6) && thanks.length > 0 && (
          // Plan 5.6: after Friday, a thank-you.
          <Box className="py-1">
            <button type="button" className="block w-full text-start" onClick={() => setShowThanks(true)}>
              <Line>
                <span>הודעת תודה</span>
                <Pill>{thanks.length}</Pill>
              </Line>
            </button>
          </Box>
        )}

        {orders.error && <Quiet>{orders.error}</Quiet>}
        {!d && !orders.error && <Quiet>טוען…</Quiet>}

        {d ? (
          <Box className="py-1 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-8">
            {shownReqs.map((r) => (
              <button key={r.id} type="button" className="block w-full text-start" onClick={() => setReq(r)}>
                <Line>
                  <div className="min-w-0">
                    <div className="truncate">{r.customer_name}</div>
                    <Muted>
                      {r.qty} × {r.product_title} · {r.fulfillment === "delivery" ? "משלוח" : "איסוף"}
                    </Muted>
                  </div>
                  <Pill tone="wait">בקשה</Pill>
                </Line>
              </button>
            ))}
            {shown.map((o) => (
              <OrderLine
                key={o.id}
                name={o.customer_name}
                sub={`${itemsLine(o)} · ${where(o, d.stalls)}`}
                amount={o.total_amount}
                state={<StatePill o={o} canApprove={canApprove} />}
                onApprove={canApprove && o.status === "pending_payment" ? () => void act(o, "approve") : undefined}
                busy={busy === o.id}
                disabled={busy !== null}
                open={row === o.id}
                onToggle={() => setRow(row === o.id ? null : o.id)}
              >
                <span className="break-words">{itemsLine(o)}</span>
                <Muted>
                  {[
                    where(o, d.stalls),
                    o.payment_method && PAY[o.payment_method],
                    o.for_friday && o.for_friday > addDays(d.weekStart, 5) && `לשישי ${short(o.for_friday)}`,
                    o.source && `דרך ${o.source}`,
                    o.status === "pending_payment" && `מחכה ${waitingLabel(hoursWaiting(o.created_at))}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Muted>
                <span className="flex items-center gap-1">
                  <IconButton label="פרטים ועריכה" className="bg-secondary" onClick={() => setOpen(o.id)}>
                    <Pencil className="size-4" aria-hidden="true" />
                  </IconButton>
                  <PayReminder o={o} />
                </span>
              </OrderLine>
            ))}
            {shown.length + shownReqs.length === 0 && <Muted className="py-3 text-center">אין הזמנות</Muted>}
          </Box>
        ) : null}
        {reqs.data?.missing && filter.state === "requests" && <Warn>{reqs.data.missing}</Warn>}
        <div className="flex-1" />
        <Btn onClick={() => setCreating(true)} disabled={!d}>
          + הזמנה חדשה
        </Btn>
      </div>
      <UndoBar state={undo} />

      <FilterSheet
        open={sheet}
        onClose={() => setSheet(false)}
        value={filter}
        stalls={d?.stalls ?? []}
        counts={{
          pending: count({ ...NO_FILTER, state: "pending" }),
          requests: count({ ...NO_FILTER, state: "requests" }),
          refund: count({ ...NO_FILTER, state: "refund" }),
        }}
        countOf={count}
        onApply={(f) => {
          setFilter(f);
          setSheet(false);
        }}
      />
      {showThanks && (
        <Sheet open onClose={() => setShowThanks(false)} title="הודעת תודה">
          <div className="flex flex-col gap-2">
            <Muted>מי שקיבל זר בשבוע הזה. וואטסאפ נפתח עם ההודעה מוכנה.</Muted>
            <Box className="py-1">
              {thanks.map((c) => (
                <Line key={c.phone}>
                  <div className="min-w-0">
                    <div className="truncate">{c.name}</div>
                    <Muted>
                      <span dir="ltr">{c.phone}</span>
                    </Muted>
                  </div>
                  <a
                    href={whatsAppLink(c.phone, thankYouText(c.name))}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center text-sm underline underline-offset-2"
                  >
                    וואטסאפ
                  </a>
                </Line>
              ))}
            </Box>
          </div>
        </Sheet>
      )}
      {showRegulars && regulars.data && (
        <Sheet open onClose={() => setShowRegulars(false)} title="קבועים שלא הזמינו השבוע">
          <div className="flex flex-col gap-2">
            <Muted>הזמינו באתר ברוב השבועות האחרונים, ועדיין לא לשישי הזה. וואטסאפ מופיע רק ליד מי שאישר פרסומות, לאחרים אפשר להתקשר.</Muted>
            <Box className="py-1">
              {regulars.data.regulars.map((c) => (
                <Line key={c.phone}>
                  <div className="min-w-0">
                    <div className="truncate">{c.name}</div>
                    <Muted>
                      <span dir="ltr">{c.phone}</span>
                    </Muted>
                  </div>
                  <span className="flex items-center gap-3">
                    {c.can_message && (
                      <a
                        href={whatsAppLink(c.phone, regularNudgeText(c.name, regulars.data?.sender))}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center text-sm underline underline-offset-2"
                      >
                        וואטסאפ
                      </a>
                    )}
                    <CallLink phone={c.phone}>חייג</CallLink>
                  </span>
                </Line>
              ))}
            </Box>
          </div>
        </Sheet>
      )}
      {req && (
        <RequestSheet
          r={req}
          stalls={reqs.data?.stalls ?? []}
          onClose={() => setReq(null)}
          onDone={() => {
            setReq(null);
            void reqs.reload();
          }}
        />
      )}
    </>
  );
}

/** The order manager's own link: orders through it are theirs (and show "דרך" with their name). */
function MyLinkRow({ slug }: { slug: string }) {
  const url = `${SITE_URL.replace(/\/$/, "")}/go/${slug}`;
  const [copied, setCopied] = React.useState(false);
  async function share() {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      await navigator.share({ url }).catch(() => undefined);
      return;
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(url)}`, "_blank", "noopener");
  }
  return (
    <Box className="py-1">
      <Line>
        <div className="min-w-0">
          <div>הקישור שלי</div>
          <Muted className="truncate">
            <span dir="ltr">{url.replace(/^https?:\/\//, "")}</span>
          </Muted>
        </div>
        <span className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            className="min-h-11 text-sm underline underline-offset-2"
            onClick={async () => {
              if (await copyText(url)) {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 2000);
              }
            }}
          >
            {copied ? "הועתק" : "העתקה"}
          </button>
          <button type="button" className="min-h-11 text-sm underline underline-offset-2" onClick={() => void share()}>
            שיתוף
          </button>
        </span>
      </Line>
    </Box>
  );
}

function FilterSheet({
  open,
  onClose,
  value,
  stalls,
  counts,
  countOf,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  value: Filter;
  stalls: StallOpt[];
  counts: { pending: number; requests: number; refund: number };
  countOf: (f: Filter) => number;
  onApply: (f: Filter) => void;
}) {
  const [f, setF] = React.useState<Filter>(value);
  React.useEffect(() => {
    if (open) setF(value);
  }, [open, value]);
  const toggle = <K extends keyof Filter>(k: K, v: Filter[K]) => setF((x) => ({ ...x, [k]: x[k] === v ? null : v }));
  const states: { key: State; label: string }[] = [
    { key: "pending", label: `צריך אישור${counts.pending ? ` · ${counts.pending}` : ""}` },
    { key: "approved", label: "מאושר" },
    { key: "requests", label: `בקשות${counts.requests ? ` · ${counts.requests}` : ""}` },
    { key: "refund", label: `להחזיר${counts.refund ? ` · ${counts.refund}` : ""}` },
    { key: "cancelled", label: "בוטל" },
  ];
  const n = countOf(f);
  return (
    <Sheet open={open} onClose={onClose} title="סינון">
      <div className="flex flex-col gap-2">
        <button type="button" className="min-h-11 self-end text-sm underline underline-offset-2" onClick={() => setF(NO_FILTER)}>
          נקה
        </button>
        <Muted>מצב</Muted>
        <div className="flex flex-wrap gap-1.5">
          {states.map((s) => (
            <Chip key={s.key} on={f.state === s.key} onClick={() => toggle("state", s.key)}>
              {s.label}
            </Chip>
          ))}
        </div>
        <Muted>איך מקבלים</Muted>
        <div className="flex flex-wrap gap-1.5">
          <Chip on={f.how === "delivery"} onClick={() => toggle("how", "delivery")}>
            משלוח
          </Chip>
          <Chip on={f.how === "pickup"} onClick={() => toggle("how", "pickup")}>
            איסוף
          </Chip>
        </div>
        <Muted>דוכן</Muted>
        <div className="flex flex-wrap gap-1.5">
          {stalls.map((s) => (
            <Chip key={s.id} on={f.stall === s.id} onClick={() => toggle("stall", s.id)}>
              {stallShort(s.name)}
            </Chip>
          ))}
        </div>
        <Btn className="mt-2" onClick={() => onApply(f)}>
          {n === 1 ? "הצג הזמנה אחת" : `הצג ${n} הזמנות`}
        </Btn>
      </div>
    </Sheet>
  );
}

/** "לבקש בכל זאת": what each stall still has of that bouquet, a call to the seller, and the answer. */
function RequestSheet({ r, stalls, onClose, onDone }: { r: StockRequest; stalls: ReqStall[]; onClose: () => void; onDone: () => void }) {
  const { toast } = useToast();
  const [saving, setSaving] = React.useState(false);
  async function answer(status: "approved" | "offered" | "declined", label: string) {
    setSaving(true);
    try {
      await opsFetch("/api/staff/stock-requests", { method: "PATCH", body: { id: r.id, status } });
      toast({ title: label, variant: "success" });
      onDone();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }
  const withStock = r.product_id ? stalls.map((s) => ({ s, n: s.left[r.product_id!] ?? 0 })) : [];
  return (
    <Sheet open onClose={onClose} title={r.customer_name}>
      <div className="flex flex-col gap-2">
        <Muted>
          {r.qty} × {r.product_title} · {r.fulfillment === "delivery" ? "משלוח" : "איסוף"}
          {r.note ? ` · ${r.note}` : ""}
        </Muted>
        <CallLink phone={r.customer_phone} chip>
          חייג ללקוח
        </CallLink>
        {/* Quick answers: WhatsApp opens with the text ready; the status is marked with the buttons below. */}
        <div>
          <Muted>תשובה מהירה בוואטסאפ</Muted>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(REQUEST_REPLY_LABELS) as RequestReply[]).map((k) => (
              <a
                key={k}
                href={whatsAppLink(r.customer_phone, requestReplyText(r, k))}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center"
              >
                <Pill className="min-h-9 px-3.5 text-sm">{REQUEST_REPLY_LABELS[k]}</Pill>
              </a>
            ))}
          </div>
        </div>
        {withStock.length > 0 && (
          <Box className="py-1">
            {withStock.map(({ s, n }) => (
              <Line key={s.id}>
                <div>
                  <div>{s.name}</div>
                  <Muted>{n > 0 ? `נשארו ${n}` : "נגמר"}</Muted>
                </div>
                {s.seller && <CallLink phone={s.seller.phone}>חייג ל{s.seller.name.split(" ")[0]}</CallLink>}
              </Line>
            ))}
          </Box>
        )}
        <div className="grid grid-cols-3 gap-2">
          <Btn small disabled={saving} onClick={() => void answer("approved", "סומן: יש")}>
            יש
          </Btn>
          <Btn small tone="outline" disabled={saving} onClick={() => void answer("offered", "סומן: זר אחר")}>
            זר אחר
          </Btn>
          <Btn small tone="outline" disabled={saving} onClick={() => void answer("offered", "סומן: שבוע הבא")}>
            שבוע הבא
          </Btn>
        </div>
        <button type="button" className="min-h-11 text-sm underline underline-offset-2" disabled={saving} onClick={() => void answer("declined", "סומן: אין")}>
          אין, נאמר ללקוח
        </button>
      </div>
    </Sheet>
  );
}

function waHref(phone: string): string {
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("0")) d = `972${d.slice(1)}`;
  return `https://wa.me/${d}`;
}

/** A WhatsApp to the customer of an unpaid order, with the text and the order's page ready. */
function PayReminder({ o }: { o: StaffOrder }) {
  if (o.status !== "pending_payment" || o.payment_method === "cash") return null;
  return (
    <a
      href={whatsAppLink(o.customer_phone, payReminderText(o.customer_name, ils(o.total_amount), o.link ?? null))}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`תזכורת תשלום בוואטסאפ ל${o.customer_name}`}
      title="תזכורת תשלום בוואטסאפ"
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary"
    >
      <MessageCircle className="size-4" aria-hidden="true" />
    </a>
  );
}

/** One order: approve, change anything that is still open (it saves by itself), cancel. */
function OrderPage({ o: loaded, canApprove, stalls, onBack, onChanged }: { o: StaffOrder; canApprove: boolean; stalls: StallOpt[]; onBack: () => void; onChanged: () => void }) {
  const { toast } = useToast();
  // What was changed here shows at once; the list behind follows.
  const [o, setO] = React.useState(loaded);
  React.useEffect(() => setO(loaded), [loaded]);
  const open = o.status === "pending_payment" || o.status === "approved";
  const [busy, setBusy] = React.useState(false);
  const [armCancel, setArmCancel] = React.useState(false);
  const changed = React.useRef(onChanged);
  changed.current = onChanged;
  const patch = React.useCallback((next: StaffOrder) => {
    setO(next);
    changed.current();
  }, []);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast({ title: ok, variant: "success" });
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }
  const action = (a: "approve" | "cancel" | "unapprove", ok: string) =>
    run(() => opsFetch(`/api/staff/orders/${o.id}`, { method: "PATCH", body: { action: a } }), ok);
  const pays = o.status === "pending_payment" && o.payment_method !== "cash";

  return (
    <>
      <StaffPageHeader title={o.customer_name} onBack={onBack} refresh={false} actions={<StatePill o={o} canApprove={canApprove} />} />
      <div className="flex min-h-[65vh] flex-col gap-4 lg:min-h-0 lg:max-w-2xl">
        <Muted>
          הזמנה {orderNumber(o.id)}
          {o.source ? ` · דרך ${o.source}` : ""}
        </Muted>
        <OrderEdit
          order={o}
          stalls={stalls}
          owner={false}
          onPatch={patch}
          whatsApp={
            pays
              ? { href: whatsAppLink(o.customer_phone, payReminderText(o.customer_name, ils(o.total_amount), o.link ?? null)), label: "תזכורת תשלום בוואטסאפ" }
              : { href: waHref(o.customer_phone), label: "וואטסאפ ללקוח" }
          }
        />
        {needsRefund(o) && (
          <Box className="flex items-center justify-between border-attention">
            <span>להחזיר ללקוח {ils(o.refund_due ?? 0)}</span>
            <Btn small className="w-auto px-4" disabled={busy} onClick={() => void run(() => opsFetch(`/api/staff/orders/${o.id}/refund`, { method: "POST" }), "סומן שהכסף הוחזר")}>
              הוחזר
            </Btn>
          </Box>
        )}
        <div className="flex-1" />
        {open && (
          <>
            {canApprove &&
              (o.status === "pending_payment" ? (
                <Btn disabled={busy} onClick={() => void action("approve", "אושר")}>
                  אשר
                </Btn>
              ) : (
                <Btn tone="outline" disabled={busy} onClick={() => void action("unapprove", "האישור בוטל")}>
                  ביטול אישור
                </Btn>
              ))}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (!armCancel) {
                  setArmCancel(true);
                  window.setTimeout(() => setArmCancel(false), 3000);
                  return;
                }
                setArmCancel(false);
                void action("cancel", "ההזמנה בוטלה. הזרים חזרו למלאי.");
              }}
              className={cn("min-h-12 rounded-[10px] text-[15px]", armCancel ? "bg-attention-ink text-white" : "text-attention-ink underline underline-offset-2")}
            >
              {armCancel ? `לבטל? ${o.payment_method !== "cash" && o.status === "approved" ? `יהיה להחזיר ${ils(o.total_amount)}` : ""}` : "בטל הזמנה"}
            </button>
            {pays && <Muted className="text-center">לפני ביטול בודקים שלא נכנס כסף על ההזמנה.</Muted>}
          </>
        )}
      </div>
    </>
  );
}
