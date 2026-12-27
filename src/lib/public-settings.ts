import { DEFAULTS, type SystemSettings } from "@/lib/useSystemSettings.types";

/** Site settings that aren't for customers. */
const PRIVATE_KEYS: (keyof SystemSettings)[] = ["money_start_date"];

/**
 * What /api/admin/settings gives to anyone: the site's own settings, by name.
 * system_settings also holds staff pay and internal rows (pay_defaults,
 * push_reminders…), so a key that isn't listed here is never sent.
 * The database policy in migration 063 lists the same keys.
 */
export const PUBLIC_SETTING_KEYS: string[] = (Object.keys(DEFAULTS) as (keyof SystemSettings)[]).filter(
  (k) => !PRIVATE_KEYS.includes(k),
);

const PUBLIC = new Set(PUBLIC_SETTING_KEYS);

export function publicSettings(rows: { key: string; value: unknown }[] | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const r of rows ?? []) if (PUBLIC.has(r.key)) out[r.key] = r.value;
  return out;
}
