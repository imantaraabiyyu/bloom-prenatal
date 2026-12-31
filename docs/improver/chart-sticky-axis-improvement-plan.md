# Improvement Plan — Sumbu Y sticky dan nilai di tiap titik grafik

## Goal
1. Di keempat grafik yang bisa di-scroll horizontal (Tren nutrisi, Tren batas harian, Berat badan, Kenaikan berat
   bulanan), label sumbu Y tetap terlihat di kiri saat grafik digeser.
2. Nilai di tiap titik:
   - **Berat badan** dan **Kenaikan bulanan** (1 seri): angka permanen di atas tiap titik/batang ("59.6",
     "+0.8 kg" / "−0.3 kg", dengan label batang negatif di bawah batang).
   - **Tren nutrisi** dan **Tren batas** (multi-garis): tooltip saat kolom tanggal di-hover (desktop) atau disentuh (HP).
     Isinya tanggal + satu baris per nutrisi: titik warna, nama, persen, dan nilai asli, mis.
     "Protein 72% · 54 / 75 g". Kolom yang aktif diberi garis pemandu vertikal dan titiknya dibesarkan.
3. **Kicks 7 hari terakhir**: tambah sumbu Y berskala (mis. 0, 5, 10, 15) dengan garis grid tipis di kiri grafik.
   Angka di atas batang dan garis target tetap ada.

## Current behavior
Lihat `chart-sticky-axis-assessment.md`. Label Y berupa `<text>` di dalam SVG plot (`app/dashboard/page.js:1025-1030`,
`:1097-1102`; `app/dashboard/profile/page.js:1242-1247`, `:1282-1287`) dan ikut ter-scroll di `.trend-svg-wrap`
(`app/globals.css:295`). Kicks: `app/dashboard/kicks/page.js:343-368`, `viewBox 0 0 320 150`, bar `x = 14 + i·43`.

## Proposed change
1. **`lib/chart.js` (baru, murni + tes)**
   - `niceTicks(max, target = 4)` → tick berjarak "bagus" (1/2/5 × 10ⁿ) dari 0 sampai ≥ max, mis. 12 → [0, 5, 10, 15].
   - `formatSigned(v, digits = 1)` → "+0.8", "−0.3" (tanda minus Unicode), "0.0".
   - `formatAmount(v)` → angka nutrisi ringkas: ≥100 → bulat, ≥10 → maks 1 desimal, <10 → maks 2 desimal, tanpa nol
     di belakang; non-angka → "0".
   - `tooltipLeft(anchorX, frameWidth, tooltipWidth, gap = 12)` → posisi kiri tooltip: di kanan titik, pindah ke kiri
     kalau mentok di tepi kanan, dan di-clamp ≥ 0.
2. **`components/ChartFrame.js` (baru)** — pembungkus grafik yang bisa di-scroll:
   `<ChartFrame width height padL ticks={[{ y, label }]} columns={[x…]} renderTooltip={(i) => ({ title, rows })}>…plot…</ChartFrame>`
   - Render `.trend-svg-wrap` (container scroll yang sudah ada) → `.chart-frame` (lebar = width) berisi
     (a) SVG sumbu Y selebar `padL` dengan `position: sticky; left: 0` dan latar solid yang sama dengan panel, berisi
     label tick; (b) SVG plot (children) yang digeser `margin-left: -padL` supaya menempati posisi lamanya. Geometri tiap
     grafik tidak berubah.
   - Kalau `renderTooltip` diberikan: kolom transparan per titik (lebar = jarak antar titik) di atas plot. Pointer enter,
     klik, atau tap menjadikan kolom aktif; pointer leave dari frame (mouse) menutup; tap di kolom yang sama atau di luar
     menutup. Kolom aktif → garis pemandu vertikal, dan tooltip HTML absolut di dalam frame (posisi lewat `tooltipLeft`).
     Tooltip mengikuti scroll karena ada di dalam konten yang ter-scroll. Children menerima `activeIndex` lewat render
     prop supaya titik aktif bisa dibesarkan.
   - Aksesibilitas: kolom adalah tombol (`role="button"`, `aria-label` = judul tooltip), dan Esc menutup tooltip.
3. **`app/dashboard/page.js`** — Tren nutrisi dan Tren batas memakai `ChartFrame`. `<text>` tick Y dipindah ke prop
   `ticks`, dan gridline tetap di plot. `trendData`/`limitTrendData` menyimpan juga nilai asli per nutrisi (`raw[n]`)
   untuk tooltip. Target/unit diambil dari `effectiveGoals[n]` (`targetValue`, `unit`, `label`).
4. **`app/dashboard/profile/page.js`** — Berat badan dan Kenaikan bulanan memakai `ChartFrame` (tanpa tooltip), plus
   label angka permanen: berat `toFixed(1)` di atas titik; kenaikan `formatSigned` + " kg" di atas batang positif dan di
   bawah batang negatif.
5. **`app/dashboard/kicks/page.js`** — sumbu Y di dalam SVG yang sama (tidak perlu sticky karena tidak di-scroll): kolom
   label ±22px di kiri, `niceTicks(maxBar)`, dan garis grid tipis. Batang digeser: `x = 30 + i·40`, lebar 28 (batang
   terakhir berakhir di 298 < 312). Skala tinggi memakai tick tertinggi supaya garis grid dan batang sejajar.
6. **`app/globals.css`** — `.chart-frame` (relative), `.chart-yaxis` (sticky, z-index, latar solid + sedikit fade di tepi
   kanan), `.chart-col` (transparan, cursor), `.chart-guide`, `.chart-tooltip` (kartu gelap, border tipis, baris dengan
   titik warna, font mono untuk angka, max-width 240px), `.chart-point-label`, dan style tick Kicks.

## Scope
### In scope
- `lib/chart.js` + `lib/chart.test.js` (baru)
- `components/ChartFrame.js` (baru)
- `app/dashboard/page.js`, `app/dashboard/profile/page.js`, `app/dashboard/kicks/page.js`
- `app/globals.css`
- `README.md` (file map)

### Out of scope / non-goals
- Library chart baru, zoom/pan, atau mengubah skala/rentang data.
- Grafik ring Dashboard (bukan grafik x/y).
- Membuat tooltip untuk Berat badan/Kenaikan bulanan (sudah ada label permanen) dan Kicks (sudah ada angka di batang).

## Steps
1. `lib/chart.js` + tes → commit.
2. `components/ChartFrame.js` + CSS → commit.
3. Dashboard: dua grafik tren + tooltip → commit.
4. Profil: dua grafik + label permanen → commit.
5. Kicks: sumbu Y → commit.
6. README + docs → commit akhir.

## Data / schema impact
Tidak ada.

## Risks & mitigations
- **Latar sumbu sticky tidak persis sama dengan panel transparan** → pakai warna solid mendekati panel + fade di tepi kanan.
  Ini teknik yang sama dengan header sticky Ringkasan riwayat (`#1f1422`).
- **Tooltip terpotong di tepi** → `tooltipLeft` membalik ke kiri titik dan clamp. Tooltip ditaruh di atas area plot
  (top 8px), dan tinggi grafik 300px cukup untuk ±6 baris nutrisi. Kalau lebih, tooltip memakai scroll internal (max-height).
- **Kolom hover menghalangi scroll di HP** → kolom tidak memblokir gesture geser (tanpa `touch-action: none`). Tap
  memicu tooltip lewat `click`, bukan pointerdown.
- **Label permanen saling tumpuk** di grafik berat dengan titik rapat → jarak antar titik minimal 90px (lebar sudah
  `n × 90`), dan label 10px muat.
- **Regresi visual Kicks** saat bar digeser → koordinat dihitung ulang dan tetap di dalam viewBox 320.

## Test plan
- `lib/chart.test.js`: `niceTicks` (12 → [0,5,10,15]; 3 → [0,1,2,3]; 100 → [0,25,50,75,100]; 0/negatif → [0,1]);
  `formatSigned` (0.84 → "+0.8", −0.3 → "−0.3", 0 → "0.0", digits 2); `formatAmount` (54 → "54", 12.34 → "12.3",
  0.456 → "0.46", 150.6 → "151", 2.50 → "2.5", NaN → "0"); `tooltipLeft` (normal di kanan; mentok kanan → kiri; frame
  sempit → 0).
- Regresi: `npm test` hijau dan `next build` sukses. Di container lokal, `/dashboard`, `/dashboard/profile`, dan
  `/dashboard/kicks` merespons 200.
- Manual: geser grafik tren → label % tetap di kiri; hover/tap tanggal → tooltip berisi semua nutrisi dengan persen +
  nilai; tap di luar/Esc → tutup; grafik berat → angka di tiap titik; kenaikan bulanan → +/− kg; Kicks → sumbu Y sejajar
  dengan garis target 10.

## Standards notes
Tidak ada area kredivo-docs yang tersentuh.
