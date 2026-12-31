# Assessment — Semua box dibuat fixed dan bisa di-scroll

## Request
"buat semua tampilan box fixed dan scroable". Lanjutan dari perubahan "Ringkasan riwayat" Dashboard (fa3f508:
`.hist-table-wrap` max-height 360px / 300px di HP + header sticky).

## Panel yang daftarnya bisa memanjang
| # | Halaman | Panel | Render | Pertumbuhan |
|---|---|---|---|---|
| 1 | Dashboard | Vitamin — {tanggal} | `app/dashboard/page.js:879-904` `vitamins.map` | sebanyak vitamin pengguna (biasanya sedikit) |
| 2 | Dashboard | Menu yang sudah dimakan | `app/dashboard/page.js:963-988` `todaysMeals.map`, `.meal-list-item` | per hari, bisa belasan item |
| 3 | Dashboard | Ringkasan riwayat | `:1130` | **sudah** fixed + scroll (fa3f508) |
| 4 | Journal | Riwayat catatan | `app/dashboard/journal/page.js:776-860` `entries.map` | tanpa batas; tiap entri berisi foto/video/voice player dan form edit inline |
| 5 | Kicks | Riwayat | `app/dashboard/kicks/page.js:373` `.kick-list`, maks 30 sesi | sampai 30 baris |
| 6 | Career | Daftar peluang | `app/dashboard/career/page.js:243` `.career-list` | tanpa batas; ini konten utama halaman (kartu besar) |
| 7 | Profil | Daftar calon nama | `app/dashboard/profile/page.js:1453-1505` `.babyname-row` | tanpa batas |
| 8 | Profil | Nutrisi kustom | `:1014-1064` | biasanya sedikit |
| — | Chat | Riwayat chat dan percakapan | `.chat-session-list` / timeline | **sudah** scroll di container sendiri, di luar scope |

Panel yang tingginya sudah tetap (grafik, ring, form, pengaturan) bukan daftar, jadi tidak relevan.

## Open ambiguities
1. Panel mana saja yang masuk. "Semua" bisa berarti #1–#8, atau hanya daftar yang memang tumbuh tanpa batas (#2, #4, #5, #6, #7).
2. Tinggi maksimum: sama dengan Ringkasan riwayat (360px / 300px HP) untuk semua, atau disesuaikan. Jurnal dan
   Career berisi kartu besar dengan media, jadi 360px hanya memuat ±1 kartu.
3. Jurnal: form edit inline dan media ada di dalam area scroll, sehingga terjadi scroll bersarang di HP.

Triage: COMPLEX — cakupannya ambigu (banyak panel di 5 halaman), dan tinggi per jenis panel perlu diputuskan.
