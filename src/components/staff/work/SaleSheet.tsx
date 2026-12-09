"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/components/ui/toaster";
import { Box, Btn, Line, Muted, Sheet, Stepper, ils } from "@/components/staff/ui/kit";
import { api } from "@/lib/staff/work/client";
import { computeSaleTotal } from "@/lib/staff/work/sales";
import { BitPayModal } from "./BitPayModal";
import type { StallProduct } from "./stall-types";

type Method = "cash" | "bit" | "paybox";

const PAY_NAME: Record<Method, string> = { cash: "מזומן", bit: "ביט", paybox: "פייבוקס" };

/** The order id of a sale made in the preview (nothing was saved). */
export const PREVIEW_SALE = "preview";

/** What was just sold, for the "נרשם · ביטול" bar. */
export type JustSold = { orderId: string; text: string };

/** One bouquet in the sale: how many and the price per bouquet (another price = a discount). */
export type CartLine = { product: StallProduct; qty: number; price: string };

export function cartUnit(l: CartLine): number | null {
  const n = Number(l.price);
  return l.price.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 10000 ? n : null;
}

export function cartTotal(lines: CartLine[]): number {
  return computeSaleTotal(lines.map((l) => ({ qty: l.qty, unit_price: cartUnit(l) ?? 0 })));
}

export function cartCount(lines: CartLine[]): number {
  return lines.reduce((a, l) => a + l.qty, 0);
}

/**
 * The sale window: every bouquet the customer takes (tap more tiles to add),
 * how many of each and the price (type another price for a discount), the
 * Bit number and QR to show the customer, then cash / Bit / PayBox.
 * Never blocked by stock: a bouquet in hand is sold.
 */
export function SaleSheet({
  open,
  lines,
  setLines,
  stallId,
  stallName,
  bit,
  canPay = true,
  onClose,
  onSold,
}: {
  open: boolean;
  /** False outside Friday: the sheet is a preview, nothing is sold. */
  canPay?: boolean;
  lines: CartLine[];
  setLines: (fn: (l: CartLine[]) => CartLine[]) => void;
  stallId: string;
  stallName: string;
  bit: { number: string; qr_url: string; group_url?: string };
  onClose: () => void;
  onSold: (sold: JustSold) => void;
}) {
  const { toast } = useToast();
  const [saving, setSaving] = useState<Method | null>(null);
  const [showBit, setShowBit] = useState(false);

  useEffect(() => {
    if (open) {
      setSaving(null);
      setShowBit(false);
    }
  }, [open]);

  if (!open) return null;
  const valid = lines.length > 0 && lines.every((l) => cartUnit(l) !== null && l.qty >= 1);
  const total = valid ? cartTotal(lines) : 0;
  const can = valid && !saving;
  const number = bit.number.trim();
  const showNumber = number && !/^(https?|bit):\/\//.test(number);

  function update(id: string, patch: Partial<CartLine>) {
    setLines((ls) => ls.map((l) => (l.product.id === id ? { ...l, ...patch } : l)));
  }

  async function sell(method: Method) {
    if (!can) return;
    const text = `${lines.map((l) => `${l.qty > 1 ? `${l.qty} × ` : ""}${l.product.title}`).join(", ")} · ${ils(total)}`;
    if (!canPay) {
      // Preview (not Friday): show what happens, save nothing.
      onSold({ orderId: PREVIEW_SALE, text: `${text} · ${PAY_NAME[method]} (תצוגה, לא נשמר)` });
      return;
    }
    setSaving(method);
    try {
      const res = await api<{ order: { id: string } }>("/api/staff/stall/sale", {
        method: "POST",
        json: {
          stall_id: stallId,
          payment_method: method,
          items: lines.map((l) => ({ product_id: l.product.id, qty: l.qty, unit_price: cartUnit(l) ?? 0 })),
        },
      });
      onSold({ orderId: String(res.order.id), text: `${text} · ${PAY_NAME[method]}` });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : "המכירה לא נשמרה", variant: "error" });
      setSaving(null);
    }
  }

  return (
    <Sheet open onClose={onClose} title="מכירה">
      <Box className="py-1">
        {lines.map((l) => {
          const unit = cartUnit(l);
          return (
            <Line key={l.product.id} className="flex-wrap">
              <div className="min-w-0 flex-1">
                <div className="truncate">{l.product.title}</div>
                <label className="flex items-center gap-1 text-sm text-muted-foreground">
                  ₪
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    value={l.price}
                    onChange={(e) => update(l.product.id, { price: e.target.value })}
                    onFocus={(e) => e.target.select()}
                    aria-label={`מחיר לזר: ${l.product.title}`}
                    className="w-14 rounded border border-border bg-transparent text-center tabular-nums text-foreground outline-none [appearance:textfield]"
                  />
                  לזר
                  {unit !== null && unit !== l.product.price_standard && (
                    <span className="line-through">{ils(l.product.price_standard)}</span>
                  )}
                </label>
              </div>
              <Stepper
                label={`כמה: ${l.product.title}`}
                value={l.qty}
                min={0}
                max={50}
                onChange={(n) =>
                  n <= 0 ? setLines((ls) => ls.filter((x) => x.product.id !== l.product.id)) : update(l.product.id, { qty: n })
                }
              />
            </Line>
          );
        })}
      </Box>
      <Muted>כמה מכל זר: כאן. להוספת זר אחר: סוגרים ובוחרים עוד אריח</Muted>
      <div className="flex items-center justify-between text-lg">
        <span>סה&quot;כ</span>
        <b className="text-2xl font-medium tabular-nums">{ils(total)}</b>
      </div>
      <button
        type="button"
        onClick={() => setShowBit(true)}
        className="flex min-h-12 items-center justify-between rounded-[10px] border border-[#00a3a9] px-3.5 text-[#00757a]"
      >
        <span className="font-medium">ברקוד לביט</span>
        {showNumber && (
          <span className="tabular-nums" dir="ltr">
            {number}
          </span>
        )}
      </button>
      {!canPay && <Muted className="text-center">תצוגה: אפשר ללחוץ, שום דבר לא נשמר</Muted>}
      <div className="flex gap-2">
        <Btn disabled={!can} onClick={() => void sell("cash")}>
          {saving === "cash" ? "…" : "מזומן"}
        </Btn>
        <Btn disabled={!can} onClick={() => void sell("bit")}>
          {saving === "bit" ? "…" : "ביט"}
        </Btn>
        <Btn disabled={!can} onClick={() => void sell("paybox")}>
          {saving === "paybox" ? "…" : "פייבוקס"}
        </Btn>
      </div>
      <BitPayModal
        open={showBit}
        onClose={() => setShowBit(false)}
        amount={total}
        bitNumber={bit.number}
        qrUrl={bit.qr_url}
        groupUrl={bit.group_url}
        stallName={stallName}
      />
    </Sheet>
  );
}
