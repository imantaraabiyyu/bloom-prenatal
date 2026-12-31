-- Migration 20261218034250: family groups + Career radar

-- ======== FAMILY GROUPS (writes only via the security-definer RPCs below) ========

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

-- Security definer so the RLS policies don't recurse through family_members' own RLS.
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

-- Errors are stable codes (e.g. 'already_in_family') mapped to UI text in lib/family.js.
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

-- Join-screen preview: family name + taken mom/dad roles; requires the code.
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

-- Security definer: profiles is owner-only, so roster names/emails are read here.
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

-- Owner leaving hands ownership to the oldest member; the last one out deletes it.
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

-- 15) Per-member profile: birth date + sex pick AKG 2019 defaults (lib/akg.js)
alter table public.profiles add column if not exists birth_date date;
alter table public.profiles add column if not exists sex text;
alter table public.profiles drop constraint if exists profiles_sex_check;
alter table public.profiles add constraint profiles_sex_check check (sex in ('male','female'));
alter table public.profiles add column if not exists nutrition_mode text;
-- Backfill: pre-existing profiles are prenatal users; new rows default to 'regular'.
update public.profiles set nutrition_mode = 'prenatal' where nutrition_mode is null;
alter table public.profiles alter column nutrition_mode set default 'regular';
alter table public.profiles alter column nutrition_mode set not null;
alter table public.profiles drop constraint if exists profiles_nutrition_mode_check;
alter table public.profiles add constraint profiles_nutrition_mode_check check (nutrition_mode in ('prenatal','lactation','regular'));
alter table public.profiles add column if not exists lactation_start date;
alter table public.profiles add column if not exists menu_prefs jsonb not null default '{}'::jsonb;
alter table public.profiles add column if not exists career_prefs jsonb not null default '{}'::jsonb;

-- 16) Career radar; dedupe_key stops the daily cron re-adding items, even dismissed ones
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

-- One row per member per daily search run; written only by the cron (service role).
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

-- 17) Lunch fun facts bucketed by nutrition mode (existing rows were all prenatal)
alter table public.meal_fact_history add column if not exists mode text not null default 'prenatal';
alter table public.meal_fact_history drop constraint if exists meal_fact_history_mode_check;
alter table public.meal_fact_history add constraint meal_fact_history_mode_check check (mode in ('prenatal','lactation','regular'));
create index if not exists meal_fact_history_mode_bucket_created_idx on public.meal_fact_history (kind, mode, trimester, created_at desc);

-- Prenatal/lactation modes are mom-only, enforced in the DB (users without a family exempt).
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
