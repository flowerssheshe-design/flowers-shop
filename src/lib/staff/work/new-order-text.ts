// The words of the "new order" notification to the stall (pure, tested).

export type NewOrderInfo = {
  customerName: string;
  items: { title: string; qty: number }[];
  delivery: boolean;
  paid: boolean;
  /** Pays cash at pickup (already approved). */
  cash?: boolean;
};

/** The managers' notification: every website order, any day. */
export function managerOrderPushText(o: NewOrderInfo & { total: string; friday: string | null }): { title: string; body: string } {
  const what = o.items
    .filter((i) => i.qty > 0)
    .map((i) => `${i.title} ×${i.qty}`)
    .join(", ");
  return {
    title: `הזמנה חדשה מהאתר · ${o.total}`,
    body: `${o.customerName}: ${what}. ${o.delivery ? "משלוח" : "איסוף"}${o.friday ? ` לשישי ${o.friday}` : ""}${o.cash ? " · מזומן באיסוף" : " · לבדוק תשלום ולאשר"}`,
  };
}

export function newOrderPushText(o: NewOrderInfo, stallName: string): { title: string; body: string } {
  const what = o.items
    .filter((i) => i.qty > 0)
    .map((i) => `${i.title} ×${i.qty}`)
    .join(", ");
  const how = o.delivery ? "משלוח: השליח לוקח מהדוכן" : "איסוף מהדוכן";
  return {
    title: `הזמנה חדשה ל${stallName}`,
    body: `${o.customerName}: ${what}. ${how}${o.paid ? "" : " · עוד לא שולם"}. שימו בצד.`,
  };
}
