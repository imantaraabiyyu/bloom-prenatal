# Assessment — Tampilan player voice note di Journal

## Request
Perbaiki tampilan playback rekaman voice note. Saat ini masih memakai `<audio controls>` bawaan browser, yang tampilannya
berbeda di tiap browser dan tidak sesuai tema.

## Current behavior
- `app/dashboard/journal/page.js:642` — preview voice note pending (composer dan form edit, di `renderAttachSection`):
  `<audio controls src={v.url} />` dengan `v.url` = `blob:` URL dari rekaman MediaRecorder.
- `app/dashboard/journal/page.js:840` — lampiran tersimpan di riwayat: `<audio src={a.url} controls />` dengan `a.url` =
  signed URL Supabase Storage (bucket privat `journal-media`, berlaku 1 jam).
- Style: `app/globals.css:352-354` (`.pending-item.pending-voice audio` 36px, max 240px), `:385`
  (`.entry-attachment audio` max 260px), dan media query HP di `:658`.
- Rekaman Chrome/Firefox berformat `audio/webm` dari MediaRecorder. Header-nya tidak memuat durasi, jadi
  `audio.duration` sering `Infinity` sampai file selesai dibaca. Ini masalah yang sudah dikenal untuk label durasi.
- Tidak ada komponen player di `components/`, dan tidak ada logika audio yang punya tes.

## Decisions from the user
- Gaya waveform: tombol play bulat + bar gelombang dari audio asli. Bagian yang sudah diputar berwarna amber, dan bar bisa diklik untuk lompat.
- Fitur tambahan: kecepatan 1x/1.5x/2x, hanya satu voice note yang berputar di satu waktu, dan durasi total tampil sebelum diputar.

## Remaining assumptions (dicatat di plan)
- Waveform dan durasi dihitung dengan men-decode audio (Web Audio `decodeAudioData`) secara lazy saat player masuk
  viewport, dan hasilnya di-cache per URL. Ini sekaligus menyelesaikan masalah durasi `Infinity` pada webm.
- Kalau decode gagal (format tidak didukung, CORS, atau URL kedaluwarsa), player tetap bisa memutar dengan bar datar,
  dan durasi diambil dari elemen audio kalau tersedia.

Triage: COMPLEX — komponen baru + modul logika baru, dua titik pemakaian, dan ada keputusan desain/UX (sudah dijawab pengguna).
