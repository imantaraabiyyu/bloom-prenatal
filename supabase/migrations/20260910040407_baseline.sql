-- Migration 20260910040407: baseline

-- Not re-runnable; hosted DBs: npx supabase migration repair --status applied 20260910040407

-- Cleanup: leftovers of the removed WhatsApp agent feature (all "if exists").
drop table if exists public.whatsapp_link_codes;
drop table if exists public.whatsapp_messages;
alter table if exists public.profiles drop column if exists phone_number;
alter table if exists public.profiles drop column if exists phone_verified_at;

-- 1) Profiles
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  trimester text not null default 't2' check (trimester in ('t1','t2','t3')),
  created_at timestamptz not null default now()
);
-- HPHT is the only stored date; gestational age and HPL are derived in lib/pregnancy.js.
alter table public.profiles add column if not exists hpht date;
alter table public.profiles add column if not exists name text;
-- Optional; used for BMI and IOM 2009 weight-gain targets (lib/weight.js).
alter table public.profiles add column if not exists pre_pregnancy_weight_kg numeric;
alter table public.profiles add column if not exists height_cm numeric;

-- 2) Meals
create table if not exists public.meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  date date not null,
  meal text,
  calories numeric default 0,
  protein_g numeric default 0,
  iron_mg numeric default 0,
  calcium_mg numeric default 0,
  folate_mcg numeric default 0,
  vitamin_d_mcg numeric default 0,
  fiber_g numeric default 0,
  water_ml numeric default 0,
  created_at timestamptz not null default now()
);
create index if not exists meals_user_date_idx on public.meals (user_id, date);
-- Constraint re-added separately so DBs with the old 'whatsapp' value get updated.
alter table public.meals add column if not exists source text not null default 'manual';
alter table public.meals drop constraint if exists meals_source_check;
alter table public.meals add constraint meals_source_check check (source in ('manual','chat'));
alter table public.meals add column if not exists dha_mg numeric default 0;
alter table public.meals add column if not exists vitamin_k_mcg numeric default 0;
-- Ceiling-type nutrients (daily max, see LIMIT_ORDER in lib/nutrition.js).
alter table public.meals add column if not exists sugar_g numeric default 0;
alter table public.meals add column if not exists sodium_mg numeric default 0;
alter table public.meals add column if not exists cholesterol_mg numeric default 0;
alter table public.meals add column if not exists saturated_fat_g numeric default 0;
alter table public.meals add column if not exists caffeine_mg numeric default 0;
-- Free-form nutrients outside the fixed list: { [slug]: { label, unit, value } }.
alter table public.meals add column if not exists extra_nutrients jsonb not null default '{}'::jsonb;

-- 3) Vitamin/supplement catalog
create table if not exists public.vitamins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  calories numeric default 0,
  protein_g numeric default 0,
  iron_mg numeric default 0,
  calcium_mg numeric default 0,
  folate_mcg numeric default 0,
  vitamin_d_mcg numeric default 0,
  fiber_g numeric default 0,
  water_ml numeric default 0,
  created_at timestamptz not null default now()
);
alter table public.vitamins add column if not exists dha_mg numeric default 0;
alter table public.vitamins add column if not exists vitamin_k_mcg numeric default 0;
-- Ceiling-type limits, same as meals.
alter table public.vitamins add column if not exists sugar_g numeric default 0;
alter table public.vitamins add column if not exists sodium_mg numeric default 0;
alter table public.vitamins add column if not exists cholesterol_mg numeric default 0;
alter table public.vitamins add column if not exists saturated_fat_g numeric default 0;
alter table public.vitamins add column if not exists caffeine_mg numeric default 0;
-- Free-form nutrients: { [slug]: { label, unit, value } }.
alter table public.vitamins add column if not exists extra_nutrients jsonb not null default '{}'::jsonb;

-- 4) Daily vitamin checklist
create table if not exists public.vitamin_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  date date not null,
  vitamin_id uuid not null references public.vitamins(id) on delete cascade,
  checked boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (user_id, date, vitamin_id)
);
create index if not exists vitamin_checks_user_date_idx on public.vitamin_checks (user_id, date);

-- 5) Journal entries
create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  entry_date date not null default current_date,
  mood text,
  note text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists journal_entries_user_date_idx on public.journal_entries (user_id, entry_date);

-- 6) Journal attachments (files live in the "journal-media" storage bucket)
create table if not exists public.journal_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  entry_id uuid not null references public.journal_entries(id) on delete cascade,
  kind text not null check (kind in ('photo','video','voice')),
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  created_at timestamptz not null default now()
);
create index if not exists journal_attachments_entry_idx on public.journal_attachments (entry_id);

-- 7) Baby names
create table if not exists public.baby_names (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  gender text check (gender in ('boy','girl','unisex')),
  note text,
  is_favorite boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists baby_names_user_idx on public.baby_names (user_id);

-- 8) AI nutrition chat history (photos are never stored, only text + analysis)
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  role text not null check (role in ('user','assistant')),
  text text,
  had_image boolean not null default false,
  analysis jsonb,
  saved_meal_id uuid references public.meals(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_user_created_idx on public.chat_messages (user_id, created_at);

-- Storage: private bucket, path {user_id}/{entry_id}/{file}; 45MB = MAX_ATTACHMENT_MB
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('journal-media', 'journal-media', false, 47185920, array['image/*', 'video/*', 'audio/*'])
on conflict (id) do update set
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "journal-media: owner select" on storage.objects for select
  using (bucket_id = 'journal-media' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "journal-media: owner insert" on storage.objects for insert
  with check (bucket_id = 'journal-media' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "journal-media: owner delete" on storage.objects for delete
  using (bucket_id = 'journal-media' and (storage.foldername(name))[1] = auth.uid()::text);

-- ================= ROW LEVEL SECURITY =================

alter table public.profiles enable row level security;
alter table public.meals enable row level security;
alter table public.vitamins enable row level security;
alter table public.vitamin_checks enable row level security;
alter table public.journal_entries enable row level security;
alter table public.journal_attachments enable row level security;
alter table public.baby_names enable row level security;
alter table public.chat_messages enable row level security;

create policy "profiles: owner select" on public.profiles for select using (auth.uid() = user_id);
create policy "profiles: owner insert" on public.profiles for insert with check (auth.uid() = user_id);
create policy "profiles: owner update" on public.profiles for update using (auth.uid() = user_id);

create policy "meals: owner select" on public.meals for select using (auth.uid() = user_id);
create policy "meals: owner insert" on public.meals for insert with check (auth.uid() = user_id);
create policy "meals: owner update" on public.meals for update using (auth.uid() = user_id);
create policy "meals: owner delete" on public.meals for delete using (auth.uid() = user_id);

create policy "vitamins: owner select" on public.vitamins for select using (auth.uid() = user_id);
create policy "vitamins: owner insert" on public.vitamins for insert with check (auth.uid() = user_id);
create policy "vitamins: owner update" on public.vitamins for update using (auth.uid() = user_id);
create policy "vitamins: owner delete" on public.vitamins for delete using (auth.uid() = user_id);

create policy "vitamin_checks: owner select" on public.vitamin_checks for select using (auth.uid() = user_id);
create policy "vitamin_checks: owner insert" on public.vitamin_checks for insert with check (auth.uid() = user_id);
create policy "vitamin_checks: owner update" on public.vitamin_checks for update using (auth.uid() = user_id);
create policy "vitamin_checks: owner delete" on public.vitamin_checks for delete using (auth.uid() = user_id);

create policy "journal_entries: owner select" on public.journal_entries for select using (auth.uid() = user_id);
create policy "journal_entries: owner insert" on public.journal_entries for insert with check (auth.uid() = user_id);
create policy "journal_entries: owner update" on public.journal_entries for update using (auth.uid() = user_id);
create policy "journal_entries: owner delete" on public.journal_entries for delete using (auth.uid() = user_id);

create policy "journal_attachments: owner select" on public.journal_attachments for select using (auth.uid() = user_id);
create policy "journal_attachments: owner insert" on public.journal_attachments for insert with check (auth.uid() = user_id);
create policy "journal_attachments: owner delete" on public.journal_attachments for delete using (auth.uid() = user_id);

create policy "baby_names: owner select" on public.baby_names for select using (auth.uid() = user_id);
create policy "baby_names: owner insert" on public.baby_names for insert with check (auth.uid() = user_id);
create policy "baby_names: owner update" on public.baby_names for update using (auth.uid() = user_id);
create policy "baby_names: owner delete" on public.baby_names for delete using (auth.uid() = user_id);

create policy "chat_messages: owner select" on public.chat_messages for select using (auth.uid() = user_id);
create policy "chat_messages: owner insert" on public.chat_messages for insert with check (auth.uid() = user_id);
create policy "chat_messages: owner update" on public.chat_messages for update using (auth.uid() = user_id);
create policy "chat_messages: owner delete" on public.chat_messages for delete using (auth.uid() = user_id);

-- 9) Web Push subscriptions (cron reads across users via the service-role client)
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  endpoint text not null unique,
  p256dh text not null,
  auth_key text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

create policy "push_subscriptions: owner select" on public.push_subscriptions for select using (auth.uid() = user_id);
create policy "push_subscriptions: owner insert" on public.push_subscriptions for insert with check (auth.uid() = user_id);
create policy "push_subscriptions: owner delete" on public.push_subscriptions for delete using (auth.uid() = user_id);

-- 10) Weight logs (one row per date; logging again overwrites)
create table if not exists public.weight_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  date date not null,
  weight_kg numeric not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, date)
);
create index if not exists weight_logs_user_date_idx on public.weight_logs (user_id, date);

alter table public.weight_logs enable row level security;

create policy "weight_logs: owner select" on public.weight_logs for select using (auth.uid() = user_id);
create policy "weight_logs: owner insert" on public.weight_logs for insert with check (auth.uid() = user_id);
create policy "weight_logs: owner update" on public.weight_logs for update using (auth.uid() = user_id);
create policy "weight_logs: owner delete" on public.weight_logs for delete using (auth.uid() = user_id);

-- 11) Chat sessions
create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  title text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists chat_sessions_user_updated_idx on public.chat_sessions (user_id, updated_at desc);

alter table public.chat_sessions enable row level security;

create policy "chat_sessions: owner select" on public.chat_sessions for select using (auth.uid() = user_id);
create policy "chat_sessions: owner insert" on public.chat_sessions for insert with check (auth.uid() = user_id);
create policy "chat_sessions: owner update" on public.chat_sessions for update using (auth.uid() = user_id);
create policy "chat_sessions: owner delete" on public.chat_sessions for delete using (auth.uid() = user_id);

alter table public.chat_messages add column if not exists session_id uuid references public.chat_sessions(id) on delete cascade;
create index if not exists chat_messages_session_created_idx on public.chat_messages (session_id, created_at);

-- One-time backfill of pre-session messages into a "Riwayat lama" session; idempotent.
insert into public.chat_sessions (user_id, title, created_at, updated_at)
select user_id, 'Riwayat lama', min(created_at), max(created_at)
from public.chat_messages
where session_id is null
group by user_id;

update public.chat_messages cm
set session_id = cs.id
from public.chat_sessions cs
where cm.session_id is null
  and cs.user_id = cm.user_id
  and cs.title = 'Riwayat lama';

-- 12) Lunch fun-fact history: one per trimester bucket per run, no user_id
create table if not exists public.meal_fact_history (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'lunch',
  trimester text check (trimester in ('t1','t2','t3') or trimester is null), -- null = unknown
  fact text not null,
  created_at timestamptz not null default now()
);
create index if not exists meal_fact_history_bucket_created_idx on public.meal_fact_history (kind, trimester, created_at desc);

alter table public.meal_fact_history enable row level security;
-- Intentionally no policies: default-deny, only the service-role client uses it.

-- 13) Per-user nutrient goals/limits, fixed or custom (see resolveEffectiveGoals)
create table if not exists public.nutrient_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  nutrient_key text not null,
  label text not null,
  unit text not null default '',
  goal_type text not null check (goal_type in ('min','max')),
  target_value numeric not null check (target_value > 0),
  is_custom boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, nutrient_key)
);
create index if not exists nutrient_goals_user_idx on public.nutrient_goals (user_id);

alter table public.nutrient_goals enable row level security;

create policy "nutrient_goals: owner select" on public.nutrient_goals for select using (auth.uid() = user_id);
create policy "nutrient_goals: owner insert" on public.nutrient_goals for insert with check (auth.uid() = user_id);
create policy "nutrient_goals: owner update" on public.nutrient_goals for update using (auth.uid() = user_id);
create policy "nutrient_goals: owner delete" on public.nutrient_goals for delete using (auth.uid() = user_id);
