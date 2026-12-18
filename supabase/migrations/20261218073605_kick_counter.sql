-- Migration 20261218073605 — kick counter
-- Mom's fetal-movement sessions (section 18). Idempotent.

-- 18) Kick counter (penghitung tendangan) -- mom's fetal-movement sessions
-- in prenatal mode, private per member like every user table. Buku KIA's
-- rule (lib/kicks.js): at least 10 movements within 2 hours, from week 28.
-- One row per session; kick_offsets = seconds since started_at, one per
-- tap (count = array length, "time to 10" = the 10th offset, undo = drop
-- the last one). ended_at null = still running; the partial unique index
-- allows only one running session per member. `date` is the local (WIB)
-- date the session started, like meals.date -- the 19:00 dinner push checks
-- it to remind mom (week 28+) who hasn't counted yet today.
create table if not exists public.kick_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  date date not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  end_reason text check (end_reason in ('goal','timeout','manual')),
  kick_offsets integer[] not null default '{}',
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kick_sessions_offsets_cap check (coalesce(array_length(kick_offsets, 1), 0) <= 200)
);
create index if not exists kick_sessions_user_date_idx on public.kick_sessions (user_id, date desc);
create unique index if not exists kick_sessions_one_open_idx on public.kick_sessions (user_id) where ended_at is null;

alter table public.kick_sessions enable row level security;

drop policy if exists "kick_sessions: owner select" on public.kick_sessions;
create policy "kick_sessions: owner select" on public.kick_sessions for select using (auth.uid() = user_id);
drop policy if exists "kick_sessions: owner insert" on public.kick_sessions;
create policy "kick_sessions: owner insert" on public.kick_sessions for insert with check (auth.uid() = user_id);
drop policy if exists "kick_sessions: owner update" on public.kick_sessions;
create policy "kick_sessions: owner update" on public.kick_sessions for update using (auth.uid() = user_id);
drop policy if exists "kick_sessions: owner delete" on public.kick_sessions;
create policy "kick_sessions: owner delete" on public.kick_sessions for delete using (auth.uid() = user_id);
