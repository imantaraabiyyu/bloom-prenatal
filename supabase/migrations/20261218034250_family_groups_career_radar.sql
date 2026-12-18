-- Migration 20261218034250 — family groups + Career radar
-- Families & roles (security-definer RPCs), per-member profile columns
-- (birth date, sex, nutrition mode, menu & Career radar prefs), Career radar
-- tables, lunch fun facts bucketed by mode, and the mom-only mode trigger
-- (sections 14–17). Existing profiles are backfilled to 'prenatal'.
-- Written idempotently (if not exists / drop ... if exists), so re-running
-- it by hand is harmless.

-- ================= FAMILY GROUPS (keluarga) =================
-- Bloom is a family app: a member creates a family and shares its short
-- invite code; others sign up, enter the code and pick a role. Each member's
-- own data (meals, journal, career items, …) stays owner-only exactly like
-- every baseline table -- the family tables only add WHO is in the family.
-- Writes go ONLY through the security-definer RPCs below (no insert/update/
-- delete policies), so rules like "one mom + one dad per family" and "only
-- the owner can remove members" live in one place.

-- 14) Families + members
create table if not exists public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  invite_code text not null unique,
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.family_members (
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade, -- one family per user
  role text not null check (role in ('mom','dad','kid')),
  joined_at timestamptz not null default now(),
  primary key (family_id, user_id)
);
-- At most one mom and one dad per family; any number of kids.
create unique index if not exists family_members_one_mom_idx on public.family_members (family_id) where role = 'mom';
create unique index if not exists family_members_one_dad_idx on public.family_members (family_id) where role = 'dad';

alter table public.families enable row level security;
alter table public.family_members enable row level security;

-- Security-definer helper so the RLS policies below don't query
-- family_members through its own RLS (which would recurse).
create or replace function public.my_family_id() returns uuid
language sql stable security definer set search_path = public as $$
  select family_id from public.family_members where user_id = auth.uid()
$$;

drop policy if exists "families: member select" on public.families;
create policy "families: member select" on public.families for select using (id = public.my_family_id());
drop policy if exists "family_members: member select" on public.family_members;
create policy "family_members: member select" on public.family_members for select using (family_id = public.my_family_id());

-- 6 chars from an alphabet without look-alikes (no 0/O, 1/I/L).
create or replace function public.gen_invite_code() returns text
language plpgsql volatile set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := '';
    for i in 1..6 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.families where invite_code = code);
  end loop;
  return code;
end $$;

-- Errors are raised with a stable machine-readable message (e.g.
-- 'already_in_family') that lib/family.js maps to Indonesian UI text.
create or replace function public.create_family(p_name text, p_role text) returns json
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  fam public.families;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if p_role not in ('mom','dad','kid') then raise exception 'invalid_role'; end if;
  if exists (select 1 from public.family_members where user_id = uid) then raise exception 'already_in_family'; end if;
  if p_name is null or char_length(btrim(p_name)) = 0 then raise exception 'invalid_name'; end if;
  insert into public.families (name, invite_code, owner_id)
    values (left(btrim(p_name), 60), public.gen_invite_code(), uid)
    returning * into fam;
  insert into public.family_members (family_id, user_id, role) values (fam.id, uid, p_role);
  -- Prenatal / breastfeeding modes are mom-only.
  if p_role <> 'mom' then
    update public.profiles set nutrition_mode = 'regular' where user_id = uid and nutrition_mode <> 'regular';
  end if;
  return json_build_object('family_id', fam.id, 'invite_code', fam.invite_code);
end $$;

create or replace function public.join_family(p_code text, p_role text) returns json
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  fam public.families;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if p_role not in ('mom','dad','kid') then raise exception 'invalid_role'; end if;
  if exists (select 1 from public.family_members where user_id = uid) then raise exception 'already_in_family'; end if;
  select * into fam from public.families where invite_code = upper(btrim(p_code));
  if fam.id is null then raise exception 'invalid_code'; end if;
  if p_role in ('mom','dad') and exists (
    select 1 from public.family_members where family_id = fam.id and role = p_role
  ) then raise exception 'role_taken'; end if;
  insert into public.family_members (family_id, user_id, role) values (fam.id, uid, p_role);
  if p_role <> 'mom' then
    update public.profiles set nutrition_mode = 'regular' where user_id = uid and nutrition_mode <> 'regular';
  end if;
  return json_build_object('family_id', fam.id);
end $$;

-- What the onboarding "join" screen shows before joining: the family's
-- name and which of mom/dad are already taken. Only reveals anything to
-- someone who already holds the code.
create or replace function public.family_preview(p_code text) returns json
language plpgsql stable security definer set search_path = public as $$
declare
  fam public.families;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into fam from public.families where invite_code = upper(btrim(p_code));
  if fam.id is null then raise exception 'invalid_code'; end if;
  return json_build_object(
    'name', fam.name,
    'taken_roles', coalesce((select json_agg(distinct role) from public.family_members
                             where family_id = fam.id and role in ('mom','dad')), '[]'::json)
  );
end $$;

-- The family roster for the Profile page. profiles is owner-only, so the
-- other members' names/emails are read here (security definer), limited to
-- the caller's own family.
create or replace function public.get_family_roster() returns table (
  user_id uuid, role text, name text, email text, is_owner boolean, is_me boolean, joined_at timestamptz
)
language sql stable security definer set search_path = public as $$
  select m.user_id, m.role, p.name, u.email::text, (f.owner_id = m.user_id), (m.user_id = auth.uid()), m.joined_at
  from public.family_members m
  join public.families f on f.id = m.family_id
  join auth.users u on u.id = m.user_id
  left join public.profiles p on p.user_id = m.user_id
  where m.family_id = public.my_family_id()
  order by case m.role when 'mom' then 1 when 'dad' then 2 else 3 end, m.joined_at
$$;

-- Leaving: the owner hands ownership to the longest-standing other member;
-- the last member leaving deletes the family.
create or replace function public.leave_family() returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  fid uuid := public.my_family_id();
  next_owner uuid;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if fid is null then raise exception 'not_in_family'; end if;
  delete from public.family_members where user_id = uid;
  if exists (select 1 from public.families where id = fid and owner_id = uid) then
    select user_id into next_owner from public.family_members where family_id = fid order by joined_at limit 1;
    if next_owner is null then
      delete from public.families where id = fid;
    else
      update public.families set owner_id = next_owner where id = fid;
    end if;
  end if;
end $$;

create or replace function public.remove_family_member(p_user_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  fid uuid := public.my_family_id();
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.families where id = fid and owner_id = uid) then raise exception 'not_owner'; end if;
  if p_user_id = uid then raise exception 'cannot_remove_self'; end if;
  delete from public.family_members where family_id = fid and user_id = p_user_id;
end $$;

create or replace function public.regenerate_invite_code() returns text
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  fid uuid := public.my_family_id();
  code text;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.families where id = fid and owner_id = uid) then raise exception 'not_owner'; end if;
  code := public.gen_invite_code();
  update public.families set invite_code = code where id = fid;
  return code;
end $$;

-- Only signed-in users may call the RPCs (each one re-checks auth.uid()).
revoke execute on function public.create_family(text, text), public.join_family(text, text),
  public.family_preview(text), public.get_family_roster(), public.leave_family(),
  public.remove_family_member(uuid), public.regenerate_invite_code(), public.gen_invite_code()
  from public, anon;
grant execute on function public.create_family(text, text), public.join_family(text, text),
  public.family_preview(text), public.get_family_roster(), public.leave_family(),
  public.remove_family_member(uuid), public.regenerate_invite_code()
  to authenticated;

-- 15) Per-member profile: who they are, nutrition mode, menu & career prefs
-- Birth date + sex pick the AKG 2019 defaults for regular/breastfeeding
-- mode (lib/akg.js). nutrition_mode: 'prenatal' (mom only, the original
-- Bloom behavior), 'lactation' (mom only, breastfeeding -- lactation_start
-- = baby's birth date picks the 0-6 vs 7-12 month AKG addition), or
-- 'regular'. menu_prefs: per-item on/off overrides of the role's default
-- menu (lib/family.js). career_prefs: { focus, kinds[], locations,
-- cv_summary } for Career radar's daily search + letter drafts.
alter table public.profiles add column if not exists birth_date date;
alter table public.profiles add column if not exists sex text;
alter table public.profiles drop constraint if exists profiles_sex_check;
alter table public.profiles add constraint profiles_sex_check check (sex in ('male','female'));
alter table public.profiles add column if not exists nutrition_mode text;
-- Backfill: every profile that existed before this feature belongs to a
-- prenatal-tracker user, so it keeps today's behavior. Rows created later
-- get 'regular' from the default below. No-op on re-runs (not null after).
update public.profiles set nutrition_mode = 'prenatal' where nutrition_mode is null;
alter table public.profiles alter column nutrition_mode set default 'regular';
alter table public.profiles alter column nutrition_mode set not null;
alter table public.profiles drop constraint if exists profiles_nutrition_mode_check;
alter table public.profiles add constraint profiles_nutrition_mode_check check (nutrition_mode in ('prenatal','lactation','regular'));
alter table public.profiles add column if not exists lactation_start date;
alter table public.profiles add column if not exists menu_prefs jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists career_prefs jsonb not null default '{}'::jsonb;

-- 16) Career radar -- jobs, scholarships and programs, private per member
-- (owner-only RLS like every user table). Filled daily by
-- app/api/cron/career/route.js (source 'cron', via the service-role client)
-- and by hand from the Career radar page (source 'manual'). dedupe_key
-- (lib/career.js's buildDedupeKey -- normalized URL, else title+org) stops
-- the daily search re-adding something the member already has, even one
-- they dismissed.
create table if not exists public.career_opportunities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  kind text not null check (kind in ('remote','indonesia','scholarship','program')),
  title text not null,
  org text,
  location text,
  deadline date,
  deadline_note text,
  fit text,
  url text check (url is null or url ~* '^https://'),
  found date not null default current_date,
  status text not null default 'new' check (status in ('new','saved','applied','interview','offer','dismissed')),
  notes text not null default '',
  letter text not null default '',
  source text not null default 'manual' check (source in ('cron','manual')),
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index if not exists career_opportunities_user_status_idx on public.career_opportunities (user_id, status);
create index if not exists career_opportunities_user_deadline_idx on public.career_opportunities (user_id, deadline);
create index if not exists career_opportunities_user_found_idx on public.career_opportunities (user_id, found desc);

alter table public.career_opportunities enable row level security;

drop policy if exists "career_opportunities: owner select" on public.career_opportunities;
create policy "career_opportunities: owner select" on public.career_opportunities for select using (auth.uid() = user_id);
drop policy if exists "career_opportunities: owner insert" on public.career_opportunities;
create policy "career_opportunities: owner insert" on public.career_opportunities for insert with check (auth.uid() = user_id);
drop policy if exists "career_opportunities: owner update" on public.career_opportunities;
create policy "career_opportunities: owner update" on public.career_opportunities for update using (auth.uid() = user_id);
drop policy if exists "career_opportunities: owner delete" on public.career_opportunities;
create policy "career_opportunities: owner delete" on public.career_opportunities for delete using (auth.uid() = user_id);

-- One row per member per daily search run (the "last scan" line on the
-- Career radar page). Written only by the cron (service role); the member
-- can read their own.
create table if not exists public.career_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  run_date date not null,
  added integer not null default 0,
  error text,
  created_at timestamptz not null default now()
);
create index if not exists career_runs_user_created_idx on public.career_runs (user_id, created_at desc);

alter table public.career_runs enable row level security;
drop policy if exists "career_runs: owner select" on public.career_runs;
create policy "career_runs: owner select" on public.career_runs for select using (auth.uid() = user_id);

-- 17) Lunch fun facts are now bucketed by nutrition mode too (a regular-mode
-- dad shouldn't get a pregnancy fact). Existing rows were all prenatal.
alter table public.meal_fact_history add column if not exists mode text not null default 'prenatal';
alter table public.meal_fact_history drop constraint if exists meal_fact_history_mode_check;
alter table public.meal_fact_history add constraint meal_fact_history_mode_check check (mode in ('prenatal','lactation','regular'));
create index if not exists meal_fact_history_mode_bucket_created_idx on public.meal_fact_history (kind, mode, trimester, created_at desc);

-- Prenatal / breastfeeding modes are mom-only, enforced here too (not just
-- in the UI): a family member with another role can't set them. Someone
-- not in a family yet (e.g. an existing prenatal user before onboarding)
-- is left alone.
create or replace function public.enforce_nutrition_mode_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.nutrition_mode in ('prenatal','lactation') and exists (
    select 1 from public.family_members where user_id = new.user_id and role <> 'mom'
  ) then
    raise exception 'mode_not_allowed';
  end if;
  return new;
end $$;
drop trigger if exists profiles_enforce_nutrition_mode_role on public.profiles;
create trigger profiles_enforce_nutrition_mode_role before insert or update of nutrition_mode on public.profiles
  for each row execute function public.enforce_nutrition_mode_role();
