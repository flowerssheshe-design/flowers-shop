"use client";

import * as React from "react";
import { Pencil } from "lucide-react";
import { IconButton } from "@/components/staff/ui/IconButton";
import { Muted, Pill, Warn } from "@/components/staff/ui/kit";
import { Some } from "@/components/staff/ui/Some";
import { splitDone, type SplitStatusInput } from "@/lib/staff/ops/task-status";

export type SplitView = Omit<SplitStatusInput, "products"> & {
  stalls: { id: string; name: string }[];
  products: { id: string; title: string; live: number; toSplit?: number; plan: Record<string, number>; stallFree?: Record<string, number>; pickups?: Record<string, number> }[];
};

/**
 * What the ops manager split to each stall (owner, 2026-12-20): one row; a tap
 * shows every stall, a tap on a stall its bouquets, the pencil opens the split itself.
 */
export function SplitRow({ data, onChange }: { data: SplitView; onChange: () => void }) {
  const [shown, setShown] = React.useState(false);
  const [open, setOpen] = React.useState<string | null>(null);
  const done = splitDone(data);
  const rows = data.stalls.map((st) => {
    const items = data.products
      .map((p) => ({ title: p.title, free: (data.lockedAt ? (p.stallFree ?? p.plan) : p.plan)[st.id] ?? 0, orders: p.pickups?.[st.id] ?? 0 }))
      .filter((x) => x.free + x.orders > 0);
    return { st, items, free: items.reduce((n, x) => n + x.free, 0), orders: items.reduce((n, x) => n + x.orders, 0) };
  });
  const left = data.products.reduce((n, p) => n + Math.max(0, (p.toSplit ?? p.live) - Object.values(p.plan).reduce((a, b) => a + (b || 0), 0)), 0);
  const any = rows.some((x) => x.free + x.orders > 0);
  return (
    <div className="border-t border-line first:border-t-0">
      <div className="flex items-center">
        <button type="button" onClick={() => setShown((v) => !v)} aria-expanded={shown} className="flex min-h-[54px] min-w-0 flex-1 items-center justify-between gap-2 text-start text-[15px]">
          <span className="min-w-0 truncate font-medium">חלוקה לדוכנים</span>
          <span className="shrink-0 text-sm text-muted-foreground">{any && left > 0 ? <Warn>נשארו {left} זרים</Warn> : done ? <Pill tone="ok">בוצע</Pill> : any ? "עד חמישי" : "עוד לא חולק"}</span>
        </button>
        {/* The pencil itself sits exactly under the arrows of the other rows, 8px from its fact. */}
        <IconButton label={any ? "שינוי החלוקה" : "לחלק לדוכנים"} className="-me-3.5 -ms-1.5 text-muted-foreground hover:bg-accent [&>span]:left-0 [&>span]:translate-x-0" onClick={onChange}>
          <Pencil className="size-4" aria-hidden="true" />
        </IconButton>
      </div>
      {shown &&
        (!any ? (
          <Muted className="pb-3">מנהל התפעול עוד לא חילק</Muted>
        ) : (
          <div className="pb-2 ps-3">
            <Some
              list={rows}
              row={({ st, items, free, orders }) => (
                <div key={st.id}>
                  <button
                    type="button"
                    onClick={() => setOpen(open === st.id ? null : st.id)}
                    aria-expanded={open === st.id}
                    className="flex min-h-11 w-full items-center justify-between gap-2 text-start"
                  >
                    <span className="min-w-0 truncate">{st.name}</span>
                    <span className="shrink-0 text-sm tabular-nums">
                      {free + orders} זרים
                      {orders > 0 && <span className="text-muted-foreground"> · {orders} להזמנות</span>}
                    </span>
                  </button>
                  {open === st.id && (
                    <div className="pb-2 text-sm">
                      {items.length === 0 ? (
                        <Muted>לא חולק לדוכן הזה</Muted>
                      ) : (
                        items.map((x) => (
                          <div key={x.title} className="flex justify-between gap-2 py-0.5 ps-3 text-muted-foreground">
                            <span className="truncate">{x.title}</span>
                            <span className="shrink-0 tabular-nums">
                              {x.free + x.orders}
                              {x.orders > 0 ? ` (${x.orders} להזמנות)` : ""}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}
            />
          </div>
        ))}
    </div>
  );
}
