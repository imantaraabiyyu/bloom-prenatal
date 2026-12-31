# Assessment — Tombol edit/hapus lebih jelas, konfirmasi hapus jadi modal, lampiran jurnal hanya dihapus saat edit

## Request
"buat tombol edit dan hapus lebih jelas, dan konfirmasi hapus menjadi modal pop up, dan tidak bisa hapus attachment
journal tanpa klik edit"

## Current behavior
- `components/ConfirmButton.js` — klik tombol mengganti tombol itu di tempat dengan "[note] [Ya, hapus] [Batal]".
  Komentarnya: inline dipilih karena beberapa tombol hapus berada di overlay absolut.
- Pemakaian `ConfirmButton` (18):
  - **Hapus** (ikon ✕/Trash, abu-abu `--text-faint`, merah saat hover): Dashboard vitamin `page.js:922`, menu
    `:1006`; Journal entri `journal/page.js:794`; Profil nutrisi kustom `:1057`, calon nama `:1490`, keluarkan anggota
    keluarga `:805`, hapus catatan berat terakhir `:1166`; Kicks sesi `kicks/page.js:408`; Chat sesi `chat/page.js:727`,
    menu "hapus" & "hapus semua" `:761`, `:767`.
  - **Konfirmasi non-hapus**: Chat "Batalkan" simpan menu/vitamin `:633`, `:665`; Career "abaikan" `:280`; Profil "buat
    kode baru" `:785`, "keluar keluarga" `:815`, "ganti mode" `:946`; Kicks "selesai" `:291`.
- Tombol edit eksplisit hanya ada di Journal: ikon Pencil 13px (`journal/page.js:792`, `.journal-entry-edit`).
- Lampiran jurnal tersimpan: tombol ✕ bulat 20px di pojok (`.entry-attachment-remove`, `journal/page.js:~840`) selalu
  tampil, termasuk saat tidak edit. Konfirmasinya lewat klik dua kali dengan ikon berubah jadi ✓ selama 3 detik
  (`handleAttachmentRemoveClick`, `:~512`). Lampiran pending (belum disimpan) dihapus tanpa konfirmasi.
- Sudah ada pola modal di app: `components/NotifPrompt.js` (`.notif-prompt-backdrop` z-index 60, `role="dialog"`, Esc/backdrop).

## Open ambiguities
1. Apakah semua konfirmasi `ConfirmButton` jadi modal, atau hanya yang menghapus?
2. Bentuk "lebih jelas": ikon + teks ("Ubah"/"Hapus") vs ikon lebih besar dan berwarna tanpa teks.
3. Cakupan tombol: semua tombol hapus di app, atau hanya Journal.

Triage: COMPLEX — komponen bersama dipakai di 6 file, perubahan perilaku konfirmasi di seluruh app, dan bentuk visualnya ambigu.
