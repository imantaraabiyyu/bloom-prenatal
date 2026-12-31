# Assessment — Restructure Profil page into tabs (mobile-first)

Branch: `improve/profile-tabs` (new, agent-named, off `feat/family-career-radar` @ 5ba5e07).

## Current behavior
`app/dashboard/profile/page.js` (1471 lines, single client component) renders **12 stacked
`.panel.full` sections** inside `.bloom-grid` — on a phone this is one very long scroll with no way to
jump to a section:

| # | Panel | Lines | Shown when | Relates to nav menu |
|---|---|---|---|---|
| 1 | Nama | 677–695 | always | account (push greeting) |
| 2 | Keluarga (invite code, roster, leave) | 698–748 | always | account/family |
| 3 | Tentang aku (birth date, sex → AKG) | 751–779 | always | Dashboard (nutrition targets) |
| 4 | Mode pelacak gizi | 782–821 | role = mom | Dashboard (nutrition) |
| 5 | Menu toggles | 824–842 | always | nav (all menus) |
| 6 | Preferensi Career radar | 845–882 | always | **Karier** |
| 7 | Notifikasi (Web Push) | 885–923 | always | account |
| 8 | Usia kehamilan (HPHT/HPL) | 927–999 | prenatal | Dashboard / pregnancy |
| 9 | Berat & tinggi sebelum hamil | 1002–1037 | prenatal | pregnancy/weight |
| 10 | Berat badan (log, trend, monthly) | 1042–1229 | always | weight |
| 11 | Konfigurasi nutrisi | 1232–1384 | always | **Dashboard** |
| 12 | Calon nama bayi (add + list) | 1388–1457 | prenatal | pregnancy |

Nav menus (`lib/family.js` `MENU_ITEMS`): dashboard, journal, chat, career, profile. Only
**Dashboard** (nutrition config, mode) and **Karier** (career prefs) have per-menu configuration
on this page; Jurnal and Chat have none. Menus can be hidden per member via `menu_prefs`
(`resolveMenu`), exposed as `member.menu` from `useMember`.

All state lives in the one component; panels share state (e.g. `bmi`/`hpht` used by panels 8–10,
`reseedGoals` used by 3/4 → affects 11). There are no existing tab components; the nearest pattern
is `.choice-row.career-tabs` chips (`app/globals.css:706`, horizontally scrollable on ≤560px at :735).
Mobile shell: ≤560px uses a fixed bottom nav bar (`globals.css:614–630`).

Tests: vitest, node env, pure `lib/*.test.js` only — no component/DOM tests. Testable logic for this
change must live in `lib/` (e.g. tab list per role/mode/menu, tab-key resolution from URL hash).

## Ambiguities (not resolved by the description)
1. Tab grouping — "configuration of each menu into their own tab": one tab per nav menu (Dashboard,
   Karier, …) plus an account tab, or a topical split (Akun / Gizi / Kehamilan / Karier)?
2. Where do weight tracker and baby names go (they are features, not menu config)?
3. If a member hides a menu (e.g. Karier) — hide its config tab too, or keep it reachable?
4. Should the active tab persist (URL hash / query) so links and reloads land on the same tab?
5. Mobile tab bar style: scrollable chip row at top (matches Career page) vs sticky segmented bar.

## Scope estimate
`app/dashboard/profile/page.js` (restructure JSX into tab panes), `app/globals.css` (tab bar
styles), new `lib/profileTabs.js` + `lib/profileTabs.test.js`. No schema impact, no KDOCS areas.

Triage: COMPLEX — UI restructure of a 1.4k-line page with open grouping/visibility/persistence ambiguities.
