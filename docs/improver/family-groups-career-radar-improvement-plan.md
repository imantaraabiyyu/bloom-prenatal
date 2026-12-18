# Improvement Plan — Family groups, per-member menus & nutrition modes, Career radar, local Docker dev

Branch: `feat/family-career-radar` (off `feat/gemini-chat-flexible` @ 78c0c54)

## Goal

Turn Bloom from a single-user prenatal tracker into a family growth app:

1. **Family groups.** A member creates a family and shares a short invite
   code. Others sign up, enter the code and pick a role (mom / dad / kid).
   Accounts with no family see a one-time "create or join" screen. Existing
   prenatal data is untouched.
2. **Per-member menus.** The role sets the default menu, and each member can
   turn items on or off in Profile. Prenatal-specific parts appear only in
   prenatal mode.
3. **Nutrition modes per member.** `prenatal` (mom only, today's behavior),
   `lactation` (mom only, breastfeeding), and `regular` (everyone).
   Regular/lactation defaults come from **AKG 2019 (Permenkes 28/2019)** by
   age + sex (+ the lactation additions). Dad and Kid get a full nutrition
   tracker. Mom switches modes when her pregnancy ends.
4. **Career radar inside Bloom.** Each member has a private list. A daily
   Vercel cron (Gemini + Google Search) finds items from **each member's own
   preferences**, so Dad's are e.g. remote ML jobs and Kid's are e.g.
   school scholarships and competitions. Members can also add items by hand.
   Each item has a status, notes and an on-demand drafted cover letter.
5. **Mode-aware push reminders for everyone,** plus "N new on Career radar"
   in the morning push.
6. **Local dev:** Docker Compose runs the Next.js dev server with hot reload
   against a **local Supabase** (Supabase CLI), so schema/RLS changes are
   tested without touching the hosted database.

## Current behavior (see the assessment)

- There's no family/role concept. Every table is owner-only RLS
  (`supabase/schema.sql`).
- Nav is copied by hand into 4 pages: `app/dashboard/page.js:546`,
  `journal/page.js:690`, `chat/page.js:545`, `profile/page.js:564`. Auth is
  a per-page `getSession()` redirect.
- Pregnancy is built into:
  - `TARGETS.t1-t3` / `LIMITS` (`lib/nutrition.js:7,75`)
  - `resolveEffectiveGoals(goalRows, trimester)` (`lib/nutrition.js:212`)
  - the chat persona (`lib/gemini.js:139` "untuk ibu hamil")
  - the journal's week/trimester labels (`journal/page.js:33,705`)
  - Profile's HPHT, IOM weight gain and baby names
  - cron nudges and fun facts (`lib/gemini.js:820-910`,
    `app/api/cron/reminders/route.js:166-237`)
- `nutrient_goals` rows, once seeded, override defaults whatever the
  trimester (`lib/nutrition.js:212-240`). A mode switch therefore needs to
  re-seed them.
- There's no Docker/compose. `.env.local` points at the hosted Supabase.

## Proposed change — design decisions

### A. Local dev (Docker Compose + local Supabase)
- **Supabase CLI** (`supabase` npm devDependency) provides the local stack
  (`npx supabase start`, its own Docker containers, Studio on :54323).
  `supabase/config.toml` lists `./schema.sql` (unchanged, still the single
  source of truth for the hosted DB) plus a new `./seed.local.sql` as
  `db.seed.sql_paths`. `supabase db reset` rebuilds the local DB from
  scratch.
- **`Dockerfile.local`**: a dev image following the shape of the
  kredivo-docs `.local` variant guidance (non-root user, `dumb-init`,
  `/app` workdir, TZ Asia/Jakarta), adapted to Node because the template is
  Python-only. The base is a pinned `node:20.x-bookworm-slim`, and the
  image adds `socat`.
- **`docker-compose.yml`** has one `web` service:
  - runs `next dev` on :3000
  - bind-mounts `.:/app` with named volumes for `node_modules` and `.next`,
    so Linux deps don't clash with the Mac host
  - `WATCHPACK_POLLING=true` for reliable hot reload on macOS bind mounts
  - `env_file: .env.docker`
  - An entrypoint forwards `127.0.0.1:54321` inside the container to
    `host.docker.internal:54321` (socat). The **same**
    `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` then works from both
    the browser and the server routes. No app code change, and the auth
    cookie names stay identical.
- **`scripts/docker-env.sh`** generates `.env.docker` from
  `npx supabase status -o env` (local URL, anon and service keys) plus
  non-Supabase keys copied from `.env.local` (Gemini, VAPID, CRON_SECRET).
  `.env.docker` is gitignored; `.env.docker.example` is committed.
- **npm scripts:**
  - `dev:up`: supabase start, env script, `docker compose up --build`
  - `dev:down`
  - `db:reset`
  - `cron:local`: curls a cron route with CRON_SECRET, since Vercel crons
    don't fire locally
- **`seed.local.sql`**: a demo family (mom/dad/kid users with known
  passwords, local only), plus the 4 artifact scholarships as Dad's career
  items.
- README: new "Local development with Docker" section.

### B. Schema (additive, idempotent; appended to `supabase/schema.sql`)
- `families(id, name, invite_code unique, owner_id, created_at)`.
- `family_members(family_id, user_id unique, role check in
  ('mom','dad','kid'), joined_at)`. **One family per user. At most one
  mom and one dad per family; multiple kids allowed.**
- RLS:
  - Members can select their own family and its members, through a
    `security definer` helper `is_family_member(fid)` to avoid recursive
    RLS.
  - Writes go only through `security definer` RPCs:
    - `create_family(name, role)`
    - `join_family(code, role)`, which checks the role slot
    - `leave_family()`
    - `remove_family_member(user_id)` (owner only)
    - `regenerate_invite_code()` (owner only)
  - Invite codes are 6 characters from an unambiguous alphabet.
- `profiles` adds:
  - `birth_date date`
  - `sex text check ('male','female')`
  - `nutrition_mode text check ('prenatal','lactation','regular')`
  - `lactation_start date`, the baby's birth date, which picks the AKG
    0-6 vs 7-12 month addition
  - `menu_prefs jsonb default '{}'` (per-item on/off overrides)
  - `career_prefs jsonb default '{}'` (`focus` free text, `kinds[]`,
    `locations`, `cv_summary` for letters)
  - **Backfill:** existing profile rows get `nutrition_mode='prenatal'`
    (today's behavior preserved). New rows default to `'regular'`.
- `career_opportunities`:
  - columns: `id, user_id, kind check
    ('remote','indonesia','scholarship','program'), title, org, location,
    deadline date, deadline_note, fit, url, found date, status check
    (new/saved/applied/interview/offer/dismissed), notes, letter, source
    check ('cron','manual'), dedupe_key, created_at, updated_at`
  - `unique(user_id, dedupe_key)`
  - owner-only RLS (private per member)
  - indexes: `(user_id, status)`, `(user_id, deadline)`, `(user_id, found desc)`
- `career_runs(user_id, run_date, added, error, created_at)`: owner can
  select it (for the "last scan" header). Only the service role writes it.
- `meal_fact_history` adds `mode text default 'prenatal'`, so lunch fun
  facts are bucketed by mode as well as trimester.

### C. Pure logic (testable `lib/` modules)
- **`lib/family.js`:**
  - `MENU_ITEMS` (dashboard, journal, chat, career, profile)
  - `defaultMenuForRole(role)` (mom: all; dad and kid: dashboard, journal,
    chat, career, profile)
  - `resolveMenu(role, menuPrefs)`. Profile can never be turned off.
  - `canUseMode(role, mode)`: prenatal and lactation are mom-only
  - `validateInviteCode`
- **`lib/akg.js`:** AKG 2019 tables for the tracked nutrients (energy,
  protein, fiber, water, calcium, iron, folate, vitamin D, vitamin K) by
  age group × sex.
  - `ageInYears(birthDate, today)`
  - `akgDefaults({ ageYears, sex, mode, lactationMonths })`
  - Regular-mode limits: sugar 50 g / sodium 2000 mg (Kemenkes GGL), with
    lower values for kids.
  - DHA has no AKG value. In regular mode it gets **no default** and isn't
    shown unless a member sets it; lactation keeps 200 mg.
  - Values are checked against the published table during implementation
    and cited in code comments.
- **`lib/nutrition.js`:** `resolveEffectiveGoals(goalRows, ctx)` accepts
  either the old `trimester` string (unchanged path, so existing callers
  and tests stay valid) or `{ mode, trimester, birthDate, sex,
  lactationStart, today }`. New `defaultGoalsForContext(ctx)` is used for
  fallbacks and for re-seeding.
- **`lib/career.js`:**
  - `daysLeft`, `sortOpportunities`, `filterOpportunities` (logic ported
    from the artifact)
  - `buildDedupeKey(item)` (normalized URL, else title+org)
  - `sanitizeCareerItems(rawGeminiJson)`: validates kind, an https-only
    URL, ISO deadlines and length caps
  - `buildCareerSearchPrompt(prefs, role, ageYears)`
- **`lib/reminderLogic.js`:** mode-aware body builders and a fallback
  nudge/fact list for regular and lactation, plus
  `buildCareerClause(newCount)`.

### D. Shared shell + gating
- **`components/AppNav.js`** replaces the 4 copied topbars. It renders only
  the member's resolved menu items and marks the active one from
  `usePathname()`.
- **`lib/useMember.js`** (client hook) loads session, profile, family
  membership and the resolved menu in one place. It redirects:
  - no session → `/login`
  - no family → `/onboarding`
  - page not in menu → first allowed page
- **`app/onboarding/page.js`**: create a family (name + my role) or join
  with a code (+ role). It shows the role slots that are taken.

### E. Nutrition modes in existing pages
- **Dashboard:**
  - targets from `resolveEffectiveGoals(goalRows, ctx)`
  - trimester row and "kehamilan" copy only in prenatal mode
  - mode-appropriate header text
- **Chat:** `buildSystemPrompt(effectiveGoals, persona)`, where the persona
  is prenatal (today's text, unchanged), lactation ("ibu menyusui") or
  regular (adult / child by age). The chat route loads the mode context
  instead of only `hpht`.
- **Journal:**
  - available to all
  - the week/trimester label and the "Jurnal · kehamilan" eyebrow only in
    prenatal mode
  - the voice-note transcription prompt loses the "kehamilan" wording in
    non-prenatal modes
- **Profile:**
  - new **Family** section (members, invite code + copy, regenerate and
    remove for the owner, leave)
  - **About me** (birth date, sex; sex is fixed to female for mom)
  - **Nutrition mode** (mom only: Prenatal / Breastfeeding + baby birth
    date / Regular)
  - **Menu** toggles
  - **Career preferences** (focus, kinds, locations, CV summary)
  - HPHT and baby names: prenatal only
  - weight tracker: shown to all, IOM gain target only in prenatal mode
- **Mode switch** asks for confirmation, then re-seeds the *fixed*
  (non-custom) `nutrient_goals` rows with the new mode's defaults. Custom
  rows are kept, and old meals and journal entries are untouched.

### F. Career radar
- **`app/dashboard/career/page.js`**: kind tabs, status and sort filters, a
  big days-left number (red ≤ 21 days), Dismiss, notes (saved on blur),
  Copy letter, and a "last scan" header. It's a Bloom-styled port of the
  artifact UI. Also an **"Add manually"** form.
- **`app/api/career/letter/route.js`**: POST `{ id }`, cookie-session auth,
  owner check. Gemini drafts a cover letter from the item plus
  `career_prefs.cv_summary` and stores it in `letter`. Uses the chat
  model/key tier.
- **`app/api/cron/career/route.js`**, guarded by `CRON_SECRET`:
  - reads all members whose menu includes Career radar and who have a
    `career_prefs.focus`
  - runs one Gemini call per member with `tools: [{ google_search: {} }]`
    (lenient JSON parse, since grounding can't be combined with a JSON
    response schema)
  - sanitizes, dedupes and inserts with `source='cron'`, then writes a
    `career_runs` row
  - members run concurrently with `Promise.allSettled`; one member failing
    doesn't affect the others
  - `maxDuration` 60
- **`vercel.json`**: add `{"path":"/api/cron/career","schedule":"59 23 * *
  *"}` (06:59 WIB). Vercel Hobby allows once-daily crons; this makes 5 in
  total.

### G. Reminders (`app/api/cron/reminders/route.js`)
- Each user's mode decides the content: prenatal is byte-for-byte today's
  text; lactation and regular use the new Gemini prompts and fallbacks.
- The lunch fun fact is bucketed by `(mode, trimester)`.
- The morning slot adds a `buildCareerClause` line when the member has
  `career_opportunities` with `found = today` and `status = 'new'`.

## Scope

### In scope
- **New files:**
  - Docker/dev: `Dockerfile.local`, `docker-compose.yml`, `.dockerignore`,
    `.env.docker.example`, `scripts/docker-env.sh`,
    `supabase/config.toml`, `supabase/seed.local.sql`
  - Logic: `lib/family.js`, `lib/akg.js`, `lib/career.js`,
    `lib/useMember.js`
  - UI: `components/AppNav.js`, `app/onboarding/page.js`,
    `app/dashboard/career/page.js`
  - API: `app/api/career/letter/route.js`, `app/api/cron/career/route.js`
  - Tests: `lib/family.test.js`, `lib/akg.test.js`, `lib/career.test.js`
- **Changed files:**
  - `supabase/schema.sql` (additive sections 14-17)
  - `lib/nutrition.js`, `lib/gemini.js`, `lib/reminderLogic.js`
  - the 4 dashboard pages and `app/api/nutrition-chat/route.js`
  - `app/api/journal/transcribe/route.js`,
    `app/api/cron/reminders/route.js`
  - `vercel.json`, `package.json` (supabase devDep + scripts),
    `.gitignore`, `README.md`, `app/globals.css`
  - existing test files (new cases)

### Out of scope / non-goals
- Any family member reading another member's data (prenatal, nutrition,
  career). Everything stays private per member, except the family roster
  itself.
- Parents creating kid accounts on the kid's behalf, email invites, and
  multiple families per user.
- Changing the existing prenatal TARGETS values or prenatal reminder text.
- Pushing, deploying, or running the new schema on the hosted Supabase.
  That's done by you after review (instructions go in the log and README).
- Migrating `schema.sql` into numbered Supabase migrations.
- Turning off the claude.ai artifact or its scheduled task. That's your
  call once Bloom's cron is live.
- A production Dockerfile (Vercel deploys as before).

## Steps (one local commit each)
1. **Local dev environment:** Supabase CLI config, `Dockerfile.local`,
   compose, env script, npm scripts, `.gitignore`, README. Verified with
   `docker compose config` and the app answering on :3000 against local
   Supabase with the **current** schema.
2. **Schema:** families, members and RPCs; profile columns + backfill;
   career tables; `meal_fact_history.mode`. Plus `seed.local.sql`.
   Verified with `supabase db reset` and RPC/RLS smoke queries via `psql`
   as different users.
3. **`lib/family.js` + `lib/akg.js` + the `resolveEffectiveGoals` context
   overload**, with tests.
4. **`lib/useMember.js` + `components/AppNav.js` + `/onboarding`.** Replace
   the 4 topbars and gate routes.
5. **Nutrition modes in Dashboard / Journal / Profile:** About me, mode
   switch + re-seed, Family, Menu, Career prefs, prenatal-only parts.
6. **Chat + transcription:** mode-aware personas.
7. **`lib/career.js` + the Career radar page + manual add + letter route,**
   with tests.
8. **Career cron route + `vercel.json`,** with tests of the pure parts.
9. **Reminders:** mode-aware content and the career clause, with tests.
10. **Docs:** implementation log, README env/cron notes.

## Data / schema impact
- Additive only: new tables, columns, functions and policies. Nothing
  dropped or renamed. The file stays idempotent (`if not exists`,
  `create or replace`, `drop policy if exists` before `create policy` for
  the new policies).
- Backfill: existing `profiles` → `nutrition_mode='prenatal'`.
- Existing accounts land on `/onboarding` once. Their data is unaffected.
- The hosted DB is updated **by you**, by running the updated
  `schema.sql` in the SQL editor. It's tested locally first.

## Risks & mitigations
- **RLS recursion or leakage on family tables:** use security-definer
  helpers and RPCs. Smoke-test with `psql` by `set role authenticated` +
  JWT claims for 2 users in different families. They must not see each
  other.
- **Breaking prenatal behavior while generalizing:** the old
  `resolveEffectiveGoals(rows, 't2')` signature keeps working, and all
  existing tests must stay green. Prenatal prompt/reminder text is kept
  verbatim, with a regression test asserting it.
- **Wrong AKG values:** values are copied from the published table and
  cited, with tests pinning a few known cells (e.g. adult male 19-29:
  2650 kcal, protein 65 g). Everything stays editable per member.
- **Gemini grounding output is free text, and may contain bad or invented
  URLs:** strict sanitizer (https only, required fields, caps). The prompt
  asks only for postings with an official URL. Items are marked
  `source='cron'`, and the member can dismiss them.
- **Cron timeout with many members:** concurrent per-member calls, a
  60 s cap and per-member error isolation. At family scale this is a
  handful of calls.
- **Hot reload on macOS bind mounts:** `WATCHPACK_POLLING`. The
  `node_modules` volume avoids native binary mismatches.
- **Container → host Supabase networking:** the socat forward keeps one URL
  for browser and server. Fallback, documented: run `npm run dev` on the
  host.

## Test plan (vitest)
- **family:**
  - default menus per role
  - toggles respected, and Profile can't be turned off
  - `canUseMode` (dad/kid can't use prenatal or lactation)
  - invite code validation
- **akg:**
  - age from birth date (boundary days)
  - group lookup for kid ages 7, 12, 15 and adult M/F
  - lactation 0-6 vs 7-12 month additions
  - regular mode has no DHA default
- **nutrition:**
  - the old trimester signature gives identical output (regression)
  - context signature: prenatal uses TARGETS, regular/lactation use AKG,
    rows still override
  - re-seed builder keeps custom rows
- **career:**
  - `daysLeft`, sort/filter parity with the artifact
  - `dedupeKey` normalization (trailing slash, utm params, case)
  - sanitizer drops http/js URLs, bad kinds and missing titles, and
    clamps lengths
  - prompt includes the member's focus and kinds
- **reminderLogic / gemini:**
  - prenatal bodies and prompt unchanged (regression)
  - regular/lactation variants have no pregnancy wording
  - career clause appears only when count > 0
- **Manual/integration:** `supabase db reset` succeeds; RLS smoke queries;
  the app runs in Docker and hot-reloads an edited file; onboarding →
  menus per role → Career radar add/status/notes using the seeded demo
  family.

## Standards notes
- **kredivo-docs `docker/`** was consulted. Its Dockerfile template is
  Python-specific, so `Dockerfile.local` mirrors its *conventions*
  (`.local` dev variant, non-root user, `dumb-init`, `/app`, TZ) on a
  pinned Node base. The compose file mirrors the template's local-dev-only
  shape (`app` service with `env_file`, bind mount, dev-server command).
  The DB comes from the Supabase CLI stack instead of a bare `postgres`
  service, because the app needs Supabase Auth, Storage and PostgREST,
  not just Postgres. The CLI persists data in named Docker volumes,
  satisfying the "stateful services need a volume" rule. No AWS is used,
  so there's no localstack; no Redis either.
- No WIF / SSO / Terraform areas are touched. Auth stays Supabase Auth;
  only family membership is added on top.
