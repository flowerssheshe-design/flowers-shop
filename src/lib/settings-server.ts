import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { SUPABASE_CONFIGURED } from "@/lib/constants";
import { DEFAULTS, type SystemSettings } from "@/lib/useSystemSettings.types";

export type ServerSettings = Required<SystemSettings>;

/** Unwraps `{ value: x }` wrappers some rows were saved with. */
function unwrap(value: unknown): unknown {
  if (value && typeof value === "object" && "value" in (value as Record<string, unknown>)) {
    return unwrap((value as Record<string, unknown>).value);
  }
  return value;
}

function coerce<T>(raw: unknown, fallback: T): T {
  const value = unwrap(raw);
  if (value === null || value === undefined) return fallback;
  if (typeof fallback === "number") {
    const n = typeof value === "string" ? Number(value.trim()) : Number(value);
    if (typeof value === "string" && value.trim() === "") return fallback;
    return (Number.isFinite(n) ? n : fallback) as T;
  }
  if (typeof fallback === "boolean") {
    if (typeof value === "boolean") return value as T;
    if (value === "true") return true as T;
    if (value === "false") return false as T;
    return fallback;
  }
  if (typeof fallback === "string") {
    return (typeof value === "string" ? value : String(value)) as T;
  }
  return value as T;
}

/** Merges raw `system_settings` key/value rows with DEFAULTS. */
export function mergeSettings(rows: { key: string; value: unknown }[] | null | undefined): ServerSettings {
  const raw: Record<string, unknown> = {};
  for (const row of rows ?? []) raw[row.key] = row.value;
  const out = { ...DEFAULTS } as Record<string, unknown>;
  for (const key of Object.keys(DEFAULTS) as (keyof ServerSettings)[]) {
    out[key] = coerce(raw[key], DEFAULTS[key]);
  }
  return out as ServerSettings;
}

/**
 * Reads system settings on the server (service role). Never throws; falls back
 * to DEFAULTS when Supabase is not configured or the query fails.
 */
export async function getServerSettings(): Promise<ServerSettings> {
  if (!SUPABASE_CONFIGURED) return { ...DEFAULTS };
  // Tests mock the DB per case, so they always read fresh.
  if (process.env.NODE_ENV === "test") return { ...(await readServerSettings()) };
  const now = Date.now();
  if (!memo || now - memo.at > SETTINGS_TTL_MS) {
    const entry = { at: now, value: readServerSettings() };
    memo = entry;
    // A failed read (DEFAULTS) is not kept: the next call tries again.
    void entry.value.then((s) => {
      if (s === FAILED && memo === entry) memo = null;
    });
  }
  return { ...(await memo.value) };
}

/**
 * One page or API call asks for the settings several times (the session, the
 * week close, the store mode…), each a full trip to the database. They share
 * one read for a few seconds instead. Saving settings calls
 * invalidateServerSettings(), so this server never shows old values after a save.
 */
const SETTINGS_TTL_MS = 5_000;
let memo: { at: number; value: Promise<ServerSettings> } | null = null;
const FAILED: ServerSettings = { ...DEFAULTS };

/** Call after writing system_settings. */
export function invalidateServerSettings(): void {
  memo = null;
}

async function readServerSettings(): Promise<ServerSettings> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from("system_settings").select("key, value");
    if (error) {
      console.error("getServerSettings error:", error);
      return FAILED;
    }
    return mergeSettings(data as { key: string; value: unknown }[] | null);
  } catch (e) {
    console.error("getServerSettings exception:", e);
    return FAILED;
  }
}
