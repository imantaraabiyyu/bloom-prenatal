# Improvement Plan — Transkrip voice note lama saat mengedit jurnal

## Goal
Saat sebuah entri jurnal di riwayat sedang diedit, setiap voice note yang **sudah tersimpan** di entri itu bisa
ditranskrip dan dirapikan jadi draf, lalu ditambahkan ke teks catatan. Hasilnya ikut tersimpan saat "Simpan perubahan"
ditekan. Transkrip tidak disimpan di database; menekan tombolnya lagi memanggil Gemini ulang. Transkrip untuk voice
note yang baru direkam (composer dan edit) tetap seperti sekarang.

## Current behavior
- Transkrip hanya untuk voice note pending (blob di memori): `transcribePendingVoice(target, idx)`
  `app/dashboard/journal/page.js:278-335` (base64 → POST `/api/journal/transcribe` → stream NDJSON progress/done/error)
  dan `useTidiedNote` `:337-343` (append ke catatan).
- Voice note tersimpan (`e.attachments`, kind `voice`) di `:737-757` hanya diputar lewat `<audio src={a.url}>`. URL-nya
  adalah signed URL 1 jam dari bucket privat `journal-media` (`withSignedUrls`, `:98-105`).
- Siklus edit: `startEditEntry` / `cancelEditEntry` / `saveEditEntry` `:419-475`.
- API `/api/journal/transcribe` menerima audio base64 maks 15M karakter (cukup untuk rekaman 10 menit) dan hanya butuh
  login. Tidak perlu perubahan server.
- README `:485-492` menyatakan transkrip hanya untuk catatan baru dan form edit tidak mengubah lampiran. Ini sudah
  usang sejak commit 5cbb70b.

## Proposed change
1. **`lib/journal.js`** — helper murni:
   - `appendToNote(prev, text)`: logika append yang sekarang inline di `useTidiedNote` (trim, pemisah baris kosong).
   - `transcribableVoiceAttachments(attachments)`: lampiran `kind === "voice"` yang punya `storage_path`, urut seperti tampilannya.
2. **`app/dashboard/journal/page.js`**
   - Ekstrak inti fetch + parse NDJSON dari `transcribePendingVoice` ke `runTranscription(blob, mimeType, applyPatch)`.
     `transcribePendingVoice` memanggilnya, jadi perilakunya tidak berubah.
   - State baru `savedVoiceTranscripts` (`{ [attachmentId]: { transcribing, transcript, tidiedNote, transcribeError } }`),
     dikosongkan di `startEditEntry`, `cancelEditEntry`, dan `saveEditEntry`. Patch yang datang terlambat untuk id yang
     sudah tidak ada di map diabaikan, jadi hasil dari sesi edit sebelumnya tidak bocor.
   - `transcribeSavedVoice(attachment)`: ambil audio lewat `supabase.storage.from(JOURNAL_BUCKET).download(storage_path)`
     (memakai sesi login, tidak bergantung pada signed URL yang bisa kedaluwarsa), lalu `runTranscription(blob, mime_type)`.
     Error download → "Voice note ini tidak bisa diambil. Coba muat ulang halaman."
   - UI: hanya ketika `editingEntryId === e.id` dan entri punya voice note tersimpan, tampilkan blok
     "Transkrip voice note tersimpan" di bawah grid lampiran. Satu baris per voice note ("Voice note 1", "2", …) dengan
     state yang sama seperti voice note pending: tombol "Transkrip & rapikan jadi jurnal" → preview streaming → error +
     "Coba lagi" → draf + "Lihat transkrip apa adanya" + tombol "Tambahkan ke catatan" (append ke `editNote` lewat
     `appendToNote`). Memakai class CSS yang sudah ada (`transcribe-btn`, `transcript-preview`, `transcribe-use-btn`,
     `retry-inline-btn`, `transcript-raw`). Paling banyak satu class baru untuk wadah blok.
3. **`app/globals.css`** — style wadah blok (judul kecil + jarak), kalau class yang ada belum cukup.
4. **`README.md`** — perbarui catatan di `:485-492`: transkrip tersedia untuk voice note baru (composer dan edit) dan
   untuk voice note tersimpan saat entri diedit; transkrip tidak disimpan.

## Scope
### In scope
- `lib/journal.js` + `lib/journal.test.js` (baru)
- `app/dashboard/journal/page.js`
- `app/globals.css` (minimal)
- `README.md`

### Out of scope / non-goals
- Menyimpan transkrip di database (tidak ada migrasi).
- Tombol transkrip di riwayat saat entri tidak sedang diedit.
- Mengubah API `/api/journal/transcribe` atau prompt Gemini.
- Transkrip otomatis tanpa klik (untuk voice note tersimpan tidak ada prompt otomatis, hanya tombol).

## Steps
1. Helper `appendToNote` + `transcribableVoiceAttachments` di `lib/journal.js` + tes → commit.
2. Refactor `runTranscription` (tanpa perubahan perilaku) dan `useTidiedNote` memakai `appendToNote` → commit.
3. State, handler, dan UI transkrip voice note tersimpan di form edit (+ CSS) → commit.
4. README + docs improver → commit akhir.

## Data / schema impact
Tidak ada.

## Risks & mitigations
- **Refactor merusak transkrip voice note baru** → perubahannya mekanis (ekstrak fungsi). Diverifikasi lewat build dan
  cek manual composer.
- **Hasil transkrip masuk ke entri yang salah** setelah pindah edit → map dikosongkan di setiap transisi edit, dan
  patch untuk id yang tidak ada diabaikan. Tombol "Tambahkan" hanya menulis ke `editNote` milik form yang terbuka.
- **Biaya Gemini** karena transkrip tidak disimpan dan bisa dipanggil ulang → hanya lewat klik eksplisit, sama seperti
  voice note baru.
- **Voice note lama berformat yang tidak didukung Gemini** (mis. `audio/mp4` dari Safari) → sudah ditangani alur yang
  sama dengan voice note baru. Error ditampilkan dengan "Coba lagi".

## Test plan
- `lib/journal.test.js`: `appendToNote` (catatan kosong → teks saja; catatan berisi → dua baris baru di antaranya;
  whitespace di-trim; teks kosong → catatan tidak berubah); `transcribableVoiceAttachments` (hanya voice, tanpa
  storage_path disaring, urutan dipertahankan, input null/kosong → []).
- Regresi: `npm test` hijau, `next build` sukses.
- Manual di container lokal (butuh `GEMINI_API_KEY`): edit entri dengan voice note lama → transkrip → tambahkan ke
  catatan → simpan → teks tersimpan. Batal di tengah streaming → buka edit entri lain → tidak ada hasil yang bocor.
  Transkrip voice note baru di composer tetap jalan.

## Standards notes
Tidak ada area kredivo-docs yang tersentuh.
