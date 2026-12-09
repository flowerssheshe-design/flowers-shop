"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/components/ui/toaster";
import { Box, Btn, Sheet, Stepper, ils } from "@/components/staff/ui/kit";
import { api } from "@/lib/staff/work/client";
import { computeSaleTotal } from "@/lib/staff/work/sales";
import { BitPayModal } from "./BitPayModal";
import type { StallProduct } from "./stall-types";

type Method = "cash" | "bit" | "paybox";

/** What was just sold, for the "נרשם · ביטול" bar. */
export type JustSold = { orderId: string; text: string };

/**
 * The sale window (demo board "מוכר", 3): how many, price per bouquet (type
 * another price for a discount), then cash / Bit / PayBox. Never blocked by
 * stock: a bouquet in hand is sold.
 */
export function SaleSheet({
  product,
  stallId,
  stallName,
  bit,
  onClose,
  onSold,
}: {
  product: StallProduct | null;
  stallId: string;
  stallName: string;
  bit: { number: string; qr_url: string; group_url?: string };
  onClose: () => void;
  onSold: (sold: JustSold) => void;
}) {
  const { toast } = useToast();
  const [qty, setQty] = useState(1);
  const [price, setPrice] = useState("");
  const [saving, setSaving] = useState<Method | null>(null);
  const [showBit, setShowBit] = useState(false);

  useEffect(() => {
    if (!product) return;
    setQty(1);
    setPrice(String(product.price_standard));
    setSaving(null);
    setShowBit(false);
  }, [product]);

  if (!product) return null;
  const unit = Number(price);
  const valid = price.trim() !== "" && Number.isFinite(unit) && unit >= 0 && unit <= 10000;
  const total = valid ? computeSaleTotal([{ qty, unit_price: unit }]) : 0;
  const can = valid && qty >= 1 && !saving;
  const hasQr = !!(bit.qr_url || bit.group_url);

  async function sell(method: Method) {
    if (!product || !can) return;
    setSaving(method);
    try {
      const res = await api<{ order: { id: string } }>("/api/staff/stall/sale", {
        method: "POST",
        json: { stall_id: stallId, payment_method: method, items: [{ product_id: product.id, qty, unit_price: unit }] },
      });
      onSold({ orderId: String(res.order.id), text: `${qty > 1 ? `${qty} × ` : ""}${product.title} · ${ils(total)}` });
      onClose();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : "המכירה לא נשמרה", variant: "error" });
      setSaving(null);
    }
  }

  return (
    <Sheet open onClose={onClose} title={product.title}>
      <Box className="flex items-center justify-between">
        <span>כמה</span>
        <Stepper big label="כמה" value={qty} min={1} max={50} onChange={setQty} />
      </Box>
      <Box className="flex items-center justify-between gap-2">
        <label htmlFor="sale-price">מחיר לזר</label>
        <span className="flex items-center gap-2 text-lg font-medium">
          <span className="flex items-center">
            ₪
            <input
              id="sale-price"
              type="number"
              inputMode="decimal"
              min={0}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              onFocus={(e) => e.target.select()}
              className="w-16 bg-transparent text-center tabular-nums outline-none [appearance:textfield]"
            />
          </span>
          {valid && unit !== product.price_standard && (
            <span className="text-sm font-normal text-muted-foreground line-through">{ils(product.price_standard)}</span>
          )}
        </span>
      </Box>
      <div className="flex items-center justify-between text-lg">
        <span>סה&quot;כ</span>
        <b className="font-medium tabular-nums">{ils(total)}</b>
      </div>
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
      {hasQr && (
        <button type="button" onClick={() => setShowBit(true)} className="min-h-11 text-sm underline underline-offset-2">
          QR לתשלום בביט
        </button>
      )}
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
