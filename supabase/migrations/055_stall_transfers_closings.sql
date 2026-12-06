-- ============================================================
-- 055_stall_transfers_closings.sql
--
-- עברית:
--   שלב 2 בתוכנית המלאי (docs/stock-plan.md):
--   - stall_transfers: "רישום העברה" של זרים מדוכן לדוכן בשישי, ברגע ההעברה.
--   - stall_closings: "סגירת שישי" של אחראי הדוכנים, שורה לכל דוכן לכל שישי:
--     מזומן שנספר מול מזומן צפוי, הסבר לפער, ולכל זר: הורד / נמכר / נתרם / פער.
--   "הורדתי" של הנהג נשמר בטבלה הקיימת stall_distributions (מיגרציה 035).
--   הטבלאות זמינות רק לשרת (service role). אפשר להריץ שוב בלי נזק.
--
-- English:
--   Stock plan phase 2: stall-to-stall transfers and the Friday closing per
--   stall. The driver's "dropped" uses the existing stall_distributions table.
--   Server-only (service role). Run after 054. Idempotent.
-- ============================================================

create table if not exists public.stall_transfers (
  id uuid primary key default gen_random_uuid(),
  work_date date not null,
  from_stall_id uuid not null references public.stalls(id) on delete cascade,
  to_stall_id uuid not null references public.stalls(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  qty int not null check (qty > 0),
  employee_id uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now(),
  check (from_stall_id <> to_stall_id)
);

create index if not exists idx_stall_transfers_date on public.stall_transfers(work_date);

create table if not exists public.stall_closings (
  work_date date not null,
  stall_id uuid not null references public.stalls(id) on delete cascade,
  -- [{ product_id, dropped, transfers_in, transfers_out, sold, orders, donated, gap }]
  lines jsonb not null default '[]'::jsonb,
  donated_total int not null default 0 check (donated_total >= 0),
  gap_total int not null default 0,
  gap_note text,
  cash_expected numeric(10,2) not null default 0,
  cash_counted numeric(10,2) check (cash_counted >= 0),
  closed_by uuid references public.employees(id) on delete set null,
  closed_at timestamptz not null default now(),
  primary key (work_date, stall_id)
);

alter table public.stall_transfers enable row level security;
alter table public.stall_closings enable row level security;

revoke all on public.stall_transfers from anon, authenticated;
revoke all on public.stall_closings from anon, authenticated;
