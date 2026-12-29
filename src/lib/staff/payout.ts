// How a worker wants to get their pay (migration 066): chosen by the worker in
// "אזור אישי", seen by the owners where they pay.

export type PayoutMethod = "bit" | "cash" | "other";
export type Payout = { method: PayoutMethod | null; note: string | null };

export const PAYOUT_LABELS: Record<PayoutMethod, string> = { bit: "ביט", cash: "מזומן", other: "אחר" };
export const PAYOUT_NOTE_MAX = 80;

export function readPayout(row: { payout_method?: unknown; payout_note?: unknown } | null | undefined): Payout {
  const m = row?.payout_method;
  const method = m === "bit" || m === "cash" || m === "other" ? m : null;
  const note = method === "other" && typeof row?.payout_note === "string" ? row.payout_note.trim() : "";
  return { method, note: note || null };
}

/** "ביט", or what the worker wrote for "אחר". Null when not chosen. */
export function payoutText(p: Payout | null | undefined): string | null {
  if (!p?.method) return null;
  return p.method === "other" && p.note ? p.note : PAYOUT_LABELS[p.method];
}
