// Bit / PayBox orders nobody approved yet (pure, tested). They hold bouquets,
// and the site can't know if the customer paid: only the receipt in WhatsApp
// tells. So nothing is cancelled by itself; the managers get a reminder and
// decide: approve, remind the customer, or cancel (the bouquets go back).

import { addDays, israelDate, israelWeekday } from "@/lib/staff/week";

/** How long an order may wait before it counts as late. */
export const UNPAID_AFTER_HOURS = 3;

export type UnpaidRow = { status: string; payment_method?: string | null; created_at: string; for_friday?: string | null };

/** The last day the order still matters: its Friday, or the end of the week it was made in. */
function lastDay(o: UnpaidRow): string {
  if (o.for_friday) return o.for_friday;
  const at = new Date(o.created_at);
  return addDays(israelDate(at), 6 - israelWeekday(at));
}

export function hoursWaiting(createdAt: string, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - new Date(createdAt).getTime()) / 3_600_000));
}

/** Waiting for a payment check for too long, and its Friday hasn't passed. */
export function isLateUnpaid(o: UnpaidRow, now: Date = new Date()): boolean {
  return (
    o.status === "pending_payment" &&
    o.payment_method !== "cash" &&
    hoursWaiting(o.created_at, now) >= UNPAID_AFTER_HOURS &&
    lastDay(o) >= israelDate(now)
  );
}

/** "5 שעות" / "יומיים" / "3 ימים" */
export function waitingLabel(hours: number): string {
  if (hours < 1) return "פחות משעה";
  if (hours === 1) return "שעה";
  if (hours === 2) return "שעתיים";
  if (hours < 24) return `${hours} שעות`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "יום" : days === 2 ? "יומיים" : `${days} ימים`;
}

/**
 * The managers' reminder goes out once a day, from 10:00 (Friday from 8:00),
 * never on Shabbat.
 */
export function unpaidReminderDue(now: { weekday: number; hour: number; date: string }, lastSent: string | null): boolean {
  if (now.weekday === 6) return false;
  return now.hour >= (now.weekday === 5 ? 8 : 10) && now.hour < (now.weekday === 5 ? 15 : 21) && lastSent !== now.date;
}

export function unpaidReminderText(count: number): { title: string; body: string } {
  return {
    title: count === 1 ? "הזמנה אחת מחכה לאישור תשלום" : `${count} הזמנות מחכות לאישור תשלום`,
    body: "הן שומרות זרים במלאי. אפשר לאשר, להזכיר ללקוח או לבטל.",
  };
}

/** The WhatsApp the order manager sends the customer; the link shows the order and how to pay. */
export function payReminderText(name: string, amount: string, link: string | null): string {
  const first = name.trim().split(" ")[0] || name;
  return [
    `היי ${first}, כאן "לתת מהלב" 🌸`,
    `ההזמנה שלך (${amount}) שמורה אצלנו, ועוד לא קיבלנו אסמכתה על התשלום.`,
    link ? `פרטי ההזמנה והתשלום: ${link}` : "",
    "אם כבר שילמת, אפשר לשלוח כאן צילום מסך. אם התחרטת, אפשר פשוט לכתוב כאן ונשחרר את הזרים.",
  ]
    .filter(Boolean)
    .join("\n");
}
