# Implementation Log — Popup pengingat untuk menyalakan notifikasi

Branch: `improve/notif-reminder-popup` (new, agent-named, off `improve/profile-tabs` @ badacbe)
Triage: COMPLEX — plan approved by the user via AskUserQuestion (ExitPlanMode unavailable outside plan mode).

## Decisions from clarifying questions
- Centered modal; mounted in AppNav so it covers every dashboard page.
- "Nanti saja" snoozes 3 days; "Jangan tanya lagi" stops asking on this device.
- Denied → site-settings guide; iOS Safari not installed → Add to Home Screen guide; granted but unsubscribed → silent resubscribe.
- Added during planning (approved): an `optedOut` flag set by "Matikan pengingat" in Profil, so the silent resubscribe
  never re-enables push the user turned off.

## Steps
1. `lib/notifPrompt.js` + `lib/notifPrompt.test.js` — decision rules, snooze, localStorage prefs (try/catch), iOS and
   standalone detection. Commit 62b6587.
2. `lib/push.js` — extracted `subscribeAndSave()`; added `resubscribeIfGranted()` (no `requestPermission`; failures are
   logged and swallowed). `subscribeToPush()` behavior unchanged. Commit b66993e.
3. `components/NotifPrompt.js`, `components/AppNav.js`, `app/globals.css` — modal waits for `member.loading === false`
   and decides once per mount. Esc or a backdrop click counts as "Nanti saja". A failed enable that leaves permission
   `denied` switches to the denied guide. Style uses z-index 60 (above bottom nav 40 and chat drawer 50) with
   safe-area padding. Commit 1b3352f.
4. `app/dashboard/profile/page.js` — disable writes `optedOut: true` before unsubscribing; a successful enable clears
   `optedOut`/`neverAsk`/`snoozeUntil`. Commit 536e417.
5. README file map + these docs — final commit.

## Tests
- New: `lib/notifPrompt.test.js`, 27 tests.
- `npm test`: `Test Files  12 passed (12)` / `Tests  306 passed (306)`.
- `npx next build`: `✓ Compiled successfully`, all routes generated.
- Not covered: the React component itself (the repo has no jsdom/component test setup) and real browser and iOS
  behavior. Check manually on Chrome desktop, Android Chrome, iOS Safari (tab vs home-screen app), and with
  notifications blocked.

## Follow-ups
- Optional: a "show the reminder popup again" reset in Profil for users who chose "Jangan tanya lagi".
