# Implementation Log — Riwayat Dashboard dengan tinggi tetap dan bisa di-scroll

Branch: `improve/notif-reminder-popup` (existing, by user choice)
Triage: SIMPLE — hanya CSS di satu file, tanpa skema, tanpa area kredivo-docs, class hanya dipakai di panel ini, dan maksud permintaannya jelas.

## Steps
1. `app/globals.css` — `.hist-table-wrap` dapat `max-height: 360px` (300px di ≤560px) dan `overflow: auto`;
   `.hist-table thead th` sticky di `top: 0` dengan latar solid `#1f1422` dan `z-index: 1`. Markup di
   `app/dashboard/page.js` tidak berubah.

## Tests
- Murni CSS, tidak ada tes unit baru.
- `npm test`: `Test Files  12 passed (12)` / `Tests  306 passed (306)`.
- `npx next build`: `✓ Compiled successfully`.
- Container lokal (`make up` / docker compose): `/dashboard` → HTTP 200, dan CSS yang ter-serve memuat aturan baru
  (`max-height: 360px; overflow: auto` dan sticky `thead th`).
- Belum dicek visual di browser: tinggi panel dengan >8 hari, header tetap terlihat, scroll horizontal di HP.

## Notes
- Makefile dan AGENTS.md masih untracked di working tree dan sengaja tidak ikut di-commit.
