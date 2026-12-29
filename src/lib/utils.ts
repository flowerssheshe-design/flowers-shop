import { cleanPhone } from "@/lib/customer-phone";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatILS(value: number | null | undefined): string {
  return new Intl.NumberFormat("he-IL", {
    style: "currency",
    currency: "ILS",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format((value as number) || 0);
}

export function calculateMemberPrice(
  standardPrice: number,
  discountPercent = 10,
): number {
  return Math.round((standardPrice * (100 - discountPercent)) / 100);
}

export function calculateDiscountAmount(
  standardPrice: number,
  discountPercent = 10,
): number {
  return Math.round((standardPrice * discountPercent) / 100);
}

export function formatPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("972")) return "0" + digits.slice(3);
  return digits;
}

export function buildWhatsAppLink(
  phone: string,
  message: string,
): string {
  let cleaned = cleanPhone(phone) ?? phone.replace(/\D/g, "");
  // wa.me needs the international form: an Israeli 05x number becomes 9725x.
  if (cleaned.startsWith("0")) cleaned = `972${cleaned.slice(1)}`;
  return `https://wa.me/${cleaned}?text=${encodeURIComponent(message)}`;
}

export function isBitUrl(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("bit://")
  );
}

export function buildBitLink(
  bitValue: string,
  amount: number,
  note: string,
): string {
  const trimmed = bitValue.trim();
  
  if (isBitUrl(trimmed)) {
    const url = new URL(trimmed);
    url.searchParams.set("amount", amount.toFixed(2));
    if (note) {
      url.searchParams.set("note", note);
    }
    return url.toString();
  }
  
  const cleaned = trimmed.replace(/\D/g, "");
  const normalized = cleaned.startsWith("972")
    ? cleaned
    : cleaned.startsWith("0")
      ? "972" + cleaned.slice(1)
      : cleaned;
  const params = new URLSearchParams({
    phone: normalized,
    amount: amount.toFixed(2),
    note,
  });
  return `bit://pay?${params.toString()}`;
}

export function normalizeWhatsAppRecipient(
  phone: string | null | undefined,
): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return null;
  if (digits.startsWith("0")) return "972" + digits.slice(1);
  return digits;
}

export function generateUUID(): string {
  if (typeof window !== "undefined" && window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  // Safe fallback for HTTP / non-secure contexts (e.g. local network IP)
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Direct stall / walk-up sales created via the stall sale endpoint are
 * indistinguishable from online pickup orders by delivery_type alone.
 * They are identified by their notes containing "מכירה בדוכן" or by the
 * placeholder customer name "לקוח דוכן" (the same discriminator used by
 * the weekly reset / archive sweep logic).
 */
export function isStallSaleOrder(order: {
  notes?: string | null;
  customer_name?: string | null;
}): boolean {
  const notes = typeof order.notes === "string" ? order.notes : "";
  const customerName =
    typeof order.customer_name === "string" ? order.customer_name : "";
  return notes.includes("מכירה בדוכן") || customerName.trim() === "לקוח דוכן";
}