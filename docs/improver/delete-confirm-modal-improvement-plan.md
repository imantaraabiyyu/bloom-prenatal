# Improvement Plan — Modal konfirmasi, tombol edit/hapus yang jelas, lampiran jurnal hanya dihapus saat edit

## Goal
1. **Semua** konfirmasi yang sekarang inline (`ConfirmButton`, 18 pemakaian: hapus maupun non-hapus) tampil sebagai
   **modal pop-up** di tengah layar, dengan judul pertanyaan, catatan opsional, dan tombol "Batal" + aksi.
2. **Semua tombol hapus/edit** dibuat jelas dengan **ikon + teks** dalam pill: "✎ Ubah" (amber) dan "🗑 Hapus" (merah
   lembut), dengan border dan kontras yang selalu terlihat (bukan abu-abu yang baru berwarna saat hover).
3. **Lampiran jurnal tersimpan** hanya bisa dihapus saat entrinya sedang diedit. Tombolnya juga memakai modal yang sama,
   menggantikan mekanisme klik-dua-kali.

## Current behavior
Lihat `delete-confirm-modal-assessment.md`. `components/ConfirmButton.js` menukar tombol dengan "[Ya, hapus] [Batal]"
inline. Tombol hapus berupa ikon ✕/Trash abu-abu. Tombol ✕ lampiran jurnal selalu tampil
(`journal/page.js:845-850`, `handleAttachmentRemoveClick` `:515`, state `confirmingAttachmentId` `:60`).

## Proposed change
1. **`lib/confirm.js` (baru, murni + tes)** — `confirmCopy({ confirmTitle, title, confirmLabel, tone })` →
   `{ heading, tone }`:
   - `heading`: `confirmTitle` kalau ada; selain itu `title` + "?" (mis. "Hapus vitamin ini?"); selain itu "Lanjutkan?".
   - `tone`: `tone` eksplisit kalau ada; selain itu `"danger"` kalau `confirmLabel` mengandung hapus/keluarkan/keluar;
     selain itu `"primary"`.
2. **`components/ConfirmButton.js`** — API tetap (`onConfirm`, `className`, `title`, `children`, `confirmLabel`, `note`),
   ditambah prop opsional `confirmTitle` dan `tone`. Klik trigger membuka modal yang dirender lewat
   `createPortal(document.body)`, sehingga tidak terpotong `.scroll-box` atau overlay absolut:
   - `.confirm-modal-backdrop` (fixed, z-index 70, di atas NotifPrompt 60) → `.confirm-modal` (`role="alertdialog"`,
     `aria-modal`, `aria-labelledby`/`aria-describedby`): judul, note, tombol [Batal] [confirmLabel]. Tombol aksi merah
     untuk `danger`, amber untuk `primary`.
   - Fokus awal ke "Batal" (aman), Esc atau klik backdrop = batal, dan fokus dikembalikan ke tombol pemicu saat ditutup.
   - Event `mousedown`/`touchstart`/`pointerdown`/`click` dari modal dihentikan (`stopPropagation`). Ini supaya listener
     "klik di luar" milik menu Chat (`chat/page.js:271-289`), HelpTip, dan ChartFrame tidak menutup induknya, dan supaya
     klik di modal tidak memicu `onClick` milik elemen induk di pohon React.
3. **`app/globals.css`** — style modal (meniru `notif-prompt`), dan pill aksi bersama:
   `.action-btn` (inline-flex, ikon + teks 12px, padding 5px 10px, radius 100px, border 1px) + `.action-btn.edit`
   (amber) + `.action-btn.danger` (merah lembut `--rose`, latar tipis). Hover mempertegas. Di HP tetap ikon + teks.
   Style `confirm-inline*` lama dihapus.
4. **Tombol diganti ke `.action-btn` + ikon + teks:**
   - Journal: "✎ Ubah" dan "🗑 Hapus" entri (`journal/page.js:792-794`).
   - Dashboard: hapus vitamin (`page.js:922`) dan menu (`:1006`).
   - Profil: hapus nutrisi kustom (`:1057`), hapus calon nama (`:1490`), "Keluarkan" anggota keluarga (`:805`), "Hapus
     catatan terakhir" berat (`:1166`).
   - Kicks: hapus sesi (`kicks/page.js:408`).
   - Chat: hapus sesi di sidebar (`chat/page.js:727`) memakai ikon + "Hapus" dalam ukuran ringkas. Item menu Chat
     (`:761`, `:767`) sudah berlabel teks, jadi hanya konfirmasinya yang jadi modal.
   - Konfirmasi non-hapus (Chat Batalkan, Career Abaikan, Profil kode baru/keluar/ganti mode, Kicks Selesai) tombolnya
     tidak diubah, hanya konfirmasinya yang jadi modal. Masing-masing diberi `confirmTitle` yang jelas (mis. "Ganti ke
     mode Menyusui?", "Selesaikan sesi sekarang?").
5. **Journal lampiran** — tombol hapus lampiran tersimpan hanya dirender saat `editingEntryId === e.id`, berupa
   `ConfirmButton` (ikon ✕ di pojok seperti sekarang, `confirmTitle` "Hapus lampiran ini?", note "Foto/video/voice note ini
   dihapus permanen."). `confirmingAttachmentId` dan `handleAttachmentRemoveClick` dihapus. Lampiran pending (belum
   disimpan) tetap bisa dihapus langsung tanpa konfirmasi, seperti sekarang.

## Scope
### In scope
- `lib/confirm.js` + `lib/confirm.test.js` (baru)
- `components/ConfirmButton.js`
- `app/globals.css`
- `app/dashboard/page.js`, `journal/page.js`, `profile/page.js`, `kicks/page.js`, `chat/page.js`, `career/page.js`
  (career hanya menambah `confirmTitle`)
- `README.md` (deskripsi ConfirmButton di file map)

### Out of scope / non-goals
- Undo setelah hapus, atau mengubah logika penghapusan/datanya.
- Tombol non-hapus/edit lain (simpan, tambah, dll.).
- Konfirmasi untuk menghapus lampiran pending yang belum disimpan.

## Steps
1. `lib/confirm.js` + tes → commit.
2. `ConfirmButton` jadi modal (portal) + CSS modal + `.action-btn`; hapus CSS inline lama → commit.
3. Journal: tombol Ubah/Hapus + lampiran hanya saat edit (modal) → commit.
4. Dashboard, Profil, Kicks, Chat: tombol hapus jadi `.action-btn`; `confirmTitle` untuk konfirmasi non-hapus
   (Profil/Kicks/Chat/Career) → commit.
5. README + docs → commit akhir.

## Data / schema impact
Tidak ada.

## Risks & mitigations
- **Menu Chat tertutup saat modal dibuka** (listener outside-click di document) → event di modal dihentikan di React
  (React 17+ mendelegasikan event di root container, jadi `stopPropagation` mencegahnya sampai ke `document`).
  Diverifikasi manual di menu Chat.
- **Klik di modal memicu `onClick` induk** (mis. baris sesi Chat) → `click` di modal juga di-`stopPropagation`.
  Pembungkus `stopPropagation` di Chat sesi yang sudah ada tetap dipertahankan.
- **Tombol berlabel memakan ruang di baris sempit** (sidebar Chat, HP) → ukuran ringkas (ikon 13–14px, teks 12px) dan
  `flex-shrink: 0`. Teks tetap tampil, sesuai pilihan.
- **Hilangnya akses hapus lampiran di luar edit** → sesuai permintaan. Tombol "Ubah" kini lebih jelas sebagai jalan masuknya.

## Test plan
- `lib/confirm.test.js`: heading dari `confirmTitle`; dari `title` + "?"; default "Lanjutkan?"; tone eksplisit menang;
  "Ya, hapus"/"Ya, hapus semua"/"Ya, keluar" → danger; "Ya, buat baru"/"Ya, selesai"/"Ya, batalkan" → primary;
  label kosong → primary.
- Regresi: `npm test` hijau dan `next build` sukses. Di container lokal semua halaman dashboard (6) merespons 200.
- Manual: hapus vitamin/menu/entri/calon nama/sesi → modal muncul, Batal/Esc/backdrop membatalkan, aksi menghapus;
  menu Chat → "Hapus chat ini" → modal muncul tanpa menu tertutup; ganti mode di Profil → modal dengan tombol amber;
  lampiran jurnal: tombol ✕ hanya muncul setelah klik "Ubah", dan hapusnya lewat modal.

## Standards notes
Tidak ada area kredivo-docs yang tersentuh.
