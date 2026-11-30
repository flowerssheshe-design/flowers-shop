"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toaster";
import { FormError, NativeSelect } from "@/components/staff/ops/common";
import { T } from "@/lib/staff/labels";
import { formatILS } from "@/lib/utils";
import type { WeekSupplierLine } from "@/lib/staff/owner/week-edit-parts";
import { EmptyState, ErrorState, LoadingState, sendJson, useStaffJson } from "../shared";
import { Section } from "./SummaryTab";

type Data = { lines: WeekSupplierLine[]; products: { id: string; title: string; cost_price: number }[]; ordered: boolean };
type Row = { qty: string; free: string; cost: string };

const toRow = (l: WeekSupplierLine): Row => ({
  qty: String(l.qty),
  free: l.free_qty ? String(l.free_qty) : "",
  cost: l.unit_cost === null ? "" : String(l.unit_cost),
});

function lineCost(qty: number, free: number, unit: number) {
  return Math.max(0, qty - free) * unit;
}

/** The supplier order of a past week: how many came, how many were free, the price paid. */
export function SupplierTab({ weekStart, onChanged }: { weekStart: string; onChanged: () => void }) {
  const url = `/api/staff/week/${weekStart}/supplier`;
  const { data, error, loading, reload } = useStaffJson<Data>(url);
  const { toast } = useToast();
  const [rows, setRows] = React.useState<Record<string, Row>>({});
  const [confirmDel, setConfirmDel] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (data) setRows(Object.fromEntries(data.lines.map((l) => [l.product_id, toRow(l)])));
  }, [data]);

  async function send(id: string, fn: () => Promise<unknown>, done: string) {
    setBusy(id);
    try {
      await fn();
      toast({ title: done, variant: "success" });
      setConfirmDel(null);
      await reload();
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : T.saveError, variant: "error" });
    } finally {
      setBusy(null);
    }
  }

  function save(l: WeekSupplierLine) {
    const r = rows[l.product_id] ?? toRow(l);
    const qty = Number(r.qty || 0);
    const free = Number(r.free || 0);
    const cost = r.cost.trim() === "" ? null : Number(r.cost);
    if (!Number.isInteger(qty) || qty < 0 || !Number.isInteger(free) || free < 0 || (cost !== null && (!Number.isFinite(cost) || cost < 0))) {
      toast({ title: "כמויות במספרים שלמים, ומחיר 0 ומעלה.", variant: "error" });
      return;
    }
    void send(l.product_id, () => sendJson(url, "PUT", { product_id: l.product_id, qty, free_qty: free, unit_cost: cost }), "השורה נשמרה");
  }

  if (loading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState message={error} onRetry={() => void reload()} />;
  if (!data) return null;

  const total = data.lines.reduce((s, l) => s + lineCost(l.qty, l.free_qty, l.unit_cost ?? l.default_cost), 0);
  const used = new Set(data.lines.map((l) => l.product_id));

  return (
    <div className="space-y-4">
      <Section
        title={`ההזמנה מהספק (${formatILS(total)})`}
        hint={
          data.ordered && data.lines.length > 0
            ? "עלות הספק של השבוע = (כמה הגיע פחות בחינם) × המחיר. מחיר ריק = מחיר העלות של הזר."
            : "אין שורות להזמנה מהספק, אז עלות הספק מחושבת ממה שנמכר. ברגע שמוסיפים שורה, העלות מחושבת מהשורות."
        }
      >
        {data.lines.length === 0 ? (
          <EmptyState title="אין שורות בהזמנה של השבוע הזה" />
        ) : (
          <ul className="divide-y">
            {data.lines.map((l) => {
              const r = rows[l.product_id] ?? toRow(l);
              const set = (k: keyof Row) => (e: React.ChangeEvent<HTMLInputElement>) =>
                setRows((s) => ({ ...s, [l.product_id]: { ...r, [k]: e.target.value } }));
              const dirty = JSON.stringify(r) !== JSON.stringify(toRow(l));
              return (
                <li key={l.product_id} className="space-y-2 py-3">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-medium">{l.title}</span>
                    <span className="tabular-nums text-muted-foreground">{formatILS(lineCost(l.qty, l.free_qty, l.unit_cost ?? l.default_cost))}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="text-xs text-muted-foreground">
                      הגיע
                      <Input className="mt-1 h-11 md:h-10" type="number" inputMode="numeric" min={0} dir="ltr" value={r.qty} onChange={set("qty")} />
                    </label>
                    <label className="text-xs text-muted-foreground">
                      בחינם
                      <Input className="mt-1 h-11 md:h-10" type="number" inputMode="numeric" min={0} dir="ltr" placeholder="0" value={r.free} onChange={set("free")} />
                    </label>
                    <label className="text-xs text-muted-foreground">
                      מחיר לזר
                      <Input
                        className="mt-1 h-11 md:h-10"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        dir="ltr"
                        placeholder={String(l.default_cost)}
                        value={r.cost}
                        onChange={set("cost")}
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {dirty && (
                      <Button size="sm" className="h-11 sm:h-8" disabled={busy !== null} onClick={() => save(l)}>
                        {busy === l.product_id ? T.saving : T.save}
                      </Button>
                    )}
                    {confirmDel === l.product_id ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        className="h-11 sm:h-8"
                        disabled={busy !== null}
                        onClick={() =>
                          void send(l.product_id, () => sendJson(`${url}?product_id=${l.product_id}`, "DELETE"), "השורה נמחקה")
                        }
                      >
                        בטוח? מחק שורה
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-11 text-destructive hover:bg-destructive/10 hover:text-destructive sm:h-8"
                        onClick={() => setConfirmDel(l.product_id)}
                        aria-label={`מחק את ${l.title} מההזמנה`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                        מחק
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <AddLine
        products={data.products.filter((p) => !used.has(p.id))}
        busy={busy !== null}
        onAdd={(v) => send("new", () => sendJson(url, "PUT", v), "הזר נוסף להזמנה")}
      />
    </div>
  );
}

function AddLine({
  products,
  busy,
  onAdd,
}: {
  products: { id: string; title: string; cost_price: number }[];
  busy: boolean;
  onAdd: (v: { product_id: string; qty: number; free_qty: number; unit_cost: number | null }) => Promise<void>;
}) {
  const [pid, setPid] = React.useState("");
  const [qty, setQty] = React.useState("");
  const [free, setFree] = React.useState("");
  const [cost, setCost] = React.useState("");
  const [err, setErr] = React.useState<string | null>(null);

  async function add() {
    const q = Number(qty);
    const f = Number(free || 0);
    const c = cost.trim() === "" ? null : Number(cost);
    if (!pid) return setErr("בחרו זר.");
    if (!Number.isInteger(q) || q <= 0) return setErr("כתבו כמה הגיע (מספר שלם).");
    if (!Number.isInteger(f) || f < 0 || f > q) return setErr("בחינם: מספר שלם, לא יותר ממה שהגיע.");
    if (c !== null && (!Number.isFinite(c) || c < 0)) return setErr("מחיר 0 ומעלה.");
    setErr(null);
    await onAdd({ product_id: pid, qty: q, free_qty: f, unit_cost: c });
    setPid("");
    setQty("");
    setFree("");
    setCost("");
  }

  const chosen = products.find((p) => p.id === pid);
  return (
    <Section title="הוספת זר להזמנה">
      <NativeSelect aria-label="זר" value={pid} onChange={(e) => setPid(e.target.value)}>
        <option value="">בחרו זר</option>
        {products.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
          </option>
        ))}
      </NativeSelect>
      <div className="grid grid-cols-3 gap-2">
        <Input aria-label="הגיע" className="h-11 md:h-10" type="number" inputMode="numeric" min={0} dir="ltr" placeholder="הגיע" value={qty} onChange={(e) => setQty(e.target.value)} />
        <Input aria-label="בחינם" className="h-11 md:h-10" type="number" inputMode="numeric" min={0} dir="ltr" placeholder="בחינם" value={free} onChange={(e) => setFree(e.target.value)} />
        <Input
          aria-label="מחיר לזר"
          className="h-11 md:h-10"
          type="number"
          inputMode="decimal"
          min={0}
          dir="ltr"
          placeholder={chosen ? String(chosen.cost_price) : "מחיר"}
          value={cost}
          onChange={(e) => setCost(e.target.value)}
        />
      </div>
      <FormError message={err} />
      <Button variant="outline" className="h-11 w-full sm:h-10" disabled={busy} onClick={() => void add()}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        הוספה
      </Button>
    </Section>
  );
}
