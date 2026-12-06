-- ============================================================
-- 059_week_summary_approval.sql
--
-- עברית:
--   שלב 6 בתוכנית המלאי (docs/stock-plan.md, סעיף 5.7): "אישור השבוע" בסיכום
--   השבוע של הבעלים. מתי ומי אישר. שבוע מאושר משמש לצפי של הרשימה לספק.
--   אפשר להריץ שוב בלי נזק.
--
-- English:
--   When and by whom the owner approved the weekly summary. Run after 058.
--   Idempotent.
-- ============================================================

alter table public.business_weeks
  add column if not exists summary_approved_at timestamptz,
  add column if not exists summary_approved_by uuid references public.employees(id) on delete set null;
