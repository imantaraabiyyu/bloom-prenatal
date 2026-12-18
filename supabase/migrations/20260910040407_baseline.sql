-- Migration 20260910040407 — baseline
-- Bloom's schema as it was before family groups (sections 1–13 of the old
-- supabase/schema.sql): profiles, meals, vitamins, journal (+ storage
-- bucket), baby names, chat, push subscriptions, weight logs, chat
-- sessions, meal fun facts, nutrient goals — all owner-only RLS.
--
-- NOT re-runnable (older sections use plain `create policy`). An existing
-- hosted database already has all of this, so mark it applied instead of
-- running it:  npx supabase migration repair --status applied 20260910040407
-- (see README → "Migrasi database").

-- ================= CLEANUP: bekas fitur agen WhatsApp =================
-- Fitur logging gizi lewat WhatsApp sempat ada di versi sebelumnya, lalu
-- diganti dengan chat AI langsung di dalam app (tidak perlu Meta/nomor
-- WhatsApp lagi). Blok ini membersihkan sisa tabel/kolomnya kalau kamu sempat
-- menjalankan versi schema yang lama — aman dijalankan juga kalau belum
-- pernah ada (semua "if exists").
drop table if exists public.whatsapp_link_codes;
drop table if exists public.whatsapp_messages;
alter table if exists public.profiles drop column if exists phone_number;
alter table if exists public.profiles drop column if exists phone_verified_at;

-- 1) Profil (menyimpan trimester per pengguna)
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  trimester text not null default 't2' check (trimester in ('t1','t2','t3')),
  created_at timestamptz not null default now()
);
-- HPHT (Hari Pertama Haid Terakhir) — satu-satunya tanggal yang disimpan;
-- usia kehamilan, HPL (perkiraan lahir), dan progress-nya semua dihitung dari
-- ini di lib/pregnancy.js, tidak disimpan terpisah (sama seperti target/status
-- gizi yang selalu dihitung, bukan disimpan).
alter table public.profiles add column if not exists hpht date;
-- Nama ibu — dipakai untuk menyapa secara personal di notifikasi Web Push
-- (lihat app/api/cron/reminders/route.js), bukan cuma kosmetik di halaman
-- Profil. Boleh kosong (fallback ke sapaan generik di lib/reminderLogic.js).
alter table public.profiles add column if not exists name text;
-- Berat badan sebelum hamil & tinggi badan — dipakai untuk menghitung BMI dan
-- target kenaikan berat badan (IOM 2009) berdasarkan kategori BMI, lihat
-- lib/weight.js. Keduanya opsional: fitur target/BMI cuma tidak tampil kalau
-- salah satu belum diisi (bukan syarat wajib buat mulai mencatat berat badan).
alter table public.profiles add column if not exists pre_pregnancy_weight_kg numeric;
alter table public.profiles add column if not exists height_cm numeric;

-- 2) Menu makan (riwayat harian)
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
-- Menandai menu yang tercatat otomatis lewat foto di Chat (vs. diisi manual
-- di dashboard) supaya bisa ditampilkan beda di riwayat. Constraint di-drop +
-- dibuat ulang terpisah (bukan inline di ADD COLUMN) supaya kalau kolom ini
-- sudah ada dari versi lama (waktu nilainya masih 'whatsapp'), constraint-nya
-- ikut ter-update ke nilai yang sekarang valid.
alter table public.meals add column if not exists source text not null default 'manual';
alter table public.meals drop constraint if exists meals_source_check;
alter table public.meals add constraint meals_source_check check (source in ('manual','chat'));
-- DHA & vitamin K — nutrisi tambahan yang dilacak (lihat NUTRIENT_ORDER di lib/nutrition.js).
alter table public.meals add column if not exists dha_mg numeric default 0;
alter table public.meals add column if not exists vitamin_k_mcg numeric default 0;
-- Gula, natrium, kolesterol, lemak jenuh, kafein — nutrisi "batas harian"
-- (ceiling-type, lihat LIMIT_ORDER di lib/nutrition.js): bukan target minimum
-- seperti nutrisi di atas, tapi batas maksimum yang sebaiknya tidak dilewati.
-- Baris lama otomatis bernilai 0 (tidak ada backfill data historis asli),
-- sama seperti waktu dha_mg/vitamin_k_mcg ditambahkan di atas.
alter table public.meals add column if not exists sugar_g numeric default 0;
alter table public.meals add column if not exists sodium_mg numeric default 0;
alter table public.meals add column if not exists cholesterol_mg numeric default 0;
alter table public.meals add column if not exists saturated_fat_g numeric default 0;
alter table public.meals add column if not exists caffeine_mg numeric default 0;
-- Nutrisi/komposisi tambahan di luar daftar tetap di atas (mis. Omega-3,
-- Zinc, Vitamin B6 dari label kemasan) — sama seperti vitamins.extra_nutrients
-- di bawah; buildExtraNutrientsMap/mergeExtraNutrients (lib/nutrition.js)
-- sudah generic dan dipakai bersama oleh meals & vitamins, tidak perlu
-- fungsi terpisah.
alter table public.meals add column if not exists extra_nutrients jsonb not null default '{}'::jsonb;

-- 3) Katalog vitamin/suplemen milik pengguna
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
-- Batas harian (ceiling-type) — sama seperti pada meals di atas.
alter table public.vitamins add column if not exists sugar_g numeric default 0;
alter table public.vitamins add column if not exists sodium_mg numeric default 0;
alter table public.vitamins add column if not exists cholesterol_mg numeric default 0;
alter table public.vitamins add column if not exists saturated_fat_g numeric default 0;
alter table public.vitamins add column if not exists caffeine_mg numeric default 0;
-- Free-form nutrients not in the fixed list above (mis. Zinc, Vitamin B6,
-- Iodium) — { [slug]: { label, unit, value } }, ditambahkan lewat form manual
-- di dashboard (lihat lib/nutrition.js -> slugifyNutrientLabel/mergeExtraNutrients).
alter table public.vitamins add column if not exists extra_nutrients jsonb not null default '{}'::jsonb;

-- 4) Checklist vitamin per tanggal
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

-- 5) Jurnal harian (catatan bebas + mood)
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

-- 6) Lampiran jurnal (foto/video/voice note — banyak per entry)
-- File aslinya disimpan di Storage bucket "journal-media" (dibuat di bawah);
-- baris ini cuma menyimpan path + metadata-nya.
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

-- 7) Daftar calon nama bayi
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

-- 8) Riwayat chat gizi AI (lihat app/dashboard/chat/page.js)
-- Fotonya sendiri TIDAK disimpan di sini (cuma dikirim ke Gemini lalu
-- dibuang) — cuma teks + hasil analisisnya, supaya histori chat tetap ada
-- tanpa menyimpan foto makanan penggunanya. `saved_meal_id` menautkan ke
-- baris `meals` kalau hasil analisis itu sudah disimpan pengguna ke dashboard
-- (lewat tombol "Simpan ke Dashboard") — null berarti belum/sudah dibatalkan.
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

-- ================= STORAGE (foto/video/voice note jurnal) =================
-- Bucket privat — file cuma bisa diakses lewat signed URL yang dibuat oleh
-- pemiliknya sendiri, bukan URL publik. Path filenya WAJIB berbentuk
-- "{user_id}/{entry_id}/{nama file}" karena RLS di bawah mengecek folder
-- pertama = auth.uid() pengunggah (lihat lib/journal.js -> attachmentPath).
--
-- file_size_limit & allowed_mime_types ditegakkan oleh Supabase Storage API
-- sendiri (bukan cuma validasi di browser) — jadi permintaan upload yang
-- lebih besar dari 45MB atau bukan foto/video/audio akan ditolak duluan
-- sebelum sempat tersimpan. Angka 47185920 = 45 * 1024 * 1024 bytes, harus
-- sinkron dengan MAX_ATTACHMENT_MB di lib/journal.js kalau diubah.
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
-- Setiap tabel hanya bisa diakses oleh pemiliknya (auth.uid() = user_id).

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

-- 9) Langganan Web Push (satu baris per browser/device yang mengaktifkan
-- notifikasi) — dipakai oleh app/api/push/subscribe/route.js (tulis, sebagai
-- pengguna login lewat RLS biasa) dan app/api/cron/reminders/route.js (baca
-- lintas pengguna lewat service-role client, lihat lib/supabaseAdmin.js,
-- supaya cron harian bisa tahu siapa saja yang perlu diingatkan).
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

-- 10) Catatan berat badan (satu baris per tanggal — mencatat lagi di tanggal
-- yang sama menimpa nilainya, bukan menambah baris baru, lihat unique(user_id,
-- date) di bawah). Dipakai oleh app/dashboard/page.js (baca/tulis milik
-- sendiri lewat RLS biasa) dan app/api/cron/reminders/route.js (baca lintas
-- pengguna lewat service-role client, untuk pengingat mingguan "belum
-- timbang" di slot pagi).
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

-- 11) Sesi riwayat chat (mengelompokkan chat_messages per sesi obrolan, lihat
-- app/dashboard/chat/page.js). Satu user bisa punya banyak sesi — "Chat baru"
-- memulai sesi kosong, daftar sesi lama bisa dibuka lagi lewat sidebar
-- (desktop) / drawer (mobile). `title` null berarti sesi itu belum punya
-- pesan pertama untuk dijadikan judul (diisi otomatis begitu pesan pertama
-- tersimpan). `updated_at` di-bump sekali per giliran obrolan supaya sesi
-- yang paling baru dipakai muncul di atas daftar.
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

-- chat_messages gains a (nullable) link to the session it belongs to —
-- `on delete cascade` means deleting a chat_sessions row deletes its
-- messages in the same statement, no separate cleanup query needed.
alter table public.chat_messages add column if not exists session_id uuid references public.chat_sessions(id) on delete cascade;
create index if not exists chat_messages_session_created_idx on public.chat_messages (session_id, created_at);

-- One-time backfill: every user's pre-existing chat_messages (from before
-- sessions existed) get grouped into a single "Riwayat lama" session each,
-- so nothing is lost when this feature ships. Idempotent/no-op once every
-- message has a session_id (the `where session_id is null` guards on both
-- statements mean re-running this file after the first successful run does
-- nothing further here) — same additive style as every other statement in
-- this file.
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

-- 12) Riwayat fun fact makan siang (lihat app/api/cron/reminders/route.js,
-- lib/gemini.js's generateMealFact). Slot makan siang (12:00 WIB) generate
-- SATU fun fact per bucket trimester ('t1'/'t2'/'t3'/null = "belum
-- diketahui") per run cron, dipakai bareng oleh semua subscriber di bucket
-- itu -- bukan satu per user. Baris di sini dipakai supaya fact yang sama
-- tidak berulang untuk bucket yang sama dalam 7 hari terakhir (lihat
-- MEAL_FACT_HISTORY_WINDOW_DAYS di route.js). Bukan data milik user (tidak
-- ada user_id) -- satu-satunya tabel di skema ini tanpa RLS policy per
-- pemilik, cuma bisa diakses lewat service-role client (lib/supabaseAdmin.js).
create table if not exists public.meal_fact_history (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'lunch',
  trimester text check (trimester in ('t1','t2','t3') or trimester is null), -- null = bucket "belum diketahui"
  fact text not null,
  created_at timestamptz not null default now()
);
create index if not exists meal_fact_history_bucket_created_idx on public.meal_fact_history (kind, trimester, created_at desc);

alter table public.meal_fact_history enable row level security;
-- Sengaja tanpa policy apa pun -- RLS aktif + nol policy berarti default-deny
-- untuk role anon/authenticated; cuma service-role client (bypass RLS) yang
-- pernah baca/tulis tabel ini.

-- 13) Target/batas gizi per pengguna (fixed ATAU custom/extra), lihat
-- lib/nutrition.js's resolveEffectiveGoals, app/dashboard/profile/page.js's
-- "Konfigurasi nutrisi" section, dan setiap tempat yang tadinya membaca
-- TARGETS/LIMITS langsung (Dashboard, Gemini chat, cron pengingat). Satu
-- baris per (user, nutrient_key) -- nutrient_key salah satu dari
-- ALL_TRACKED_NUTRIENTS (is_custom=false, di-seed otomatis saat pengguna
-- pertama kali buka bagian ini di Profil) ATAU slug custom dari
-- extra_nutrients (is_custom=true, ditambahkan manual).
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
