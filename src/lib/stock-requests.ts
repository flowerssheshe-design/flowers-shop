// "רשימת המתנה" / "לבקש בכל זאת" (docs/stock-plan.md §5.1): requests without
// payment for a bouquet that is sold out. Table stock_requests (migration 058).

export type StockRequestStatus = "open" | "approved" | "offered" | "declined" | "done";

export const STOCK_REQUEST_STATUSES: StockRequestStatus[] = ["open", "approved", "offered", "declined", "done"];

export const STOCK_REQUEST_STATUS_LABELS: Record<StockRequestStatus, string> = {
  open: "חדשה",
  approved: "אושר, ממתין לתשלום",
  offered: "הוצע זר אחר / שישי הבא",
  declined: "אין, נאמר ללקוח",
  done: "טופל",
};

export type StockRequest = {
  id: string;
  created_at: string;
  kind: "waitlist" | "now";
  for_friday: string;
  product_id: string | null;
  product_title: string;
  qty: number;
  customer_name: string;
  customer_phone: string;
  fulfillment: "pickup" | "delivery";
  stall_id: string | null;
  note: string | null;
  status: StockRequestStatus;
  handled_at: string | null;
};

/** Is this a "the table isn't there yet" error (migration 058 not run)? */
export function missingRequestsTable(error: unknown): boolean {
  const e = error as { message?: string; code?: string } | null;
  return e?.code === "42P01" || e?.code === "PGRST205" || /stock_requests/.test(e?.message ?? "");
}

/** wa.me link with a short opening line for the customer. */
export function requestWhatsAppLink(r: Pick<StockRequest, "customer_phone" | "customer_name" | "product_title" | "kind">): string {
  const digits = r.customer_phone.replace(/\D/g, "");
  const intl = digits.startsWith("0") ? `972${digits.slice(1)}` : digits;
  const text = `היי ${r.customer_name}, כאן "לתת מהלב". לגבי הבקשה ל${r.product_title}: `;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

/** The quick WhatsApp answers to a request (§5.6), one per answer the order manager can give. */
export type RequestReply = "yes" | "other" | "next" | "no";

export const REQUEST_REPLY_LABELS: Record<RequestReply, string> = {
  yes: "יש",
  other: "זר אחר",
  next: "שישי הבא",
  no: "אין",
};

export function requestReplyText(r: Pick<StockRequest, "customer_name" | "product_title" | "qty">, reply: RequestReply): string {
  const hi = `היי ${r.customer_name.split(" ")[0] || r.customer_name}, כאן "לתת מהלב" 🌸`;
  const what = r.qty > 1 ? `${r.qty} × ${r.product_title}` : r.product_title;
  switch (reply) {
    case "yes":
      return `${hi} יש ${what} בשבילך! שומרים לך אותו, אפשר לשלם בביט או בפייבוקס ולשלוח צילום.`;
    case "other":
      return `${hi} ${r.product_title} נגמר, אבל יש זר דומה ויפה באותו מחיר. לשמור לך אותו?`;
    case "next":
      return `${hi} ${r.product_title} נגמר השבוע. לשמור לך אותו לשישי הבא?`;
    case "no":
      return `${hi} מצטערים, ${r.product_title} נגמר השבוע. נשמח לראות אותך בשישי הבא!`;
  }
}

/** wa.me link to a phone, with a ready text. */
export function whatsAppLink(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, "");
  const intl = digits.startsWith("0") ? `972${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

/** A short hello to a regular customer who hasn't ordered this week yet. */
export function regularNudgeText(name: string): string {
  return `היי ${name.split(" ")[0] || name}, כאן "לתת מהלב" 🌸 רצינו לבדוק אם לשמור לך זר לשישי הזה? אפשר להזמין באתר או לענות כאן.`;
}

/** Plan 5.6: after Friday, thanks and an invite for next week ("להזמין שוב", decision 1). */
export function thankYouText(name: string): string {
  return `היי ${name.split(" ")[0] || name}, תודה שהזמנת מ"לתת מהלב" 🌸 מקווים שהזר שימח. רוצה שנשמור לך זר גם לשישי הבא? אפשר להזמין באתר או לענות כאן.`;
}

/** The customers to thank for one week: delivered, approved or archived orders, one line per phone. */
export function thankYouList(orders: { customer_name: string; customer_phone: string; status: string }[]): { name: string; phone: string }[] {
  const seen = new Map<string, { name: string; phone: string }>();
  for (const o of orders) {
    // Past weeks' orders are archived once the week is over.
    if (o.status !== "completed" && o.status !== "approved" && o.status !== "archived") continue;
    const key = (o.customer_phone ?? "").replace(/\D/g, "");
    if (!key || seen.has(key)) continue;
    seen.set(key, { name: o.customer_name, phone: o.customer_phone });
  }
  return [...seen.values()];
}
