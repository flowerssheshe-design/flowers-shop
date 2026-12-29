-- ============================================================
-- 063_privacy_and_consent.sql
--
-- עברית:
--   קובץ בלבד: הבעלים מריץ אותו בעצמו ב-Supabase. אפשר להריץ שוב בלי נזק.
--   1. דחוף: טבלת ההגדרות הייתה פתוחה לקריאה לכל אחד, כולל שכר העובדים.
--      מעכשיו רק ההגדרות שהאתר מציג ללקוחות פתוחות.
--   2. אישור לקבל פרסומות (חוק התקשורת, סעיף 30א): נשמר מתי ואיפה הלקוח
--      אישר. חשבון חדש מתחיל בלי אישור, עד שהלקוח מסמן בעצמו.
--      מי שכבר רשום לא משתנה.
--
-- English:
--   1. system_settings: public read is limited to the shop's own keys (same
--      list as src/lib/public-settings.ts); staff pay and internal rows are
--      readable only with the service role.
--   2. profiles: marketing_consent_at / marketing_consent_source; new profiles
--      default to no marketing; the signup trigger copies the consent the
--      customer gave in the form. Existing rows keep their value.
--   The site works before and after this runs. Run after 062.
-- ============================================================

-- 1. Settings: only the shop's own keys are public.
drop policy if exists "Public read system settings" on public.system_settings;
create policy "Public read system settings"
  on public.system_settings
  for select
  using (key in (
    'delivery_fee', 'club_discount_threshold', 'member_discount_percent',
    'bit_number', 'paybox_number', 'whatsapp_number', 'business_phone',
    'contact_phone', 'business_email', 'pickup_address', 'pickup_instructions',
    'pickup_hours', 'business_hours', 'preorder_deadline', 'same_day_deadline',
    'announcement_banner_text', 'is_stall_open', 'supplier_order_day',
    'supplier_order_time', 'week_close_day', 'week_close_time',
    'stall_bit_number', 'stall_bit_qr_url', 'stall_hours', 'friday_delivery',
    'friday_pickup', 'order_approval_phone', 'bit_group_url',
    'business_legal_name', 'business_id_number'
  ));

-- 2a. When and where the customer agreed to advertisements.
alter table public.profiles add column if not exists marketing_consent_at timestamptz;
alter table public.profiles add column if not exists marketing_consent_source text;
comment on column public.profiles.marketing_consent_at is 'מתי הלקוח אישר בעצמו פרסומות / when the customer ticked marketing consent';

-- 2b. No consent until the customer gives it.
alter table public.profiles alter column notification_opt_in set default false;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  agreed boolean := coalesce(new.raw_user_meta_data->>'notification_opt_in', 'false') = 'true';
begin
  insert into public.profiles (id, full_name, notification_opt_in, marketing_consent_at, marketing_consent_source)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    agreed,
    case when agreed then now() end,
    case when agreed then 'signup' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 2c. Customers who ticked the new box before this file ran: the form saved
--     the time with the account ('signup_v2'); older sign-ups don't have it.
update public.profiles p
set marketing_consent_at = u.created_at,
    marketing_consent_source = 'signup'
from auth.users u
where u.id = p.id
  and p.notification_opt_in
  and p.marketing_consent_at is null
  and u.raw_user_meta_data->>'marketing_consent' = 'signup_v2';
