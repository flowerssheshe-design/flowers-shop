// Migration 061 (staff screens) may not be run yet: detect it and say so.

export const NEED_061 = "צריך להריץ את מיגרציה 061 כדי לשמור את זה.";

const NAMES = /stall_counts|stall_day_marks|courier_took|supplier_paid|supplier_note/;

/** The error means a table or column from migration 061 is missing. */
export function missing061(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  return ["42P01", "42703", "PGRST205", "PGRST204"].includes(err.code ?? "") || NAMES.test(err.message ?? "");
}
