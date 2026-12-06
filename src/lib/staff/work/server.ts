import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerSettings, type ServerSettings } from "@/lib/settings-server";
import { currentBusinessWeek, israelDate, israelWeekday, type BusinessWeek } from "@/lib/staff/week";
import type { StaffEmployee } from "@/lib/staff/session";
import {
  allowedStalls,
  defaultStallId,
  type StallRow,
  type TodayShiftRow,
} from "@/lib/staff/work/stall-access";

export type Admin = ReturnType<typeof createAdminClient>;

export type WorkContext = {
  admin: Admin;
  settings: ServerSettings;
  week: BusinessWeek;
  today: string;
  now: Date;
};

export async function workContext(): Promise<WorkContext> {
  const settings = await getServerSettings();
  const now = new Date();
  return {
    admin: createAdminClient(),
    settings,
    week: currentBusinessWeek(settings, now),
    today: israelDate(now),
    now,
  };
}

export function jsonError(error: string, status = 400) {
  return NextResponse.json({ error }, { status });
}

export async function parseBody<S extends z.ZodTypeAny>(
  req: Request,
  schema: S,
): Promise<{ ok: true; data: z.infer<S> } | { ok: false; response: NextResponse }> {
  const raw = await req.json().catch(() => null);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, response: jsonError("הנתונים שנשלחו לא תקינים. רעננו את הדף ונסו שוב.") };
  }
  return { ok: true, data: parsed.data };
}

/**
 * Stalls this person may work at, and the one to open first. The stalls sell
 * on Friday only, so a stall shift anywhere in the current business week opens
 * the stall screen from the moment the person is scheduled.
 */
export async function stallAccess(
  admin: Admin,
  me: StaffEmployee,
  _today: string,
  /** The current week when the caller already has it (saves loading the settings again). */
  knownWeek?: BusinessWeek,
): Promise<{ stalls: StallRow[]; defaultId: string | null }> {
  const week = knownWeek ?? currentBusinessWeek(await getServerSettings());
  const [{ data: stalls, error: stallsErr }, { data: shifts, error: shiftsErr }] = await Promise.all([
    admin
      .from("stalls")
      .select("id, name, location, is_active, is_open, sort_order")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    admin
      .from("shifts")
      .select("stall_id, shift_type, start_time")
      .eq("employee_id", me.id)
      .gte("work_date", week.weekStart)
      .lte("work_date", week.weekEnd)
      .eq("shift_type", "stall"),
  ]);
  if (stallsErr) throw stallsErr;
  if (shiftsErr) throw shiftsErr;
  const myShifts = (shifts ?? []) as TodayShiftRow[];
  const allowed = allowedStalls(me, (stalls ?? []) as StallRow[], myShifts);
  return { stalls: allowed, defaultId: defaultStallId(allowed, myShifts) };
}

/** The stall if this person is scheduled at it this week (or manages stalls), else null. */
export async function checkStall(
  admin: Admin,
  me: StaffEmployee,
  today: string,
  stallId: string,
  knownWeek?: BusinessWeek,
): Promise<StallRow | null> {
  const { stalls } = await stallAccess(admin, me, today, knownWeek);
  return stalls.find((s) => s.id === stallId) ?? null;
}

/** Atomic change of a stall's stock. Returns the new stock, or null when it would go negative. */
export async function stallAdjust(
  admin: Admin,
  stallId: string,
  productId: string,
  delta: number,
): Promise<number | null> {
  const { data, error } = await admin.rpc("stall_stock_adjust", {
    p_stall: stallId,
    p_product: productId,
    p_delta: delta,
  });
  if (error) throw error;
  return data === null || data === undefined ? null : Number(data);
}

/**
 * Takes up to `qty` units off a stall's stock and returns how many it took
 * (never below zero). The stall never blocks a sale: the rest is "beyond the list".
 */
export async function stallTakeUpTo(admin: Admin, stallId: string, productId: string, qty: number): Promise<number> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await admin
      .from("stall_inventory")
      .select("stock")
      .eq("stall_id", stallId)
      .eq("product_id", productId)
      .maybeSingle();
    if (error) throw error;
    const take = Math.min(qty, Math.max(0, Number(data?.stock) || 0));
    if (take <= 0) return 0;
    // Null = someone else took stock in between; read again.
    if ((await stallAdjust(admin, stallId, productId, -take)) !== null) return take;
  }
  return 0;
}

/** Same for the general stock (`inventory.live_stock_count`). */
export async function generalTakeUpTo(admin: Admin, productId: string, qty: number): Promise<number> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await admin
      .from("inventory")
      .select("live_stock_count")
      .eq("product_id", productId)
      .maybeSingle();
    if (error) throw error;
    const take = Math.min(qty, Math.max(0, Number(data?.live_stock_count) || 0));
    if (take <= 0) return 0;
    const { data: after, error: decErr } = await admin.rpc("decrement_inventory", { p_product_id: productId, p_qty: take });
    if (decErr) throw decErr;
    if (after !== null && after !== undefined) return take;
  }
  return 0;
}

export const NO_STALL_ACCESS = "לא שובצת לדוכן הזה השבוע";

/** The stalls sell on Friday only (Israel time, from Friday morning). */
export function canSellNow(now: Date = new Date()): boolean {
  return israelWeekday(now) === 5;
}

export const SALES_CLOSED = "המכירה בדוכן נפתחת ביום שישי בבוקר.";
