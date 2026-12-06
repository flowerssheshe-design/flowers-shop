import { createAdminClient } from "@/lib/supabase/admin";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { getServerSettings } from "@/lib/settings-server";
import { currentBusinessWeek, type BusinessWeek } from "@/lib/staff/week";
import {
  effectivePhase,
  parseStoreModeSetting,
  resolveStoreMode,
  type StoreMode,
  type StoreModeSetting,
} from "@/lib/staff/owner/store-mode";

export type { StoreMode, StoreModeSetting };

export type StoreModeInfo = {
  /** What the owner chose in settings ('auto' unless overridden). */
  setting: StoreModeSetting;
  /** The mode the store runs in right now. */
  mode: StoreMode;
  week: BusinessWeek;
};

async function readModeSetting(): Promise<StoreModeSetting> {
  if (!SUPABASE_CONFIGURED) return "auto";
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("store_settings")
      .select("value")
      .eq("key", "mode")
      .maybeSingle();
    if (error) {
      console.error("[getStoreMode] Database error:", error);
      return "auto";
    }
    return parseStoreModeSetting(data?.value);
  } catch (e) {
    console.error("[getStoreMode] Unexpected exception:", e);
    return "auto";
  }
}

/** When the current week's supplier order was marked as sent (null = not yet, or unknown). */
async function readSupplierOrderedAt(weekStart: string): Promise<string | null> {
  if (!SUPABASE_CONFIGURED) return null;
  try {
    const { data, error } = await createAdminClient()
      .from("business_weeks")
      .select("supplier_ordered_at")
      .eq("week_start", weekStart)
      .maybeSingle();
    if (error) return null;
    return (data as { supplier_ordered_at?: string | null } | null)?.supplier_ordered_at ?? null;
  } catch {
    return null;
  }
}

/**
 * Store mode plus the business week it was derived from.
 * 'auto' follows the week phase: pre-orders until "נשלח לספק" is pressed (or
 * the fallback supplier-order time passes), then live sale from what was
 * ordered. A manual override in store_settings.mode wins.
 */
export async function getStoreModeInfo(now: Date = new Date()): Promise<StoreModeInfo> {
  const [setting, settings] = await Promise.all([readModeSetting(), getServerSettings()]);
  const timeWeek = currentBusinessWeek(settings, now);
  const orderedAt = timeWeek.phase === "preorder" ? await readSupplierOrderedAt(timeWeek.weekStart) : null;
  const week = { ...timeWeek, phase: effectivePhase(timeWeek.phase, orderedAt) };
  return { setting, mode: resolveStoreMode(setting, week.phase), week };
}

export async function getStoreMode(): Promise<StoreMode> {
  try {
    return (await getStoreModeInfo()).mode;
  } catch (e) {
    console.error("[getStoreMode] Unexpected exception:", e);
    return "preorder";
  }
}

export function isRealtimeMode(mode: StoreMode): boolean {
  return mode === "realtime";
}

export function isPreorderMode(mode: StoreMode): boolean {
  return mode === "preorder";
}
