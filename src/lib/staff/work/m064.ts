// Migration 064 (stall_day_plan: the change in the till and the closing time per
// stall) may not be run yet: detect it, say so in one line, and go on without it.

export const NEED_064 = "עודף ושעת סגירה יישמרו אחרי שהבעלים יריץ את מיגרציה 064.";

export function missing064(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  return ["42P01", "PGRST205"].includes(err.code ?? "") || /stall_day_plan/.test(err.message ?? "");
}
