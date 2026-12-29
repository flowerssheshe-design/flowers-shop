-- ============================================================
-- מיגרציה 068: "מהלך השבוע" של מנהל התפעול.
--   1. week_tasks: מה צריך לעשות. from_week / to_week: מאיזה שבוע ועד איזה
--      (ריק = כל שבוע). משימה חד פעמית: אותו שבוע בשניהם.
--      הורדה של משימה רק סוגרת את to_week, כדי ששבועות קודמים יישארו נכונים.
--   2. week_task_marks: מה סומן, באיזה שבוע, מתי ועל ידי מי.
--   שתי המשימות הראשונות נכנסות רק אם הטבלה ריקה.
--   הטבלאות זמינות רק לשרת (service role).
--
-- English: the ops manager's weekly checklist and its marks per week.
--   Server-only. Run after 067. Idempotent.
-- ============================================================
create table if not exists public.week_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 120),
  kind text check (kind in ('greetings')),
  from_week date not null,
  to_week date,
  created_by uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.week_task_marks (
  task_id uuid not null references public.week_tasks(id) on delete cascade,
  week_start date not null,
  done_by uuid references public.employees(id) on delete set null,
  done_at timestamptz not null default now(),
  primary key (task_id, week_start)
);

alter table public.week_tasks enable row level security;
alter table public.week_task_marks enable row level security;
revoke all on public.week_tasks from anon, authenticated;
revoke all on public.week_task_marks from anon, authenticated;

insert into public.week_tasks (title, kind, from_week)
select v.title, v.kind, date '2026-12-27'
from (values ('לוודא שיש ציוד לכל הדוכנים', null), ('להכין את הברכות להזמנות', 'greetings')) as v(title, kind)
where not exists (select 1 from public.week_tasks);

notify pgrst, 'reload schema';
