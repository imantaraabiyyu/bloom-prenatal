# Assessment — Sumbu Y sticky dan nilai di tiap titik grafik

## Request
"untuk tampilan graph buat y axis following ketika kita scroll dan setiap point x,y tampilkan data nya"

## Grafik yang ada
| # | Grafik | Lokasi | Bentuk | Scroll horizontal | Label nilai sekarang |
|---|---|---|---|---|---|
| 1 | Tren dari hari ke hari (% target) | `app/dashboard/page.js:1016-1055` | multi-garis (1 garis per nutrisi aktif) | ya — lebar `max(560, n×90)` di `.trend-svg-wrap` (`overflow-x: auto`) | tidak ada |
| 2 | Tren batas harian (% batas) | `app/dashboard/page.js:1086-1126` | multi-garis | ya, sama | tidak ada |
| 3 | Berat badan | `app/dashboard/profile/page.js:1240-1257` | 1 garis + 2 garis putus-putus rentang IOM | ya — `max(560, n×90)` | tidak ada |
| 4 | Peningkatan berat bulanan | `app/dashboard/profile/page.js:1280-1305` | batang (bisa negatif) | ya — `max(420, n×80)` | tidak ada |
| 5 | Kicks 7 hari terakhir | `app/dashboard/kicks/page.js:343-368` | batang, `viewBox 0 0 320 150`, menyesuaikan lebar | **tidak** (selalu 7 hari) | **sudah** (angka di atas batang), tanpa sumbu Y |

- Di grafik #1–#4, label sumbu Y berupa `<text>` di dalam SVG yang sama dengan plot (x = padL − 8), jadi ikut ter-scroll
  dan hilang saat grafik digeser ke kanan.
- Pola geometri (padL/padR/padT/padB, xPos/yPos, gridTicks) diduplikasi di keempat grafik. Tidak ada komponen chart
  bersama dan tidak ada tes untuk geometri chart.

## Open ambiguities
1. Bentuk tampilan nilai: label permanen di atas tiap titik (rapi untuk 1 garis/batang, tapi ramai di grafik multi-garis
   dengan banyak nutrisi × banyak hari) vs tooltip saat titik/kolom tanggal disentuh/di-hover vs kombinasi.
2. Cakupan grafik: Kicks tidak bisa di-scroll, tidak punya sumbu Y, dan sudah menampilkan angka. Apakah tetap disentuh?
3. Isi tooltip untuk grafik % target: hanya persen, atau persen + nilai aslinya (mis. "Protein 72% · 54 g / 75 g")?

Triage: COMPLEX — 4–5 grafik di 3 file, butuh komponen/helper baru, dan bentuk tampilan nilainya ambigu.
