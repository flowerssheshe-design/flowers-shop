// Is a stall really open right now? (pure, tested)
//
// stalls.is_open stays true when nobody pressed "סגרתי דוכן", so the flag alone
// is not enough to tell customers to come: the stall must also have been opened today.

import { israelDate, israelWeekday } from "@/lib/staff/week";

export type OpenRow = { is_open?: boolean | null; opened_at?: string | null };

export function isOpenNow(s: OpenRow, now: Date = new Date()): boolean {
  if (s.is_open !== true) return false;
  // No opening time saved: believe the flag only on Friday, the selling day.
  if (!s.opened_at) return israelWeekday(now) === 5;
  return israelDate(new Date(s.opened_at)) === israelDate(now);
}
