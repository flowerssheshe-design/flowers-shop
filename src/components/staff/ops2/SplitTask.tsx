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
  stallFree: Record<string, number>;
  pickups: Record<string, number>;
  undistributed: number;
  suggested?: Record<string, number>;
  ordered?: number;
};
type SplitData = { lockedAt: string | null; stalls: { id: string; name: string }[]; products: SplitProduct[] };
type Draft = Record<string, Record<string, number>>;

const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + (b || 0), 0);

export function SplitTask({ onBack }: { onBack: () => void }) {
  const { toast } = useToast();
  const [data, setData] = React.useState<SplitData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<Draft>({});
  const [current, setCurrent] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const apply = React.useCallback((d: SplitData) => {
    setData(d);
    setDraft(Object.fromEntries(d.products.map((p) => [p.id, Object.fromEntries(d.stalls.map((s) => [s.id, p.stallFree[s.id] ?? 0]))])));
    setCurrent((c) => c ?? d.products.find((p) => p.live > 0 || sum(p.stallFree) > 0)?.id ?? d.products[0]?.id ?? null);
  }, []);

  React.useEffect(() => {
    opsFetch<SplitData>("/api/staff/inventory/split")
      .then(apply)
      .catch((e) => setError(e instanceof Error ? e.message : T.loadError));
  }, [apply]);

  const locked = !!data?.lockedAt;
  const products = (data?.products ?? []).filter((p) => p.live > 0 || sum(p.stallFree) > 0 || (p.ordered ?? 0) > 0);
  const left = (p: SplitProduct) => {
    const given = sum(draft[p.id] ?? {});
    return locked ? p.undistributed - (given - sum(p.stallFree)) : p.live - given;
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
      toast({ title: locked ? "החלוקה שונתה. הנהג יקבל את השינוי." : "החלוקה נשמרה", variant: "success" });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  const p = products.find((x) => x.id === current) ?? products[0] ?? null;
  const asBefore = () => {
    if (!data) return;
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
      {error && <Quiet>{error}</Quiet>}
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
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-lg font-medium">{p.title}</p>
            {!locked && (
              <Muted>
                {(p.ordered ?? 0) > 0 ? `הגיעו ${p.ordered} · ` : ""}נשארו לחלק{" "}
                <b className={cn("font-medium", left(p) < 0 ? "text-[#7A3A2A]" : "text-foreground")}>{left(p)}</b>
              </Muted>
            )}
          </div>
          <Box className="py-1">
            {data.stalls.map((s) => {
              const orders = p.pickups[s.id] ?? 0;
              return (
                <Line key={s.id}>
                  <div>
                    <div>{s.name}</div>
                    {locked ? (
                      <Muted>היה {p.stallFree[s.id] ?? 0}</Muted>
                    ) : orders > 0 ? (
                      <Muted>{orders === 1 ? "הזמנת אתר אחת" : `${orders} הזמנות אתר`}</Muted>
                    ) : null}
                  </div>
                  <Stepper
                    label={`${p.title} ב${s.name}`}
                    value={draft[p.id]?.[s.id] ?? 0}
                    onChange={(n) => setDraft((d) => ({ ...d, [p.id]: { ...(d[p.id] ?? {}), [s.id]: n } }))}
                  />
                </Line>
              );
            })}
          </Box>
          {locked && <Muted>הנהג יקבל את השינוי</Muted>}
          <div className="flex-1" />
          <Btn disabled={saving || products.some((x) => left(x) < 0)} onClick={() => void save()}>
            {saving ? "שומר…" : locked ? "שמור שינוי" : "שמור"}
          </Btn>
        </div>
      )}
    </>
  );
}
