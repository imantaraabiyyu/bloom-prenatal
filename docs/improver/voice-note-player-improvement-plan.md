# Improvement Plan — Player voice note bergaya waveform

## Goal
Ganti kedua `<audio controls>` di Journal (preview voice note pending dan lampiran tersimpan di riwayat) dengan satu
komponen player bertema Bloom:
- tombol play/jeda bulat beraksen amber;
- waveform dari audio asli, dengan bagian yang sudah diputar berwarna amber dan sisanya redup;
- klik/geser di waveform untuk lompat, keyboard ←/→ untuk mundur/maju 5 detik;
- waktu "0:42 / 1:15", dengan durasi total sudah tampil sebelum diputar;
- tombol kecepatan 1x → 1.5x → 2x;
- memutar satu voice note otomatis menghentikan voice note lain di halaman.

## Current behavior
`app/dashboard/journal/page.js:642` (pending, `blob:` URL) dan `:840` (tersimpan, signed URL 1 jam) memakai `<audio controls>`
bawaan. Style di `app/globals.css:352-354`, `:385`, `:658`. Rekaman webm sering melaporkan `duration = Infinity`.

## Proposed change
1. **`lib/voicePlayer.js` (baru, logika murni + tes)**
   - `computePeaks(channelData, bars)` → array `bars` angka 0..1 (puncak absolut per segmen, dinormalisasi ke puncak
     tertinggi, dengan batas minimum 0.08 supaya bagian sunyi tetap terlihat). Input kosong → bar datar.
   - `formatClock(seconds)` → "m:ss". `NaN`/`Infinity`/negatif → "0:00".
   - `nextRate(rate)` → siklus `[1, 1.5, 2]`. Nilai yang tidak dikenal → 1.
   - `fractionFromPointer(clientX, left, width)` → posisi 0..1 yang di-clamp.
   - `resolveDuration(decoded, element)` → pakai durasi hasil decode kalau valid, kalau tidak pakai `audio.duration`
     kalau berhingga, selain itu 0.
2. **`components/VoicePlayer.js` (baru)** — `<VoicePlayer src={url} />`
   - Elemen `<audio preload="metadata">` tersembunyi sebagai mesin pemutar.
   - Waveform: saat player pertama kali terlihat (IntersectionObserver), `fetch(src)` → `AudioContext.decodeAudioData`
     → `computePeaks(…, 40)` + durasi. Hasilnya di-cache per `src` di Map level modul, jadi tidak dihitung ulang saat
     re-render atau saat membuka edit. Dipakai satu `AudioContext` bersama yang dibuat secara lazy. Kalau gagal → bar datar.
   - Progres dihitung dengan `requestAnimationFrame` selama diputar, supaya warna bar bergerak halus.
   - Satu-yang-berputar: variabel modul `activeAudio`. Saat `play`, elemen lain di-`pause()`.
   - Selesai diputar → kembali ke awal dengan ikon play.
   - Aksesibilitas: tombol dengan `aria-label` "Putar voice note"/"Jeda voice note"; waveform `role="slider"` dengan
     `aria-valuemin/max/now` (detik) dan `aria-valuetext` "0:42 dari 1:15", fokusable, ←/→ ±5 detik; tombol kecepatan
     dengan `aria-label` "Kecepatan putar 1.5x".
   - Cleanup saat unmount: pause, batalkan rAF, putuskan observer.
3. **`app/dashboard/journal/page.js`** — ganti kedua `<audio>` dengan `<VoicePlayer src=…/>`. Tombol hapus (pending dan
   tersimpan) tetap di posisinya.
4. **`app/globals.css`** — `.voice-player` (pill/panel gelap, border tipis, lebar fleksibel ~240–320px; di HP lebar
   penuh) dan bar waveform (div flex, tinggi %, warna `var(--accent)` / `rgba(243,237,233,0.22)`). Aturan lama
   `audio { height; max-width }` diganti dengan aturan lebar untuk player. Ada `prefers-reduced-motion`
   (tanpa transisi tinggi bar).

## Scope
### In scope
- `lib/voicePlayer.js` + `lib/voicePlayer.test.js` (baru)
- `components/VoicePlayer.js` (baru)
- `app/dashboard/journal/page.js` (2 titik pemakaian + import)
- `app/globals.css`
- `README.md` — satu baris di file map untuk komponen + lib baru

### Out of scope / non-goals
- Player video/foto, atau voice note di tempat lain (tidak ada `<audio>` lain di app).
- Download/berbagi voice note, scrubbing dengan preview, atau mengubah format rekaman.
- Menyimpan waveform/durasi di database.

## Steps
1. `lib/voicePlayer.js` + tes → commit.
2. `components/VoicePlayer.js` + CSS → commit.
3. Pasang di Journal (pending + tersimpan), rapikan CSS audio lama → commit.
4. README + docs → commit akhir.

## Data / schema impact
Tidak ada.

## Risks & mitigations
- **Decode audio berat** (rekaman 10 menit bisa beberapa MB) → lazy via IntersectionObserver, cache per URL, hanya 40 bar.
  Tetap bisa diputar sebelum decode selesai.
- **Signed URL kedaluwarsa / CORS** pada fetch → fallback ke bar datar. Pemutaran tetap lewat elemen audio, seperti sekarang.
- **Safari dan webm** (Safari lama tidak bisa decode/putar webm) → sama seperti `<audio>` sekarang. Waveform jatuh
  ke bar datar, tanpa crash.
- **Durasi Infinity** → durasi diambil dari hasil decode (`resolveDuration`).
- **Banyak instance memutar bersamaan** → dicegah oleh `activeAudio`.

## Test plan
- `lib/voicePlayer.test.js` (vitest):
  - `computePeaks`: jumlah bar sesuai; puncak tertinggi = 1; batas minimum 0.08 untuk segmen sunyi; nilai negatif
    dihitung sebagai absolut; data lebih pendek dari jumlah bar; input kosong/null → bar datar.
  - `formatClock`: 0, 5, 65, 600, 3599.6 (dibulatkan ke bawah); NaN, Infinity, -3 → "0:00".
  - `nextRate`: 1→1.5→2→1; nilai aneh → 1.
  - `fractionFromPointer`: tengah, di luar kiri/kanan (clamp), lebar 0 → 0.
  - `resolveDuration`: decoded valid, decoded 0 → elemen berhingga, keduanya tidak valid → 0, elemen Infinity → 0.
- Regresi: `npm test` hijau dan `next build` sukses.
- Manual (container lokal): rekam voice note → player muncul dengan waveform dan durasi; play/jeda/seek/kecepatan;
  putar voice note kedua → yang pertama berhenti; simpan → player di riwayat menampilkan waveform; tampilan di HP lebar penuh.

## Standards notes
Tidak ada area kredivo-docs yang tersentuh.
