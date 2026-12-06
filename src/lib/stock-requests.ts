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
