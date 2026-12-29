-- ============================================================
-- מיגרציה 067: מתי העובד ביקש כל עבודה.
--   work_requests.job_times: לכל עבודה, הזמן שבו ביקשו אותה, כדי שבשיבוץ
--   מי שביקש ראשון את התפקיד יופיע ראשון. ריק = לפי created_at.
--
-- English: when each job of a Friday request was asked for, so the owner sees
--   first come, first in every job. Run after 064. Idempotent.
-- ============================================================
alter table public.work_requests add column if not exists job_times jsonb;
notify pgrst, 'reload schema';
