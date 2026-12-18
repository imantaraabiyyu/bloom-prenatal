# Implementation Log — Family groups, per-member menus & nutrition modes, Career radar, local Docker dev

- **Branch:** `feat/family-career-radar` (new, agent-named, created off `feat/gemini-chat-flexible` @ 78c0c54)
- **Triage:** COMPLEX. Plan approved by the user ("approved") before any source edit.
- **kredivo-docs:** located at `~/.claude/kredivo-docs`. The `docker/` conventions were applied (see Step 1).

## Steps → commits

| # | Commit | Files | Notes |
|---|---|---|---|
| 1 | 93741fb | `Dockerfile.local`, `docker-compose.yml`, `.dockerignore`, `.env.docker.example`, `scripts/{docker-entrypoint,docker-env,cron-local}.sh`, `supabase/{config.toml,.gitignore,seed.local.sql}`, `package.json` (+`supabase` devDep, `dev:up`/`dev:down`/`db:reset`/`cron:local`), `.gitignore`, `README.md` | See "Step 1" below. |
| 2 | ced6532 | `supabase/schema.sql` (sections 14–17 + mode trigger), `supabase/seed.local.sql` | Families/members + security-definer RPCs, profile columns (existing profiles backfilled to `prenatal`), `career_opportunities`, `career_runs`, `meal_fact_history.mode`. |
| 3 | 7a6dc55 | `lib/akg.js`, `lib/family.js`, `lib/nutrition.js`, tests | AKG 2019 table. `resolveEffectiveGoals` now takes a trimester string (unchanged) **or** a context. |
| 4 | 102a7e9 | `components/AppNav.js`, `lib/useMember.js`, `app/onboarding/page.js`, the 4 dashboard pages, `globals.css` | The 4 hand-copied topbars became one component; added family gating and per-menu redirects. |
| 5 | 8d671fc | Dashboard / Journal / Profile, `lib/nutrition.js` (`goalRowsToReseed`), `lib/career.js` (constants) | Mode-aware targets and copy. Profile gained Family, About me, Mode (mom), Menu and Career prefs panels. Pregnancy-only panels gated. |
| 6 | e44b528 | `lib/gemini.js` (`CHAT_PERSONAS`), `lib/family.js` (`chatPersonaFor`), chat + transcribe routes | Prenatal prompts are byte-identical (SHA-256 regression test). |
| 7 | da4b919 | `lib/career.js`, `app/dashboard/career/page.js`, `app/api/career/letter/route.js`, `lib/gemini.js` (`generateCoverLetter`, `searchCareerOpportunities`) | Career radar page: manual add, status, notes, dismiss, AI letter drafts. |
| 8 | 29807f5 | `app/api/cron/career/route.js`, `vercel.json`, `lib/career.js` (`selectCareerSearchMembers`, `withDeadline`) | Daily per-member search. Errors are isolated per member and logged in `career_runs`. |
| 9 | fe8dbc9 | `app/api/cron/reminders/route.js`, `lib/reminderLogic.js`, `lib/gemini.js` | Mode-aware nudges and facts, career clause in the morning push, vitamin nag only for members with a vitamin list. Career cron moved to 06:30 WIB. |
| 9b | 0deaacd | `app/dashboard/chat/page.js`, `app/layout.js`, `public/manifest.json` | Chat copy follows the mode. The app/PWA title is family-wide. |

### Step 1 — local dev
- The Supabase CLI stack (`npx supabase start`) is the local DB. Studio is on :54323 and Mailpit on :54324. `config.toml` seeds with `schema.sql` + `seed.local.sql`, so the hosted DB's single source of truth is reused unchanged.
- The `web` service runs `next dev`:
  - bind mount, with named volumes for `node_modules` and `.next`
  - `WATCHPACK_POLLING`
  - `extra_hosts: host.docker.internal:host-gateway` (the Docker daemon here is a Linux VM, not Docker Desktop)
  - a socat forward of `127.0.0.1:54321` → host. The browser and server routes therefore share one `NEXT_PUBLIC_SUPABASE_URL`, so auth cookie names match.
- `.env.docker` takes Supabase keys from `supabase status` and copies the other keys from `.env.local`. Docker's env wins over the bind-mounted `.env.local` (verified: compiled chunks contain `127.0.0.1:54321`).
- **Verified:**
  - `docker compose config` OK
  - pages 200
  - hot reload: an edit to `app/login/page.js` was served within ~3 s, then reverted
  - the container reaches local GoTrue through socat

### Deviations from the approved plan (all small, called out to the user)
1. **DHA in regular mode** uses the FAO/WHO 2010 EPA+DHA guidance by age (150/200/250 mg), instead of "no default". A key without a target would have needed null-handling in every consumer of `resolveEffectiveGoals`.
2. **Career search schedule** is 06:30 WIB (`30 23 * * *`), not 06:59. The 07:00 morning push announces new items, and a search that takes ~10–50 s would otherwise race it.
3. **Demo invite code** is `DEMA24`, not `DEMO42`. "O" isn't in the invite-code alphabet, which the UI validator caught.
4. **Journal week label**: rather than "prenatal mode only", the label shows for any entry within 42 weeks of HPHT. Mom's pregnancy entries keep their label after she switches mode. Dad/kid never have an HPHT.
5. **About me save** re-seeds only *unedited* fixed goals, so AKG updates to the new age/sex without overwriting numbers the member set. A mode switch still re-seeds all fixed goals after confirmation, as planned.
6. **Extra:**
   - The dinner "belum minum vitamin" line now requires the member to have a vitamin list. Otherwise every dad/kid would be nagged nightly.
   - `DEFAULT_VITAMINS` (prenatal supplements) are seeded only for non-regular members.
   - The chat page copy and the app title/manifest are now family-wide.

## Tests

`npx vitest run`: **229 passed (229)**, 8 files. That's 198 at step 3 → 229 now; the pre-existing suites all still pass.

New and changed test files:
- `lib/family.test.js`: menus, toggles, Profile always on, redirects, mode rules, invite codes, error mapping, `chatPersonaFor`
- `lib/akg.test.js`:
  - age and month math
  - AKG cells pinned against the Permenkes table (e.g. M 19–29: 2650 kcal / 65 g protein; F 30–49: 18 mg iron)
  - lactation additions (+330/+20 first 6 months, +400/+15 second)
  - kids' limits, DHA by age
  - `nutritionContextFor`
- `lib/nutrition.test.js`:
  - the old trimester-string call is identical to an explicit prenatal context (regression)
  - AKG fallbacks; member rows still override
  - seed rows, `goalRowsToReseed` (all vs onlyUnedited, custom rows untouched)
- `lib/career.test.js`:
  - `daysLeft`, filter/sort/stats parity with the artifact
  - URL safety and dedupe normalization (incl. the seeded artifact keys)
  - sanitizer drops http/js/missing URLs, bad kinds, short titles, closed deadlines; clips and caps
  - lenient JSON, prompt (adult vs kid), manual add validation
  - member selection for the cron, `withDeadline`
- `lib/gemini.test.js`:
  - **SHA-256 fingerprints of the prenatal chat, transcription, nudge and fun-fact requests captured *before* the change. They still match.**
  - non-prenatal personas never mention pregnancy
  - transcription says "jurnal pribadi"
  - per-mode nudge and fact prompts
- `lib/reminderLogic.test.js`: career clause, morning body regression, mode-aware fallback banks contain no pregnancy wording

## Manual / integration verification (local Docker + local Supabase)

**RLS / RPC smoke test.** Logged in as the 4 demo users via GoTrue + PostgREST. 21/21 passed:
- a member sees only their own career items
- family members see each other's roster but not each other's profiles
- direct inserts into `family_members` are blocked (403)
- join preview shows the taken roles
- `role_taken`, `invalid_code`, `already_in_family` and `not_owner` are enforced
- dad can't set prenatal mode (trigger, `mode_not_allowed`)
- create → leave deletes an empty family
- anon can't call the RPCs (401)

**Idempotency.** The new schema sections (from `FAMILY GROUPS` to EOF) ran twice on top of seeded data with `ON_ERROR_STOP=1`: exit 0.

**Browser (Playwright + local Chrome, script kept in the session scratchpad, not the repo):**
- **Step 4:** solo user → `/onboarding`; join preview disables Ibu/Ayah; joined as kid; nav shows 5 items; dad role label; mom still sees the trimester row.
- **Step 5:**
  - Dad: regular-mode dashboard; Profile shows 3 members, invite code, no pregnancy or baby-name panels; calories = 2550 (AKG M 30–49); hiding Jurnal removes it from the nav and `/dashboard/journal` redirects.
  - Mom: prenatal 2200 → Regular 2150 (AKG F 30) → Prenatal 2200.
  - Kid: switching sex re-seeds 2400 → 2050.
- **Step 7:** Dad sees the 4 seeded scholarships; manual add sorts first by deadline; a duplicate URL gets a friendly error (the expected 409); kind tab filters; status and notes persist across a reload; dismiss hides the item. Kid's list is private and empty. The mobile layout (390 px) has no horizontal overflow.

**Crons via `npm run cron:local`:**
- `career`: no-auth → 401. The first run searched 2 members; Dad was skipped because his seeded run is dated today. The second run searched 0. `?force=1` searched 3.
- `reminders` (morning, lunch, dinner, night) with fake subscriptions for all 3 members: all 200, no runtime errors.

**Not verified end-to-end: real Gemini output.** `.env.local` has an empty `GEMINI_API_KEY`, and the key in `GEMINI_API_KEY_FALLBACKS` is rejected by Google (`API_KEY_INVALID`). Locally, the career search, cover letters, chat and nudges therefore only exercised their error and fallback paths. The parsing and sanitizing of search output is unit-tested. Verify with a valid key: `npm run cron:local -- "career?force=1"`, then use "Buat draf surat" on an item.

## Things found along the way (not changed, outside scope)
- `app/login/page.js` has a pre-existing race: clicking "Masuk" before its dynamic Supabase import finishes throws `Cannot read properties of null (reading 'auth')`. Only a bot is that fast, but a guard would be cheap. Candidate for a separate improvement.
- Older `schema.sql` sections use `create policy` without `drop policy if exists`, so re-running the *whole* file on an existing DB errors. The README now says to run only the new family section on the hosted DB.
- No env-var centralization exists (bare `process.env` reads across `lib/`). The new code follows the existing pattern and adds no new env vars.

## Deploy checklist (for the user — nothing was pushed or deployed)
1. Supabase SQL editor (hosted): run `supabase/schema.sql` **from** `-- ================= FAMILY GROUPS (keluarga) =================` **to the end**.
2. Merge/deploy the branch. Vercel picks up the new `/api/cron/career` cron. Check the Hobby plan's cron limit; there are now 5 crons.
3. Make sure `GEMINI_API_KEY` in Vercel is valid. The search uses the low-tier `GEMINI_MODEL` chain with the `google_search` tool.
4. On next login, each account creates or joins a family. Fill in **Profil → Preferensi Career radar** for the daily search to run.
5. Once Bloom's Career radar is working, decide whether to pause the claude.ai scheduled task and artifact. They aren't touched by this change.
