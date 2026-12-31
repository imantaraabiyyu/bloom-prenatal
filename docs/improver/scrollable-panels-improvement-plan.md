# Improvement Plan — Box daftar fixed dan bisa di-scroll di semua halaman

## Goal
Tujuh daftar yang bisa memanjang diberi tinggi maksimum tetap dan di-scroll di dalam box-nya, mengikuti pola
"Ringkasan riwayat" Dashboard (fa3f508). Judul panel, filter, dan form tetap di luar area scroll. Tinggi disesuaikan
per jenis:
- **Daftar baris ringkas** (360px; 300px di HP): Dashboard Vitamin, Dashboard Menu yang sudah dimakan, Kicks Riwayat,
  Profil Daftar calon nama, Profil Nutrisi kustom.
- **Daftar kartu besar** (70% tinggi layar): Journal Riwayat catatan, Career Daftar peluang.

Kalau isinya pendek, box setinggi isinya (pakai `max-height`, bukan `height`).

## Current behavior
| Panel | Lokasi | Container saat ini |
|---|---|---|
| Vitamin | `app/dashboard/page.js:879-901` | `vitamins.map` langsung di `.panel` |
| Menu dimakan | `app/dashboard/page.js:963-988` | `todaysMeals.map` langsung di panel |
| Riwayat catatan | `app/dashboard/journal/page.js:776-860` | `entries.map` langsung di panel |
| Kicks Riwayat | `app/dashboard/kicks/page.js:378` | `<ul className="kick-list">` |
| Daftar peluang | `app/dashboard/career/page.js:233` | `<div className="career-list">` (juga berisi empty state) |
| Calon nama | `app/dashboard/profile/page.js:1466-1493` | `filtered.map` langsung di panel |
| Nutrisi kustom | `app/dashboard/profile/page.js:1021` | `<div className="goal-list">` (class ini juga dipakai "Nutrisi tetap" di `:972`, yang tidak diubah) |

## Proposed change
1. **`app/globals.css`** — utility bersama:
   ```css
   .scroll-box { max-height: 360px; overflow-y: auto; overflow-x: hidden; padding-right: 4px;
                 scrollbar-width: thin; scrollbar-color: rgba(243,237,233,0.22) transparent; }
   .scroll-box.tall { max-height: 70vh; max-height: 70dvh; }
   .scroll-box::-webkit-scrollbar { width: 6px; } /* + thumb bertema */
   @media (max-width: 560px) { .scroll-box { max-height: 300px; } .scroll-box.tall { max-height: 70vh; max-height: 70dvh; } }
   .scroll-box .help-tip-bubble { left: 0; transform: none; } /* hindari bubble terpotong di tepi kiri box */
   ```
2. **Markup** — tambahkan wrapper `<div className="scroll-box">` (atau class pada container yang sudah ada) hanya di
   cabang yang berisi daftar, bukan di empty state:
   - Dashboard Vitamin dan Menu dimakan: bungkus hasil `.map` dengan `div.scroll-box`.
   - Journal: bungkus `entries.map` dengan `div.scroll-box.tall`.
   - Kicks: `className="kick-list scroll-box"`.
   - Career: `className="career-list scroll-box tall"`. Empty state ikut di dalamnya, tapi pendek, jadi tidak berpengaruh.
   - Profil calon nama: bungkus `filtered.map` dengan `div.scroll-box`.
   - Profil nutrisi kustom: `goal-list` di `:1021` saja → `className="goal-list scroll-box"`.
   - Ringkasan riwayat Dashboard tetap memakai `.hist-table-wrap` (sudah jalan, dengan header sticky), tidak disentuh.

## Scope
### In scope
- `app/globals.css`
- `app/dashboard/page.js`, `app/dashboard/journal/page.js`, `app/dashboard/kicks/page.js`,
  `app/dashboard/career/page.js`, `app/dashboard/profile/page.js` — wrapper/class saja, tanpa perubahan logika.

### Out of scope / non-goals
- Chat (sudah scroll di container sendiri), Ringkasan riwayat (sudah), panel non-daftar (grafik, ring, form, pengaturan),
  Profil "Nutrisi tetap" (daftar tetap).
- Paginasi atau "muat lebih banyak", dan virtualisasi daftar.

## Steps
1. Utility `.scroll-box` di CSS + pasang di Dashboard (Vitamin, Menu) → commit.
2. Journal (tall) + Career (tall) → commit.
3. Kicks + Profil (calon nama, nutrisi kustom) → commit.
4. Verifikasi + docs → commit akhir.

## Data / schema impact
Tidak ada.

## Risks & mitigations
- **Scroll bersarang di HP** (terutama Journal/Career) → box tall dibatasi 70% layar supaya halaman tetap bisa
  di-scroll di atas/bawahnya. Scroll chaining dibiarkan default, jadi setelah mencapai ujung box, halaman ikut ter-scroll.
- **Elemen absolut terpotong** oleh `overflow` (bubble HelpTip di kartu Career; badge hapus `top:-7px` di lampiran
  Journal) → bubble di-anchor ke kiri di dalam `.scroll-box`. Badge lampiran tidak berada di tepi atas box, karena
  header entri ada di atasnya.
- **Bayangan kartu Career terpotong** di tepi box → kosmetik, dapat diterima.
- **Form edit Journal di dalam box tall** → tetap bisa dipakai; box bisa di-scroll ke form.

## Test plan
- Murni markup/CSS, tanpa logika baru yang bisa diuji unit. Regresi: `npm test` tetap hijau dan `next build` sukses.
- Container lokal: setiap halaman (`/dashboard`, `/dashboard/journal`, `/dashboard/kicks`, `/dashboard/career`,
  `/dashboard/profile`) → HTTP 200, dan CSS yang ter-serve memuat `.scroll-box`.
- Manual: tiap daftar dengan banyak item → berhenti di tinggi maksimum dan bisa di-scroll; daftar pendek → setinggi
  isi; HelpTip di kartu Career tetap terbaca; edit entri Journal di dalam box berfungsi.

## Standards notes
Tidak ada area kredivo-docs yang tersentuh.
