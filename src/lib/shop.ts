// The shop's identity and the texts every customer page must agree on
// (footer, terms, order page). Pure: usable on the server and in the browser.
import { cleanPhone } from "@/lib/customer-phone";
import type { SystemSettings } from "@/lib/useSystemSettings.types";

/** The shop's public name, as customers know it. */
export const SHOP_NAME = "לתת מהלב - פרחים בכל שישי";

export const TERMS_PATH = "/terms";
/** The cancellation section of the terms. */
export const CANCEL_PATH = "/terms#cancel";
export const PRIVACY_PATH = "/privacy";
/** Turning marketing messages off. */
export const MESSAGES_PATH = "/privacy#messages";
export const ACCESSIBILITY_PATH = "/accessibility";

/** When the texts of the legal pages last changed. Update together with them. */
export const LEGAL_UPDATED = "27 בדצמבר 2026";

/** How to cancel, in short: the order page and the terms. Legal basis: סעיפים 14ג, 14ה, 14ט לחוק הגנת הצרכן. */
export const CANCEL_TEXT = {
  title: "ביטול הזמנה",
  how: "רוצים לבטל? שלחו לנו וואטסאפ או אימייל, או התקשרו, עם השם ומספר ההזמנה.",
  pending: "הזמנה שעוד לא אושרה אפשר לבטל בלי עלות. אם כבר שילמתם, נחזיר את הכסף.",
  approved:
    "הזמנה שכבר אושרה: פנו אלינו כמה שיותר מוקדם. פרחים הם מוצר שמתקלקל מהר, ולכן אחרי שהתחלנו להכין את הזר לא תמיד אפשר לבטל. נבדוק כל בקשה, ואם הביטול יאושר נחזיר את הכסף.",
  problem: "הזר לא הגיע, הגיע פגום או שונה ממה שהזמנתם? ספרו לנו, ותוכלו לבטל ולקבל את כל הכסף בחזרה בתוך 14 יום, בלי דמי ביטול.",
} as const;

/** "05-32455705" → "053-2455705": a phone as people read it. Anything unusual stays as typed. */
export function formatPhone(raw: string | null | undefined): string {
  const digits = cleanPhone(raw) ?? (raw ?? "").replace(/\D/g, "");
  if (digits.length === 9 && digits.startsWith("0")) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
  if (digits.length === 10 && digits.startsWith("0")) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  if (digits.length === 12 && digits.startsWith("972")) return `0${digits.slice(3, 5)}-${digits.slice(5)}`;
  return (raw ?? "").trim();
}

/** "נחל צין 37,ירוחם(ליד הסופר)" → "נחל צין 37, ירוחם (ליד הסופר)": the address as typed, with tidy spaces. */
export function formatAddress(raw: string | null | undefined): string {
  return (raw ?? "").replace(/\s*,\s*/g, ", ").replace(/\s*\(\s*/g, " (").replace(/\s+/g, " ").trim();
}

/** Every word of `address` is already in `text`: no need to show it twice. */
export function mentions(text: string, address: string): boolean {
  const words = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const have = new Set(words(text));
  const need = words(address);
  return need.length > 0 && need.every((w) => have.has(w));
}

export type SellerDetail = { label: string; value: string; href?: string; ltr?: boolean };

/** Who the customer is buying from. A detail the owner hasn't filled in isn't shown. */
export function sellerDetails(s: SystemSettings): SellerDetail[] {
  const out: SellerDetail[] = [{ label: "שם העסק", value: SHOP_NAME }];
  const add = (label: string, value: string | undefined, extra: Partial<SellerDetail> = {}) => {
    if (value?.trim()) out.push({ label, value: value.trim(), ...extra });
  };
  add("בעל העסק", s.business_legal_name);
  add("מספר עוסק", s.business_id_number, { ltr: true });
  add("כתובת", formatAddress(s.pickup_address));
  const phone = formatPhone(s.business_phone);
  add("טלפון", phone, { href: `tel:${phone.replace(/[^\d+]/g, "")}`, ltr: true });
  add("אימייל", s.business_email, { href: `mailto:${s.business_email?.trim()}`, ltr: true });
  return out;
}

export type CancelLink = { kind: "whatsapp" | "phone" | "email"; label: string; href: string };

/** Ready-made ways to ask for a cancellation, for the ways the shop really has. */
export function cancelLinks(s: SystemSettings, orderNumber?: string | null): CancelLink[] {
  const text = orderNumber
    ? `שלום, אני מבקש/ת לבטל את הזמנה מספר ${orderNumber}. השם בהזמנה: `
    : "שלום, אני מבקש/ת לבטל הזמנה. השם בהזמנה: , מספר ההזמנה: ";
  const out: CancelLink[] = [];
  const digits = (s.order_approval_phone?.trim() || s.whatsapp_number || "").replace(/\D/g, "");
  const intl = digits.startsWith("0") ? `972${digits.slice(1)}` : digits;
  // 972500000000 is the placeholder from before the owner filled in a number.
  if (intl.length >= 11 && intl !== "972500000000") {
    out.push({ kind: "whatsapp", label: "ביטול בוואטסאפ", href: `https://wa.me/${intl}?text=${encodeURIComponent(text)}` });
  }
  const phone = formatPhone(s.business_phone);
  if (phone) out.push({ kind: "phone", label: `ביטול בטלפון ${phone}`, href: `tel:${phone.replace(/[^\d+]/g, "")}` });
  const email = s.business_email?.trim();
  if (email) {
    out.push({
      kind: "email",
      label: "ביטול באימייל",
      href: `mailto:${email}?subject=${encodeURIComponent("ביטול הזמנה")}&body=${encodeURIComponent(text)}`,
    });
  }
  return out;
}
