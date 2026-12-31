# Improvement Plan — Popup pengingat untuk menyalakan notifikasi

## Goal
Saat pengguna membuka halaman mana pun di Bloom dan push notification di perangkat itu belum aktif, tampilkan modal
yang mengajak mereka mengaktifkannya (soft prompt: dialog izin browser baru muncul setelah pengguna mengklik
"Aktifkan"). Modal punya tiga aksi: "Aktifkan", "Nanti saja" (tidak muncul lagi selama 3 hari), dan "Jangan tanya lagi"
(berhenti bertanya di perangkat ini). Kasus khusus:
- izin `denied` → modal berisi panduan membuka pengaturan situs;
- iOS Safari yang belum dipasang ke Layar Utama → modal berisi panduan Add to Home Screen;
- izin masih `granted` tapi subscription hilang → subscribe ulang diam-diam, tanpa modal.

## Current behavior
- `lib/push.js:15-21` `getPushState()`; `lib/push.js:24-54` `subscribeToPush()` (requestPermission → subscribe → POST).
- `app/api/push/subscribe/route.js` melakukan upsert pada `endpoint`, jadi subscribe ulang aman.
- Satu-satunya tempat untuk mengaktifkan notifikasi: panel Notifikasi di `app/dashboard/profile/page.js:816-855`;
  handler-nya di `:423-449`.
- Setiap halaman dashboard me-render `components/AppNav.js` sendiri (dashboard, journal, career, profile, kicks), dan
  tidak ada layout bersama.

## Proposed change
1. **`lib/notifPrompt.js` (baru, logika murni + bisa dites)**
   - `decideNotifPrompt({ supported, permission, subscribed, isIos, isStandalone, prefs, now })` →
     `"none" | "resubscribe" | "ask" | "denied" | "ios-install"`. Urutan aturan:
     1. `prefs.optedOut` (pengguna sengaja mematikan di Profil) → `"none"`.
     2. `supported && subscribed` → `"none"`.
     3. `supported && permission === "granted"` → `"resubscribe"` (tidak kena snooze/neverAsk karena tidak ada UI).
     4. `prefs.neverAsk` atau `now < prefs.snoozeUntil` → `"none"`.
     5. `!supported && isIos && !isStandalone` → `"ios-install"`; `!supported` lainnya → `"none"`.
     6. `permission === "denied"` → `"denied"`; selain itu → `"ask"`.
   - `SNOOZE_DAYS = 3`, `snoozeUntilFrom(now)`.
   - `readPromptPrefs()` / `writePromptPrefs(patch)` — localStorage key `bloom.notifPrompt`
     (`{ snoozeUntil, neverAsk, optedOut }`), dibungkus try/catch; kalau storage gagal, kembalikan default.
   - `detectIos(navigator)` (iPhone/iPod/iPad, termasuk iPadOS dengan UA desktop: `MacIntel` + `maxTouchPoints > 1`)
     dan `detectStandalone(window)` (`display-mode: standalone` atau `navigator.standalone === true`).
2. **`lib/push.js`** — pisahkan langkah subscribe + POST ke `subscribeAndSave()` internal; `subscribeToPush()` tetap
   sama perilakunya; tambah `resubscribeIfGranted()` yang hanya jalan kalau permission sudah `granted` (tidak pernah
   memanggil `requestPermission`). Errornya ditelan diam-diam (dicatat dengan `console.warn`).
3. **`components/NotifPrompt.js` (baru)** — dipasang di `AppNav`, berjalan setelah `member` selesai dimuat (supaya tidak
   muncul di tengah redirect). Di mount: hitung keputusan; `"resubscribe"` → panggil `resubscribeIfGranted()`;
   `"ask"`/`"denied"`/`"ios-install"` → tampilkan modal dengan isi yang sesuai.
   - Modal: overlay redup + kartu `.panel`, `role="dialog"`, `aria-modal`, judul berlabel; Esc/klik backdrop = "Nanti saja".
   - "Aktifkan" → `subscribeToPush()` (dari klik, jadi dialog izin browser bisa muncul) → berhasil: tampilkan "Pengingat
     aktif ✓" lalu tutup; gagal/ditolak: tampilkan pesan error di modal.
   - "Nanti saja" → `snoozeUntil = now + 3 hari`. "Jangan tanya lagi" → `neverAsk = true`.
   - Varian `denied` dan `ios-install` hanya punya "Nanti saja" + "Jangan tanya lagi", dengan teks panduan.
4. **`components/AppNav.js`** — render `<NotifPrompt ready={member && !member.loading} />`.
5. **`app/dashboard/profile/page.js`** — `handleDisablePush` menulis `optedOut: true`; `handleEnablePush` yang berhasil
   menghapus `optedOut` dan `neverAsk`. Ini mencegah subscribe ulang diam-diam membatalkan pilihan "Matikan pengingat"
   yang sengaja dibuat pengguna (izin browser tetap `granted` setelah mereka mematikannya).
6. **`app/globals.css`** — `.notif-prompt-backdrop`, `.notif-prompt-card`, dengan z-index di atas bottom nav (40) dan
   drawer chat (50) → 60; padding safe-area; lebar penuh dengan gutter 16px di HP.

## Scope
### In scope
- `lib/notifPrompt.js` (baru) + `lib/notifPrompt.test.js` (baru)
- `lib/push.js` — `resubscribeIfGranted()`, refactor internal kecil
- `components/NotifPrompt.js` (baru)
- `components/AppNav.js` — pasang komponen
- `app/dashboard/profile/page.js` — flag optedOut pada enable/disable
- `app/globals.css` — style modal
- `README.md` — satu baris di file map untuk komponen/lib baru (kalau file map-nya mencantumkan per file)

### Out of scope / non-goals
- Menyimpan preferensi popup di server/Supabase (preferensi bersifat per perangkat, sama seperti subscription).
- Mengubah isi/jadwal notifikasi atau cron.
- Tombol reset "Jangan tanya lagi" di Profil (panel Notifikasi di Profil tetap bisa dipakai kapan saja).
- Tes komponen/DOM (repo belum punya setup jsdom; logika keputusan diuji lewat `lib/notifPrompt.test.js`).

## Steps
1. `lib/notifPrompt.js` + tes → commit.
2. `lib/push.js` `resubscribeIfGranted()` → commit.
3. `components/NotifPrompt.js` + CSS + pemasangan di AppNav → commit.
4. Flag optedOut di Profil → commit.
5. Docs/README → commit akhir.

## Data / schema impact
Tidak ada. Hanya localStorage di sisi klien (`bloom.notifPrompt`).

## Risks & mitigations
- **Subscribe ulang diam-diam melawan opt-out pengguna** → dicegah lewat flag `optedOut` (aturan 1).
- **Modal mengganggu** → maksimal sekali per 3 hari setelah ditutup, ada "Jangan tanya lagi", tidak pernah tampil
  kalau sudah subscribed atau browser tidak mendukung (kecuali panduan iOS).
- **localStorage diblokir (mode privat)** → try/catch; kalau gagal, prefs default (modal bisa muncul tiap sesi). Ini dapat diterima.
- **SSR/hydration** → semua pengecekan di `useEffect`; komponen render `null` sampai keputusan diambil.
- **Muncul di tengah redirect `useMember`** → menunggu `member.loading === false`.

## Test plan (`lib/notifPrompt.test.js`, vitest)
- subscribed → none; optedOut → none meskipun granted/tidak subscribed.
- granted + tidak subscribed → resubscribe, dan tetap resubscribe meski snoozed/neverAsk.
- default + tidak ada prefs → ask; denied → denied.
- snoozeUntil di masa depan → none; di masa lalu → ask; neverAsk → none.
- tidak didukung + iOS + bukan standalone → ios-install; tidak didukung + iOS + standalone → none;
  tidak didukung + bukan iOS → none; ios-install menghormati snooze/neverAsk.
- `snoozeUntilFrom(now)` = now + 3 hari.
- `detectIos`: UA iPhone, iPadOS (MacIntel + touch), Mac desktop (bukan iOS), Android (bukan iOS).
- `detectStandalone`: matchMedia true, `navigator.standalone` true, keduanya false.
- `readPromptPrefs`/`writePromptPrefs`: round-trip pada storage palsu; storage yang melempar error → default, tanpa crash; JSON rusak → default.
- Regresi: semua suite yang sudah ada (`npm test`) tetap hijau; `next build` sukses.

## Standards notes
Tidak ada area kredivo-docs yang tersentuh (bukan auth/SSO, WIF, Terraform, atau Docker).
