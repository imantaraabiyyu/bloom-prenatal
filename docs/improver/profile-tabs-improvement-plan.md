# Improvement Plan — Profil page as sticky icon tabs (mobile-first)

## Goal
Split the long single-scroll Profil page into tabs: one **Akun** tab plus one tab per nav menu that
has settings, with each menu's settings in its own tab. Tabs that belong to a menu the member has
turned off stay visible but locked. The active tab lives in the URL hash.

## Current behavior
`app/dashboard/profile/page.js` renders 12 stacked `.panel.full` sections (see
`profile-tabs-assessment.md` table, lines 677–1457), plus a prenatal-only disclaimer (1461–1467).
Mobile already has a fixed bottom nav bar (`app/globals.css:614–630`).

## Proposed change (decisions from the user's answers)
| Tab (hash) | Icon | Panels | Visibility |
|---|---|---|---|
| Akun `#akun` | UserRound | Nama, Keluarga, Notifikasi, Menu | always, never locked |
| Dashboard `#dashboard` | House | Tentang aku, Mode pelacak gizi (mom), Konfigurasi nutrisi, Berat badan | locked when the `dashboard` menu is off |
| Kehamilan `#kehamilan` | Baby | Usia kehamilan, BB/TB sebelum hamil, Calon nama bayi (+ disclaimer) | **only in prenatal mode**, otherwise hidden |
| Karier `#karier` | Briefcase | Preferensi Career radar | locked when the `career` menu is off |

- **Locked tab:** dimmed, with a small lock icon and `aria-disabled`. Tapping it doesn't switch
  tabs. It shows a hint under the tab bar: *"Menu Karier sedang nonaktif — aktifkan di tab Akun →
  Menu."* The hint includes a button that jumps to Akun. Lock state follows the **saved** menu
  (`member.menu`, refreshed by `member.reload()` after "Simpan menu"), not the unsaved checkboxes.
- **Hash:** reading the hash on load and on `hashchange` resolves the active tab. A tab that is
  unknown, locked, or hidden falls back to `akun`. Switching tabs uses `history.replaceState`,
  so Back still leaves the page and the history isn't spammed.
- **Tab bar:** `role="tablist"` with equal-width icon-over-label buttons and an accent underline on
  the active tab. It is `position: sticky; top: 0` with a solid page background and sits above the
  panels. It uses the same look on desktop and mobile; on ≤560px it gets tighter padding and 11px
  labels. The 3–4 tabs fit without sideways scrolling.
- Only the active tab's panels render. All state stays in the page component, so form drafts
  survive tab switches.
- Copy fix: the Berat badan hint "panel di atas" becomes a link-button "isi di tab Kehamilan"
  (prenatal only), since the BMI inputs now live in another tab.

## Scope
### In scope
- `lib/profileTabs.js` (new): `PROFILE_TABS`, `profileTabsFor({ mode, menuKeys })` → visible tabs
  with a `locked` flag, `resolveProfileTab(hash, tabs)`, `lockedTabHint(tab)`.
- `lib/profileTabs.test.js` (new): vitest unit tests.
- `app/dashboard/profile/page.js`: tab state, hash sync, tab bar + hint, wrap panel groups in
  `role="tabpanel"` panes, weight-hint copy, move disclaimer into Kehamilan tab.
- `app/globals.css`: `.profile-tabs`, `.profile-tab(.active/.locked)`, `.profile-tab-hint`.
### Out of scope / non-goals
- No changes to any panel's internal logic, saving, or data fetching.
- No split of the page into separate component files (keeps the diff reviewable; a possible follow-up).
- No changes to `lib/family.js`, AppNav, or the other pages.

## Steps
1. Add `lib/profileTabs.js` + tests → run `npm test`. Commit.
2. Restructure `page.js` into tab panes + tab bar + hash sync + locked hint + copy fix, and add the
   CSS → `npm test` + `next build` (compile check). Commit.
3. Docs (implementation log) → final commit.

## Data / schema impact
None.

## Risks & mitigations
- *Sticky bar overlapping content / bottom nav*: the bar has a solid background and a z-index
  below the bottom nav (40), and only the top edge is sticky.
- *Hash pointing at a locked tab via a shared link*: the resolver falls back to Akun (tested).
- *A panel accidentally dropped in the move*: every one of the 12 panels is mapped in the table
  above. Verify by grepping the panel headings after the edit.
- *Locked Dashboard hides nutrition config that Chat also uses*: this is accepted per the user's
  choice, and the member can re-enable the menu from Akun.

## Test plan (`lib/profileTabs.test.js`)
- prenatal + all menus → 4 tabs, none locked, order akun/dashboard/kehamilan/karier.
- regular/lactation mode → no kehamilan tab.
- career menu off → karier present + locked; dashboard off → dashboard locked; akun never locked.
- `menuKeys` null/undefined (member still loading) → nothing locked.
- resolveProfileTab: `"#karier"` → karier; `"karier"` (no #) → karier; locked → akun; hidden
  (kehamilan when not prenatal) → akun; unknown/empty → akun.
- lockedTabHint mentions the tab's label and "Akun".
- Regression: existing `lib/*.test.js` suites still pass, and `next build` compiles.

## Standards notes
No kredivo-docs areas touched.
