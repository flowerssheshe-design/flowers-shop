-- ============================================================
-- 065_order_status_before_archive.sql
--
-- עברית:
--   בסגירת שבוע ההזמנות עוברות לארכיון. מכאן נשמר גם המצב שהיה לפני כן,
--   כדי שהזמנה דרך קישור של עובד תמשיך להיספר לו. אפשר להריץ שוב בלי נזק.
-- English:
--   What an order's status was before its week was archived. Additive; the
--   code also works before it runs. Idempotent. Run after 064.
-- ============================================================
alter table public.orders add column if not exists status_before_archive text;
notify pgrst, 'reload schema';
