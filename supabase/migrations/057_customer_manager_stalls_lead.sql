-- ============================================================
-- 057_customer_manager_stalls_lead.sql
--
-- עברית:
--   שלב 4 בתוכנית המלאי (docs/stock-plan.md, סעיף 3):
--   - אחריות חדשה "אחראי לקוחות ואתר" (customer_manager) במקום "שיווק"
--     (marketing). מי שהיה אחראי שיווק הופך לאחראי לקוחות ואתר.
--   - week_assignments: גם "stalls_lead" = "אחראי דוכנים" של שישי (אחד לכל
--     הדוכנים), כמו השליח של השבוע. בלי שורה = מנהל התפעול (ברירת המחדל).
--   אפשר להריץ שוב בלי נזק.
--
-- English:
--   New responsibility customer_manager replaces marketing (existing holders
--   are converted), and the Friday stalls lead per week. Run after 056.
--   Idempotent.
-- ============================================================

alter table public.employees drop constraint if exists employees_role_check;
alter table public.employees drop constraint if exists employees_roles_check;

update public.employees set role = 'customer_manager' where role = 'marketing';
update public.employees set roles = array_replace(roles, 'marketing', 'customer_manager') where 'marketing' = any(roles);

alter table public.employees
  add constraint employees_role_check
  check (role in ('owner', 'ops_manager', 'customer_manager', 'worker'));
alter table public.employees
  add constraint employees_roles_check
  check (roles <@ array['owner', 'ops_manager', 'customer_manager']::text[]);

alter table public.week_assignments drop constraint if exists week_assignments_assignment_check;
alter table public.week_assignments
  add constraint week_assignments_assignment_check
  check (assignment in ('courier', 'stalls_lead'));
