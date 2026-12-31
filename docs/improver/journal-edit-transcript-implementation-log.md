# Implementation Log — Transkrip voice note lama saat mengedit jurnal

Branch: `improve/notif-reminder-popup` (existing, by user choice)
Triage: COMPLEX — laporannya ambigu. Pengguna memilih "tambah transkrip voice note lama", hanya saat edit, tanpa
disimpan. Plan disetujui lewat AskUserQuestion.

## Steps
1. `lib/journal.js` — `appendToNote(prev, text)` dan `transcribableVoiceAttachments(attachments)`; tes baru
   `lib/journal.test.js` (6 tes). Commit b9cf122.
2. `app/dashboard/journal/page.js` — inti fetch + parse NDJSON dipindah ke `runTranscription(blob, mimeType, applyProgress)`.
   `transcribePendingVoice` memanggilnya, dan `useTidiedNote` memakai `appendToNote`. Perilaku voice note baru tetap,
   kecuali draf kini ikut di-trim sebelum ditambahkan. Commit 85ed2e4.
3. `app/dashboard/journal/page.js` + `app/globals.css`:
   - state `savedVoiceTranscripts` (per attachment id), dikosongkan lewat `clearEditPendingAttachments()` (dipanggil di
     start/cancel/save edit). Patch untuk id yang sudah tidak ada di map diabaikan.
   - `transcribeSavedVoice(a)` → `supabase.storage.download(storage_path)` → `runTranscription(blob, mime_type)`.
   - `renderSavedVoiceTranscripts(entry)` hanya dirender saat `editingEntryId === e.id`. Isinya tombol / preview streaming /
     error + "Coba lagi" / draf + "Tambahkan ke catatan" (append ke `editNote`).
   - CSS: `.saved-voice-transcripts`, `.saved-voice-transcript`, `.saved-voice-name`; sisanya memakai class transkrip yang sudah ada.
   Commit a80b766.
4. `README.md` — catatan transkrip diperbarui (yang lama menyebut edit tidak menyentuh lampiran, sudah usang sejak 5cbb70b).

## Tests
- `npm test`: `Test Files  13 passed (13)` / `Tests  312 passed (312)` (termasuk 6 tes baru di `lib/journal.test.js`).
- `npx next build`: `✓ Compiled successfully`.
- Container lokal: `/dashboard/journal` → HTTP 200 setelah hot reload, tanpa error di log container.
- Belum diuji end-to-end: transkrip sungguhan voice note tersimpan (butuh `GEMINI_API_KEY` + entri dengan voice note di
  Supabase lokal), juga skenario batal di tengah streaming lalu pindah ke entri lain.

## Follow-ups
- Kalau biaya Gemini jadi masalah: simpan transkrip per lampiran (kolom baru di `journal_attachments`). Opsi ini
  sengaja tidak diambil di run ini.
