# Implementation Log — Player voice note bergaya waveform

Branch: `improve/notif-reminder-popup` (existing, by user choice)
Triage: COMPLEX — komponen + modul baru, dan pilihan desain ditanyakan ke pengguna (waveform; kecepatan, satu yang
berputar, durasi sebelum diputar). Plan disetujui lewat AskUserQuestion.

## Steps
1. `lib/voicePlayer.js` + `lib/voicePlayer.test.js` (15 tes) — `computePeaks`, `formatClock`, `nextRate`,
   `fractionFromPointer`, `resolveDuration`. Satu ekspektasi tes awalnya salah hitung (puncak segmen), lalu diperbaiki
   di tes. Kodenya tidak berubah. Commit ef1851f.
2. `components/VoicePlayer.js` + CSS `.voice-player*` — `<audio preload="metadata">` tersembunyi; decode lazy lewat
   IntersectionObserver → `fetch` + `decodeAudioData` (wrapper callback untuk Safari lama), cache per `src` di Map modul,
   satu `AudioContext` bersama; progres lewat rAF; `activeAudio` modul untuk satu-yang-berputar; seek lewat pointer
   (dengan capture untuk drag) dan keyboard ←/→/Home/End; `role="slider"` + aria; error audio → status "Tidak bisa
   diputar". Commit 64f0b68.
3. `app/dashboard/journal/page.js` — kedua `<audio>` diganti `<VoicePlayer src>` (pending `blob:` dan tersimpan
   signed URL); `.entry-attachment` mendapat class `voice`. CSS lama `audio { height; max-width }` diganti aturan lebar
   player; di HP player selebar penuh. Commit 8819fe6.
4. README file map + docs ini — commit akhir.

## Tests
- `npm test`: `Test Files  14 passed (14)` / `Tests  327 passed (327)` (15 baru).
- `npx next build`: `✓ Compiled successfully`.
- Container lokal: `/dashboard/journal` → HTTP 200 setelah hot reload, tanpa error di log container.
- CORS: Storage Supabase lokal mengirim `Access-Control-Allow-Origin: *` untuk URL `object/sign`, jadi `fetch` untuk
  waveform voice note tersimpan diizinkan dari browser.
- Belum diuji di browser sungguhan: tampilan waveform, drag-seek di HP, satu-yang-berputar, Safari + webm (seharusnya
  jatuh ke bar datar / "Tidak bisa diputar", sama seperti `<audio>` sebelumnya).

## Follow-ups
- none
