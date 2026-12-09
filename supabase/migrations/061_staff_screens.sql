-- ============================================================
-- 061_staff_screens.sql
--
-- עברית:
--   מסכי העובדים החדשים (docs/staff-screens-build-plan.md). קובץ בלבד:
--   הבעלים מריץ אותו בעצמו. אפשר להריץ שוב בלי נזק. הקוד עובד גם לפני
--   שהוא רץ: מה שצריך אותו מבקש להריץ אותו, ושאר המסכים ממשיכים לעבוד.
--   1. stall_counts: ספירת המוכר בפתיחת הדוכן ובסגירה (כמה מכל זר, מזומן בקופה).
--   2. orders.courier_took_at / courier_took_by: "נמסר לשליח" של המוכר
--      ו"לקחתי" של השליח (ההזמנה אצל השליח).
--   3. stall_day_marks: "אספתי" של הנהג בסוף היום, ו"סיימתי לבדוק" מה הגיע מהספק.
--   4. business_weeks.supplier_paid / supplier_note: כמה שולם לספק והערה לספק.
--
-- English:
--   New staff screens. Seller counts (open / close), "handed to the courier",
--   driver marks, supplier paid and note. Run after 060.
-- ============================================================

-- 1. Seller counts at the stall.
create table if not exists public.stall_counts (
  work_date date not null,
  stall_id uuid not null references public.stalls(id) on delete cascade,
  kind text not null check (kind in ('open', 'close')),
  -- { "<product_id>": qty }
  counts jsonb not null default '{}'::jsonb,
  cash_counted numeric(10,2) check (cash_counted >= 0),
  employee_id uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (work_date, stall_id, kind)
);

alter table public.stall_counts enable row level security;
revoke all on public.stall_counts from anon, authenticated;

-- 2. With the courier.
alter table public.orders add column if not exists courier_took_at timestamptz;
alter table public.orders add column if not exists courier_took_by uuid references public.employees(id) on delete set null;

-- 3. Driver marks per stall per Friday ('collected' = equipment and seller picked up at the end of the day).
--    stall_id null + kind 'supplier_checked' = "סיימתי לבדוק" at the supplier.
create table if not exists public.stall_day_marks (
  id uuid primary key default gen_random_uuid(),
  work_date date not null,
  stall_id uuid references public.stalls(id) on delete cascade,
  kind text not null check (kind in ('collected', 'supplier_checked')),
  employee_id uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists uq_stall_day_marks
  on public.stall_day_marks (work_date, coalesce(stall_id, '00000000-0000-0000-0000-000000000000'::uuid), kind);

alter table public.stall_day_marks enable row level security;
revoke all on public.stall_day_marks from anon, authenticated;

-- 4. Paid to the supplier, and the note on the order.
alter table public.business_weeks add column if not exists supplier_paid numeric(10,2) check (supplier_paid >= 0);
alter table public.business_weeks add column if not exists supplier_note text;
