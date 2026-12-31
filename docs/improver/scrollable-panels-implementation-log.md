# Implementation Log — Box daftar fixed dan bisa di-scroll di semua halaman

Branch: `improve/notif-reminder-popup` (existing, by user choice)
Triage: COMPLEX — cakupannya ambigu. Pengguna memilih ketujuh daftar dengan tinggi disesuaikan per jenis. Plan disetujui
lewat AskUserQuestion.

## Steps
1. `app/globals.css` — utility `.scroll-box` (maks 360px / 300px HP, `overflow-y: auto`, scrollbar tipis bertema) dan
   `.scroll-box.tall` (maks 70vh/70dvh); bubble HelpTip di dalam box di-anchor ke kiri. `app/dashboard/page.js` —
   daftar Vitamin dan Menu yang sudah dimakan dibungkus `div.scroll-box`. Commit a9282ee.
2. `app/dashboard/journal/page.js` — `entries.map` dibungkus `div.scroll-box.tall`. `app/dashboard/career/page.js` —
   `.career-list` + `scroll-box tall`. Commit 8a21082.
3. `app/dashboard/kicks/page.js` — `ul.kick-list` + `scroll-box`. `app/dashboard/profile/page.js` — daftar calon nama
   dibungkus `div.scroll-box`; `goal-list` Nutrisi kustom (`:1021`) + `scroll-box` ("Nutrisi tetap" di `:972` tidak
   diubah). Commit 4fa621d.
4. Docs ini — commit akhir.

## Tests
- Murni markup/CSS, tanpa tes unit baru.
- `npm test`: `Test Files  14 passed (14)` / `Tests  327 passed (327)`.
- `npx next build`: sukses, semua route `/dashboard*` ter-generate.
- Container lokal: `/dashboard`, `/dashboard/journal`, `/dashboard/kicks`, `/dashboard/career`, `/dashboard/profile` →
  HTTP 200; CSS yang ter-serve memuat aturan `.scroll-box`. Satu "Syntax Error" di log container (05:22:27) berasal dari
  hot reload di antara dua Edit pada `journal/page.js` (wrapper dibuka sebelum ditutup). Kompilasi berikutnya bersih.
- Belum dicek visual: tinggi tiap box dengan banyak item, scroll bersarang di HP, HelpTip di kartu Career.

## Follow-ups
- Opsional: samakan `.hist-table-wrap` (Ringkasan riwayat) dengan `.scroll-box`. Dibiarkan karena sudah jalan dan punya
  header sticky sendiri.
