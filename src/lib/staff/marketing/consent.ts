// Marketing messages and consent (סעיף 30א לחוק התקשורת). Pure logic, no DB.
//
// Who may get an advertisement: a customer who ticked the box themselves
// (marketing_consent_at, migration 063), or one who bought here, was told
// about messages and didn't refuse. Older sign-ups came from a box that was
// already ticked, so on their own they are not proof of consent.
//
// What an advertisement must carry: the word "פרסומת" first, who sends it
// (name, address, contact) and a simple way to stop.

import { SHOP_NAME } from "@/lib/shop";

/** May this customer get an advertisement? */
export function hasMarketingConsent(c: {
  optIn: boolean | null | undefined;
  consentAt?: string | null;
  orderCount: number;
}): boolean {
  if (c.optIn !== true) return false;
  return !!c.consentAt || c.orderCount > 0;
}

const OPT_OUT_EXACT = new Set([
  "הסר",
  "הסירו",
  "הסרה",
  "להסיר",
  "להסרה",
  "תסירו",
  "תסיר",
  "תסירי",
  "stop",
  "unsubscribe",
  "remove",
  "stop promotions",
  "עצור",
  "די להודעות",
]);

const OPT_OUT_PHRASES = [
  /^(אנא |נא |בבקשה |היי |שלום )*(הסר|הסירו|הסירי|תסירו|תסיר|תסירי|להסיר)( אותי| אותנו| את המספר| מהרשימה| מרשימ| מהתפוצה| בבקשה|$)/,
  /(לא רוצ(ה|ים|ות)|לא מעוני(ין|ן|ינת|נת|ינים|ינות)) (יותר )?(לקבל|ב)\s*(יותר )?(הודעות|פרסומות|פרסומים|דיוור|עדכונים)/,
  /(תפסיקו|הפסיקו|להפסיק|אל תשלחו|לא לשלוח)( לי)?( לשלוח)?( לי)?( יותר)? ?(הודעות|פרסומות|פרסומים|דיוור)/,
];

/**
 * "הסר" and the like. An unclear text ("ביטול" may mean an order, "להסיר את
 * הפתק מהזר" is about the bouquet) is left for a person to read.
 */
export function isOptOutText(text: string | null | undefined): boolean {
  const t = (text ?? "")
    .normalize("NFKC")
    .replace(/[\u200e\u200f\u202a-\u202e]/g, "")
    .replace(/["'“”׳״.,!?:;()*_-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!t || t.length > 120) return false;
  if (OPT_OUT_EXACT.has(t)) return true;
  return OPT_OUT_PHRASES.some((re) => re.test(t));
}

export const AD_WORD = "פרסומת";

const startsWithAdWord = (text: string) => /^[^\p{L}\p{N}]*פרסומת/u.test(text);

/** Push title with the word "פרסומת" first. */
export function adTitle(title: string): string {
  return startsWithAdWord(title) ? title : `${AD_WORD} | ${title}`;
}

export type AdSender = { address: string; phone: string; site: string };

/** A free-text advertisement as it is really sent: label, text, sender, and how to stop. */
export function wrapAdText(body: string, sender: AdSender): string {
  const text = body.trim();
  if (!text) return "";
  const head = startsWithAdWord(text) ? text : `${AD_WORD}\n${text}`;
  return [
    head,
    "",
    [SHOP_NAME, sender.address, sender.phone].filter((x) => x?.trim()).join(", "),
    `להסרה: השיבו "הסר" או ${sender.site}/privacy#messages`,
  ].join("\n");
}

/**
 * A template approved in Meta goes out exactly as approved, so nothing can be
 * added to it: what is missing from its text? (Empty = fine to send.)
 */
export function missingAdParts(body: string, sender: Pick<AdSender, "address" | "phone">): string[] {
  const missing: string[] = [];
  if (!startsWithAdWord(body)) missing.push(`המילה "${AD_WORD}" בתחילת ההודעה`);
  if (!body.includes("לתת מהלב")) missing.push("שם העסק");
  const addressWords = sender.address.match(/\p{L}{3,}/gu) ?? [];
  if (addressWords.length > 0 && !addressWords.some((w) => body.includes(w))) missing.push("כתובת העסק");
  const phone = sender.phone.replace(/\D/g, "").slice(-9);
  if (phone && !body.replace(/\D/g, "").includes(phone)) missing.push("טלפון העסק");
  if (!/הסר/.test(body)) missing.push('איך מסירים (למשל: להסרה השיבו "הסר")');
  return missing;
}

export function missingAdError(missing: string[]): string {
  return `אי אפשר לשלוח את התבנית כפרסומת. לפי חוק הספאם חסרים בה: ${missing.join(", ")}. צריך לעדכן את הנוסח כאן וגם ב-Meta.`;
}

/**
 * Notifications: customers who had already turned marketing off before the
 * opt-out also removed their devices. Turning notifications on after this date
 * is a new, separate choice.
 */
export const PUSH_LEGACY_CUTOFF = "2026-12-28T00:00:00.000Z";

export function pushAllowed(
  sub: { user_id?: string | null; created_at?: string | null },
  optedOut: ReadonlySet<string>,
): boolean {
  if (!sub.user_id || !optedOut.has(sub.user_id)) return true;
  return !!sub.created_at && Date.parse(sub.created_at) >= Date.parse(PUSH_LEGACY_CUTOFF);
}
