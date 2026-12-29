// Migration 064 (sign-ups and requests to work) may not be run yet: detect it and say so.

export const NEED_064 = "צריך להריץ את מיגרציה 064 כדי לפתוח הרשמה לעבודה ובקשות לשישי.";
/** What a visitor sees on /join before it is run. */
export const JOIN_CLOSED = "ההרשמה עוד לא פתוחה. נסו שוב בעוד כמה ימים.";

/**
 * The error means a table from migration 064 is missing. By error code, or by
 * "does not exist": a refused value also names the table, and is not this.
 */
export function missing064(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  if (["42P01", "PGRST205"].includes(err.code ?? "")) return true;
  const msg = err.message ?? "";
  return /worker_applications|work_requests/.test(msg) && /does not exist|schema cache|could not find/i.test(msg);
}
