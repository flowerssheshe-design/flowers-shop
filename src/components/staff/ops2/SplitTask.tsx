"use client";

// "חלוקה לדוכנים" (demo board "מנהל תפעול – משימות"): one bouquet at a time,
// + / − per stall, "נשארו לחלק", and the suggestion from past weeks. The
// stall's website pickup orders always stay whole at that stall (on top).
// On Friday, after the driver collected, the same screen moves bouquets
// between stalls and the driver's lists follow.

import * as React from "react";
import { useToast } from "@/components/ui/toaster";
import { StaffPageHeader } from "@/components/staff/StaffShell";
import { Box, Btn, Line, Muted, Pill, Quiet, Stepper } from "@/components/staff/ui/kit";
import { cn } from "@/lib/utils";
import { opsFetch } from "@/lib/staff/ops/client";
import { T } from "@/lib/staff/labels";

type SplitProduct = {
  id: string;
  title: string;
  live: number;
  /** Before the lock: what there is to split (ordered from the supplier minus website orders). */
  toSplit?: number;
  /** Before the lock: each stall's free part as planned from what was ordered. */
  planned?: Record<string, number>;
  stallFree: Record<string, number>;
  pickups: Record<string, number>;
  undistributed: number;
  suggested?: Record<string, number>;
  /** Ordered from the supplier (the locked "להזמין", not what arrived). */
  ordered?: number;
  webSold?: number;
};
type SplitData = { lockedAt: string | null; stalls: { id: string; name: string }[]; products: SplitProduct[] };
type Draft = Record<string, Record<string, number>>;

const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + (b || 0), 0);
// Thursday (before the driver's first "הורדתי"): the split is from what was
// ordered, not from what arrived. Arrival differences are the driver's screen.
const freeOf = (p: SplitProduct, locked: boolean) => (locked ? p.stallFree : p.planned ?? p.stallFree);
const poolOf = (p: SplitProduct) => p.toSplit ?? p.live;

/** `initial`: the split as "השבוע" last loaded it (shown at once; a fresh load follows). */
export function SplitTask({ onBack, initial }: { onBack: () => void; initial?: unknown }) {
  const { toast } = useToast();
  const [data, setData] = React.useState<SplitData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<Draft>({});
  const [current, setCurrent] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const apply = React.useCallback((d: SplitData) => {
    setData(d);
    const locked = !!d.lockedAt;
    setDraft(Object.fromEntries(d.products.map((p) => [p.id, Object.fromEntries(d.stalls.map((s) => [s.id, freeOf(p, locked)[s.id] ?? 0]))])));
    setCurrent((c) => c ?? d.products.find((p) => poolOf(p) > 0 || sum(p.stallFree) > 0)?.id ?? d.products[0]?.id ?? null);
  }, []);

  // Set once the manager changes a number: a fresh load then no longer replaces the draft.
  const edited = React.useRef(false);
  React.useEffect(() => {
    const shown = initial && typeof initial === "object" && Array.isArray((initial as SplitData).products);
    if (shown) apply(initial as SplitData);
    opsFetch<SplitData>("/api/staff/inventory/split")
      .then((d) => {
        if (!edited.current) apply(d);
      })
      .catch((e) => {
        if (!shown) setError(e instanceof Error ? e.message : T.loadError);
      });
    // Only when the task opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apply]);

  const locked = !!data?.lockedAt;
  const products = (data?.products ?? []).filter((p) => poolOf(p) > 0 || sum(p.stallFree) > 0 || (p.ordered ?? 0) > 0);
  const left = (p: SplitProduct) => {
    const given = sum(draft[p.id] ?? {});
    return locked ? p.undistributed - (given - sum(p.stallFree)) : poolOf(p) - given;
  };

  async function save() {
    if (!data) return;
    setSaving(true);
    try {
      const seen = Object.fromEntries(data.products.map((p) => [p.id, Object.fromEntries(data.stalls.map((s) => [s.id, p.stallFree[s.id] ?? 0]))]));
      const next = await opsFetch<SplitData>("/api/staff/inventory/split", {
        method: "PUT",
        body: locked ? { distribution: draft, seen } : { distribution: draft },
      });
      apply(next);
      toast({ title: locked ? "החלוקה שונתה. הנהג יקבל את השינוי." : "החלוקה אושרה ורשימת הפריקה נשלחה לנהג", variant: "success" });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  const p = products.find((x) => x.id === current) ?? products[0] ?? null;
  const asBefore = () => {
    if (!data) return;
    edited.current = true;
    setDraft((d) => {
      const n = { ...d };
      for (const pr of data.products) if (pr.suggested && Object.keys(pr.suggested).length) n[pr.id] = { ...pr.suggested };
      return n;
    });
  };

  return (
    <>
      <StaffPageHeader
        title={locked ? "שינוי חלוקה" : "חלוקה לדוכנים"}
        onBack={onBack}
        refresh={false}
        actions={
          locked ? (
            <Pill>שישי</Pill>
          ) : (
            <button type="button" onClick={asBefore} className="min-h-11 text-sm underline underline-offset-2">
              כמו בשבועות הקודמים
            </button>
          )
        }
      />
      {error && !data && <Quiet>{error}</Quiet>}
      {!data && !error && <Quiet>טוען…</Quiet>}
      {data && !p && <Quiet>אין זרים לחלק השבוע</Quiet>}
      {data && p && (
        <div className="flex min-h-[60vh] flex-col gap-2.5 lg:min-h-0 lg:max-w-2xl">
          <div className="flex flex-wrap gap-1.5">
            {products.map((x) => {
              const l = left(x);
              return (
                <button key={x.id} type="button" onClick={() => setCurrent(x.id)} className="inline-flex min-h-11 items-center">
                  <Pill tone={x.id === p.id ? "ink" : l < 0 ? "warn" : l === 0 ? "ok" : "grey"} className="min-h-9 px-3 text-sm">
                    {x.title}
                    {locked ? "" : l === 0 ? " ✓" : l > 0 ? ` · ${l}` : ` · ${-l}−`}
                  </Pill>
                </button>
              );
            })}
          </div>
          <p className="text-lg font-medium">{p.title}</p>
          {!locked && (
            // Per bouquet (§5.2): ordered from the supplier, sold on the website, left to split.
            <Box className="grid grid-cols-3 gap-1 py-2 text-center">
              {(
                [
                  ["הוזמנו", p.ordered ?? 0],
                  ["נמכרו באתר", p.webSold ?? 0],
                  ["נשאר לחלק", left(p)],
                ] as const
              ).map(([label, n], i) => (
                <div key={label}>
                  <Muted>{label}</Muted>
                  <div className={cn("text-lg font-medium tabular-nums", i === 2 && n < 0 && "text-[#7A3A2A]")} dir="ltr">
                    {n}
                  </div>
                </div>
              ))}
            </Box>
          )}
          <Box className="py-1">
            {data.stalls.map((s) => {
              const orders = p.pickups[s.id] ?? 0;
              const free = draft[p.id]?.[s.id] ?? 0;
              return (
                <Line key={s.id}>
                  <div>
                    <div>{s.name}</div>
                    {locked ? (
                      <Muted>היה {p.stallFree[s.id] ?? 0}</Muted>
                    ) : (
                      // The stall's website orders stay fixed; the stepper is the free part on top.
                      <Muted>
                        {orders > 0 ? `הזמנות (קבוע) ${orders} · חופשי ${free} · סה״כ ${orders + free}` : `חופשי ${free}`}
                      </Muted>
                    )}
                  </div>
                  <Stepper
                    label={`${p.title} ב${s.name}`}
                    value={draft[p.id]?.[s.id] ?? 0}
                    onChange={(n) => {
                      edited.current = true;
                      setDraft((d) => ({ ...d, [p.id]: { ...(d[p.id] ?? {}), [s.id]: n } }));
                    }}
                  />
                </Line>
              );
            })}
          </Box>
          {locked && <Muted>הנהג יקבל את השינוי</Muted>}
          <div className="flex-1" />
          <Btn disabled={saving || products.some((x) => left(x) < 0)} onClick={() => void save()}>
            {saving ? "שומר…" : locked ? "שמור שינוי" : "אישור ושליחת רשימת פריקה לנהג"}
          </Btn>
        </div>
      )}
    </>
  );
}
