export type OrderStep = { label: string; done: boolean; active: boolean };
/** What the customer already did on this phone: opened the payment, sent the WhatsApp. */
export type OrderTaps = { paid: boolean; sent: boolean };

/**
 * The progress line on the customer's order page (pure, tested). The customer's
 * own steps turn green when they did them (owner, 2026-12-29); that the shop
 * approved the order is only said once it really did.
 */
export function orderSteps(status: string, paymentMethod: string | undefined, taps: OrderTaps): OrderStep[] {
  const ordered = { label: "הזמנה", done: true, active: false };
  if (status === "cancelled") return [ordered, { label: "בוטלה", done: false, active: true }];
  const ok = status === "approved" || status === "completed" || status === "archived";
  if (paymentMethod === "bit" || paymentMethod === "paybox") {
    // A receipt was sent, so it was paid, also when Bit was opened from elsewhere.
    const paid = ok || taps.paid || taps.sent;
    const sent = ok || taps.sent;
    return [
      ordered,
      { label: "תשלום", done: paid, active: !paid },
      { label: ok ? "אושרה" : "אסמכתה", done: sent, active: paid && !sent },
    ];
  }
  const sent = ok || taps.sent;
  return [
    ordered,
    { label: ok ? "אושרה" : "שליחה", done: sent, active: !sent },
    { label: "תשלום באיסוף", done: status === "completed", active: ok && status !== "completed" },
  ];
}
