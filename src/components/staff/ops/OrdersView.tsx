"use client";

import * as React from "react";
import { CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CreditCard, Gift, MapPin, MessageCircle, Pencil, Phone, Plus, Search, SlidersHorizontal, StickyNote, Trash2, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader, type ShellEmployee } from "@/components/staff/StaffShell";
import { T } from "@/lib/staff/labels";
import { canManageTeam, hasRole } from "@/lib/staff/access";
import { buildWhatsAppLink, cn, formatILS } from "@/lib/utils";
import { useSystemSettings } from "@/lib/useSystemSettings";
import { OPS, ORDER_TYPE_LABELS, PAYMENT_LABELS } from "@/lib/staff/ops/labels";
import { formatDate, formatDateTime, opsFetch } from "@/lib/staff/ops/client";
import { ORDER_STATUSES, ORDER_TYPES, actionsFor, filterOrders, isDelivery, owesRefund, summarizeOrders, type OrderAction, type OrderFilters } from "@/lib/staff/ops/orders";
import type { OrdersSummary, StaffOrder } from "@/lib/staff/ops/types";
import { StockRequestsPanel } from "./StockRequestsPanel";
import { NewOrder } from "@/components/staff/ops2/NewOrder";
import { OrderEdit } from "@/components/staff/ops2/OrderEdit";
import { OrderLine } from "@/components/staff/ops2/OrderLine";
import { IconButton } from "@/components/staff/ui/IconButton";
import { Box, Muted, Pill, Quiet, ils } from "@/components/staff/ui/kit";
import { UndoBar, useUndo } from "@/components/staff/ui/UndoBar";
import { addDays } from "@/lib/staff/week";
import { ConfirmDialog, ErrorBlock, FormSheet, NativeSelect, useOpsData } from "./common";

type OrdersResponse = {
  weekStart: string;
  weekEnd: string;
  isCurrentWeek: boolean;
  orders: StaffOrder[];
  /** Orders for a later Friday (current week only). */
  upcoming?: StaffOrder[];
  summary: OrdersSummary;
  stalls?: OrderStall[];
};

/** "שישי 19.12" */
function fridayLabel(iso: string): string {
  const [, m, d] = iso.split("-");
  return `שישי ${Number(d)}.${Number(m)}`;
}

type OrderStall = { id: string; name: string; is_pickup_point: boolean; is_delivery_point: boolean };

const STATUS_STYLE: Record<string, string> = {
  pending_payment: "bg-warning-soft text-warning-ink",
  approved: "bg-success-soft text-success",
  completed: "bg-secondary text-foreground",
  cancelled: "bg-muted text-muted-foreground line-through",
  archived: "bg-muted text-muted-foreground",
};

/** What the order has, for its row in the list: "חמניות ×2, ורדים ×1". */
function bouquetsText(o: StaffOrder) {
  return o.items
    .filter((i) => i.qty > 0)
    .map((i) => `${i.title} ×${i.qty}`)
    .join(", ");
}

/** Where the order came from: an employee's own link, another link, or the regular site link. */
function sourceText(o: StaffOrder) {
  return o.source ?? "הקישור הרגיל";
}

function StatusBadge({ status }: { status: string }) {
  return <Badge className={cn("hover:bg-inherit", STATUS_STYLE[status])}>{T.status[status] ?? status}</Badge>;
}

const ACTION_LABEL: Record<OrderAction, string> = {
  approve: OPS.approvePayment,
  unapprove: "ביטול אישור",
  complete: OPS.markCompleted,
  cancel: OPS.cancelOrder,
  reopen: "להחזיר למאושרות",
  restore: "לשחזר את ההזמנה",
};

/**
 * tabs: the "הזמנות / סטטיסטיקה" switch, shown under the title.
 * canApprove: may this person approve payments (decided by the page, checked by the server).
 */
/** What "השבוע" asks to open at: the orders that wait for approval, or the money to send back. */
export type OrdersShow = "pending" | "refund";

export function OrdersView({ me, canApprove, tabs, show }: { me: ShellEmployee; canApprove: boolean; tabs?: React.ReactNode; show?: OrdersShow }) {
  const [week, setWeek] = React.useState<string | null>(null);
  const url = `/api/staff/orders${week ? `?week=${week}` : ""}`;
  const { data, error, loading, reload, setData } = useOpsData<OrdersResponse>(url, (u) => opsFetch(u));
  const [filters, setFilters] = React.useState<OrderFilters>({
    status: show === "pending" ? "pending_payment" : show ?? "all",
    type: "all",
    fulfillment: "all",
    query: "",
  });
  const [openId, setOpenId] = React.useState<string | null>(null);
  /** On a phone: the row whose details are open in the list, one at a time. */
  const [rowId, setRowId] = React.useState<string | null>(null);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const { toast } = useToast();
  const undo = useUndo();

  const orders = React.useMemo(() => (data ? filterOrders(data.orders, filters) : []), [data, filters]);
  /** The later Fridays follow the chosen status too. */
  const upcoming = React.useMemo(
    () => filterOrders(data?.upcoming ?? [], { status: filters.status, type: "all", fulfillment: "all", query: "" }),
    [data, filters.status],
  );
  const stallNames = React.useMemo(() => new Map((data?.stalls ?? []).map((s) => [s.id, s.name])), [data]);
  const stallName = (o: StaffOrder) => (o.pickup_stall_id ? stallNames.get(o.pickup_stall_id) ?? null : null);
  const open = data?.orders.find((o) => o.id === openId) ?? data?.upcoming?.find((o) => o.id === openId) ?? null;
  const setF = <K extends keyof OrderFilters>(k: K, v: OrderFilters[K]) => setFilters((f) => ({ ...f, [k]: v }));

  function replaceOrder(o: StaffOrder) {
    setData((d) => {
      if (!d) return d;
      const list = d.orders.map((x) => (x.id === o.id ? o : x));
      const upcoming = d.upcoming?.map((x) => (x.id === o.id ? o : x));
      return { ...d, orders: list, upcoming, summary: summarizeOrders(list) };
    });
  }

  async function deleteOrder(o: StaffOrder) {
    await opsFetch(`/api/staff/orders/${o.id}`, { method: "DELETE" });
    setOpenId(null);
    setData((d) => {
      if (!d) return d;
      const list = d.orders.filter((x) => x.id !== o.id);
      return { ...d, orders: list, upcoming: d.upcoming?.filter((x) => x.id !== o.id), summary: summarizeOrders(list) };
    });
    toast({ title: "ההזמנה נמחקה", variant: "success" });
  }

  // "אישור תשלום" right from the list, without opening each order.
  const [quickBusy, setQuickBusy] = React.useState<string | null>(null);
  async function quickApprove(o: StaffOrder, action: OrderAction = "approve") {
    setQuickBusy(o.id);
    try {
      await runAction(o, action, action === "approve");
      // One tap approves; a mistake is one tap back.
      if (action === "approve") undo.show(`אושר ✓ · ${o.customer_name}`, () => quickApprove(o, "unapprove"));
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setQuickBusy(null);
    }
  }

  async function runAction(o: StaffOrder, action: OrderAction, quiet = false) {
    const res = await opsFetch<{ order: StaffOrder }>(`/api/staff/orders/${o.id}`, { method: "PATCH", body: { action } });
    // The answer is the order's row only: where it came from and its link stay as loaded.
    replaceOrder({ ...res.order, source: o.source, link: o.link, no_messages: o.no_messages });
    if (quiet) return;
    toast({
      title:
        action === "approve"
          ? "התשלום אושר"
          : action === "unapprove"
            ? "האישור בוטל. ההזמנה ממתינה שוב לתשלום."
            : action === "complete"
              ? "ההזמנה סומנה כהושלמה"
              : action === "reopen"
                ? "ההזמנה חזרה למאושרות"
                : action === "restore"
                  ? "ההזמנה שוחזרה"
                  : "ההזמנה בוטלה",
      variant: "success",
    });
  }

  // The status shows by itself in the line of statuses; this marks the filter icon.
  const filtered = filters.type !== "all" || filters.fulfillment !== "all";
  /** Closing the search also clears it: no hidden filter stays behind. */
  function toggleSearch() {
    if (searchOpen) setF("query", "");
    setSearchOpen(!searchOpen);
  }
  /** `ahead`: an order for a later Friday, which then comes first. */
  const orderRow = (o: StaffOrder, ahead = false) => (
    <OrderLine
      key={o.id}
      name={o.customer_name}
      sub={[ahead && o.for_friday && fridayLabel(o.for_friday), bouquetsText(o)].filter(Boolean).join(" · ")}
      amount={o.total_amount}
      state={<RowState o={o} canApprove={canApprove} />}
      onApprove={canApprove && o.status === "pending_payment" ? () => void quickApprove(o) : undefined}
      busy={quickBusy === o.id}
      disabled={quickBusy !== null}
      open={rowId === o.id}
      onToggle={() => setRowId(rowId === o.id ? null : o.id)}
    >
      <span className="break-words">{bouquetsText(o)}</span>
      <Muted className="break-words">
        {[
          isDelivery(o) ? T.delivery : T.pickup,
          stallName(o),
          o.for_friday && fridayLabel(o.for_friday),
          o.payment_method && PAYMENT_LABELS[o.payment_method],
          formatDateTime(o.created_at),
          `דרך ${sourceText(o)}`,
        ]
          .filter(Boolean)
          .join(" · ")}
      </Muted>
      {o.greeting_note?.trim() && <Note icon={Gift} label={OPS.greeting} text={o.greeting_note} />}
      {o.notes?.trim() && <Note icon={StickyNote} label={OPS.notes} text={o.notes} />}
      <span className="flex items-center gap-1.5 pt-1">
        <IconButton label="פרטים מלאים" className="bg-secondary" onClick={() => setOpenId(o.id)}>
          <Pencil className="size-4" aria-hidden="true" />
        </IconButton>
        {o.customer_phone && (
          <a href={`tel:${o.customer_phone}`} aria-label={`חיוג ל${o.customer_name}`} className="inline-flex size-11 items-center justify-center rounded-full bg-secondary">
            <Phone className="size-4" aria-hidden="true" />
          </a>
        )}
        {canApprove && o.status === "approved" && o.order_type !== "stall" && (
          <IconButton label="ביטול אישור" className="bg-secondary" disabled={quickBusy !== null} onClick={() => void quickApprove(o, "unapprove")}>
            <Undo2 className="size-4" aria-hidden="true" />
          </IconButton>
        )}
      </span>
    </OrderLine>
  );

  if (creating && data)
    return (
      <NewOrder
        stalls={data.stalls ?? []}
        weekStart={data.weekStart}
        onBack={() => setCreating(false)}
        onSaved={() => {
          setCreating(false);
          void reload();
        }}
      />
    );

  return (
    <div>
      <StaffPageHeader title={T.orders} />
      {tabs && <div className="mb-2">{tabs}</div>}

      {/* One line: the week, and everything one can do as icons. It keeps its place while loading. */}
      <div className="flex min-h-11 items-center">
        <button type="button" aria-label={OPS.prevWeek} disabled={!data} onClick={() => data && setWeek(addDays(data.weekStart, -7))} className={cn(ROUND, "-ms-3")}>
          <ChevronRight className="size-5" aria-hidden="true" />
        </button>
        {data && !data.isCurrentWeek ? (
          <button type="button" onClick={() => setWeek(null)} className="min-h-11 min-w-0 px-0.5 text-center leading-tight">
            <span className="block whitespace-nowrap text-[15px] font-medium tabular-nums">{weekText(data)}</span>
            <span className="block whitespace-nowrap text-xs text-muted-foreground underline underline-offset-2">{OPS.currentWeek}</span>
          </button>
        ) : (
          <div className="min-w-[5.5rem] px-0.5 text-center leading-tight">
            <span className="block whitespace-nowrap text-[15px] font-medium tabular-nums">{data ? weekText(data) : "…"}</span>
            <span className="block text-xs text-muted-foreground">{T.thisWeek}</span>
          </div>
        )}
        <button type="button" aria-label={OPS.nextWeek} disabled={!data} onClick={() => data && setWeek(addDays(data.weekStart, 7))} className={ROUND}>
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>
        <span className="flex-1" />
        <IconButton label={searchOpen ? "סגירת החיפוש" : T.search} aria-expanded={searchOpen} onClick={toggleSearch} className="hover:bg-accent">
          {searchOpen ? <X className="size-5" aria-hidden="true" /> : <Search className="size-5" aria-hidden="true" />}
        </IconButton>
        <IconButton
          label={filtered ? "סינון (פעיל)" : "סינון"}
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((v) => !v)}
          className={cn(filtered ? "bg-secondary" : "hover:bg-accent")}
        >
          <SlidersHorizontal className="size-5" aria-hidden="true" />
          {filtered && <span className="absolute right-2 top-2 size-2 rounded-full bg-attention" aria-hidden="true" />}
        </IconButton>
        <IconButton
          label="הזמנה חדשה"
          disabled={!data}
          onClick={() => setCreating(true)}
          className="ms-1 bg-primary text-white disabled:opacity-50 [&>span]:left-0 [&>span]:translate-x-0"
        >
          <Plus className="size-5" aria-hidden="true" />
        </IconButton>
      </div>

      {searchOpen && (
        <Input
          autoFocus
          type="search"
          className="mt-2 rounded-full px-4 text-base lg:max-w-md"
          value={filters.query}
          onChange={(e) => setF("query", e.target.value)}
          placeholder={OPS.searchPlaceholder}
          aria-label={OPS.searchPlaceholder}
        />
      )}
      {filtersOpen && (
        <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-3 lg:max-w-3xl">
          <NativeSelect className="col-span-2 md:col-span-1" value={filters.status} onChange={(e) => setF("status", e.target.value)} aria-label="סטטוס">
            <option value="all">{OPS.allStatuses}</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {T.status[s]}
              </option>
            ))}
            <option value="refund">להחזיר כסף</option>
          </NativeSelect>
          <NativeSelect value={filters.type} onChange={(e) => setF("type", e.target.value)} aria-label="סוג הזמנה">
            <option value="all">{OPS.allTypes}</option>
            {ORDER_TYPES.map((t) => (
              <option key={t} value={t}>
                {ORDER_TYPE_LABELS[t]}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect value={filters.fulfillment} onChange={(e) => setF("fulfillment", e.target.value)} aria-label="משלוח או איסוף">
            <option value="all">{OPS.allFulfillment}</option>
            <option value="delivery">{T.delivery}</option>
            <option value="pickup">{T.pickup}</option>
          </NativeSelect>
        </div>
      )}

      {loading && !data ? (
        <div className="mt-2">
          <Quiet>{T.loading}</Quiet>
        </div>
      ) : error && !data ? (
        <div className="mt-2">
          <ErrorBlock message={error} onRetry={reload} />
        </div>
      ) : data ? (
        <div className={cn("space-y-2 transition-opacity", loading && "opacity-60")}>
          {(data.orders.length > 0 || filters.status !== "all") && <Statuses summary={data.summary} refunds={data.orders.filter(owesRefund).length} active={filters.status} onPick={(s) => setF("status", filters.status === s ? "all" : s)} />}
          {data.isCurrentWeek && <StockRequestsPanel />}

          {error && <ErrorBlock message={error} onRetry={reload} />}

          {orders.length === 0 && filters.status !== "all" && upcoming.length > 0 ? null : data.orders.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground">{OPS.noOrders}</p>
          ) : orders.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground">
              <p>{OPS.noMatches}</p>
              <button
                type="button"
                className="min-h-11 px-3 text-foreground underline underline-offset-2"
                onClick={() => {
                  setFilters({ status: "all", type: "all", fulfillment: "all", query: "" });
                  setSearchOpen(false);
                }}
              >
                להציג הכל
              </button>
            </div>
          ) : (
            <>
              <Box className="py-1 md:hidden">{orders.map((o) => orderRow(o))}</Box>

              <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
                <table className="w-full text-sm">
                  <thead className="text-right text-xs text-muted-foreground">
                    <tr>
                      <th className="p-3 font-medium">{T.customer}</th>
                      <th className="p-3 font-medium">{OPS.date}</th>
                      <th className="p-3 font-medium">סוג</th>
                      <th className="p-3 font-medium">הגיעה דרך</th>
                      <th className="p-3 font-medium">{T.delivery}/{T.pickup}</th>
                      <th className="p-3 font-medium">{T.total}</th>
                      <th className="p-3 font-medium">סטטוס</th>
                      <th className="p-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => (
                      <tr key={o.id} className="cursor-pointer border-t border-line hover:bg-background" onClick={() => setOpenId(o.id)}>
                        <td className="p-3">
                          <button type="button" className="text-start font-medium hover:underline" onClick={() => setOpenId(o.id)}>
                            {o.customer_name || "—"}
                          </button>
                          <span className="block text-xs text-muted-foreground" dir="ltr" style={{ textAlign: "right" }}>
                            {o.customer_phone}
                          </span>
                          {bouquetsText(o) && <span className="block text-xs">{bouquetsText(o)}</span>}
                          {(o.greeting_note?.trim() || o.notes?.trim()) && (
                            <span className="mt-1 block max-w-sm space-y-1">
                              {o.greeting_note?.trim() && <Note clamp icon={Gift} label={OPS.greeting} text={o.greeting_note} />}
                              {o.notes?.trim() && <Note clamp icon={StickyNote} label={OPS.notes} text={o.notes} />}
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-muted-foreground">{formatDateTime(o.created_at)}</td>
                        <td className="p-3">{ORDER_TYPE_LABELS[o.order_type]}</td>
                        <td className="p-3">{sourceText(o)}</td>
                        <td className="p-3">
                          {isDelivery(o) ? T.delivery : T.pickup}
                          {stallName(o) && <span className="block text-xs text-muted-foreground">{stallName(o)}</span>}
                        </td>
                        <td className="p-3 font-medium">{formatILS(o.total_amount)}</td>
                        <td className="p-3">
                          <StatusBadge status={o.status} />
                          <RefundBadge order={o} />
                        </td>
                        <td className="p-3 text-left" onClick={(e) => e.stopPropagation()}>
                          {o.status === "pending_payment" &&
                            (canApprove ? <QuickApprove busy={quickBusy === o.id} onApprove={() => void quickApprove(o)} /> : <AwaitingApproval />)}
                          {canApprove && o.status === "approved" && o.order_type !== "stall" && (
                            <QuickApprove undo busy={quickBusy === o.id} onApprove={() => void quickApprove(o, "unapprove")} />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Muted className="px-1">{totalsText(data.summary, orders.length)}</Muted>
            </>
          )}

          {upcoming.length > 0 && (
            <Box className="py-0 lg:max-w-3xl">
              <details className="group" open={upcoming.some((o) => o.status === "pending_payment" || owesRefund(o))}>
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">
                    לשבועות הבאים · <span className="tabular-nums">{upcoming.length}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-sm">
                    {upcoming.some((o) => o.status === "pending_payment") && (
                      <Pill tone="wait">{upcoming.filter((o) => o.status === "pending_payment").length} מחכות לאישור</Pill>
                    )}
                    <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
                  </span>
                </summary>
                <div className="border-t border-line">{upcoming.map((o) => orderRow(o, true))}</div>
              </details>
            </Box>
          )}
        </div>
      ) : null}

      {open && (
        <OrderSheet
          key={open.id}
          order={open}
          canApprove={canApprove}
          owner={canManageTeam(me)}
          onClose={() => setOpenId(null)}
          onAction={runAction}
          stalls={data?.stalls ?? []}
          onPatch={replaceOrder}
          onDelete={canManageTeam(me) || hasRole(me, "ops_manager") ? deleteOrder : undefined}
        />
      )}
      <UndoBar state={undo} />
    </div>
  );
}

const ROUND = "inline-flex size-11 shrink-0 items-center justify-center rounded-full transition hover:bg-accent active:opacity-70 disabled:opacity-40";

/** "28.12–3.1" */
const weekText = (d: { weekStart: string; weekEnd: string }) => `${formatDate(d.weekStart)}–${formatDate(d.weekEnd)}`;

/** One quiet sentence under the list: "12 הזמנות · 3 משלוחים · 9 איסוף". */
function totalsText(s: OrdersSummary, shown: number): string {
  const all = s.total === 1 ? "הזמנה אחת" : `${s.total} הזמנות`;
  return [
    shown === s.total ? all : `מוצגות ${shown} מתוך ${s.total}`,
    ...ORDER_TYPES.filter((t) => s.byType[t]).map((t) => `${ORDER_TYPE_LABELS[t]} ${s.byType[t]}`),
    s.delivery > 0 && `${T.deliveries} ${s.delivery}`,
    s.pickup > 0 && `${T.pickup} ${s.pickup}`,
  ].filter(Boolean).join(" · ");
}

/** The customer's greeting (for the card with the bouquet) and their notes, at the top of the order. */
function OrderNotes({ order }: { order: Pick<StaffOrder, "greeting_note" | "notes"> }) {
  const greeting = order.greeting_note?.trim();
  const notes = order.notes?.trim();
  if (!greeting && !notes) return null;
  return (
    <div className="space-y-2 text-[15px]">
      {greeting && <Note icon={Gift} label={OPS.greeting} text={greeting} />}
      {notes && (
        <div className="rounded-xl bg-warning-soft px-3 py-2 text-warning-ink">
          <Note icon={StickyNote} label={OPS.notes} text={notes} />
        </div>
      )}
    </div>
  );
}

const STATUS_SHORT: [string, string][] = [
  ["pending_payment", "ממתינות"],
  ["approved", "מאושרות"],
  ["completed", "הושלמו"],
  ["cancelled", "בוטלו"],
];

/** How many in each status, as light words one can tap to see only those. Empty ones are left out. */
function Statuses({ summary, refunds, active, onPick }: { summary: OrdersSummary; /** How many wait for their money back. */ refunds: number; active: string; onPick: (s: string) => void }) {
  const items: [string, string, number][] = [
    ["all", "הכל", summary.total],
    ...STATUS_SHORT.map(([key, label]): [string, string, number] => [key, label, summary.byStatus[key] ?? 0]).filter(([key, , n]) => n > 0 || active === key),
    ...(refunds > 0 || active === "refund" ? [["refund", "להחזיר כסף", refunds] as [string, string, number]] : []),
  ];
  return (
    <div role="group" aria-label="סינון לפי סטטוס" className="no-scrollbar -mx-1.5 flex gap-x-1 overflow-x-auto">
      {items.map(([key, label, n]) => {
        const on = active === key;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(key)}
            className={cn("inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center px-1.5 text-sm", on ? "font-medium text-foreground" : "text-muted-foreground")}
          >
            <span className={cn("border-b-2 pb-0.5", on ? "border-primary" : "border-transparent")}>
              {label} <span className={cn("tabular-nums", (key === "pending_payment" || key === "refund") && n > 0 && "font-medium text-warning-ink")}>{n}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function OrderSheet({
  order: o,
  canApprove,
  owner,
  onClose,
  onAction,
  stalls,
  onPatch,
  onDelete,
}: {
  order: StaffOrder;
  canApprove: boolean;
  /** Owners change everything in the order, right here. */
  owner: boolean;
  onClose: () => void;
  onAction: (o: StaffOrder, a: OrderAction) => Promise<void>;
  stalls: OrderStall[];
  /** The order changed here (stall, refund): show it without a reload. */
  onPatch: (o: StaffOrder) => void;
  /** Main managers only. */
  onDelete?: (o: StaffOrder) => Promise<void>;
}) {
  const [busy, setBusy] = React.useState<OrderAction | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const editing = owner && o.order_type !== "stall";
  const actions = actionsFor(o.status, canApprove, editing);
  const itemsTotal = o.items.reduce((sum, it) => sum + it.qty * it.price, 0);
  const settings = useSystemSettings();
  // After "אישור תשלום": a ready WhatsApp message to the customer that the payment arrived.
  const confirmLink =
    o.status === "approved" && o.customer_phone && (o.payment_method === "bit" || o.payment_method === "paybox")
      ? buildWhatsAppLink(
          o.customer_phone,
          [
            `שלום ${o.customer_name}! 🌸`,
            `התשלום על ההזמנה שלך ב"לתת מהלב" התקבל ✓`,
            isDelivery(o)
              ? `המשלוח יגיע לכתובת: ${o.delivery_address ?? ""}`
              : `אפשר לאסוף ביום שישי${settings.pickup_hours ? `, ${settings.pickup_hours}` : ""}.`,
            `תודה!`,
          ].join(String.fromCharCode(10)),
        )
      : null;

  async function act(a: OrderAction) {
    setBusy(a);
    setErr(null);
    try {
      await onAction(o, a);
    } catch (e) {
      setErr(e instanceof Error ? e.message : T.saveError);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <FormSheet
        open
        onOpenChange={(v) => !v && !busy && onClose()}
        title={OPS.orderDetails}
        quietOpen={editing}
        footer={
          // One line on a phone too. "ביטול הזמנה" was removed from here: "ביטול אישור" and "מחיקה" cover it.
          <div className="flex w-full items-center gap-2">
            {actions.includes("unapprove") && o.order_type !== "stall" && (
              <Button variant="outline" className="h-11 flex-1 px-3" disabled={!!busy} onClick={() => act("unapprove")}>
                <Undo2 className="h-4 w-4" aria-hidden="true" />
                {busy === "unapprove" ? T.saving : ACTION_LABEL.unapprove}
              </Button>
            )}
            {(["reopen", "restore"] as const).map(
              (a) =>
                actions.includes(a) && (
                  <Button key={a} variant="outline" className="h-11 flex-1 px-3" disabled={!!busy} onClick={() => act(a)}>
                    <Undo2 className="h-4 w-4" aria-hidden="true" />
                    {busy === a ? T.saving : ACTION_LABEL[a]}
                  </Button>
                ),
            )}
            {actions.includes("complete") && (
              <Button
                variant={actions.includes("approve") ? "outline" : "default"}
                className="h-11 flex-1 px-3"
                disabled={!!busy}
                onClick={() => act("complete")}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {busy === "complete" ? T.saving : ACTION_LABEL.complete}
              </Button>
            )}
            {actions.includes("approve") && (
              <Button className="h-11 flex-1 px-3" disabled={!!busy} onClick={() => act("approve")}>
                <CreditCard className="h-4 w-4" aria-hidden="true" />
                {busy === "approve" ? T.saving : ACTION_LABEL.approve}
              </Button>
            )}
            {actions.filter((a) => a !== "cancel").length === 0 && (
              <Button variant="outline" className="h-11 flex-1" onClick={onClose}>
                {T.close}
              </Button>
            )}
            {onDelete && o.order_type !== "stall" && (
              <IconButton
                label="מחיקת ההזמנה לגמרי"
                className="text-destructive hover:bg-destructive/10 disabled:opacity-50 [&>span]:left-0 [&>span]:translate-x-0"
                disabled={!!busy || deleting}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </IconButton>
            )}
          </div>
        }
      >
        <div className="flex items-start gap-2.5">
          <StatusBadge status={o.status} />
          <p className="min-w-0 pt-0.5 text-sm text-muted-foreground">
            {[
              !canApprove && o.status === "pending_payment" && "מחכה לאישור",
              formatDateTime(o.created_at),
              o.order_type !== "live" && ORDER_TYPE_LABELS[o.order_type],
              o.is_member && "לקוח קבוע",
              o.source && `דרך ${o.source}`,
              o.approved_by_name && `אושרה על ידי ${o.approved_by_name}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>

        {!editing && <OrderNotes order={o} />}
        {!editing && <OrderStallPicker order={o} stalls={stalls} onPatch={onPatch} />}
        <RefundBox order={o} onPatch={onPatch} />

        {!editing && confirmLink && (
          <a
            href={confirmLink}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-12 items-center justify-center gap-2 rounded-md bg-whatsapp px-3 text-base font-medium text-[#06301f] hover:bg-whatsapp/90"
          >
            <MessageCircle className="h-5 w-5" aria-hidden="true" />
            שליחת אישור תשלום ללקוח בוואטסאפ
          </a>
        )}

        {editing ? (
          <OrderEdit order={o} stalls={stalls} onPatch={onPatch} whatsApp={confirmLink ? { href: confirmLink, label: "לשלוח ללקוח שהתשלום אושר" } : null} />
        ) : (
          <>
        <section className="border-t border-line pt-3">
          <p className="font-medium">{o.customer_name || "—"}</p>
          {o.customer_phone && (
            <a href={`tel:${o.customer_phone}`} dir="ltr" className="inline-flex min-h-11 items-center gap-2 tabular-nums underline underline-offset-2">
              <Phone className="h-3.5 w-3.5" aria-hidden="true" />
              {o.customer_phone}
            </a>
          )}
          {isDelivery(o) && (
            <p className="flex items-start gap-1">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {o.delivery_address || "לא נמסרה כתובת"}
            </p>
          )}
        </section>

        <section className="border-t border-line pt-3 text-[15px]">
          <p className="pb-1 text-sm text-muted-foreground">{OPS.items}</p>
          {o.items.length === 0 ? (
            <p className="py-2 text-muted-foreground">{T.none}</p>
          ) : (
            <ul className="divide-y divide-line">
              {o.items.map((it, i) => (
                <li key={`${it.productId}-${i}`} className="flex justify-between gap-2 py-2">
                  <span>
                    {it.title} <span className="text-muted-foreground">×{it.qty}</span>
                  </span>
                  <span className="tabular-nums">{formatILS(it.qty * it.price)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="space-y-1 border-t border-line py-2">
            {o.delivery_fee > 0 && (
              <p className="flex justify-between text-muted-foreground">
                <span>{OPS.deliveryFee}</span>
                <span>{formatILS(o.delivery_fee)}</span>
              </p>
            )}
            {Math.abs(itemsTotal + o.delivery_fee - o.total_amount) > 0.01 && (
              <p className="flex justify-between text-muted-foreground">
                <span>הנחה / התאמה</span>
                <span>{formatILS(o.total_amount - itemsTotal - o.delivery_fee)}</span>
              </p>
            )}
            <p className="flex justify-between font-semibold">
              <span>{T.total}</span>
              <span>{formatILS(o.total_amount)}</span>
            </p>
          </div>
        </section>
          </>
        )}

        {!editing && (
          <p className="text-sm text-muted-foreground">
            {OPS.payment}: {o.payment_method ? PAYMENT_LABELS[o.payment_method] : "—"}
          </p>
        )}

        {err && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {err}
          </p>
        )}
      </FormSheet>
      <ConfirmDialog
        open={confirmDelete}
        title="למחוק את ההזמנה לגמרי?"
        description="ההזמנה תימחק מהמערכת ולא תיספר בשום מקום (גם לא להנחת לקוח קבוע). אם ירד בשבילה מלאי, הוא יחזור. אי אפשר לבטל את המחיקה."
        confirmLabel="מחיקה"
        busy={deleting}
        onConfirm={async () => {
          setDeleting(true);
          setErr(null);
          try {
            await onDelete!(o);
          } catch (e) {
            setErr(e instanceof Error ? e.message : T.saveError);
          } finally {
            setDeleting(false);
            setConfirmDelete(false);
          }
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}

/** A greeting or a note inside an open row: an icon and the text, no box. */
function Note({ icon: Icon, label, text, clamp }: { icon: typeof Gift; label: string; text: string; clamp?: boolean }) {
  return (
    <span className="flex items-start gap-1.5">
      <Icon className="mt-0.5 size-4 shrink-0" role="img" aria-label={label} />
      <span className={cn("min-w-0 whitespace-pre-wrap break-words", clamp && "line-clamp-2")}>{text.trim()}</span>
    </span>
  );
}

/** On a phone's row, under the amount: money to send back first, then the status in a word. */
function RowState({ o, canApprove }: { o: StaffOrder; canApprove: boolean }) {
  if (owesRefund(o)) return <Pill tone="warn">להחזיר {ils(o.refund_due)}</Pill>;
  if (o.status === "pending_payment")
    return <span className="text-muted-foreground">{!canApprove ? "מחכה לאישור" : o.payment_method ? PAYMENT_LABELS[o.payment_method] : ""}</span>;
  return <Pill tone={o.status === "approved" || o.status === "completed" ? "ok" : "grey"}>{o.status === "approved" ? "מאושר" : T.status[o.status] ?? o.status}</Pill>;
}

/** In place of the approve button, for people who don't approve orders. */
function AwaitingApproval({ className }: { className?: string }) {
  return <span className={cn("block text-sm text-muted-foreground", className)}>מחכה לאישור</span>;
}

function QuickApprove({
  busy,
  onApprove,
  className,
  undo,
}: {
  busy: boolean;
  onApprove: () => void;
  className?: string;
  /** "ביטול אישור" instead of "אישור תשלום". */
  undo?: boolean;
}) {
  return (
    <Button size="sm" variant={undo ? "outline" : "default"} className={cn("h-11 sm:h-11 md:h-11", className)} disabled={busy} onClick={onApprove}>
      {undo ? <Undo2 className="h-4 w-4" aria-hidden="true" /> : <CreditCard className="h-4 w-4" aria-hidden="true" />}
      {busy ? T.saving : undo ? "ביטול אישור" : OPS.approvePayment}
    </Button>
  );
}

/** A cancelled paid order: the money to send back by hand. */
function RefundBadge({ order: o }: { order: StaffOrder }) {
  if (o.refund_due === null) return null;
  return o.refunded_at ? (
    <span className="mt-1 block text-xs text-muted-foreground">הכסף הוחזר</span>
  ) : (
    <span className="mt-1 inline-block rounded bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">
      להחזיר {formatILS(o.refund_due)}
    </span>
  );
}

function RefundBox({ order: o, onPatch }: { order: StaffOrder; onPatch: (o: StaffOrder) => void }) {
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  if (o.refund_due === null) return null;
  if (o.refunded_at) {
    return <p className="rounded-md border p-3 text-sm text-muted-foreground">ההזמנה בוטלה והכסף ({formatILS(o.refund_due)}) הוחזר ללקוח.</p>;
  }
  const due = o.refund_due;
  async function done() {
    setBusy(true);
    try {
      await opsFetch(`/api/staff/orders/${o.id}/refund`, { method: "POST" });
      onPatch({ ...o, refunded_at: new Date().toISOString() });
      toast({ title: "סומן שהכסף הוחזר", variant: "success" });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
      <p className="font-medium">ההזמנה בוטלה אחרי תשלום: צריך להחזיר ללקוח {formatILS(due)}.</p>
      <p className="text-xs text-muted-foreground">מחזירים בביט / פייבוקס, ואז מסמנים כאן.</p>
      <Button className="mt-2 h-11 sm:h-10" disabled={busy} onClick={() => void done()}>
        {busy ? T.saving : "הכסף הוחזר"}
      </Button>
    </div>
  );
}

/**
 * Where the customer picks up (or, for a delivery, where the courier takes it
 * from). Moving it moves the order's bouquets too.
 */
function OrderStallPicker({ order: o, stalls, onPatch }: { order: StaffOrder; stalls: OrderStall[]; onPatch: (o: StaffOrder) => void }) {
  const { toast } = useToast();
  const delivery = isDelivery(o);
  const options = stalls.filter((s) => (delivery ? s.is_delivery_point : s.is_pickup_point));
  const [to, setTo] = React.useState(o.pickup_stall_id ?? "");
  const [busy, setBusy] = React.useState(false);
  const open = o.order_type !== "stall" && (o.status === "pending_payment" || o.status === "approved");
  if (!open || options.length === 0 || (!o.pickup_stall_id && options.length < 2)) return null;

  async function save() {
    if (!to || to === o.pickup_stall_id) return;
    setBusy(true);
    try {
      await opsFetch(`/api/staff/orders/${o.id}/stall`, { method: "PATCH", body: { stall_id: to } });
      onPatch({ ...o, pickup_stall_id: to });
      toast({ title: `ההזמנה עברה ל${options.find((s) => s.id === to)?.name ?? "דוכן"}`, variant: "success" });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
      setTo(o.pickup_stall_id ?? "");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border-t border-line pt-3">
      <label className="text-sm font-medium" htmlFor={`stall-${o.id}`}>
        {delivery ? "השליח לוקח מהדוכן" : "דוכן האיסוף"}
      </label>
      <div className="mt-2 flex gap-2">
        <select
          id={`stall-${o.id}`}
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="h-11 min-w-0 flex-1 rounded-md border bg-card px-2 text-base"
        >
          {!o.pickup_stall_id && <option value="">בחרו דוכן</option>}
          {options.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <Button className="h-11 sm:h-10" disabled={busy || !to || to === o.pickup_stall_id} onClick={() => void save()}>
          {busy ? T.saving : "העברה"}
        </Button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">הזרים של ההזמנה עוברים איתה לדוכן החדש.</p>
    </div>
  );
}
