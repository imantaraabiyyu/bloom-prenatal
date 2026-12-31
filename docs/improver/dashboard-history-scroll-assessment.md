# Assessment — Riwayat Dashboard dengan tinggi tetap dan bisa di-scroll

## Request
Di Dashboard, bagian riwayat dibuat "fixed" dan bisa di-scroll, supaya daftar panjang tidak membuat halaman memanjang.

## Current behavior
- `app/dashboard/page.js:1128-1157` — panel "Ringkasan riwayat" muncul kalau `datesWithMeals.length > 0`.
  Isinya satu baris per hari yang punya catatan makan (terbaru di atas), dibungkus `.hist-table-wrap`.
  Tidak ada batas jumlah baris, jadi panel terus memanjang seiring riwayat bertambah.
- `app/globals.css:301-307` — `.hist-table-wrap { width: 100%; overflow-x: auto; }`. Tidak ada max-height dan header tidak sticky.
- Grep: `.hist-table` / `.hist-table-wrap` hanya dipakai di `app/dashboard/page.js`, jadi tidak ada konsumen lain.
- Tidak ada riwayat lain di halaman Dashboard. Riwayat kicks ada di `app/dashboard/kicks/page.js` dengan class lain dan di luar scope.

## Files in scope
- `app/globals.css` — `.hist-table-wrap` dan `.hist-table th`.

## Interpretation
"Fixed dan scrollable" = area tabel punya tinggi maksimum tetap dan isinya di-scroll di dalam panel. Header kolom
(Tanggal / Rata-rata tercapai / Status) tetap terlihat (sticky) saat di-scroll. Dipakai `max-height`, bukan `height`,
supaya riwayat yang masih pendek tidak menyisakan ruang kosong.

Triage: SIMPLE — hanya CSS di satu file, tanpa skema, tanpa area kredivo-docs, class hanya dipakai di panel ini, dan maksud permintaannya jelas.
