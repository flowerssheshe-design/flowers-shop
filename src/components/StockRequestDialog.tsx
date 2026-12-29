"use client";

// "רשימת המתנה" (sold out before Friday) and "לבקש בכל זאת" (Friday) for a
// bouquet that is sold out (docs/stock-plan.md §5.1). A request, not an order:
// no payment. The customer manager checks with the stall and answers on WhatsApp.

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PHONE_PROBLEM_TEXT, phoneProblem } from "@/lib/customer-phone";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PrivacyNotice } from "@/components/legal/PrivacyNotice";
import type { Product } from "@/types";

type PickupPoint = { id: string; name: string };

type Props = {
  product: Product | null;
  onClose: () => void;
  /** This week's Friday. */
  friday: string;
  kind: "waitlist" | "now";
  pickupPoints: PickupPoint[];
  defaultName: string;
  defaultPhone: string;
  /** "להזמין לשישי הבא" instead. */
  onOrderNextFriday?: (p: Product) => void;
};

export function StockRequestDialog({ product, onClose, friday, kind, pickupPoints, defaultName, defaultPhone, onOrderNextFriday }: Props) {
  const [name, setName] = useState(defaultName);
  const [phone, setPhone] = useState(defaultPhone);
  const [qty, setQty] = useState(1);
  const [fulfillment, setFulfillment] = useState<"pickup" | "delivery">("pickup");
  const [stallId, setStallId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!product) return;
    setSent(false);
    setError(null);
    setQty(1);
    setName((v) => v || defaultName);
    setPhone((v) => v || defaultPhone);
  }, [product, defaultName, defaultPhone]);

  const now = kind === "now";
  const phoneIssue = phoneProblem(phone);
  const canSend = name.trim().length >= 2 && phoneIssue === null && qty >= 1 && !busy;

  async function send() {
    if (!product || !canSend) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/stock-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          for_friday: friday,
          product_id: product.id,
          qty,
          customer_name: name.trim(),
          customer_phone: phone.trim(),
          fulfillment,
          stall_id: fulfillment === "pickup" && stallId ? stallId : null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || "שליחת הבקשה נכשלה. נסו שוב.");
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "שליחת הבקשה נכשלה. נסו שוב.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={product !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{now ? "לבקש בכל זאת" : "רשימת המתנה"}{product ? ` · ${product.title}` : ""}</DialogTitle>
        </DialogHeader>
        {sent ? (
          <div className="space-y-3 p-4 text-center text-sm">
            <CheckCircle2 className="mx-auto h-8 w-8 text-primary" aria-hidden="true" />
            <p className="font-medium">קיבלנו את הבקשה</p>
            <p className="text-muted-foreground">
              {now
                ? "נבדוק בדוכנים ונחזור אליכם בוואטסאפ, בדרך כלל תוך 20 דקות. משלמים רק אחרי שאישרנו."
                : "אם יתפנה זר לשישי הזה נחזור אליכם בוואטסאפ. משלמים רק אחרי שאישרנו."}
            </p>
            <Button className="w-full rounded-full" onClick={onClose}>
              סגירה
            </Button>
          </div>
        ) : (
          <div className="space-y-3 p-4 text-sm">
            <p className="text-muted-foreground">
              {now
                ? "הזר אזל לפי המערכת, אבל לפעמים נשאר בדוכן. השאירו פרטים ונבדוק בשבילכם. זו בקשה, לא הזמנה, ואין תשלום עכשיו."
                : "הזר אזל לשישי הזה. השאירו פרטים ונחזור אליכם אם יתפנה. זו בקשה, לא הזמנה, ואין תשלום עכשיו."}
            </p>
            <div className="space-y-1">
              <Label htmlFor="sr-name">שם</Label>
              <Input id="sr-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sr-phone">טלפון (וואטסאפ)</Label>
              <Input id="sr-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" dir="ltr" autoComplete="tel" />
              {phoneIssue && phoneIssue !== "empty" && phone.replace(/\D/g, "").length >= 9 && (
                <p className="text-sm text-destructive">{PHONE_PROBLEM_TEXT[phoneIssue]}</p>
              )}
            </div>
            <div className="flex items-center gap-3">
              <Label htmlFor="sr-qty">כמה זרים</Label>
              <Input
                id="sr-qty"
                type="number"
                min={1}
                max={20}
                value={qty}
                onChange={(e) => setQty(Math.max(1, Math.min(20, Math.trunc(Number(e.target.value) || 1))))}
                className="w-20"
              />
            </div>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="איסוף או משלוח">
              {(["pickup", "delivery"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={fulfillment === f}
                  onClick={() => setFulfillment(f)}
                  className={`min-h-11 rounded-xl border p-2 text-sm font-medium ${
                    fulfillment === f ? "border-primary bg-primary text-primary-foreground" : "border-primary/15 bg-card"
                  }`}
                >
                  {f === "pickup" ? "איסוף עצמי" : "משלוח"}
                </button>
              ))}
            </div>
            {fulfillment === "pickup" && pickupPoints.length > 1 && (
              <select
                className="h-11 w-full rounded-md border bg-background px-3"
                value={stallId}
                onChange={(e) => setStallId(e.target.value)}
                aria-label="מאיזה דוכן"
              >
                <option value="">כל דוכן שנוח</option>
                {pickupPoints.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            {error && <p role="alert" className="rounded-md bg-destructive/10 p-2 text-destructive">{error}</p>}
            <Button className="w-full rounded-full" onClick={() => void send()} disabled={!canSend}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              שליחת הבקשה
            </Button>
            <PrivacyNotice use="request" />
            {product && onOrderNextFriday && (
              <Button variant="ghost" className="w-full" onClick={() => onOrderNextFriday(product)}>
                או להזמין לשישי הבא
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
