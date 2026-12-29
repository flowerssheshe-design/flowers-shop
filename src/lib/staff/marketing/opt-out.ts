import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAll, isMissingSchema } from "./data";
import { isOptOutText } from "./consent";
import { toIntlPhone } from "./segments";

type Admin = ReturnType<typeof createAdminClient>;

/** Fields to save when a customer turns marketing on or off themselves. */
export function consentFields(on: boolean, source: string): Record<string, unknown> {
  return on
    ? { notification_opt_in: true, marketing_consent_at: new Date().toISOString(), marketing_consent_source: source }
    : { notification_opt_in: false, marketing_consent_at: null, marketing_consent_source: null };
}

/** Updates a profile; before migration 063 there are no consent columns, so it saves without them. */
export async function updateProfile(
  admin: Admin,
  id: string,
  fields: Record<string, unknown>,
): Promise<{ error: { message: string } | null }> {
  const first = await admin.from("profiles").update(fields).eq("id", id);
  if (!first.error || !("marketing_consent_at" in fields) || !isMissingSchema(first.error)) return { error: first.error };
  const { marketing_consent_at: _a, marketing_consent_source: _s, ...basic } = fields;
  const second = await admin.from("profiles").update(basic).eq("id", id);
  return { error: second.error };
}

/** Removes the customer's devices from notifications: "no messages" means these too. */
export async function removePushDevices(admin: Admin, userIds: string[]): Promise<void> {
  if (userIds.length === 0) return;
  const { error } = await admin.from("push_subscriptions").delete().in("user_id", userIds);
  if (error && !isMissingSchema(error)) throw new Error(error.message);
}

/** Every profile with this phone stops getting advertisements. Safe to repeat. */
export async function optOutPhone(admin: Admin, phone: string): Promise<number> {
  const target = toIntlPhone(phone);
  if (!target) return 0;
  // Phones are stored as typed ("050-123 4567"), so they are compared here.
  const rows = await fetchAll<{ id: string; phone: string | null }>((a, b) =>
    admin.from("profiles").select("id, phone").not("phone", "is", null).order("id").range(a, b) as never,
  );
  const ids = rows.filter((r) => toIntlPhone(r.phone) === target).map((r) => r.id);
  for (const id of ids) {
    const { error } = await updateProfile(admin, id, consentFields(false, "whatsapp"));
    if (error) throw new Error(error.message);
  }
  await removePushDevices(admin, ids);
  return ids.length;
}

/** Ids of customers who turned marketing off. */
export async function optedOutIds(admin: Admin): Promise<Set<string>> {
  const rows = await fetchAll<{ id: string }>((a, b) =>
    admin.from("profiles").select("id").eq("notification_opt_in", false).order("id").range(a, b) as never,
  );
  return new Set(rows.map((r) => r.id));
}

/**
 * Phones (international digits) that asked for no messages: a profile that
 * turned them off, or anyone who wrote "הסר" in WhatsApp (guests too).
 */
export async function optedOutPhones(admin: Admin, phones: (string | null | undefined)[]): Promise<Set<string>> {
  const wanted = new Set(phones.map((p) => toIntlPhone(p)).filter((p): p is string => !!p));
  const out = new Set<string>();
  if (wanted.size === 0) return out;
  const profiles = await fetchAll<{ phone: string | null }>((a, b) =>
    admin
      .from("profiles")
      .select("phone")
      .eq("notification_opt_in", false)
      .not("phone", "is", null)
      .order("id")
      .range(a, b) as never,
  );
  for (const p of profiles) {
    const phone = toIntlPhone(p.phone);
    if (phone && wanted.has(phone)) out.add(phone);
  }
  const list = Array.from(wanted);
  for (let i = 0; i < list.length; i += 100) {
    const { data, error } = await admin
      .from("whatsapp_messages")
      .select("phone, body")
      .eq("direction", "in")
      .in("phone", list.slice(i, i + 100))
      .order("created_at", { ascending: false })
      .limit(1000);
    if (error) {
      if (isMissingSchema(error)) break; // before migration 054
      throw new Error(error.message);
    }
    for (const m of (data ?? []) as { phone: string; body: string | null }[]) {
      if (isOptOutText(m.body)) out.add(m.phone);
    }
  }
  return out;
}
