# Implementation Log — Modal konfirmasi, tombol edit/hapus yang jelas, lampiran jurnal hanya dihapus saat edit

Branch: `improve/notif-reminder-popup` (existing, by user choice)
Triage: COMPLEX — komponen bersama dipakai di 6 file, perilaku konfirmasi berubah di seluruh app, dan bentuk visualnya
ambigu. Pengguna memilih modal untuk semua konfirmasi, pill ikon + teks, dan semua tombol hapus/edit. Plan disetujui
lewat AskUserQuestion.

## Steps
1. `lib/confirm.js` + `lib/confirm.test.js` (7 tes) — `confirmCopy` → heading + tone. Satu judul tes awalnya
   menyesatkan ("defaults to danger" padahal yang diperiksa primary), lalu diganti judulnya. Logikanya tidak berubah.
   Commit 720e484.
2. `components/ConfirmButton.js` — trigger + modal `createPortal(document.body)`, `role="alertdialog"`, fokus awal di
   Batal, Esc/backdrop batal, fokus kembali ke trigger. `mousedown`/`touchstart`/`pointerdown`/`click` dihentikan di
   backdrop supaya listener outside-click (menu Chat, HelpTip, ChartFrame) dan `onClick` induk tidak bereaksi.
   `app/globals.css` — CSS `confirm-inline*` dihapus (termasuk override di `.chat-menu-list` dan `.kick-controls`).
   Ditambah `.confirm-modal*` (z-index 70) dan `.action-btn` (`.edit`/`.danger`/`.compact`, dengan doubled class supaya
   menang dari aturan lama). Commit 569fcad.
3. `app/dashboard/journal/page.js` — "✎ Ubah" (`action-btn edit`) dan "🗑 Hapus" (`action-btn danger`, note
   menyebut lampiran). Tombol hapus lampiran tersimpan hanya dirender saat `editingEntryId === e.id`, lewat
   `ConfirmButton`. `confirmingAttachmentId`/`handleAttachmentRemoveClick` dihapus. Badge ✕ dibuat lebih jelas (24px,
   merah, border terang) dan diletakkan di dalam sudut supaya tidak terpotong scroll box. Commit 9608b7d.
4. Dashboard (vitamin, menu), Profil (calon nama, nutrisi kustom, keluarkan anggota, hapus berat terakhir), Kicks (sesi),
   Chat (sesi sidebar, `compact`) → pill berlabel + note spesifik. Ditambah `confirmTitle` untuk konfirmasi non-hapus
   (kode baru, keluar keluarga, ganti mode, selesai sesi Kicks, batalkan simpan menu/vitamin di Chat, abaikan Career)
   dan untuk item menu Chat (hapus chat / hapus semua). Note nutrisi kustom memakai `current.label` (`row` tidak punya
   `label`). Import `X` yang tidak terpakai dibuang dari Profil. Commit d83626d.
5. README (ConfirmButton, confirm.js, catatan lampiran jurnal) + docs ini — commit akhir.

## Tests
- `npm test`: `Tests  345 passed (345)` (7 baru di `lib/confirm.test.js`).
- `npx next build`: `✓ Compiled successfully`.
- Container lokal: `/dashboard`, `/dashboard/journal`, `/dashboard/chat`, `/dashboard/kicks`, `/dashboard/career`,
  `/dashboard/profile` → HTTP 200. Dua peringatan "Fast Refresh … runtime error" (05:36:50) berasal dari jeda saat
  `Trash2` sudah dipakai sebelum import-nya ditambahkan. Kompilasi berikutnya bersih.
- Belum dicek di browser: modal di tiap halaman (terutama menu Chat agar tidak tertutup), fokus/Esc, tampilan pill di
  HP, dan tombol ✕ lampiran yang hanya muncul saat edit.

## Follow-ups
- Class lama yang kini tidak dipakai (`.vitamin-remove`, `.meal-list-remove`, `.babyname-remove`, `.goal-remove`,
  `.kick-row-del`, `.chat-session-remove`, `.journal-entry-edit`, `.journal-entry-remove`) bisa dibersihkan dari CSS di
  run terpisah.
