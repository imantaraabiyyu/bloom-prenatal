# Assessment — Kick counter (Penghitung tendangan) for mom

- **Branch:** `feat/family-career-radar` (existing, user's choice)
- **Request:** an interactive baby-kick tracker for mom, like the reference screenshot:
  - a "Penghitung tendangan" screen with the text "Sentuh gambar kaki untuk mulai menghitung tendangan"
  - a big round button with a foot icon and "Mulai"
  - 30 / 60 / 90 menit markers around the circle (right / bottom / left). The ring is therefore a 2-hour (120 min) dial, with 0/120 at the top.

## Current behavior (what exists)
- **No kick or fetal-movement feature anywhere.** Grep for `kick|tendang` in `app/ lib/ components/ supabase/` finds nothing relevant.
- **Menu / nav:**
  - `lib/family.js` `MENU_ITEMS` lists 5 items: dashboard, journal, chat, career, profile.
  - `resolveMenu(role, menu_prefs)` applies role defaults plus per-member toggles.
  - `components/AppNav.js` renders them, with an `ICONS` map keyed by menu key.
  - `lib/useMember.js` redirects away from pages that aren't in the member's menu (`redirectForPath`).
  - Menus are not mode-aware today; only role and toggles decide visibility.
- **Mode:**
  - `useMember()` returns `mode` = `effectiveMode(role, profile.nutrition_mode)`.
  - Prenatal is mom-only. This is enforced by the DB trigger `enforce_nutrition_mode_role` and by `canUseMode`.
- **Gestational age:**
  - `lib/pregnancy.js` `computeGestationalAge(hpht, todayIso)` returns `{weeks, days}`.
  - `hpht` is a column in `profiles`, read by the dashboard, journal and profile pages.
- **Phone layout:** the nav becomes a fixed bottom tab bar under 560px (`app/globals.css` ~L605). Each link is `flex:1` with a 10.5px label, so 6 items fit at 390px (~65px each).
- **Data conventions:**
  - Every user table is private with owner-only RLS (`supabase/schema.sql`).
  - New sections are appended idempotently, using `create table if not exists` and `drop policy if exists`.
  - Local data comes from `supabase/seed.local.sql` (mom@bloom.local is ~22 weeks).
- **Page conventions** (e.g. `app/dashboard/career/page.js`): a client page; `useMember()`; `<AppNav member onLogout>`; data via `member.supabase`; pure logic in `lib/<feature>.js` with a vitest `*.test.js`.
- **Theme:** dark plum background, with `--accent #E0A94A` and `--lilac` / `--sage` / `--rose` tokens. The screenshot is light blue, so its colors don't match Bloom.

## Files likely in scope
- `lib/kicks.js` (new): session math, progress, status, history summary; plus `lib/kicks.test.js`
- `app/dashboard/kicks/page.js` (new): the interactive counter and history
- `lib/family.js`: a menu item, made visible only for mom in prenatal mode
- `lib/useMember.js`: passes the mode into `resolveMenu` for gating
- `components/AppNav.js`: the icon
- `app/dashboard/profile/page.js`: the menu toggles list
- `app/globals.css`: ring / button styles
- `supabase/schema.sql`: new table `kick_sessions` (section 18)
- `supabase/seed.local.sql`: demo sessions for mom
- `README.md`

## Ambiguities the description doesn't resolve
1. **Where it lives:** a 6th nav tab ("Tendangan", mom + prenatal only), or a card on the Dashboard linking to the page?
2. **Counting rule:**
   - The screenshot's 2-hour dial suggests the "10 movements within 2 hours" method. Is that the target?
   - What ends a session: reaching 10, the 2-hour mark, or only a manual "Selesai"?
   - What does the screen say when the goal isn't met?
3. **Persistence:** should sessions be saved to the DB (history across devices, and resuming after a reload or closed tab), or kept only on the device?
4. **Week gating:** available all through prenatal mode, or only from week 28 (when counting is usually recommended)?
5. **Extras:**
   - undo of a mistaken tap
   - a daily push reminder to count (third trimester)
   - a history chart
   - showing results to the family (would contradict the "private per member" decision)
6. **Visual:** follow the screenshot's light-blue look, or Bloom's dark theme with the same layout?

Triage: COMPLEX — new table + RLS (schema impact), new page/module, menu gating change across nav/hook/profile, and several open product decisions (placement, counting rule, persistence, gating).
