-- ============================================================
-- 060_order_pay.sql
--
-- עברית:
--   תשלום לעובד לפי הזמנות שהגיעו דרך הקישור האישי שלו:
--   - tracking_links.employee_id: של איזה עובד הקישור (ריק = קישור רגיל).
--   - order_pay: כמה העובד מקבל על כל הזמנה מהאתר שהגיעה דרך הקישור שלו
--     והושלמה. הבעלים קובע לכל עובד בדף השכר (אפשר גם 0). כמו שאר השכר,
--     שינוי חל מהשבוע שבו נשמר ולא משנה שבועות קודמים.
--   אפשר להריץ שוב בלי נזק.
--
-- English:
--   Pay per website order that came through an employee's own tracking link:
--   tracking_links.employee_id, employees.order_pay and
--   employee_pay_history.order_pay (per week, like responsibility_pay).
--   Run after 059. Idempotent.
-- ============================================================

alter table public.tracking_links
  add column if not exists employee_id uuid references public.employees(id) on delete set null;

create index if not exists tracking_links_employee_idx on public.tracking_links (employee_id);

alter table public.employees
  add column if not exists order_pay numeric(10, 2) check (order_pay >= 0);

alter table public.employee_pay_history
  add column if not exists order_pay numeric(10, 2) check (order_pay >= 0);

-- מי שכבר אחראי הזמנות מקבל עכשיו קישור אישי (מי שכבר יש לו קישור - לא נוגעים).
-- Order managers who exist already get their own link now (the app makes it
-- by itself for anyone who gets the role later).
insert into public.tracking_links (name, slug, source, employee_id)
select 'הקישור של ' || e.full_name,
       -- "lev-4821", like the app (own-link.ts ownLinkSlug).
       'lev-' || lpad(((('x' || substr(replace(e.id::text, '-', ''), 1, 6))::bit(24)::int) % 10000)::text, 4, '0'),
       'עובד',
       e.id
from public.employees e
where e.is_active
  and e.deleted_at is null
  and (e.role in ('customer_manager', 'marketing')
       or coalesce(e.roles, '{}') && array['customer_manager', 'marketing']::text[])
  and not exists (select 1 from public.tracking_links t where t.employee_id = e.id)
on conflict (slug) do nothing;
-- אם במקרה שני עובדים קיבלו אותו מספר, השני יקבל קישור כשישמרו אותו בעמוד הצוות.
