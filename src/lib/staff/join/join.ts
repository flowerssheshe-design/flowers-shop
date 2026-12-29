// Signing up to work at /join: the rules of the form. Pure, shared by the page
// and by /api/join, which checks everything again.

import type { WorkType } from "@/lib/staff/access";
import { normalizePhone } from "@/lib/staff/phone";
import { SHOP_NAME } from "@/lib/shop";

export const JOIN_PATH = "/join";

/** The jobs a person can ask for, in the order they are shown. */
export const JOIN_JOBS: { key: WorkType; label: string; hint: string }[] = [
  { key: "stall_seller", label: "מכירה בדוכן", hint: "בשישי בבוקר" },
  { key: "courier", label: "משלוחים", hint: "עד הבית" },
  { key: "supply_runner", label: "איסוף מהספק", hint: "עם רכב, מוקדם" },
  { key: "folder", label: "פירוק דוכנים", hint: "בסוף היום" },
];

const JOB_KEYS = JOIN_JOBS.map((j) => j.key);

export const PIN_MIN = 4;
export const PIN_MAX = 8;
export const NAME_MAX = 60;

/** Digits only, as long as a code may be. */
export const cleanPin = (v: string) => v.replace(/\D/g, "").slice(0, PIN_MAX);

/** The known jobs of a list, each once, in the usual order. */
export function cleanJobs(list: unknown): WorkType[] {
  const wanted = Array.isArray(list) ? list : [];
  return JOB_KEYS.filter((k) => wanted.includes(k));
}

/** A code anyone would try first: one digit again and again, a run like 1234 or 8765, or part of the phone. */
export function isEasyPin(pin: string, phone: string | null = null): boolean {
  const d = Array.from(pin, Number);
  const steps = d.slice(1).map((x, i) => x - d[i]);
  if ([0, 1, -1].some((step) => steps.every((s) => s === step))) return true;
  return phone !== null && phone.includes(pin);
}

/** A name on one line, without hidden characters (they can turn a line of text around). */
export function cleanName(v: string): string {
  return v
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type JoinField = "name" | "phone" | "jobs" | "pin" | "confirm";
/** The two short steps of the form: who and what, then the code. */
export const JOIN_STEPS: JoinField[][] = [
  ["name", "phone", "jobs"],
  ["pin", "confirm"],
];
export type JoinInput = { full_name?: unknown; phone?: unknown; work_types?: unknown; pin?: unknown; pin_confirm?: unknown };
export type JoinData = { full_name: string; phone: string; work_types: WorkType[]; pin: string };

const text = (v: unknown) => (typeof v === "string" ? v : "");

/** Everything that is missing, by field, in simple words. Empty = ready to send. */
export function joinErrors(input: JoinInput): Partial<Record<JoinField, string>> {
  const out: Partial<Record<JoinField, string>> = {};
  const name = cleanName(text(input.full_name));
  if (name.length < 2 || !/\p{L}/u.test(name)) out.name = "כתבו שם מלא";
  else if (name.length > NAME_MAX) out.name = "השם ארוך מדי";

  const phone = normalizePhone(text(input.phone));
  // Work is arranged by WhatsApp, so a mobile number.
  if (!phone || !/^05\d{8}$/.test(phone)) out.phone = "כתבו מספר נייד, למשל 0501234567";

  if (cleanJobs(input.work_types).length === 0) out.jobs = "בחרו לפחות עבודה אחת";

  const pin = text(input.pin);
  if (!/^\d{4,8}$/.test(pin)) out.pin = "הקוד צריך להיות 4 עד 8 ספרות";
  else if (isEasyPin(pin, phone)) out.pin = "קל מדי לנחש את הקוד הזה. בחרו קוד אחר";
  else if (text(input.pin_confirm) !== pin) out.confirm = "זה לא אותו קוד. הקלידו אותו שוב";
  return out;
}

/** The checked sign-up, or the first thing to fix. */
export function checkJoin(input: JoinInput | null | undefined): { ok: true; data: JoinData } | { ok: false; error: string } {
  const v = input && typeof input === "object" ? input : {};
  const first = Object.values(joinErrors(v))[0];
  if (first) return { ok: false, error: first };
  return {
    ok: true,
    data: {
      full_name: cleanName(text(v.full_name)),
      phone: normalizePhone(text(v.phone))!,
      work_types: cleanJobs(v.work_types),
      pin: text(v.pin),
    },
  };
}

/** "https://site/join". */
export function joinUrl(siteUrl: string): string {
  return `${siteUrl.replace(/\/+$/, "")}${JOIN_PATH}`;
}

/** The ready WhatsApp message the owner sends to someone who wants to work. */
export function joinShareText(siteUrl: string): string {
  return `היי, רוצים לעבוד איתנו בימי שישי ב"${SHOP_NAME}"?\nנרשמים כאן, זה לוקח דקה:\n${joinUrl(siteUrl)}`;
}

/** What the owner may send after approving: how to get in. The code itself is never known here. */
export function approvedText(name: string, siteUrl: string): string {
  const first = name.trim().split(" ")[0];
  return `היי ${first}, אושרת לעבוד ב"${SHOP_NAME}"!\nנכנסים כאן עם הטלפון והקוד שבחרת:\n${siteUrl.replace(/\/+$/, "")}/staff/login`;
}
