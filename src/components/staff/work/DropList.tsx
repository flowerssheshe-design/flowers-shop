"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, MapPin, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";
import { T } from "@/lib/staff/labels";
import { W } from "@/lib/staff/work/labels";
import { api, formatTime } from "@/lib/staff/work/client";
import { QtyStepper } from "./QtyStepper";
import { Card, EmptyBlock } from "./common";

export type DropData = {
  products: { id: string; title: string }[];
  stalls: { id: string; name: string; location: string | null }[];
  scheduled: Record<string, { name: string; start_time: string; end_time: string }[]>;
  /** The plan per stall (customer orders there included). */
  distributedToday: Record<string, Record<string, number>>;
  /** Customer orders waiting at each stall. */
  reserved?: Record<string, Record<string, number>>;
  /** What the driver already marked "הורדתי". */
  drops?: Record<string, { qty: Record<string, number>; at: string; by: string | null }>;
  canManage?: boolean;
};

/**
 * Unloading at the stalls: a card per stall with what to leave there (and how
 * many of them are customers' orders). The driver fixes a number if needed and
 * presses "הורדתי" — that is the stall's list from now on. Only the driver marks it.
 */
export function DropList({ data, isFriday, onChanged }: { data: DropData; isFriday: boolean; onChanged: () => void }) {
  if (data.stalls.length === 0) return <EmptyBlock text={W.noActiveStalls} />;
  return (
    <div className="space-y-4">
      {data.canManage && (
        <a href="/staff/stalls" className="block rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm font-medium text-primary">
          את החלוקה לדוכנים משנים בניהול דוכנים ←
        </a>
      )}
      {!isFriday && (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          זו רשימת הפריקה לשישי. את &quot;הורדתי&quot; לוחצים בשישי, בכל דוכן.
        </p>
      )}
      {data.stalls.map((s) => (
        <StallDrop key={s.id} stall={s} data={data} isFriday={isFriday} onChanged={onChanged} />
      ))}
    </div>
  );
}

function StallDrop({
  stall,
  data,
  isFriday,
  onChanged,
}: {
  stall: DropData["stalls"][number];
  data: DropData;
  isFriday: boolean;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const done = data.drops?.[stall.id] ?? null;
  const titleOf = useMemo(() => new Map(data.products.map((p) => [p.id, p.title])), [data.products]);
  const start = useMemo(() => done?.qty ?? data.distributedToday[stall.id] ?? {}, [done, data.distributedToday, stall.id]);
  const [qty, setQty] = useState<Record<string, number>>(start);
  const [editing, setEditing] = useState(!done);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setQty(start);
    setEditing(!done);
  }, [start, done]);

  const reserved = data.reserved?.[stall.id] ?? {};
  const items = Object.keys({ ...start, ...qty })
    .filter((pid) => (start[pid] ?? 0) > 0 || (qty[pid] ?? 0) > 0)
    .map((pid) => ({ id: pid, title: titleOf.get(pid) ?? "זר", qty: qty[pid] ?? 0, planned: start[pid] ?? 0, orders: reserved[pid] ?? 0 }))
    .sort((a, b) => a.title.localeCompare(b.title, "he"));
  const total = items.reduce((t, i) => t + i.qty, 0);
  const people = data.scheduled[stall.id] ?? [];

  async function markDropped() {
    setSaving(true);
    try {
      await api("/api/staff/supply/drop", {
        method: "POST",
        json: { stall_id: stall.id, items: Object.entries(qty).map(([product_id, q]) => ({ product_id, qty: q })) },
      });
      toast({ title: `הורד ב${stall.name}`, variant: "success" });
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card
      title={
        <span className="flex items-center gap-2 text-xl">
          {stall.name}
          {done && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-sm font-medium text-emerald-800">
              <Check className="h-4 w-4" aria-hidden="true" />
              הורד {formatTime(done.at)}
            </span>
          )}
        </span>
      }
    >
      {stall.location && (
        <p className="flex items-center gap-1.5 text-base text-muted-foreground">
          <MapPin className="h-5 w-5 shrink-0" aria-hidden="true" />
          {stall.location}
        </p>
      )}
      <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
        <Users className="h-4 w-4" aria-hidden="true" />
        {people.length === 0 ? W.nobodyScheduled : people.map((p) => p.name).join(", ")}
      </p>
      {items.length === 0 ? (
        <p className="mt-3 text-base text-muted-foreground">אין מה להוריד בדוכן הזה.</p>
      ) : (
        <ul className="mt-3 divide-y rounded-lg border">
          {items.map((i) => (
            <li key={i.id} className="flex min-h-[56px] flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block text-lg">{i.title}</span>
                {i.orders > 0 && <span className="block text-sm text-primary">מתוכם {i.orders} שמורים להזמנות</span>}
              </span>
              {editing ? (
                <QtyStepper value={i.qty} onChange={(v) => setQty((q) => ({ ...q, [i.id]: v }))} min={0} max={1000} label={i.title} />
              ) : (
                <span className="text-2xl font-bold tabular-nums">{i.qty}</span>
              )}
            </li>
          ))}
          <li className="flex min-h-[52px] items-center justify-between gap-3 bg-primary/10 px-3 font-bold">
            <span className="text-lg">סה״כ לדוכן</span>
            <span className="text-2xl tabular-nums">{total}</span>
          </li>
        </ul>
      )}
      <div className="mt-3">
        {editing ? (
          <Button className={cn("h-14 w-full text-lg")} onClick={() => void markDropped()} disabled={saving || !isFriday}>
            <Check className="h-5 w-5" aria-hidden="true" />
            {saving ? "שומר…" : "הורדתי"}
          </Button>
        ) : (
          <Button variant="outline" className="h-12 w-full" onClick={() => setEditing(true)}>
            תיקון מה שהורד
          </Button>
        )}
      </div>
    </Card>
  );
}
