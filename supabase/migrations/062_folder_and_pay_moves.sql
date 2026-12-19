-- ============================================================
-- 062_folder_and_pay_moves.sql
--
-- עברית:
--   קובץ בלבד: הבעלים מריץ אותו בעצמו ב-Supabase. אפשר להריץ שוב בלי נזק.
--   1. "מקפל": עבודה חדשה (folder) ומשמרת חדשה (fold). המקפל עובר בסוף
--      שישי דוכן דוכן, לוקח את המוכר ואת הציוד. כל מי שהוא נהג היום מקבל
--      גם "מקפל" (כברירת מחדל הנהג עושה את שניהם).
--   2. שכר: שורה בשכר יכולה להיות במינוס. כך אפשר להעביר חלק מהשכר לעובד
--      אחר (מינוס לאחד, פלוס לשני) ולסגור שבוע בסכום ששולם בפועל.
--   3. תעריף נפרד למקפל (למשמרת או לשעה). ריק = כמו איסוף מהספק.
--
-- English:
--   New work type 'folder' and shift type 'fold' (end-of-day pickup of
--   sellers and equipment); every current driver also gets 'folder'.
--   payroll_entries.amount may be negative (moves and "settled for less").
--   fold_pay_type / fold_pay_rate: folding's own rate (empty = like pickup).
--   Run after 061.
-- ============================================================

-- 1a. Work types: + folder.
alter table public.employees drop constraint if exists employees_work_types_check;
alter table public.employees
  add constraint employees_work_types_check
  check (
    work_types <@ array['stall_seller', 'courier', 'supply_runner', 'folder']::text[]
    and array_position(work_types, null) is null
  );

-- By default the driver is also the folder.
update public.employees
set work_types = array_append(work_types, 'folder')
where 'supply_runner' = any(work_types)
  and not ('folder' = any(work_types));

-- 1b. Shift types: + fold.
alter table public.shifts drop constraint if exists shifts_shift_type_check;
alter table public.shifts
  add constraint shifts_shift_type_check
  check (shift_type in ('stall', 'courier', 'supply', 'fold'));

-- 2. Pay lines may be negative (never zero).
alter table public.payroll_entries drop constraint if exists payroll_entries_amount_check;
alter table public.payroll_entries
  add constraint payroll_entries_amount_check
  check (amount <> 0);

-- 3. A separate rate for folding (per shift or per hour). Empty = paid like
--    the supplier pickup, as before.
alter table public.employees add column if not exists fold_pay_type text check (fold_pay_type in ('hourly', 'per_shift'));
alter table public.employees add column if not exists fold_pay_rate numeric(10,2) check (fold_pay_rate >= 0);
alter table public.employee_pay_history add column if not exists fold_pay_type text check (fold_pay_type in ('hourly', 'per_shift'));
alter table public.employee_pay_history add column if not exists fold_pay_rate numeric(10,2) check (fold_pay_rate >= 0);
