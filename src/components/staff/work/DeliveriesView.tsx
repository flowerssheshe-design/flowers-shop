"use client";

// The courier on Friday (polished 2026-12-29): "לאסוף" by stall, one tap per
// order; then "למסור", where the name and address always show and a tap opens
// the rest with "מסרתי". Every tap has "ביטול". Everything is paid in advance:
// the courier never collects.

import * as React from "react";
import { Navigation, Phone } from "lucide-react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Bar, Box, Btn, Quiet } from "@/components/staff/ui/kit";
import { OpenRow, OrderNotes, notesLine } from "@/components/staff/ui/OpenRow";
import { Some } from "@/components/staff/ui/Some";
import { UndoBar, useUndo } from "@/components/staff/ui/UndoBar";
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

/** Where an order is now. */
type Place = "stall" | "hand" | "done";

const TAKE = "/api/staff/deliveries/take";
const ICON = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-white hover:bg-accent";
const items = (o: DeliveryOrder) => (o.items ?? []).map((it) => `${it.qty > 1 ? `${it.qty} × ` : ""}${it.title}`).join(", ");

function Call({ phone, label }: { phone: string | null | undefined; label: string }) {
  if (!phone) return null;
  return (
    <a href={telLink(phone)} aria-label={label} className={ICON}>
      <Phone className="h-[18px] w-[18px]" aria-hidden="true" />
    </a>
  );
}

/** The heading of a part: what to do, and how many. */
function Part({ title, end, children }: { title: string; end?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <div className="flex min-h-6 items-baseline justify-between gap-3 px-1">
        <h2 className="text-lg font-medium [font-family:inherit]">{title}</h2>
        <span className="text-sm tabular-nums text-muted-foreground">{end}</span>
      </div>
      {children}
    </section>
  );
}

export function DeliveriesView() {
  const { toast } = useToast();
  const { data, error, loading, reload } = useStaffData<DeliveriesData>("/api/staff/deliveries", 30_000);
  const undo = useUndo();
  // A tap shows at once; it goes when the server's answer has it.
  const [moved, setMoved] = React.useState<Record<string, Place>>({});
  /** The opened delivery; undefined = the first one. */
  const [open, setOpen] = React.useState<string | null | undefined>(undefined);
  const [q, setQ] = React.useState("");
  /** The opened stall when there are many; undefined = the first one. */
  const [stallOpen, setStallOpen] = React.useState<string | null | undefined>(undefined);
  const [showDone, setShowDone] = React.useState(false);

  async function move(list: DeliveryOrder[], to: Place, send: () => Promise<unknown>): Promise<boolean> {
    setMoved((m) => ({ ...m, ...Object.fromEntries(list.map((o) => [o.id, to])) }));
    let ok = true;
    try {
      await send();
      await reload(true);
    } catch (e) {
      ok = false;
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    }
    setMoved((m) => Object.fromEntries(Object.entries(m).filter(([id]) => !list.some((o) => o.id === id))));
    return ok;
  }
  const take = (list: DeliveryOrder[], back = false) => move(list, back ? "stall" : "hand", () => api(TAKE, { method: "POST", json: { ids: list.map((o) => o.id), ...(back ? { undo: true } : {}) } }));

  async function took(list: DeliveryOrder[]) {
    if (await take(list)) undo.show(list.length === 1 ? `לקחת: ${list[0].customer_name}` : `לקחת ${list.length} הזמנות`, () => take(list, true));
  }
  async function deliver(o: DeliveryOrder) {
    setOpen(undefined);
    const url = `/api/staff/deliveries/${o.id}`;
    if (await move([o], "done", () => api(url, { method: "POST" }))) undo.show(`נמסר: ${o.customer_name}`, () => move([o], "hand", () => api(url, { method: "DELETE" })));
  }

  const ready = data?.handoffReady !== false;
  const all = [...(data?.pending ?? []), ...(data?.delivered ?? [])];
  const placeOf = (o: DeliveryOrder): Place => moved[o.id] ?? (o.delivered_at ? "done" : ready && !o.with_courier ? "stall" : "hand");
  const toTake = all.filter((o) => placeOf(o) === "stall");
  const inHand = all.filter((o) => placeOf(o) === "hand");
  const done = all.filter((o) => placeOf(o) === "done");
  const stalls = new Map<string, { from: TakeFrom; list: DeliveryOrder[] }>();
  for (const o of toTake) {
    const key = o.take_from?.id ?? "none";
    const g = stalls.get(key) ?? { from: o.take_from ?? null, list: [] };
    g.list.push(o);
    stalls.set(key, g);
  }
  const opened = open === undefined ? inHand[0]?.id : open;
  const manyToTake = stalls.size > 1 && toTake.length > 6;
  const openStall = stallOpen === undefined ? Array.from(stalls.keys())[0] : stallOpen;
  const word = q.trim();
  const deliverTo = word && inHand.length > 8 ? inHand.filter((o) => o.customer_name.includes(word) || (o.delivery_address ?? "").includes(word)) : inHand;
  // Tapped and not saved yet: a second tap would only fail.
  const waiting = (list: DeliveryOrder[]) => list.some((o) => moved[o.id] !== undefined);

  const header = <StaffPageHeader title="משלוחים" />;
  if (loading && !data) return header;
  if (!data || !data.allowed)
    return (
      <>
        {header}
        <Quiet>{!data ? (error ?? T.loadError) : data.courier.name ? `השבוע השליח הוא ${data.courier.name}` : "השבוע לא שובצת כשליח"}</Quiet>
      </>
    );

  return (
    <>
      {header}
      <div className="flex flex-col gap-5 pb-20 lg:max-w-2xl">
        {all.length === 0 && <Quiet>אין משלוחים השבוע</Quiet>}
        {all.length > 0 && (
          <div className="px-1">
            <p className={done.length === all.length ? "pb-1.5 text-success" : "pb-1.5 text-muted-foreground"}>
              {done.length === all.length ? "הכל נמסר ✓" : `נמסרו ${done.length} מתוך ${all.length}`}
            </p>
            <Bar value={done.length / all.length} />
          </div>
        )}

        {toTake.length > 0 && (
          <Part title="לאסוף" end={toTake.length}>
            {Array.from(stalls, ([key, g]) => {
              const shown = !manyToTake || openStall === key;
              return (
                <Box key={key} className="py-0">
                  <OpenRow
                    title={<b className="font-medium">{g.from?.name ?? "עוד לא נקבע דוכן"}</b>}
                    sub={g.from?.seller ? `אצל ${g.from.seller.name}` : undefined}
                    end={manyToTake ? g.list.length : undefined}
                    open={shown}
                    onToggle={manyToTake ? () => setStallOpen(shown ? null : key) : undefined}
                    actions={<Call phone={g.from?.seller?.phone} label={`להתקשר אל ${g.from?.seller?.name}`} />}
                  >
                    <div className="-mb-3 border-t border-line">
                      <Some
                        list={g.list}
                        row={(o) => (
                          <div key={o.id} className="flex min-h-[60px] items-center gap-3 border-b border-line last:border-b-0">
                            <span className="min-w-0 flex-1 py-2">
                              <span className="block">{items(o)}</span>
                              <span className="block text-sm text-muted-foreground">של {o.customer_name}</span>
                              {notesLine(o) && <span className="line-clamp-2 text-sm">{notesLine(o)}</span>}
                            </span>
                            <button
                              type="button"
                              aria-label={`לקחתי: ${o.customer_name}`}
                              disabled={waiting([o])}
                              onClick={() => void took([o])}
                              className="h-11 shrink-0 rounded-xl border border-primary bg-white px-4 font-medium disabled:opacity-50"
                            >
                              לקחתי
                            </button>
                          </div>
                        )}
                      />
                      {g.list.length > 1 && (
                        <div className="py-3">
                          <Btn disabled={waiting(g.list)} onClick={() => void took(g.list)}>
                            לקחתי את כל ה-{g.list.length}
                          </Btn>
                        </div>
                      )}
                    </div>
                  </OpenRow>
                </Box>
              );
            })}
          </Part>
        )}

        {inHand.length > 0 && (
          <Part title="למסור" end={inHand.length}>
            {inHand.length > 8 && (
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="חיפוש לפי שם או רחוב"
                aria-label="חיפוש משלוח"
                className="h-11 w-full rounded-[10px] border border-input bg-white px-3 text-base outline-none placeholder:text-muted-foreground focus:border-primary"
              />
            )}
            <Box className="py-0">
              {deliverTo.length === 0 && <Quiet>לא נמצא משלוח</Quiet>}
              <Some
                key={word}
                list={deliverTo}
                row={(o) => (
                  <OpenRow
                    key={o.id}
                    title={o.customer_name}
                    sub={<span className="whitespace-normal">{o.delivery_address ?? "אין כתובת, מתקשרים ללקוח"}</span>}
                    open={opened === o.id}
                    onToggle={() => setOpen(opened === o.id ? null : o.id)}
                    actions={
                      <span className="flex gap-2 ps-1">
                        {o.delivery_address && (
                          <a href={wazeLink(o.delivery_address)} target="_blank" rel="noreferrer" aria-label={`ניווט אל ${o.customer_name}`} className={ICON}>
                            <Navigation className="h-[18px] w-[18px]" aria-hidden="true" />
                          </a>
                        )}
                        <Call phone={o.customer_phone} label={`להתקשר אל ${o.customer_name}`} />
                      </span>
                    }
                  >
                    <p>{items(o)}</p>
                    <OrderNotes notes={o.notes} greeting_note={o.greeting_note} />
                    <Btn className="mt-3" disabled={waiting([o])} onClick={() => void deliver(o)}>
                      מסרתי
                    </Btn>
                    {ready && (
                      <button type="button" disabled={waiting([o])} onClick={() => void take([o], true)} className="-mb-2 mt-1 min-h-11 w-full text-center text-sm text-muted-foreground">
                        ההזמנה עוד לא אצלי
                      </button>
                    )}
                  </OpenRow>
                )}
              />
            </Box>
          </Part>
        )}

        {done.length > 0 && (
          <Box className="py-0">
            <OpenRow title={<span className="text-success">נמסרו ✓</span>} end={done.length} open={showDone} onToggle={() => setShowDone((v) => !v)}>
              {done.map((o) => (
                <div key={o.id} className="flex min-h-9 items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span className="min-w-0 truncate">{o.customer_name}</span>
                  {o.delivered_at && <span className="tabular-nums">{formatTime(o.delivered_at)}</span>}
                </div>
              ))}
            </OpenRow>
          </Box>
        )}
      </div>
      <UndoBar state={undo} />
    </>
  );
}
