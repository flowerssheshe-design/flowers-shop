"use client";

// The courier on Friday (demo board "שליח"): pick up by stall (tick what was
// taken, "לקחתי (N)"), then deliver what is in hand (navigate, call, "מסרתי"
// with an undo bar). Everything is paid in advance: the courier never collects.

import { useEffect, useMemo, useState } from "react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import {
  Box,
  Btn,
  CallLink,
  Line,
  Muted,
  Quiet,
} from "@/components/staff/ui/kit";
import { cn } from "@/lib/utils";
import { T } from "@/lib/staff/labels";
import { api, formatTime, useStaffData } from "@/lib/staff/work/client";
import { telLink, wazeLink } from "@/lib/staff/work/links";

type TakeFrom = {
  id: string;
  name: string;
  location: string | null;
  seller: { name: string; phone: string | null } | null;
} | null;

type DeliveryOrder = {
  id: string;
  customer_name: string;
  customer_phone: string;
  delivery_address: string | null;
  items: { title: string; qty: number }[];
  notes: string | null;
  greeting_note: string | null;
  delivered_at: string | null;
  take_from?: TakeFrom;
  with_courier?: boolean;
};

type DeliveriesData = {
  allowed: boolean;
  handoffReady?: boolean;
  courier: { id: string | null; name: string | null };
  pending?: DeliveryOrder[];
  delivered?: DeliveryOrder[];
};

const items = (o: DeliveryOrder) =>
  (o.items ?? [])
    .map((it) => `${it.qty > 1 ? `${it.qty} × ` : ""}${it.title}`)
    .join(", ");
const first = (name: string) => name.split(" ")[0];

function StallBand({
  from,
  prefix = "",
  muted,
}: {
  from: TakeFrom;
  prefix?: string;
  muted?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-2 px-3.5 py-2.5 text-white",
        muted ? "bg-[#5d6570]" : "bg-[#1E2934]",
      )}
    >
      <b className="font-medium">
        {from ? `${prefix}${from.name}` : "בלי דוכן"}
      </b>
      {from?.seller && (
        <CallLink chip phone={from.seller.phone}>
          חייג ל{first(from.seller.name)}
        </CallLink>
      )}
    </div>
  );
}

export function DeliveriesView() {
  const { toast } = useToast();
  const { data, error, loading, reload } = useStaffData<DeliveriesData>(
    "/api/staff/deliveries",
    30_000,
  );
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [justDelivered, setJustDelivered] = useState<DeliveryOrder | null>(
    null,
  );

  useEffect(() => {
    if (!justDelivered) return;
    const t = window.setTimeout(() => setJustDelivered(null), 8000);
    return () => window.clearTimeout(t);
  }, [justDelivered]);

  async function run(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    try {
      await fn();
      void reload(true);
    } catch (e) {
      toast({
        title: e instanceof Error ? e.message : T.saveError,
        variant: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  const pending = useMemo(() => data?.pending ?? [], [data?.pending]);
  const delivered = data?.delivered ?? [];
  const ready = data?.handoffReady !== false;
  const toTake = ready ? pending.filter((o) => !o.with_courier) : [];
  const inHand = ready ? pending.filter((o) => o.with_courier) : pending;
  const groups = useMemo(() => {
    const m = new Map<string, { from: TakeFrom; list: DeliveryOrder[] }>();
    for (const o of toTake) {
      const key = o.take_from?.id ?? "none";
      const g = m.get(key) ?? { from: o.take_from ?? null, list: [] };
      g.list.push(o);
      m.set(key, g);
    }
    return Array.from(m.values());
  }, [toTake]);

  const total = pending.length + delivered.length;
  const header = (
    <StaffPageHeader
      title="משלוחים"
      sub={
        data?.allowed ? `${delivered.length} נמסרו מתוך ${total}` : undefined
      }
    />
  );

  if (loading && !data) return header;
  if (error && !data)
    return (
      <>
        {header}
        <Quiet>{error}</Quiet>
      </>
    );
  if (!data) return null;
  if (!data.allowed)
    return (
      <>
        {header}
        <Quiet>
          {data.courier.name
            ? `השבוע השליח הוא ${data.courier.name}`
            : "השבוע לא שובצת כשליח"}
        </Quiet>
      </>
    );

  return (
    <>
      {header}
      <div className="flex flex-col gap-2.5 pb-16">
        {total === 0 && <Quiet>אין משלוחים השבוע</Quiet>}

        {groups.length > 0 && <Muted className="font-medium">לאסוף</Muted>}
        {groups.map((g) => {
          const ids = g.list.map((o) => o.id).filter((id) => ticked.has(id));
          const key = g.from?.id ?? "none";
          return (
            <div
              key={key}
              className="overflow-hidden rounded-xl border border-border bg-card"
            >
              <StallBand from={g.from} />
              <div className="px-3.5 pb-3 pt-1">
                {g.list.map((o) => (
                  <Line key={o.id}>
                    <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        className="h-5 w-5 accent-[#1E2934]"
                        checked={ticked.has(o.id)}
                        onChange={(e) =>
                          setTicked((t) => {
                            const n = new Set(t);
                            if (e.target.checked) n.add(o.id);
                            else n.delete(o.id);
                            return n;
                          })
                        }
                      />
                      <span>
                        {o.customer_name} · {items(o)}
                      </span>
                    </label>
                  </Line>
                ))}
                <Btn
                  className="mt-2"
                  disabled={ids.length === 0 || busy === key}
                  onClick={() =>
                    void run(key, async () => {
                      await api("/api/staff/deliveries/take", {
                        method: "POST",
                        json: { ids },
                      });
                      setTicked(
                        (t) =>
                          new Set(
                            Array.from(t).filter((id) => !ids.includes(id)),
                          ),
                      );
                    })
                  }
                >
                  לקחתי ({ids.length})
                </Btn>
              </div>
            </div>
          );
        })}

        {inHand.length > 0 && (
          <Muted className="mt-1 font-medium">אצלי, למסירה</Muted>
        )}
        {inHand.map((o) => (
          <div
            key={o.id}
            className="overflow-hidden rounded-xl border border-border bg-card"
          >
            <StallBand from={o.take_from ?? null} prefix="מ" />
            <div className="px-3.5 py-3">
              <b className="font-medium">{o.customer_name}</b>
              <Muted>
                {items(o)}
                {o.greeting_note ? " · יש כרטיס ברכה" : ""}
              </Muted>
              {o.notes && <Muted>הערה: {o.notes}</Muted>}
              <div className="my-2.5 flex gap-2">
                {o.delivery_address && (
                  <a
                    href={wazeLink(o.delivery_address)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-h-11 min-w-0 flex-1 items-center justify-center truncate rounded-[10px] border border-[#1E2934] px-2 text-sm"
                  >
                    ניווט: {o.delivery_address}
                  </a>
                )}
                {o.customer_phone && (
                  <a
                    href={telLink(o.customer_phone)}
                    className="flex min-h-11 flex-1 items-center justify-center rounded-[10px] border border-[#1E2934] px-2 text-sm"
                  >
                    חייג ללקוח
                  </a>
                )}
              </div>
              <Btn
                disabled={busy === o.id}
                onClick={() =>
                  void run(o.id, async () => {
                    await api(`/api/staff/deliveries/${o.id}`, {
                      method: "POST",
                    });
                    setJustDelivered(o);
                  })
                }
              >
                מסרתי
              </Btn>
              {ready && (
                <button
                  type="button"
                  className="mt-1 min-h-11 w-full text-center text-sm text-muted-foreground underline underline-offset-2"
                  disabled={busy === o.id}
                  onClick={() =>
                    void run(o.id, () =>
                      api("/api/staff/deliveries/take", {
                        method: "POST",
                        json: { ids: [o.id], undo: true },
                      }),
                    )
                  }
                >
                  עוד לא לקחתי
                </button>
              )}
            </div>
          </div>
        ))}

        {delivered.length > 0 && (
          <Muted className="mt-1 font-medium">נמסרו</Muted>
        )}
        {delivered.map((o) => (
          <Box
            key={o.id}
            className="flex items-center justify-between border-[#B9D3BF] bg-[#E1EDE3] text-[#2D5A3A]"
          >
            <b className="font-medium">{o.customer_name}</b>
            <span>
              {o.delivered_at ? `${formatTime(o.delivered_at)} ✓` : "✓"}
            </span>
          </Box>
        ))}
      </div>

      {justDelivered && (
        <div
          role="status"
          className="fixed inset-x-3 bottom-4 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-[10px] bg-[#1E2934] px-3.5 py-2.5 text-white shadow-lg"
        >
          <span className="truncate">נמסר: {justDelivered.customer_name}</span>
          <button
            type="button"
            className="min-h-11 shrink-0 font-medium underline underline-offset-2"
            onClick={() => {
              const o = justDelivered;
              setJustDelivered(null);
              void run(o.id, () =>
                api(`/api/staff/deliveries/${o.id}`, { method: "DELETE" }),
              );
            }}
          >
            ביטול
          </button>
        </div>
      )}
    </>
  );
}
