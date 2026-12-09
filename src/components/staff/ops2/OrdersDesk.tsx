"use client";

// The order manager's screen (demo board "אחראי הזמנות"): one list for the
// week with search, a week picker and a filter sheet; an order opens to
// approve, edit or cancel; "+ הזמנה חדשה" for an existing customer or one
// without an account; Friday's "לבקש בכל זאת" requests with what each stall
// still has and a call to its seller.

import * as React from "react";
import { usePreloaded, useSkipFirstLoad } from "@/components/staff/Preload";
import { SlidersHorizontal } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, CallLink, Chip, Line, Muted, Pill, Quiet, Segmented, Sheet, Stepper, Warn, ils } from "@/components/staff/ui/kit";
import { cn } from "@/lib/utils";
import { SITE_URL } from "@/lib/constants";
import { copyText } from "@/lib/copy-text";
import { addDays } from "@/lib/staff/week";
import { opsFetch } from "@/lib/staff/ops/client";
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
type Product = { id: string; title: string; price: number };

/** Israel day of the week now: 6 = Saturday (the thank-you goes out after Friday). */
function israelWeekdayNow(): number {
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jerusalem", weekday: "short" }).format(new Date());
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(day);
}
type Regular = { name: string; phone: string };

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

function StatePill({ o }: { o: StaffOrder }) {
  if (needsRefund(o)) return <Pill tone="warn">להחזיר {ils(o.refund_due ?? 0)}</Pill>;
  if (o.status === "pending_payment") return <Pill tone="ink">צריך אישור</Pill>;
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

export function OrdersDesk() {
  const { toast } = useToast();
  const [week, setWeek] = React.useState<string | null>(null);
  const orders = useLoad<OrdersData>(`/api/staff/orders${week ? `?week=${week}` : ""}`);
  const reqs = useLoad<ReqData>("/api/staff/stock-requests");
  // §5.6: regular customers who haven't ordered for this Friday yet.
  const regulars = useLoad<{ regulars: Regular[]; total?: number }>("/api/staff/orders/regulars");
  const [showRegulars, setShowRegulars] = React.useState(false);
  const [showThanks, setShowThanks] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [filter, setFilter] = React.useState<Filter>(NO_FILTER);
  const [sheet, setSheet] = React.useState(false);
  const [open, setOpen] = React.useState<string | null>(null);
  const [req, setReq] = React.useState<StockRequest | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);

  const d = orders.data;
  const thanks = React.useMemo(() => thankYouList(d?.orders ?? []), [d?.orders]);
  const all = React.useMemo(() => {
    if (!d) return [];
    const seen = new Set(d.orders.map((o) => o.id));
    return [...d.orders, ...(d.isCurrentWeek ? d.upcoming.filter((o) => !seen.has(o.id)) : [])];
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
        (digits.length >= 3 && o.customer_phone.replace(/\D/g, "").includes(digits)) ||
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
      toast({ title: action === "approve" ? "אושר" : action === "cancel" ? "ההזמנה בוטלה" : "האישור בוטל", variant: "success" });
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
        stalls={d.stalls}
        weekStart={d.weekStart}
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
      ? `${pendingCount} צריכות אישור`
      : `${all.filter((o) => o.status !== "cancelled").length} הזמנות השבוע`;

  return (
    <>
      <StaffPageHeader title="הזמנות" sub={sub} />
      <div className="flex min-h-[70vh] flex-col gap-2.5">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="חיפוש: שם, טלפון, זר"
          aria-label="חיפוש"
          className="min-h-12 w-full rounded-xl border border-border bg-card px-3.5 text-[15px] outline-none focus:border-[#1E2934]"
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
              filtered ? "border-[#1E2934] bg-[#1E2934] text-white" : "border-border bg-card",
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            סינון
          </button>
        </div>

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
                  <Pill tone="warn">{regulars.data.regulars.length}</Pill>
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
          // Plan 5.6: after Friday, a thank-you and an invite for next week.
          <Box className="py-1">
            <button type="button" className="block w-full text-start" onClick={() => setShowThanks(true)}>
              <Line>
                <span>הודעת תודה והזמנה לשבוע הבא</span>
                <Pill>{thanks.length}</Pill>
              </Line>
            </button>
          </Box>
        )}

        {orders.error && <Quiet>{orders.error}</Quiet>}
        {!d && !orders.error && <Quiet>טוען…</Quiet>}

        {d && filter.state === "pending" ? (
          <div className="flex flex-col gap-2.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-3">
          {shown.map((o) => (
            <Box key={o.id}>
              <div className="flex items-center justify-between gap-2">
                <b className="font-medium">{o.customer_name}</b>
                <span>
                  {ils(o.total_amount)}
                  {o.payment_method ? ` · ${PAY[o.payment_method]}` : ""}
                </span>
              </div>
              <Muted className="mt-0.5">
                {itemsLine(o)} · {where(o, d.stalls)}
                {o.source ? ` · דרך ${o.source}` : ""}
              </Muted>
              <div className="mt-2 flex gap-2">
                <Btn small disabled={busy === o.id} onClick={() => void act(o, "approve")}>
                  אשר
                </Btn>
                <Btn small tone="outline" onClick={() => setOpen(o.id)}>
                  פתח
                </Btn>
              </div>
            </Box>
          ))}
          </div>
        ) : d ? (
          <Box className="py-1 lg:grid lg:grid-cols-2 lg:gap-x-8">
            {shownReqs.map((r) => (
              <button key={r.id} type="button" className="block w-full text-start" onClick={() => setReq(r)}>
                <Line>
                  <div className="min-w-0">
                    <div className="truncate">{r.customer_name}</div>
                    <Muted>
                      {r.qty} × {r.product_title} · {r.fulfillment === "delivery" ? "משלוח" : "איסוף"}
                    </Muted>
                  </div>
                  <Pill tone="warn">בקשה</Pill>
                </Line>
              </button>
            ))}
            {shown.map((o) => (
              <button key={o.id} type="button" className="block w-full text-start" onClick={() => setOpen(o.id)}>
                <Line>
                  <div className="min-w-0">
                    <div className="truncate">{o.customer_name}</div>
                    <Muted className="truncate">
                      {itemsLine(o)} · {where(o, d.stalls)}
                      {o.for_friday && o.for_friday > addDays(d.weekStart, 5) ? ` · לשישי ${short(o.for_friday)}` : ""}
                      {o.source ? ` · דרך ${o.source}` : ""}
                    </Muted>
                  </div>
                  <StatePill o={o} />
                </Line>
              </button>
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
            <Muted>הזמינו באתר ברוב השבועות האחרונים, ועדיין לא לשישי הזה.</Muted>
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
                    <a
                      href={whatsAppLink(c.phone, regularNudgeText(c.name))}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center text-sm underline underline-offset-2"
                    >
                      וואטסאפ
                    </a>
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

function fridays(weekStart: string): string[] {
  const f = addDays(weekStart, 5);
  return [f, addDays(f, 7), addDays(f, 14), addDays(f, 21)];
}

function waHref(phone: string): string {
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("0")) d = `972${d.slice(1)}`;
  return `https://wa.me/${d}`;
}

const field = "min-h-11 w-full rounded-[10px] border border-border bg-white px-3 text-[15px] outline-none focus:border-[#1E2934]";

/** One order: approve, edit (quantities, Friday, how, stall, phone, greeting, note), cancel. */
function OrderPage({ o, stalls, weekStart, onBack, onChanged }: { o: StaffOrder; stalls: StallOpt[]; weekStart: string; onBack: () => void; onChanged: () => void }) {
  const { toast } = useToast();
  const editable = o.status === "pending_payment" || o.status === "approved";
  const [qty, setQty] = React.useState<Record<string, number>>(() => Object.fromEntries(o.items.map((i) => [i.productId, i.qty])));
  const [friday, setFriday] = React.useState(o.for_friday ?? "");
  const [how, setHow] = React.useState<"pickup" | "delivery">(isDelivery(o) ? "delivery" : "pickup");
  const [stall, setStall] = React.useState(o.pickup_stall_id ?? "");
  const [address, setAddress] = React.useState(o.delivery_address ?? "");
  const [phone, setPhone] = React.useState(o.customer_phone);
  const [greeting, setGreeting] = React.useState(o.greeting_note ?? "");
  const [note, setNote] = React.useState(o.notes ?? "");
  const [busy, setBusy] = React.useState(false);
  const [armCancel, setArmCancel] = React.useState(false);
  const fridayOpts = React.useMemo(() => {
    const set = new Set(fridays(weekStart));
    if (o.for_friday) set.add(o.for_friday);
    return Array.from(set).sort();
  }, [weekStart, o.for_friday]);

  const dirty =
    o.items.some((i) => qty[i.productId] !== i.qty) ||
    (friday && friday !== (o.for_friday ?? "")) ||
    how !== (isDelivery(o) ? "delivery" : "pickup") ||
    (how === "pickup" && stall !== (o.pickup_stall_id ?? "")) ||
    (how === "delivery" && address !== (o.delivery_address ?? "")) ||
    phone !== o.customer_phone ||
    greeting !== (o.greeting_note ?? "") ||
    note !== (o.notes ?? "");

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
  const save = () =>
    run(
      () =>
        opsFetch(`/api/staff/orders/${o.id}/edit`, {
          method: "PATCH",
          body: {
            items: o.items.map((i) => ({ productId: i.productId, qty: qty[i.productId] ?? i.qty })),
            ...(friday ? { for_friday: friday } : {}),
            fulfillment: how,
            ...(how === "pickup" ? { pickup_stall_id: stall || null } : { delivery_address: address }),
            customer_phone: phone,
            greeting_note: greeting,
            notes: note,
          },
        }),
      "נשמר",
    );
  const action = (a: "approve" | "cancel" | "unapprove", ok: string) =>
    run(() => opsFetch(`/api/staff/orders/${o.id}`, { method: "PATCH", body: { action: a } }), ok);

  const pickupStalls = stalls.filter((s) => s.is_pickup_point);
  return (
    <>
      <StaffPageHeader
        title={o.customer_name}
        onBack={onBack}
        refresh={false}
        actions={
          <a href={waHref(o.customer_phone)} target="_blank" rel="noreferrer" className="min-h-11 text-sm underline underline-offset-2">
            וואטסאפ
          </a>
        }
      />
      <div className="flex min-h-[65vh] flex-col gap-2.5 lg:min-h-0 lg:max-w-2xl">
        <Box className="flex items-center justify-between">
          <span>
            {ils(o.total_amount)}
            {o.payment_method ? ` · ${PAY[o.payment_method]}` : ""}
          </span>
          <StatePill o={o} />
        </Box>
        {o.source && <Muted>הגיעה דרך {o.source}</Muted>}
        <Box className="py-1">
          {o.items.map((i) => (
            <Line key={i.productId}>
              <span>{i.title}</span>
              {editable ? (
                <Stepper label={i.title} value={qty[i.productId] ?? i.qty} min={0} onChange={(n) => setQty((x) => ({ ...x, [i.productId]: n }))} />
              ) : (
                <b className="font-medium">{i.qty}</b>
              )}
            </Line>
          ))}
          <Line>
            <span>שישי</span>
            {editable ? (
              <select className="rounded-md bg-transparent font-medium" value={friday} onChange={(e) => setFriday(e.target.value)} aria-label="שישי">
                {!o.for_friday && <option value="">השבוע</option>}
                {fridayOpts.map((f) => (
                  <option key={f} value={f}>
                    {short(f)}
                  </option>
                ))}
              </select>
            ) : (
              <b className="font-medium">{o.for_friday ? short(o.for_friday) : "השבוע"}</b>
            )}
          </Line>
          <Line>
            <span>איסוף / משלוח</span>
            {editable ? (
              <select
                className="max-w-[60%] rounded-md bg-transparent font-medium"
                value={how === "delivery" ? "delivery" : stall}
                onChange={(e) => {
                  if (e.target.value === "delivery") setHow("delivery");
                  else {
                    setHow("pickup");
                    setStall(e.target.value);
                  }
                }}
                aria-label="איסוף או משלוח"
              >
                {how === "pickup" && !stall && <option value="">בחרו דוכן</option>}
                {pickupStalls.map((s) => (
                  <option key={s.id} value={s.id}>
                    איסוף · {stallShort(s.name)}
                  </option>
                ))}
                <option value="delivery">משלוח</option>
              </select>
            ) : (
              <b className="font-medium">{where(o, stalls)}</b>
            )}
          </Line>
          {how === "delivery" && (
            <Line>
              <span>כתובת</span>
              <input className="w-[60%] bg-transparent text-end" value={address} onChange={(e) => setAddress(e.target.value)} disabled={!editable} aria-label="כתובת" />
            </Line>
          )}
          <Line>
            <span>טלפון</span>
            <input className="w-[55%] bg-transparent text-end font-medium" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={!editable} aria-label="טלפון" />
          </Line>
          <Line>
            <span>ברכה</span>
            <input className="w-[60%] bg-transparent text-end text-muted-foreground" value={greeting} onChange={(e) => setGreeting(e.target.value)} disabled={!editable} placeholder="אין" aria-label="ברכה" />
          </Line>
          <Line>
            <span>הערה</span>
            <input className="w-[60%] bg-transparent text-end text-muted-foreground" value={note} onChange={(e) => setNote(e.target.value)} disabled={!editable} placeholder="אין" aria-label="הערה" />
          </Line>
        </Box>
        {needsRefund(o) && (
          <Box className="flex items-center justify-between border-[#7A3A2A]">
            <span>להחזיר ללקוח {ils(o.refund_due ?? 0)}</span>
            <Btn small className="w-auto px-4" disabled={busy} onClick={() => void run(() => opsFetch(`/api/staff/orders/${o.id}/refund`, { method: "POST" }), "סומן שהכסף הוחזר")}>
              הוחזר
            </Btn>
          </Box>
        )}
        <div className="flex-1" />
        {editable && (
          <>
            <div className="flex gap-2">
              {o.status === "pending_payment" ? (
                <Btn disabled={busy} onClick={() => void action("approve", "אושר")}>
                  אשר
                </Btn>
              ) : (
                <Btn tone="outline" disabled={busy} onClick={() => void action("unapprove", "האישור בוטל")}>
                  ביטול אישור
                </Btn>
              )}
              <Btn tone="outline" disabled={busy || !dirty || (how === "pickup" && !stall)} onClick={() => void save()}>
                שמור
              </Btn>
            </div>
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
              className={cn("min-h-12 rounded-[10px] text-[15px]", armCancel ? "bg-[#7A3A2A] text-white" : "text-[#7A3A2A] underline underline-offset-2")}
            >
              {armCancel ? `לבטל? ${o.payment_method !== "cash" && o.status === "approved" ? `יהיה להחזיר ${ils(o.total_amount)}` : ""}` : "בטל הזמנה"}
            </button>
          </>
        )}
      </div>
    </>
  );
}

type Customer = { name: string; phone: string; address: string | null; user_id: string | null; orders: number };

export function NewOrder({ stalls, weekStart, onBack, onSaved }: { stalls: StallOpt[]; weekStart: string; onBack: () => void; onSaved: () => void }) {
  const { toast } = useToast();
  const [mode, setMode] = React.useState<"existing" | "new">("existing");
  const [q, setQ] = React.useState("");
  const [found, setFound] = React.useState<Customer[]>([]);
  const [products, setProducts] = React.useState<Product[]>([]);
  const [who, setWho] = React.useState<Customer | null>(null);
  const [name, setName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [qty, setQty] = React.useState<Record<string, number>>({});
  const [friday, setFriday] = React.useState(addDays(weekStart, 5));
  const [how, setHow] = React.useState<string>("");
  const [address, setAddress] = React.useState("");
  const [pay, setPay] = React.useState<"bit" | "paybox" | "cash">("bit");
  const [saving, setSaving] = React.useState(false);
  // Price: today's price, a regular customer's discount, or the manager's own price per bouquet.
  const [priceMode, setPriceMode] = React.useState<"regular" | "member" | "own">("regular");
  const [memberPercent, setMemberPercent] = React.useState(0);
  const [accountPercent, setAccountPercent] = React.useState<number | null>(null);
  const [own, setOwn] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    const t = window.setTimeout(
      () => {
        opsFetch<{ customers: Customer[]; products: Product[]; memberPercent?: number }>(`/api/staff/orders/manual?q=${encodeURIComponent(q)}`)
          .then((r) => {
            setFound(r.customers);
            if (r.memberPercent != null) setMemberPercent(r.memberPercent);
            setProducts((p) => (p.length ? p : r.products));
          })
          .catch(() => undefined);
      },
      q ? 300 : 0,
    );
    return () => window.clearTimeout(t);
  }, [q]);

  // A chosen customer with an account: the discount the website gives them sets the price.
  React.useEffect(() => {
    setAccountPercent(null);
    if (mode !== "existing" || !who?.user_id) return;
    let live = true;
    opsFetch<{ discountPercent: number }>(`/api/staff/orders/manual?for=${encodeURIComponent(who.user_id)}`)
      .then((r) => {
        if (!live) return;
        setAccountPercent(r.discountPercent);
        if (r.discountPercent > 0) setPriceMode((m) => (m === "own" ? m : "member"));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [mode, who]);

  const percent = priceMode === "member" ? (accountPercent && accountPercent > 0 ? accountPercent : memberPercent) : 0;
  const ownPrice = (id: string) => {
    const n = Number(own[id]);
    return priceMode === "own" && own[id] !== undefined && own[id] !== "" && Number.isFinite(n) && n >= 0 ? n : null;
  };
  const priceOf = (p: Product) => ownPrice(p.id) ?? (percent ? Math.round((p.price * (100 - percent)) / 100) : p.price);
  const total = products.reduce((a, p) => a + priceOf(p) * (qty[p.id] ?? 0), 0);
  const picked = products.filter((p) => (qty[p.id] ?? 0) > 0);
  const custName = mode === "existing" ? who?.name ?? "" : name.trim();
  const custPhone = mode === "existing" ? who?.phone ?? "" : phone.trim();
  const delivery = how === "delivery";
  const ready = custName.length >= 2 && custPhone.length >= 9 && picked.length > 0 && how && (!delivery || address.trim());

  async function save() {
    setSaving(true);
    try {
      await opsFetch("/api/staff/orders/manual", {
        method: "POST",
        body: {
          customer_name: custName,
          customer_phone: custPhone,
          user_id: mode === "existing" ? who?.user_id ?? null : null,
          items: Object.entries(qty)
            .filter(([, n]) => n > 0)
            .map(([productId, n]) => ({ productId, qty: n, price: ownPrice(productId) })),
          discount_percent: percent || null,
          for_friday: friday,
          fulfillment: delivery ? "delivery" : "pickup",
          pickup_stall_id: delivery ? null : how,
          delivery_address: delivery ? address.trim() : null,
          payment_method: pay,
        },
      });
      toast({ title: "ההזמנה נוצרה", variant: "success" });
      onSaved();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <StaffPageHeader title="הזמנה חדשה" onBack={onBack} refresh={false} />
      <form
        className="flex min-h-[65vh] flex-col gap-2.5 lg:min-h-0 lg:max-w-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !saving) void save();
        }}
      >
        <Segmented
          value={mode}
          onChange={setMode}
          label="סוג לקוח"
          options={[
            { key: "existing", label: "לקוח קיים" },
            { key: "new", label: "בלי חשבון" },
          ]}
        />
        {mode === "existing" ? (
          <>
            <input className={field} value={q} onChange={(e) => setQ(e.target.value)} placeholder="חיפוש לקוח: שם או טלפון" aria-label="חיפוש לקוח" />
            {(who ? [who] : found).map((c) => (
              <button
                key={c.phone}
                type="button"
                onClick={() => {
                  setWho(who ? null : c);
                  if (c.address) setAddress(c.address);
                }}
                className="text-start"
              >
                <Box className={cn("flex items-center justify-between", who && "border-[#1E2934]")}>
                  <div>
                    <b className="font-medium">{c.name}</b>
                    <Muted>
                      <span dir="ltr">{c.phone}</span> · {c.orders === 1 ? "הזמנה אחת" : `${c.orders} הזמנות`}
                    </Muted>
                  </div>
                  {who && <span>✓</span>}
                </Box>
              </button>
            ))}
          </>
        ) : (
          <>
            <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="שם" aria-label="שם" />
            <input className={field} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="טלפון" aria-label="טלפון" inputMode="tel" dir="ltr" />
          </>
        )}
        <Muted>זרים</Muted>
        <Box className="py-1">
          {products.map((p) => (
            <Line key={p.id}>
              <span>
                {p.title}{" "}
                <Muted className="inline">
                  {priceOf(p) !== p.price && <s className="me-1">{ils(p.price)}</s>}
                  {ils(priceOf(p))}
                </Muted>
              </span>
              <Stepper label={p.title} value={qty[p.id] ?? 0} onChange={(n) => setQty((x) => ({ ...x, [p.id]: n }))} />
            </Line>
          ))}
        </Box>
        <div className="flex flex-wrap gap-1.5">
          <Chip on={priceMode === "regular"} onClick={() => setPriceMode("regular")}>
            מחיר רגיל
          </Chip>
          {(accountPercent ?? memberPercent) > 0 && (
            <Chip on={priceMode === "member"} onClick={() => setPriceMode("member")}>
              לקוח קבוע −{accountPercent && accountPercent > 0 ? accountPercent : memberPercent}%
            </Chip>
          )}
          <Chip on={priceMode === "own"} onClick={() => setPriceMode("own")}>
            מחיר אחר
          </Chip>
        </div>
        {accountPercent != null && accountPercent > 0 && <Muted>לקוח קבוע באתר: {accountPercent}% הנחה</Muted>}
        {priceMode === "own" &&
          (picked.length === 0 ? (
            <Muted>בחרו זר כדי לקבוע לו מחיר</Muted>
          ) : (
            picked.map((p) => (
              <label key={p.id} className="flex items-center justify-between gap-2 text-[15px]">
                <span>{p.title}, לזר</span>
                <input
                  className={cn(field, "w-28 text-center")}
                  value={own[p.id] ?? ""}
                  onChange={(e) => setOwn((x) => ({ ...x, [p.id]: e.target.value.replace(/[^\d.]/g, "") }))}
                  placeholder={String(p.price)}
                  inputMode="decimal"
                  dir="ltr"
                  aria-label={`מחיר ל${p.title}`}
                />
              </label>
            ))
          ))}
        <div className="flex flex-wrap gap-1.5">
          {fridays(weekStart).map((f, i) => (
            <Chip key={f} on={friday === f} onClick={() => setFriday(f)}>
              {i === 0 ? `שישי ${short(f)}` : short(f)}
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Chip on={delivery} onClick={() => setHow("delivery")}>
            משלוח
          </Chip>
          {stalls
            .filter((s) => s.is_pickup_point)
            .map((s) => (
              <Chip key={s.id} on={how === s.id} onClick={() => setHow(s.id)}>
                איסוף · {stallShort(s.name)}
              </Chip>
            ))}
        </div>
        {delivery && <input className={field} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="כתובת למשלוח" aria-label="כתובת" />}
        <div className="flex flex-wrap gap-1.5">
          {(["bit", "paybox", "cash"] as const).map((p) => (
            <Chip key={p} on={pay === p} onClick={() => setPay(p)}>
              {PAY[p]}
            </Chip>
          ))}
        </div>
        <div className="flex-1" />
        {total > 0 && <Muted className="text-center">סה&quot;כ {ils(total)}{delivery ? " + משלוח" : ""}</Muted>}
        <Btn type="submit" disabled={saving || !ready}>
          {saving ? "יוצר…" : "צור הזמנה"}
        </Btn>
      </form>
    </>
  );
}
