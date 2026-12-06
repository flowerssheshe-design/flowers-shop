-- ============================================================
-- 054_whatsapp_inbox.sql
--
-- עברית:
--   תיבת הודעות לוואטסאפ. ל-Cloud API אין אפליקציה עם תיבת דואר, ולכן
--   ה-webhook (/api/whatsapp/webhook) שומר כאן כל הודעה שלקוח שולח לעסק,
--   ואת התשובות שהצוות שולח מהדשבורד. בנוסף, יומן השליחות (message_log)
--   מקבל את מזהה ההודעה של Meta ואת סטטוס המסירה (נשלח / נמסר / נקרא / נכשל).
--
-- English:
--   WhatsApp inbox: inbound customer messages (written by the webhook) and
--   staff replies. message_log gets Meta's message id + delivery status so
--   the webhook's status callbacks can be matched to sends.
--
-- Run after 033. Idempotent. Server-only (service role), like 031.
-- ============================================================

create table if not exists public.whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  wa_message_id text unique,
  direction text not null check (direction in ('in', 'out')),
  -- The customer's number in international form (9725XXXXXXXX), both directions.
  phone text not null,
  profile_name text,
  msg_type text not null default 'text',
  body text,
  status text,                       -- outbound: sent / delivered / read / failed
  error text,
  sent_by uuid,                      -- outbound: employee id
  read_at timestamptz,               -- inbound: when staff opened the conversation
  raw jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_whatsapp_messages_phone_created
  on public.whatsapp_messages(phone, created_at desc);
create index if not exists idx_whatsapp_messages_created
  on public.whatsapp_messages(created_at desc);
create index if not exists idx_whatsapp_messages_unread
  on public.whatsapp_messages(phone)
  where direction = 'in' and read_at is null;

alter table public.whatsapp_messages enable row level security;
revoke all on public.whatsapp_messages from anon, authenticated;

alter table public.message_log
  add column if not exists wa_message_id text,
  add column if not exists delivery_status text,
  add column if not exists delivery_updated_at timestamptz;

create index if not exists idx_message_log_wa_message_id
  on public.message_log(wa_message_id)
  where wa_message_id is not null;
