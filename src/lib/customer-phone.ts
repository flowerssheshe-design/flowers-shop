// One place that understands a typed phone, however it is written: 050-123 4567,
// (050) 1234567, +972 50-123-4567 as copied from WhatsApp, 972501234567, 00972…,
// or without the first zero. It is kept as local digits: "0501234567".
// Israeli mobiles and 07x numbers have 10 digits, landlines 9.

export type PhoneProblem = "empty" | "short" | "long" | "invalid";

/** Without the invisible direction marks that come along when copying a number. */
const typed = (raw: string | null | undefined) => (raw ?? "").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "").trim();

function localDigits(s: string): string {
  const d = s.replace(/\D/g, "");
  if (/^(00)?972/.test(d)) return `0${d.replace(/^(00)?9720?/, "")}`;
  return /^5\d{8}$/.test(d) ? `0${d}` : d;
}

/** Why the number can't be used, or null when it is fine. */
export function phoneProblem(raw: string | null | undefined): PhoneProblem | null {
  const s = typed(raw);
  if (!s) return "empty";
  if (/[^\d\s()+./\-\u2010-\u2015\u05be]/.test(s)) return "invalid";
  const d = localDigits(s);
  if (!d.startsWith("0") || (s.startsWith("+") && !/^\+\s*972/.test(s))) return "invalid";
  const want = /^0[57]/.test(d) ? 10 : 9;
  if (d.length < want) return "short";
  if (d.length > want) return "long";
  return /^0(5\d{8}|7\d{8}|[23489]\d{7})$/.test(d) ? null : "invalid";
}

export const PHONE_PROBLEM_TEXT: Record<Exclude<PhoneProblem, "empty">, string> = {
  short: "חסרות ספרות במספר",
  long: "יש יותר מדי ספרות במספר",
  invalid: "המספר לא תקין",
};

/** "+972 50-123-4567" → "0501234567"; null when it isn't an Israeli number. */
export function cleanPhone(raw: string | null | undefined): string | null {
  return phoneProblem(raw) === null ? localDigits(typed(raw)) : null;
}

/** For the staff's own fields: tidied when it is a known number, otherwise kept as typed (a number abroad, a payment link). */
export function tidyPhone(raw: string): string {
  return cleanPhone(raw) ?? typed(raw);
}

/** The same customer, however the number was written. */
export function phoneKey(raw: string | null | undefined): string {
  return cleanPhone(raw) ?? (raw ?? "").replace(/\D/g, "");
}

/** Searching by phone: part of a number, or a whole one in any style. */
export function phoneMatches(phone: string | null | undefined, query: string): boolean {
  const q = query.replace(/\D/g, "");
  if (q.length < 3) return false;
  const key = phoneKey(phone);
  if (key.includes(q)) return true;
  const local = localDigits(q);
  return q.length >= 6 && local !== q && key.includes(local);
}
