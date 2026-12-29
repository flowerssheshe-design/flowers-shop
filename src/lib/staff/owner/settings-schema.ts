// Validation for the owner settings page (/api/staff/settings).
import { z } from "zod";
import { cleanPhone, tidyPhone } from "@/lib/customer-phone";

const time = z.string().trim().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, "שעה בפורמט HH:MM, למשל 12:00");
const optionalTime = z.union([time, z.literal("")]);
const text = (max: number) => z.string().trim().max(max);
const phone = (max: number) => text(max).transform(tidyPhone);
// WhatsApp links need the international form: 972501234567.
const whatsappPhone = text(40).transform((v) => cleanPhone(v)?.replace(/^0/, "972") ?? v);
const day = z.number().int().min(0).max(6);

export const SettingsSchema = z
  .object({
    // money and discounts
    delivery_fee: z.number().min(0).max(1000),
    member_discount_percent: z.number().min(0).max(100),
    club_discount_threshold: z.number().int().min(0).max(1000),
    // week and supplier order
    supplier_order_day: day,
    supplier_order_time: time,
    week_close_day: day,
    week_close_time: time,
    preorder_deadline: optionalTime,
    same_day_deadline: optionalTime,
    // stalls
    stall_hours: text(200),
    money_start_date: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "תאריך לא תקין"), z.literal("")]),
    stall_bit_number: phone(40),
    stall_bit_qr_url: z.union([z.string().trim().url().max(1000), z.literal("")]),
    is_stall_open: z.boolean(),
    // pickup and delivery
    pickup_address: text(300),
    pickup_instructions: text(1000),
    pickup_hours: text(200),
    business_hours: text(300),
    friday_delivery: z.boolean(),
    friday_pickup: z.boolean(),
    // contact and payment
    business_legal_name: text(100),
    business_id_number: z.union([z.string().trim().regex(/^\d{8,9}$/, "מספר עוסק: 8 או 9 ספרות"), z.literal("")]),
    business_phone: phone(40),
    contact_phone: phone(40),
    whatsapp_number: whatsappPhone,
    business_email: z.union([z.string().trim().email().max(200), z.literal("")]),
    bit_number: phone(40),
    order_approval_phone: phone(40),
    bit_group_url: z.union([z.string().trim().url().max(1000), z.literal("")]),
    paybox_number: phone(40),
    // banner
    announcement_banner_text: text(500),
  })
  .partial()
  .strict();

export type SettingsInput = z.infer<typeof SettingsSchema>;

export const SettingsPostSchema = z.object({
  settings: SettingsSchema.optional(),
  store_mode: z.enum(["auto", "preorder", "realtime"]).optional(),
});

/** The week must close after the supplier order (both counted from Sunday). */
export function weekTimesValid(s: {
  supplier_order_day: number;
  supplier_order_time: string;
  week_close_day: number;
  week_close_time: string;
}): boolean {
  const m = (t: string) => {
    const [h, mm] = t.split(":").map(Number);
    return h * 60 + mm;
  };
  return s.week_close_day * 1440 + m(s.week_close_time) > s.supplier_order_day * 1440 + m(s.supplier_order_time);
}
