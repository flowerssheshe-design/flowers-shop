-- ============================================================
-- 058_order_friday_stock_requests.sql
--
-- עברית:
--   שלב 5 בתוכנית המלאי (docs/stock-plan.md, סעיף 5.1): האתר.
--   - orders.for_friday: לאיזה שישי ההזמנה. מאפשר להזמין עד 3 שישי קדימה,
--     ולהוסיף לסל זר שאזל השבוע "לשישי הבא". הזמנה בלי תאריך שייכת לשבוע
--     שבו נעשתה, כמו קודם.
--   - stock_requests: "רשימת המתנה" ו"לבקש בכל זאת", בקשה בלי תשלום.
--     אחראי הלקוחות בודק, עונה ללקוח, ומסמן מה הוחלט.
--   אפשר להריץ שוב בלי נזק.
--
-- English:
--   orders.for_friday (orders for a later Friday) and stock_requests (waitlist
--   and "ask anyway" requests, no payment). Run after 057. Idempotent.
-- ============================================================

alter table public.orders
  add column if not exists for_friday date;

create index if not exists orders_for_friday_idx on public.orders (for_friday);

create table if not exists public.stock_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  -- 'waitlist' = sold out before Friday; 'now' = Friday, "לבקש בכל זאת".
  kind text not null default 'waitlist' check (kind in ('waitlist', 'now')),
  for_friday date not null,
  product_id uuid references public.products(id) on delete set null,
  product_title text not null,
  qty int not null default 1 check (qty > 0 and qty <= 50),
  customer_name text not null,
  customer_phone text not null,
  fulfillment text not null default 'pickup' check (fulfillment in ('pickup', 'delivery')),
  stall_id uuid references public.stalls(id) on delete set null,
  note text,
  -- open → approved (stock found, customer pays) / offered (other bouquet or next
  -- Friday) / declined; done = handled.
  status text not null default 'open' check (status in ('open', 'approved', 'offered', 'declined', 'done')),
  handled_by uuid references public.employees(id) on delete set null,
  handled_at timestamptz
);

create index if not exists stock_requests_friday_idx on public.stock_requests (for_friday, status);

-- Only the server (service role) reads and writes requests.
alter table public.stock_requests enable row level security;
