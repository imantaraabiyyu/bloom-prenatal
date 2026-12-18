# Improvement Plan — Kick counter (Penghitung tendangan) for mom

## Goal
Add an interactive fetal-movement counter for mom in **Kehamilan (prenatal) mode**. It follows the reference screenshot's layout in Bloom's theme:
- the prompt "Sentuh gambar kaki untuk mulai menghitung tendangan"
- a big round foot button with "Mulai"
- a 2-hour progress ring marked 30 / 60 / 90 menit

The rule is Buku KIA's: **at least 10 movements within 2 hours**, counted from week 28. Sessions are saved privately to her account. Also included:
- undo of the last tap
- an optional note per session
- a history list and a 7-day chart
- a line in the existing 19:00 dinner push when she hasn't counted yet that day (week 28+)

## Current behavior
There is no kick or fetal-movement feature; see `kick-counter-assessment.md`.
- The nav menu comes from `lib/family.js` `MENU_ITEMS`. Pages are gated by `lib/useMember.js` + `redirectForPath`.
- The Dashboard's prenatal-only UI is behind `mode === "prenatal"` (`app/dashboard/page.js` ~L577).
- Gestational age comes from `lib/pregnancy.js` `computeGestationalAge`.
- The dinner push is built in `lib/reminderLogic.js` `buildReminderBody`. `app/api/cron/reminders/route.js` (~L268) skips users with nothing missing.

## Decisions (from your answers)
| Topic | Decision |
|---|---|
| Placement | **A card on mom's prenatal Dashboard** opening a new page `/dashboard/kicks`. No new nav tab. The page belongs to the Dashboard menu item for gating, and redirects to `/dashboard` for anyone not in prenatal mode. |
| Rule | 10 movements in 2 hours. The session ends automatically at the 10th tap ("Target tercapai dalam 23 menit") or at 120 minutes. A manual "Selesai" is also possible. |
| Saving | A new private table `kick_sessions` with owner-only RLS. A running session survives a reload or closed tab and resumes from the DB. |
| Weeks | Usable anytime in prenatal mode. Before week 28 (or with HPHT not set), a hint "dianjurkan mulai usia 28 minggu" shows and the red 12-hour notice is not shown. |
| Look | The screenshot's layout in Bloom colors: gold progress arc, lilac foot, dark panel. |
| Reminder | A clause added to the 19:00 dinner push, no new cron. |
| Under target | Buku KIA wording (see below). |

### Under-target logic (`lib/kicks.js` `dailyKickStatus`)
Today's finished sessions are evaluated as follows:
- Any session reached 10 → **`ok`**.
- Otherwise, with at least one under-target session, count the movements since the first one started:
  - If 12 hours have passed since that start, or 6 under-target sessions were done, and the total is still under 10 → **`urgent`**: "Belum 10 gerakan dalam 12 jam — segera ke fasilitas kesehatan (bidan/puskesmas/RS)." Only at week 28+; before that the softer `retry` text is used.
  - Otherwise → **`retry`**: "Belum 10 gerakan dalam 2 jam. Coba lagi 2 jam berikutnya — makan/minum dulu, lalu berbaring miring ke kiri. (Percobaan n dari 6)".
- No sessions → **`none`**.

A standing note is always shown: "Gerakan yang jelas berkurang dari biasanya juga alasan untuk menghubungi bidan/dokter." The disclaimer matches the app's existing "general guidance, not medical advice" tone.

## Proposed change

### Data: `supabase/schema.sql` section 18 (idempotent, appended)
```sql
create table if not exists public.kick_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  date date not null,                         -- local (WIB) date the session started, like meals.date
  started_at timestamptz not null default now(),
  ended_at timestamptz,                        -- null = running
  end_reason text check (end_reason in ('goal','timeout','manual')),
  kick_offsets integer[] not null default '{}',-- seconds since start, one per tap (undo = drop last)
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (coalesce(array_length(kick_offsets,1),0) <= 200)
);
create index if not exists kick_sessions_user_date_idx on public.kick_sessions (user_id, date desc);
create unique index if not exists kick_sessions_one_open_idx on public.kick_sessions (user_id) where ended_at is null;
```
- Owner select / insert / update / delete policies use `drop policy if exists`.
- Indexes follow the real queries: the page reads by `user_id` ordered by `date desc`, and the cron filters `date = today`. The partial unique index means only one running session per member.
- The kick count is `array_length(kick_offsets)`, and "time to 10" is the 10th offset, so no separate counters can drift.

### Pure logic: `lib/kicks.js` (new)
- Constants: `KICK_GOAL` = 10, `SESSION_MINUTES` = 120, `MAX_RETRIES` = 6, `RECOMMENDED_FROM_WEEK` = 28.
- `elapsedSeconds(session, nowMs)` and `ringProgress` (0..1, capped).
- `ringLabelPositions()`: 30 right, 60 bottom, 90 left.
- `addKick(session, nowMs)` returns new offsets plus `{reachedGoal}`. It ignores taps under 1 second apart (accidental double tap) and taps after 120 minutes.
- `undoKick(session)`.
- `finalizeIfExpired(session, nowMs)`: closes a session left open past 120 minutes. `ended_at = started_at + 120 min`, reason `timeout`.
- `sessionSummary(session)`: kicks, minutes, `minutesToGoal`, goal met.
- `dailyKickStatus(sessions, todayIso, nowMs, weeks)`: as above.
- `weeklyKickSeries(sessions, todayIso)`: 7 days, with daily total movements, best time to 10, and goal met.
- `needsKickReminder({mode, weeks, countedToday})`: true only for prenatal, week 28 or later, and no session today.
- `formatDuration`.

### Page: `app/dashboard/kicks/page.js` (new)
- `useMember()` and `<AppNav>`.
- Redirects to `/dashboard` unless `mode === "prenatal"`.
- **Idle:**
  - Shows the prompt text and the big round foot button with "Mulai" inside the ring.
  - The ring has a track with 30 / 60 / 90 menit labels (screenshot positions).
  - Under it: today's status card and the pre-28 hint if relevant.
- **Running:**
  - A tap on the foot inserts the session row. Each later tap adds a kick: optimistic UI, then the row is updated, with `navigator.vibrate(25)` when available.
  - The center shows the count ("4 / 10") and the elapsed time. The gold arc fills over 120 minutes. 10 small dots fill per kick.
  - Buttons: "Batalkan tap terakhir" (undo) and "Selesai".
  - The 10th tap ends the session with "🎉 Target tercapai dalam 23 menit". At 120 minutes it auto-ends with the retry/urgent message.
- **After a session:** an optional note field (saved on blur), then back to idle.
- **On load:** an open row resumes the timer. One that expired while away is finalized first.
- **History:** a 7-day bar chart (inline SVG, total movements per day, dashed goal line at 10, met days in sage). Below it, a list of the last 30 sessions (date, time, kicks, duration or time-to-10, note), each with an editable note and a delete via `ConfirmButton`.

### Dashboard: `app/dashboard/page.js`
- In prenatal mode only, a compact "👣 Penghitung tendangan" card under the header.
- It shows today's status (`dailyKickStatus`) — "Belum dihitung hari ini", "✓ 10 gerakan dalam 23 menit", or the retry / urgent line — plus a "Hitung sekarang" link to `/dashboard/kicks`.
- It is backed by one extra query, filtered on today's date, that runs only in prenatal mode.

### Reminder: `lib/reminderLogic.js` and `app/api/cron/reminders/route.js`
- `buildReminderBody` gains an optional `missingKick`:
  - Only kick missing → the lead is "Belum hitung tendangan si kecil hari ini."
  - Combined with meal/vitamin → the clause "👣 Jangan lupa hitung tendangan si kecil (10 gerakan dalam 2 jam)." is appended.
  - Not passed → output is byte-identical to today's (regression test).
- Dinner slot: one extra query `kick_sessions.select(user_id).eq(date, today).in(user_id, ...)`.
  - `missingKick = needsKickReminder({mode, weeks, countedToday})`.
  - The skip condition becomes `!missingMeal && !missingVitamin && !missingKick && no limits`.

### Styling, seed, docs
- `app/globals.css`: `.kick-*` styles (ring, foot button with press animation, dots, status colors, chart). At 390px there's no horizontal overflow, and the button is at least 220px for easy tapping.
- `supabase/seed.local.sql`: a few finished sessions for mom over the last 5 days (one under target). Mom stays at ~22 weeks in the seed; tests set HPHT for week 28+ on the fly.
- `README.md`: a feature section, plus the hosted SQL step (run section 18 only).

## Scope

### In scope
- `supabase/schema.sql` (section 18)
- `supabase/seed.local.sql`
- `lib/kicks.js` + `lib/kicks.test.js` (new)
- `app/dashboard/kicks/page.js` (new)
- `app/dashboard/page.js` (card)
- `lib/reminderLogic.js` + test
- `app/api/cron/reminders/route.js` (dinner)
- `app/globals.css`
- `README.md`
- `docs/improver/kick-counter-*`

### Out of scope / non-goals
- A nav tab (you chose the Dashboard card).
- Sharing kick data with the family; it stays private, as decided earlier.
- Contraction timer, AI analysis of the pattern, export/PDF.
- A separate push cron.
- Changes to the lactation/regular modes.
- Offline queueing of taps; taps need a connection, and the UI shows an error if a save fails.

## Steps → commits
1. Schema section 18 + seed → commit.
2. `lib/kicks.js` + tests → commit.
3. `/dashboard/kicks` page + CSS → commit.
4. Dashboard card → commit.
5. Dinner reminder clause (logic + route + tests) → commit.
6. README + implementation log → commit.

## Data / schema impact
- One new table plus indexes and policies. Purely additive; no existing table changes and no backfill.
- Idempotent: safe to run twice.
- Hosted DB: run only section 18 (instructions in the README).
- Local: `npm run db:reset` re-seeds.

## Risks & mitigations
| Risk | Mitigation |
|---|---|
| Two devices or tabs start sessions at once | The partial unique index allows one open session. The page catches `23505` and loads the existing open one. |
| Lost taps on a flaky connection | Optimistic count; on update failure, revert to the last saved offsets and show "Gagal menyimpan, coba tap lagi". |
| Timer drift or a backgrounded tab | Elapsed time is always computed from `started_at`, not from a counter. The interval only re-renders. |
| Medical wording | Taken from Buku KIA guidance, with a "bukan pengganti pemeriksaan" disclaimer. The urgent notice appears only at week 28+. |
| Dinner push regression | `buildReminderBody` without `missingKick` stays byte-identical (test). The kick query runs only in the dinner slot, and `missingKick` is only true for prenatal week 28+. |

## Test plan
- **Unit (vitest), `lib/kicks.test.js`:**
  - progress and ring math
  - `addKick` at 1 s debounce, after 120 minutes, and at the 10th kick (`reachedGoal`)
  - `undoKick` on empty and non-empty sessions
  - `finalizeIfExpired`
  - `sessionSummary`, including time-to-10
  - `dailyKickStatus`: `none` / `ok` / `retry` (attempt n) / `urgent` after 12 hours or 6 tries / pre-28 never urgent
  - `weeklyKickSeries` with gaps
  - `needsKickReminder` across mode, weeks and counted-today combinations
- **Unit, `lib/reminderLogic.test.js`:** kick-only lead, combined clause, and the old outputs unchanged.
- **Full suite:** all 229 existing tests still pass.
- **Local integration (Docker + local Supabase, Playwright):**
  - Mom sees the card. Start, then 10 taps, ends with goal. Undo works.
  - Reload mid-session resumes it.
  - A note persists. History and chart render.
  - Dad can't see the card, and `/dashboard/kicks` redirects him.
  - Phone width has no overflow.
- **RLS:** dad can't read mom's `kick_sessions`.
- **Cron:** `npm run cron:local -- reminders dinner` with mom at week 30 and no session gets the kick line. After a session she gets no kick line.

## Standards notes
No kredivo-docs areas touched (no auth/SSO, WIF, Terraform or Docker changes).
