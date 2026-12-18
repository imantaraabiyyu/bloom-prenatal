-- Local-dev seed data. Loaded ONLY by the local Supabase stack, after
-- supabase/migrations/, on `npm run db:reset` / first `supabase start` (see
-- supabase/config.toml [db.seed]). NEVER run this on the hosted database.
--
-- Demo accounts (password for all: bloom123):
--   mom@bloom.local  — "Keluarga Demo" owner, prenatal mode (~22 weeks)
--   dad@bloom.local  — dad, regular mode, Career radar with 4 scholarships
--   kid@bloom.local  — kid (born 2013), regular mode, school-level career focus
--   solo@bloom.local — no family yet (to try the onboarding screen)
-- Family invite code: DEMA24

do $$
declare
  demo record;
begin
  for demo in
    select * from (values
      ('11111111-1111-1111-1111-111111111111'::uuid, 'mom@bloom.local'),
      ('22222222-2222-2222-2222-222222222222'::uuid, 'dad@bloom.local'),
      ('33333333-3333-3333-3333-333333333333'::uuid, 'kid@bloom.local'),
      ('44444444-4444-4444-4444-444444444444'::uuid, 'solo@bloom.local')
    ) as t(id, email)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token
    ) values (
      '00000000-0000-0000-0000-000000000000', demo.id, 'authenticated', 'authenticated', demo.email,
      extensions.crypt('bloom123', extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', '{}', now(), now(),
      '', '', '', '', '', '', '', ''
    ) on conflict (id) do nothing;

    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), demo.id, demo.id::text,
            json_build_object('sub', demo.id::text, 'email', demo.email, 'email_verified', true)::jsonb,
            'email', now(), now(), now())
    on conflict do nothing;
  end loop;
end $$;

insert into public.profiles (user_id, name, nutrition_mode, hpht, birth_date, sex, career_prefs) values
  ('11111111-1111-1111-1111-111111111111', 'Bunda Demo', 'prenatal', current_date - 154, '1996-04-12', 'female',
   '{"focus": "remote content writer or admin jobs, part-time", "kinds": ["remote","indonesia"], "locations": "Indonesia / remote"}'),
  ('22222222-2222-2222-2222-222222222222', 'Ayah Demo', 'regular', null, '1995-08-20', 'male',
   '{"focus": "Machine Learning Engineer (credit risk / fintech), fully funded Master''s scholarships in data science or AI", "kinds": ["remote","indonesia","scholarship"], "locations": "Indonesia, remote APAC/EU", "cv_summary": "ML Engineer at a fintech (credit scoring, salary estimation) since 2022; previously software/data engineer (2020-2022). S1 Informatics."}'),
  ('33333333-3333-3333-3333-333333333333', 'Kakak Demo', 'regular', null, '2013-02-03', 'male',
   '{"focus": "beasiswa SMP/SMA, olimpiade sains dan matematika, lomba coding untuk pelajar", "kinds": ["scholarship","program"], "locations": "Indonesia"}'),
  ('44444444-4444-4444-4444-444444444444', 'Solo Demo', 'regular', null, null, null, '{}')
on conflict (user_id) do nothing;

insert into public.families (id, name, invite_code, owner_id) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Keluarga Demo', 'DEMA24', '11111111-1111-1111-1111-111111111111')
on conflict (id) do nothing;

insert into public.family_members (family_id, user_id, role, joined_at) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'mom', now() - interval '3 days'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'dad', now() - interval '2 days'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '33333333-3333-3333-3333-333333333333', 'kid', now() - interval '1 day')
on conflict do nothing;

-- Dad's Career radar: the 4 scholarships from the original Career radar
-- artifact (seeded 2026-12-18).
insert into public.career_opportunities (user_id, kind, title, org, location, deadline, deadline_note, fit, url, found, source, dedupe_key) values
  ('22222222-2222-2222-2222-222222222222', 'scholarship', 'Australia Awards Scholarship, 2028 intake', 'Australian Government (DFAT)', 'Australia', null,
   'Expected to open Feb 2027 (estimate)',
   'Fully funded Master''s; the 2027 intake prioritised digitalisation, AI and semiconductors, which suits an ML engineer.',
   'https://australiaawardsindonesia.org', '2026-12-18', 'manual', 'url:australiaawardsindonesia.org'),
  ('22222222-2222-2222-2222-222222222222', 'scholarship', 'Chevening Scholarship 2028/29', 'UK Government (FCDO)', 'United Kingdom, 1-year Master''s', null,
   'Next round opens around Aug 2027',
   'Covers tuition, living costs and flights; you meet the 2+ years'' work experience rule. Requires 2 years back in Indonesia afterwards.',
   'https://chevening.org/application-timeline', '2026-12-18', 'manual', 'url:chevening.org/application-timeline'),
  ('22222222-2222-2222-2222-222222222222', 'scholarship', 'Erasmus Mundus Joint Master''s in data and AI (e.g. BDMA)', 'European Union – Erasmus Mundus', 'Europe, 2 years across several universities', null,
   'Usually January – check each program',
   'Fully funded with monthly allowance; data-engineering and ML programs match your ETL and credit-scoring work. Needs an English test score.',
   'https://www.eacea.ec.europa.eu/scholarships/erasmus-mundus-catalogue_en', '2026-12-18', 'manual', 'url:eacea.ec.europa.eu/scholarships/erasmus-mundus-catalogue_en'),
  ('22222222-2222-2222-2222-222222222222', 'scholarship', 'LPDP Master''s scholarship, 2027 round 1', 'LPDP, Ministry of Finance', 'Indonesia or abroad', null,
   'Expected late Jan–Feb 2027 (unconfirmed)',
   'Full tuition plus living allowance for a Master''s at home or abroad; AI and digital fields are priorities. Family allowance is for doctoral awardees only.',
   'https://lpdp.kemenkeu.go.id', '2026-12-18', 'manual', 'url:lpdp.kemenkeu.go.id')
on conflict (user_id, dedupe_key) do nothing;

insert into public.career_runs (user_id, run_date, added) values
  ('22222222-2222-2222-2222-222222222222', '2026-12-18', 4);

-- Mom's kick counter history: five finished sessions over the last 5 days
-- (relative to the reset date, times in WIB), one of them under the
-- 10-in-2-hours goal.
insert into public.kick_sessions (user_id, date, started_at, ended_at, end_reason, kick_offsets, note) values
  ('11111111-1111-1111-1111-111111111111', current_date - 5, ((current_date - 5) + time '20:05') at time zone 'Asia/Jakarta', ((current_date - 5) + time '20:31') at time zone 'Asia/Jakarta', 'goal',
   '{40,150,290,420,600,780,930,1100,1350,1560}', 'Setelah makan malam'),
  ('11111111-1111-1111-1111-111111111111', current_date - 4, ((current_date - 4) + time '19:40') at time zone 'Asia/Jakarta', ((current_date - 4) + time '20:02') at time zone 'Asia/Jakarta', 'goal',
   '{30,110,240,330,470,610,800,950,1100,1320}', ''),
  ('11111111-1111-1111-1111-111111111111', current_date - 3, ((current_date - 3) + time '13:10') at time zone 'Asia/Jakarta', ((current_date - 3) + time '15:10') at time zone 'Asia/Jakarta', 'timeout',
   '{300,900,1800,2700,3900,5200,6500}', 'Siang, habis rapat'),
  ('11111111-1111-1111-1111-111111111111', current_date - 3, ((current_date - 3) + time '15:30') at time zone 'Asia/Jakarta', ((current_date - 3) + time '16:08') at time zone 'Asia/Jakarta', 'goal',
   '{60,200,380,520,760,980,1300,1650,1900,2280}', 'Miring kiri, sesudah minum jus'),
  ('11111111-1111-1111-1111-111111111111', current_date - 1, ((current_date - 1) + time '21:00') at time zone 'Asia/Jakarta', ((current_date - 1) + time '21:19') at time zone 'Asia/Jakarta', 'goal',
   '{20,90,180,300,410,560,700,850,990,1140}', '');
