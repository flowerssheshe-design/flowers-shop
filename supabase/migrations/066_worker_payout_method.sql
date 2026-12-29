-- ============================================================
-- 066_worker_payout_method.sql
--
-- עברית: איך כל עובד רוצה לקבל את השכר (ביט, מזומן או אחר). העובד בוחר
--   ב"שלי", והבעלים רואים במסך "לשלם". אפשר להריץ שוב בלי נזק.
-- English: how each worker wants to be paid. Only adds columns; the site works
--   before and after this runs. Run after 065.
-- ============================================================
alter table public.employees add column if not exists payout_method text;
alter table public.employees add column if not exists payout_note text;
alter table public.employees drop constraint if exists employees_payout_method_check;
alter table public.employees add constraint employees_payout_method_check
  check (payout_method is null or payout_method in ('bit', 'cash', 'other'));
comment on column public.employees.payout_method is 'איך העובד רוצה לקבל שכר / how the worker wants to be paid';

-- עברית: שבוע שנסגר זוכר ממה השכר מורכב: תוספת אחריות והזמנות דרך הקישור.
--   ככה הפירוט, וגם ✗ על חלק ממנו, נשארים אחרי הסגירה.
-- English: a closed week keeps the parts of the pay (it only kept the total),
--   and "orders" can be skipped like the other parts.
alter table public.payroll_weeks add column if not exists responsibility_amount numeric(10,2);
alter table public.payroll_weeks add column if not exists orders_count integer;
alter table public.payroll_weeks add column if not exists orders_amount numeric(10,2);
alter table public.payroll_exclusions drop constraint if exists payroll_exclusions_part_check;
alter table public.payroll_exclusions add constraint payroll_exclusions_part_check
  check (part in ('base', 'responsibility', 'orders') or part like 'entry:%');
