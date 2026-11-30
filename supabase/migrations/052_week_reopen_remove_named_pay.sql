-- ============================================================
-- 052_week_reopen_remove_named_pay.sql
--
-- עברית:
--   1. business_weeks.reopened_at: שבוע שנסגר ונפתח מחדש לעריכה. הסגירה
--      האוטומטית לא סוגרת אותו שוב; הוא נסגר רק בלחיצה על "סגור שוב".
--   2. business_weeks.removed_at: שבוע שנמחק מהכסף. הוא לא נספר בדף הכסף
--      ובסיכומים. ההזמנות, המשמרות והשכר לא נמחקים, ואפשר להחזיר אותו.
--   3. payroll_entries.payee_name: תשלום חד-פעמי למישהו בלי חשבון במערכת
--      (רק שם). employee_id נשאר ריק.
--   4. business_weeks.*_adjust: תיקונים ידניים לשבוע (ראו למטה).
--
-- English:
--   reopened_at: a closed week opened again for editing; the automatic close
--   skips it until it is closed again by hand. removed_at: the week is left
--   out of the money pages (nothing is deleted, it can be restored).
--   payee_name: a one-off payment to someone without an account.
--
-- Run after 051. Idempotent.
-- ============================================================

alter table public.business_weeks add column if not exists reopened_at timestamptz null;
alter table public.business_weeks add column if not exists removed_at timestamptz null;

alter table public.payroll_entries add column if not exists payee_name text null;

-- 4. תיקונים ידניים לשבוע (חלון "עריכת שבוע"): סכום שמתווסף (או יורד, אם
--    שלילי) להכנסות, לעלות הספק ולהוצאות של השבוע בדף הכסף, עם הערה.
--    Manual corrections of a week on the money pages (+ or −), with a note.
alter table public.business_weeks add column if not exists revenue_adjust numeric(10,2) not null default 0;
alter table public.business_weeks add column if not exists supplier_adjust numeric(10,2) not null default 0;
alter table public.business_weeks add column if not exists expenses_adjust numeric(10,2) not null default 0;
alter table public.business_weeks add column if not exists adjust_note text null;
