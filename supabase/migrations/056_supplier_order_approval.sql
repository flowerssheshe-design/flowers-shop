-- ============================================================
-- 056_supplier_order_approval.sql
--
-- עברית:
--   רשימה לספק עם אישור: מנהל התפעול מציע, הבעלים מאשר.
--   - business_weeks.supplier_proposed_at / supplier_proposed_by: מתי ומי שלח
--     את הרשימה לאישור.
--   - business_weeks.supplier_approved_by: מי אישר (ריק = אושר אוטומטית בזמן
--     ההזמנה מהספק שבהגדרות). מועד האישור הוא supplier_ordered_at הקיים.
--   - supplier_order_lines.approved_qty: הכמות כפי שאושרה, לפני תיקונים של
--     הבעלים ("בסוף הוזמן בפועל אחרת").
--   אפשר להריץ שוב בלי נזק.
--
-- English:
--   Supplier list with approval: the ops manager proposes, the owner approves
--   (or it is approved by itself at the supplier-order time). Run after 055.
--   Idempotent.
-- ============================================================

alter table public.business_weeks
  add column if not exists supplier_proposed_at timestamptz,
  add column if not exists supplier_proposed_by uuid references public.employees(id) on delete set null,
  add column if not exists supplier_approved_by uuid references public.employees(id) on delete set null;

alter table public.supplier_order_lines
  add column if not exists approved_qty int check (approved_qty >= 0);
