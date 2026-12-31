# Assessment — Popup pengingat untuk menyalakan notifikasi

## Request
Saat pengguna membuka Bloom dan push notification belum aktif, tampilkan popup yang mengajak mereka menyalakannya.
Batasan browser: izin tidak bisa diberikan diam-diam, dan `Notification.requestPermission()` harus dipicu oleh klik
pengguna (pola soft-prompt).

## Current behavior
- `lib/push.js` — `isPushSupported()`, `getPushState()` → `{supported, permission, subscribed}`, `subscribeToPush()`
  (requestPermission → pushManager.subscribe → POST `/api/push/subscribe`), `unsubscribeFromPush()`.
- `app/api/push/subscribe/route.js` — upsert on `endpoint`, jadi subscribe ulang bersifat idempoten.
- Satu-satunya tempat pengguna bisa mengaktifkan notifikasi adalah panel "Notifikasi" di `app/dashboard/profile/page.js:816-855`
  (tab Akun). Di sana juga ada state denied dan HelpTip tentang iOS (Add to Home Screen, iOS 16.4+).
- Notifikasi terkirim ke semua mode (prenatal, menyusui, regular) — `app/api/cron/reminders/route.js:76`.
- Tidak ada layout bersama untuk dashboard: setiap halaman me-render `<AppNav member onLogout>`
  (dashboard, journal, career, profile, kicks). Halaman pertama setelah login adalah `/dashboard`, tapi `useMember`
  bisa redirect ke menu pertama kalau menu dashboard dimatikan (`lib/family.js:redirectForPath`).
- Belum ada komponen modal/banner. Belum ada pemakaian `localStorage`. Belum ada deteksi PWA standalone.
- Tes: vitest, file `lib/*.test.js` untuk logika murni (tidak ada tes komponen/DOM).

## Files likely in scope
- New `lib/notifPrompt.js` (+ test) — keputusan murni: tampil/tidak, cooldown, kasus iOS-belum-PWA.
- `lib/push.js` — mungkin perlu helper `resubscribeIfGranted()` (subscribe ulang diam-diam).
- New `components/NotifPrompt.js` — UI popup.
- Titik pemasangan: `components/AppNav.js` (semua halaman) atau hanya `app/dashboard/page.js`.
- `app/globals.css` — style popup.

## Open ambiguities
1. Bentuk tampilan: modal di tengah layar vs banner/kartu yang tidak menghalangi.
2. Di mana muncul: semua halaman dashboard (lewat AppNav) atau hanya `/dashboard`.
3. Frekuensi: setiap buka aplikasi vs cooldown setelah "Nanti saja" (berapa hari?), dan apakah ada opsi "Jangan tanya lagi".
4. Permission `denied`: sembunyikan, atau tampilkan panduan membuka pengaturan situs.
5. iOS Safari belum terpasang sebagai PWA (PushManager tidak tersedia): sembunyikan, atau tampilkan panduan Add to Home Screen.
6. Subscribe ulang diam-diam saat permission `granted` tapi subscription hilang — masuk scope atau tidak.

Triage: COMPLEX — modul + komponen baru, dan ≥3 file tersentuh dengan beberapa keputusan UX yang belum ditentukan.
