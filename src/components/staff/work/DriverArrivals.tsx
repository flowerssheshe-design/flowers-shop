"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";
import { T } from "@/lib/staff/labels";
import { api } from "@/lib/staff/work/client";
import { QtyStepper } from "./QtyStepper";
import { Card, EmptyBlock } from "./common";
import type { ReceiptLine } from "./SupplyReceipts";

type SaveResult = { toSplit?: number; cutFromStalls?: number };

/**
 * "מה הגיע מהספק?" for the driver: for each bouquet, ordered X and a +/− for
 * what really came. Quantities only, no prices (those are the owner's).
 * A shortage comes off the stalls' free part first, never off customer orders.
 */
export function DriverArrivals({
  lines,
  products,
  isForecast,
  onChanged,
}: {
  lines: ReceiptLine[];
  products: { id: string; title: string }[];
  isForecast: boolean;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const [adding, setAdding] = useState("");
  const [busy, setBusy] = useState(false);
  const missing = products.filter((p) => !lines.some((l) => l.product_id === p.id));

  async function save(productId: string, qty: number): Promise<boolean> {
    try {
      const res = await api<SaveResult>("/api/staff/supply/lines", { method: "PATCH", json: { product_id: productId, received_qty: qty } });
      const parts: string[] = [];
      if (res.cutFromStalls) parts.push(`${res.cutFromStalls} ירדו מהחלק החופשי של הדוכנים`);
      if (res.toSplit) parts.push(`${res.toSplit} עודפים מחכים לחלוקה`);
      toast({ title: "נשמר", description: parts.join(" · ") || undefined, variant: "success" });
      onChanged();
      return true;
    } catch (e) {
      // Not enough free bouquets: customer orders are waiting for this one.
      toast({ title: e instanceof Error ? e.message : T.saveError, description: "מנהל התפעול ואחראי הלקוחות צריכים לפנות ללקוח עם חלופה.", variant: "error" });
      return false;
    }
  }

  async function addUnordered() {
    if (!adding) return;
    setBusy(true);
    if (await save(adding, 1)) setAdding("");
    setBusy(false);
  }

  if (isForecast) {
    return (
      <Card title="מה הגיע מהספק?">
        <EmptyBlock text="ההזמנה מהספק עוד לא נשלחה. אחרי שהיא נשלחת מתקנים כאן מה הגיע." />
      </Card>
    );
  }

  return (
    <Card title="מה הגיע מהספק?" description="לכל זר: כמה הוזמן, ו־+/− לכמה שהגיע בפועל. אחר כך עוברים לפריקה בדוכנים.">
      {lines.length === 0 ? (
        <EmptyBlock text="אין שורות בהזמנה מהספק השבוע." />
      ) : (
        <ul className="space-y-2">
          {lines.map((l) => (
            <ArrivalRow key={l.product_id} line={l} onSave={save} />
          ))}
        </ul>
      )}
      {missing.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-3">
          <select
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            className="h-12 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-base"
            aria-label="זר שהגיע ולא הוזמן"
          >
            <option value="">+ הגיע משהו שלא הוזמן…</option>
            {missing.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <Button className="h-12" onClick={() => void addUnordered()} disabled={!adding || busy}>
            <Plus className="h-5 w-5" aria-hidden="true" />
            הוספה
          </Button>
        </div>
      )}
    </Card>
  );
}

function ArrivalRow({ line, onSave }: { line: ReceiptLine; onSave: (productId: string, qty: number) => Promise<boolean> }) {
  const got = line.received_qty ?? line.qty;
  const [qty, setQty] = useState(got);
  const [saving, setSaving] = useState(false);
  useEffect(() => setQty(got), [got]);
  const changed = qty !== got;
  const confirmed = line.received_qty !== null && line.received_qty !== undefined;

  return (
    <li className={cn("rounded-lg border p-3", confirmed && !changed && "border-emerald-300 bg-emerald-50/50")}>
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 flex-1 text-base font-semibold">{line.title}</span>
        <span className="text-sm text-muted-foreground">הוזמנו {line.qty}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <QtyStepper value={qty} onChange={setQty} min={0} max={1000} label={`כמה הגיע: ${line.title}`} />
        {qty !== line.qty && (
          <span className={cn("text-sm font-medium", qty < line.qty ? "text-destructive" : "text-emerald-700")}>
            {qty < line.qty ? `חסרים ${line.qty - qty}` : `עודף ${qty - line.qty}`}
          </span>
        )}
        <Button
          className="h-12 ms-auto"
          variant={changed || !confirmed ? "default" : "outline"}
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            await onSave(line.product_id, qty);
            setSaving(false);
          }}
        >
          {saving ? "שומר…" : confirmed && !changed ? "✓ אושר" : "אישור"}
        </Button>
      </div>
    </li>
  );
}
