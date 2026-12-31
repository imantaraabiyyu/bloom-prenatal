# Implementation Log — Sumbu Y sticky dan nilai di tiap titik grafik

Branch: `improve/notif-reminder-popup` (existing, by user choice)
Triage: COMPLEX — beberapa grafik di 3 file dan bentuk tampilan nilai yang ambigu. Pengguna memilih label kombinasi,
Kicks ikut mendapat sumbu Y, dan tooltip berisi persen + nilai asli. Plan disetujui lewat AskUserQuestion.

## Steps
1. `lib/chart.js` + `lib/chart.test.js` (11 tes) — `niceTicks` (langkah 1/2/2.5/5 × 10ⁿ; 2.5 dibutuhkan untuk
   100 → 0/25/50/75/100 sesuai test plan), `formatSigned`, `formatAmount`, `tooltipLeft`. Commit 4e9b9ba.
2. `components/ChartFrame.js` + CSS — SVG sumbu Y sticky (`position: sticky; left: 0`, latar solid + fade) di atas SVG
   plot yang digeser `margin-left: -padL`, sehingga geometri lama tetap. Kolom tooltip transparan per titik: hover mouse
   / klik / tap / Enter / Space. Menutup saat mouse keluar, tap di luar, atau Esc. Garis pemandu dan tooltip HTML
   diposisikan dengan `tooltipLeft`. Children bisa berupa fungsi `(activeIndex) => …`. Commit 6d5be04.
3. `app/dashboard/page.js` — Tren nutrisi + Tren batas memakai ChartFrame. `trendData`/`limitTrendData` menyimpan `raw[n]`.
   `trendTooltip(day, keys)` → "72% · 54 / 75 g". Titik aktif membesar (r 3 → 5). Commit 14165cb.
4. `app/dashboard/profile/page.js` — Berat badan + Kenaikan bulanan memakai ChartFrame (tanpa tooltip). Label permanen:
   berat `toFixed(1)` di atas titik; kenaikan `formatSigned` + " kg" di atas batang positif dan di bawah batang negatif.
   Commit 492d254.
5. `app/dashboard/kicks/page.js` + CSS — sumbu Y `niceTicks(maxBar)` dengan grid tipis. Skala memakai tick tertinggi,
   jadi batang, grid, dan garis target sejajar. Batang `x = 30 + i·40`, lebar 28. Commit 6b94608.
6. README file map + docs ini — commit akhir.

## Tests
- `npm test`: `Tests  338 passed (338)` (11 baru di `lib/chart.test.js`).
- `npx next build`: `✓ Compiled successfully`.
- Container lokal: `/dashboard`, `/dashboard/profile`, `/dashboard/kicks` → HTTP 200. Satu "Syntax Error" di log
  (05:30:09, `profile/page.js`) berasal dari hot reload di antara dua Edit. Kompilasi berikutnya bersih.
- Belum dicek visual: tampilan sumbu sticky saat di-scroll, tooltip di HP (tap) dan desktop (hover), posisi label
  permanen, dan sumbu Y Kicks.

## Follow-ups
- none
