# Implementation Log — Kick counter (Penghitung tendangan)

- **Branch:** `feat/family-career-radar` (existing; the user chose to stay on it)
- **Triage:** COMPLEX: a new table, a new page, and open product decisions. The decisions were asked in two batches (placement, rule, saving, extras, weeks, look, reminder, warning wording).
- **Approval:** the user replied "setelah itu buat halaman chat bloom lebih clean…" ("after that, make the Bloom chat page cleaner"), which queues the next task. I read this as approval of the plan and said so in the chat before editing.
- **kredivo-docs:** located; no areas touched.

## Steps → commits
| # | Commit | Files | Notes |
|---|---|---|---|
| 1 | cde6881 | `supabase/schema.sql` (section 18), `supabase/seed.local.sql` | `kick_sessions`: owner RLS, `(user_id, date desc)` index, a partial unique index allowing one running session per member, a 200-tap cap. Seed: 5 sessions for mom, times in WIB. |
| 2 | 210e338 | `lib/kicks.js`, `lib/kicks.test.js` | Pure rules and formatting. |
| 3 | 073906f | `app/dashboard/kicks/page.js`, `app/globals.css` | The interactive counter. |
| 4 | 44bc649 | `app/dashboard/page.js` | Prenatal-only shortcut card with today's status. |
| 5 | e491586 | `lib/reminderLogic.js` (+test), `app/api/cron/reminders/route.js` | Kick line in the 19:00 dinner push. |
| 5b | 7b9dd79 | `app/dashboard/kicks/page.js` | **User feedback mid-run ("fix kaki kurang presisi"):** the foot was redrawn. Toes now sit on an arc that follows the ball of the foot, spaced so no outline touches another or the sole (2px stroke, ~0.8 gap). The drawing is centred in the button. |
| 6 | (this commit) | `README.md`, `docs/improver/kick-counter-*` | Feature bullet, hosted-DB step, file map, the 19:00 rule. |

## Decisions as built
- **Placement:** a Dashboard card that opens `/dashboard/kicks`, with no nav tab. The page belongs to the Dashboard menu item for gating (`menuKeyForPath`), and redirects to `/dashboard` for anyone not in prenatal mode.
- **Rule** (Buku KIA, via Indonesian health sources — I couldn't read the official text directly):
  - The goal is 10 movements in 2 hours. A session auto-ends at the 10th tap or at 120 minutes, or manually via "Selesai" (with confirmation).
  - **retry:** under 10 so far today.
  - **urgent:** total movements still under 10 after 12 hours since today's first try, or after 6 tries. Only from week 28; before that (or with no HPHT) it stays a soft retry.
- **Taps:**
  - Stored as second offsets from `started_at`; undo drops the last one.
  - Ignored when under ~0.7 s apart (finger bounce, client side) or under 1 s apart (logic).
  - Saves are serialized through a promise chain, so out-of-order responses can't roll the count back. A failed save reverts the count and shows an error.
- **Timer:** always derived from `started_at`. A session left open past 2 hours is closed at exactly start + 2h, either on page load or by the running interval.
- **Reminder:** `needsKickReminder` = prenatal, week 28 or later, and no session dated today. When it's the only thing missing it becomes the lead line; otherwise it's appended as a clause before any limit warning. Without `missingKick` the body is byte-identical to before (test).

## Tests
- `npx vitest run`: **249 passed (249)** across 9 files, up from 229.
- `lib/kicks.test.js` (17 tests):
  - elapsed time, capped and drift-free; ring progress
  - 30/60/90 marker positions (right/bottom/left)
  - `addKick`: offsets, 10th kick sets `reachedGoal`, double tap, expired, finished session, 200 cap
  - undo; finalizing an expired session
  - time to 10
  - daily status: none / running / ok / expired-open session / retry with attempt number / urgent by 12 hours and by 6 tries / not urgent when the total is ≥ 10 / soft before 28 weeks and without HPHT
  - status text for every state
  - 7-day series with gaps and across a month boundary
  - `needsKickReminder` matrix
  - clock and duration formats
- `lib/reminderLogic.test.js` (+3): kick-only lead, combined clause order, byte-identical old output.

## Manual / integration verification (local Docker + local Supabase)
- **Schema:** section 18 ran twice with `ON_ERROR_STOP=1`, exit 0 both times.
- **Browser, mom at 390×844** (Playwright + local Chrome; scripts in the session scratchpad):
  - Idle prompt and 30/60/90 labels shown; 5 seeded history rows; the pre-28 hint shows (seed mom is ~22 weeks).
  - Start, 3 taps, undo → 2. Reload resumes at 2.
  - 8 more taps → auto-end with "Target tercapai"; status ok.
  - Note persists after reload; 6 rows.
  - No horizontal overflow; no 4xx/5xx responses or page errors.
- **Dashboard card:** mom sees today's status and the card opens the counter. Dad has no card, and opening `/dashboard/kicks` redirects him to `/dashboard`.
- **RLS:** mom reads 5 rows, dad reads 0, anon reads []. Dad inserting a row as mom → 403.
- **Dinner cron** (`npm run cron:local -- reminders dinner`): mom set to week 30, meal and vitamins logged, a fake push subscription.
  - With a session today → `skipped: 1`.
  - Session moved to yesterday → the push was attempted (`skipped: 0`; the fake endpoint was then pruned).
  - Afterwards the local test data was restored: HPHT back, test meal/checks/sessions removed, 5 seed sessions remain.
- **Foot icon:** rendered at 300 px and at button size; checked visually after the redraw.

## Not done / follow-ups
- **Hosted DB:** run `supabase/schema.sql` from `-- 18) Kick counter (penghitung tendangan)` to the end. It's idempotent.
- **Taps need a connection;** there's no offline queue (a non-goal). On failure the count reverts with an error message.
- **Wording:** the Buku KIA wording comes from secondary sources. Worth checking against the official book before relying on it.
- **Next requested task:** a cleaner UI/UX for the chat page. This will be a separate improver run.
