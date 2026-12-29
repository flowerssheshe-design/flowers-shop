-- ============================================================
-- 064_friday_signup_requests.sql
--
-- עברית:
--   קובץ בלבד: הבעלים מריץ אותו בעצמו ב-Supabase. אפשר להריץ שוב בלי נזק.
--   הקוד עובד גם לפני שהוא רץ: רק מה שצריך אותו מבקש להריץ אותו.
--   1. stall_day_plan: לכל דוכן בשישי, כמה עודף יש בקופה ומתי סוגרים.
--   2. worker_applications: הרשמה של מי שרוצה לעבוד, עד שהבעלים מאשר.
--   3. work_requests: עובד מבקש לעבוד בשישי מסוים, ובאיזו עבודה.
--   הטבלאות זמינות רק לשרת (service role).
--
-- English:
--   Change float and closing time per stall per Friday, worker sign-ups
--   waiting for the owner, and requests to work a given Friday.
--   Server-only (service role). Run after 063. Idempotent.
-- ============================================================

-- 1. The stall's day: the change in the till and when it closes.
create table if not exists public.stall_day_plan (
  work_date date not null,
  stall_id uuid not null references public.stalls(id) on delete cascade,
  cash_float numeric(10,2) check (cash_float >= 0),
  closes_at time,
  updated_by uuid references public.employees(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (work_date, stall_id)
);

alter table public.stall_day_plan enable row level security;
revoke all on public.stall_day_plan from anon, authenticated;

-- 2. Sign-ups. The code is kept only as a hash and is cleared once decided.
create table if not exists public.worker_applications (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(full_name) between 2 and 80),
  phone text not null,
  work_types text[] not null default '{}'
    check (
      work_types <@ array['stall_seller', 'courier', 'supply_runner', 'folder']::text[]
      and array_position(work_types, null) is null
    ),
  pin_hash text,
  status text not null default 'new' check (status in ('new', 'approved', 'declined')),
  employee_id uuid references public.employees(id) on delete set null,
  decided_by uuid references public.employees(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

-- One waiting sign-up per phone.
create unique index if not exists uq_worker_applications_open_phone
  on public.worker_applications (phone) where status = 'new';
create index if not exists idx_worker_applications_status
  on public.worker_applications (status, created_at desc);

alter table public.worker_applications enable row level security;
revoke all on public.worker_applications from anon, authenticated;

-- 3. "אני יכול לעבוד בשישי".
create table if not exists public.work_requests (
  employee_id uuid not null references public.employees(id) on delete cascade,
  work_date date not null,
  work_types text[] not null default '{}'
    check (
      work_types <@ array['stall_seller', 'courier', 'supply_runner', 'folder']::text[]
      and array_position(work_types, null) is null
    ),
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'cancelled')),
  decided_by uuid references public.employees(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (employee_id, work_date)
);

create index if not exists idx_work_requests_date on public.work_requests (work_date, status);

alter table public.work_requests enable row level security;
revoke all on public.work_requests from anon, authenticated;
