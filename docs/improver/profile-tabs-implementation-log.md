# Implementation Log — Profil page as sticky icon tabs

Branch: `improve/profile-tabs` (new, agent-named, off `feat/family-career-radar` @ 5ba5e07).
Triage: COMPLEX. The plan was approved via ExitPlanMode.

## User decisions
- Grouping: per menu + account. Akun / Dashboard / Kehamilan / Karier.
- Turned-off menu: its tab stays visible but is **not accessible**. It is dimmed with a lock, and
  tapping it shows a hint with a "Buka Akun" button.
- Kehamilan tab: hidden outside prenatal mode.
- Active tab is kept in the URL hash (`replaceState`, so Back still leaves the page).
- Mobile UI: sticky, equal-width icon + label tabs at the top.

## Steps
1. **Tab model** — `lib/profileTabs.js` (`PROFILE_TABS`, `profileTabsFor`, `resolveProfileTab`,
   `lockedTabHint`) + `lib/profileTabs.test.js`. Commit `83f1362`.
2. **Page + CSS** — `app/dashboard/profile/page.js`, `app/globals.css`. Commit `ec16196`.
   - The 12 panel blocks were moved by a line-range script, with no edits inside them. A sorted-
     multiset diff of old vs new showed only wrapper lines changed (`{isPrenatal && (<>` →
     `{activeTab === "…" && (`, the `bloom-grid` per pane, and the disclaimer's guard).
   - Added tab state, hash sync (`hashchange` + re-resolution when mode or saved menu changes),
     the tab bar (`role="tablist"`/`tab`/`tabpanel`, `aria-selected`, `aria-disabled`), and the
     locked hint. The page scrolls back to the tab bar when switching from deep in a long tab.
   - Lock state uses the **saved** menu (`member.menu`); `saveMenu` already calls `member.reload()`.
     An opened hash pointing at a locked tab falls back to Akun and shows the hint.
   - Copy: three cross-panel references ("panel di atas/di bawah") now name the tab. The Berat
     badan BMI prompt links straight to the Kehamilan tab.
   - The prenatal disclaimer now sits at the bottom of the Kehamilan tab.
3. **Docs** — README file map entry for the profile page, this log.

## Tests
`npm test` → `Test Files 11 passed (11) · Tests 279 passed (279)`. That covers the 12 new cases in
`lib/profileTabs.test.js` (tab order/visibility per mode, locking per menu, loading state, hash
resolution incl. no-`#`/case/unknown/locked/hidden fallbacks, hint text, and menuKey validity
against `MENU_KEYS`).
`npx next build` → compiled; `/dashboard/profile` prerendered.
Panel-heading grep confirmed all 12 panels are inside the intended tab panes.

## Not verified
The page was not exercised in a browser in this run, because it needs a Supabase session. Manual
check: open `/dashboard/profile` on a phone-width viewport, switch tabs, turn off Karier in
Akun → Menu → Simpan menu, then confirm the Karier tab locks and that `#karier` falls back to Akun.

## Follow-ups (not done)
- `page.js` is still one ~1.5k-line component; splitting each tab into its own component file
  would be a separate improvement.
