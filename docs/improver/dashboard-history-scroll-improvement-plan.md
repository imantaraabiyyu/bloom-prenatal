# Improvement Plan — Riwayat Dashboard dengan tinggi tetap dan bisa di-scroll (SIMPLE)

## Goal
Panel "Ringkasan riwayat" di Dashboard tidak lagi memanjang mengikuti jumlah hari. Tabelnya punya tinggi maksimum
tetap, bisa di-scroll di dalam panel, dan header kolomnya tetap terlihat.

## Current behavior
`app/dashboard/page.js:1128-1157` me-render semua hari dalam `.hist-table-wrap`. `app/globals.css:301` hanya mengatur
`overflow-x: auto`, tanpa batas tinggi.

## Proposed change
- `.hist-table-wrap`: `max-height: 360px` (±8 baris; 300px di layar ≤560px) dan `overflow: auto` (scroll vertikal +
  horizontal yang sudah ada).
- `.hist-table thead th`: `position: sticky; top: 0` dengan latar solid (`#1f1422`, sama dengan menu dropdown yang
  sudah ada) supaya baris tidak tembus di belakang header.

## Scope
- `app/globals.css` — `.hist-table-wrap`, `.hist-table thead th`, serta media query ≤560px.

## Steps
1. Tambahkan max-height, overflow, dan sticky header di `app/globals.css`. Scroll chaining dibiarkan default supaya
   halaman tetap bisa di-scroll setelah mencapai ujung tabel di HP.
2. `npm test` + `next build`. Cek di container lokal: halaman `/dashboard` berstatus 200 dan CSS baru ter-serve.

## Test plan
- Perubahan murni CSS, tanpa logika baru yang bisa diuji unit. Regression guard: seluruh suite `npm test` tetap hijau
  dan `next build` sukses.
- Manual: riwayat >8 hari → panel berhenti di ±360px dan bisa di-scroll dengan header tetap terlihat; riwayat 1–3
  hari → panel setinggi isinya (tanpa ruang kosong); di HP, scroll horizontal tabel tetap jalan.

## Triage
SIMPLE — hanya CSS di satu file, tanpa skema, tanpa area kredivo-docs, class hanya dipakai di panel ini, dan maksud permintaannya jelas.
