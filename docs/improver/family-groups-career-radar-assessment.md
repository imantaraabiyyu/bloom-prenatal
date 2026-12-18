# Assessment — Family groups, per-role menus, and Career radar

Branch: `feat/family-career-radar` (new, created off `feat/gemini-chat-flexible` @ 78c0c54)

## Request

Turn Bloom from a single-user prenatal tracker into a "family growth" app:
a family group with mom, dad and kid members, each with their own menu.
- dad: Career radar
- mom: Career radar + every prenatal feature
- kid: Career radar

Career radar is currently a standalone claude.ai artifact
(https://claude.ai/artifact/QrVRgznwtDNsBVDvE536xs). It is a job and
scholarship tracker, filled daily at 06:59 WIB by a cloud scheduled task.

## Current behavior

### Auth & routing
- `app/page.js`: client-side `getSession()` → `/dashboard` or `/login`.
- `app/login/page.js`: Supabase email+password login and sign-up. There's no
  invite or family concept.
- There's no `middleware.js` and no `app/dashboard/layout.js`. Each of the 4
  dashboard pages (`app/dashboard/page.js`, `journal/page.js`, `chat/page.js`,
  `profile/page.js`) runs its own `getSession()` and redirects to `/login`
  in a `useEffect`.

### Navigation
- The topbar nav (Dashboard / Jurnal / Chat / Profil, lucide icons) is
  **copied by hand into each page**: `app/dashboard/page.js:546-558`,
  `journal/page.js:690-702`, `chat/page.js:545-557`,
  `profile/page.js:564-576`. Each copy hard-codes its own `active` class.
- Every one of these pages is prenatal-specific. The Dashboard has nutrition
  rings and trimester, Jurnal is the pregnancy journal, Chat is nutrition
  chat, and Profil holds HPHT, pre-pregnancy weight, the weight tracker,
  nutrient goals and baby names. Profil also holds the generic parts:
  name and notifications.

### Data (`supabase/schema.sql`)
- There are 13 tables. Every user-data table has `user_id → auth.users` and
  owner-only RLS (`auth.uid() = user_id`).
- `profiles(user_id, trimester, hpht, name, pre_pregnancy_weight_kg, height_cm)`.
  It has no role, no family and no menu preferences.
- `meal_fact_history` is the only table without per-user RLS. Only the
  service-role client uses it.
- The schema is applied by hand: run the whole file in the Supabase SQL
  editor. It's idempotent (`if not exists`), and there's no migration tool.

### Server side
- `lib/supabaseServer.js`: cookie-session client, used by API routes to
  `getUser()`.
- `lib/supabaseAdmin.js`: service-role client. It's documented as cron-only
  and bypasses RLS.
- `app/api/cron/reminders/route.js`: the single cron route. It's guarded by
  `Bearer CRON_SECRET` and dispatched by `?kind=`. There are 4 schedules in
  `vercel.json`, with `maxDuration` 60.
- `lib/gemini.js`: REST `generateContent` / `streamGenerateContent` with
  model and API-key fallback chains (`GEMINI_MODEL`, `GEMINI_API_KEY`,
  …). It has no Google Search grounding tool yet. A daily opportunity search
  would need `tools: [{ google_search: {} }]` (or manual entry only).

### Tests
- vitest. `lib/*.test.js` covers pure helpers (nutrition, weight,
  reminderLogic, gemini, chatErrors). There are no React component tests, so
  new logic should live in pure `lib/` helpers to be testable.

## What the change touches (at minimum)
- **Schema:** new `families` / `family_members` (role) tables, plus
  invite mechanics. New `career_opportunities` table (fields from the
  artifact: kind, title, org, location, deadline, deadline_note, fit, url,
  found, status, notes, letter). RLS that is family-aware, not just
  owner-only.
- **Navigation:** pull the copied topbar out into one shared component that
  shows menu items based on the member's role and preferences. Guard the
  prenatal routes for non-mom members.
- **New page:** `app/dashboard/career/page.js` (Career radar UI).
- **Profile / family management UI:** create a family, invite and join,
  pick a role.
- **Optional:** a daily career search cron (Gemini + Google Search) and
  seeding the 4 scholarships from the artifact.
- **Existing users:** the current account(s) must keep working. They
  probably become "mom" of an auto-created family.

## Ambiguities the description doesn't resolve
1. **Career data scope:** is each member's list private, visible to the
   family, or one shared family board?
2. **How opportunities arrive:** a daily in-app cron (Gemini + Google
   Search, per-member preferences), manual add only, or both? What happens
   to the artifact and its cloud scheduled task?
3. **Kid's Career radar:** the same job + scholarship content, or a
   school/scholarship/competition focus?
4. **Joining a family:** invite code or link, the owner adds by email, or
   something else? Who picks the role?
5. **"Own preferences for their menu":** a fixed menu per role, or the role
   sets defaults and each member can toggle items?
6. **Existing account:** does it become mom and the family owner
   automatically?
7. **Cross-member visibility of prenatal data:** can dad see mom's
   Dashboard or Jurnal (read-only)? The request says dad's menu is Career
   radar only.
8. **Per-member career preferences:** do search keywords, kinds and
   location live on each member's profile?

Triage: COMPLEX — new tables plus family-aware RLS (schema impact), auth/role
gating across every dashboard route (auth area, high blast radius), many new
files, and 8 open design questions.
