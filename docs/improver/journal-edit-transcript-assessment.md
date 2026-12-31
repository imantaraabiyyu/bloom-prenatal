# Assessment — Transkrip voice note saat mengedit jurnal dari riwayat

## Report
"fitur transcript masih bisa diakses di history saat edit journal"

## Current behavior
- `app/dashboard/journal/page.js:498` `renderAttachSection(target)` dipakai bersama oleh composer (`"compose"`) dan form
  edit (`"edit"`, dipanggil di `:731` di dalam entri riwayat yang sedang diedit).
- Di dalamnya, setiap voice note yang *baru direkam* (pending) mendapat prompt "Mau ditranskrip jadi draf jurnal?" /
  "Transkrip & rapikan jadi jurnal" (`:562-617`), memakai `transcribePendingVoice(target, idx)` (`:278`) dan
  `useTidiedNote(target, idx)` (`:337`). Jadi saat edit, pengguna bisa merekam voice note baru lalu mentranskripnya ke catatan.
- Voice note yang sudah tersimpan (`e.attachments`, `:737-757`) hanya diputar lewat `<audio>` dan tidak punya tombol transkrip.
- Ini sengaja ditambahkan oleh improver run `journal-week-trimester-edit-upload` (commit 5cbb70b: "attachment upload during
  edit"), yang menyamakan lampiran di form edit dengan composer.
- **Bertentangan dengan README** (`README.md:485-492`): "Transkrip voice note … cuma tersedia saat menulis catatan baru …
  (termasuk lewat '✏️ Ubah' — form edit cuma untuk tanggal/mood/teks catatan, lampiran tidak diutak-atik di sana)".
  README tidak ikut diperbarui saat edit mendapat fitur lampiran.

## Open ambiguity
Laporannya bisa berarti:
1. Transkrip seharusnya **tidak** ada saat edit (sesuai README). Dua varian: hanya prompt transkripnya yang dihilangkan
   (rekam voice note tetap bisa), atau tombol rekam voice note di edit dihilangkan sekalian.
2. Ini memang diinginkan, dan README-nya yang perlu dibetulkan.
3. Justru ingin transkrip juga tersedia untuk voice note lama yang sudah tersimpan.

Triage: COMPLEX — maksud laporan ambigu (arahnya berlawanan), dan perilaku saat ini sengaja dibuat oleh run sebelumnya yang sudah disetujui.
