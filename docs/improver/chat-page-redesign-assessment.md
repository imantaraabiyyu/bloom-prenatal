# Assessment — Chat page: cleaner UI and better UX

- **Branch:** `feat/family-career-radar` (existing, user's choice)
- **Request:** "buat halaman chat bloom lebih clean dan better ui ux" (make Bloom's chat page cleaner, with better UI/UX)

## Current behavior
Sources: `app/dashboard/chat/page.js` (779 lines), chat CSS in `app/globals.css` (~L436–482, 504–548, 646–679). Screenshots of mom with a seeded session (phone 390×844 and desktop 1280) are in the session scratchpad.

**What it does** (must be kept):
- Sessions in `chat_sessions` (list, new, switch, delete one, delete all).
- Messages in `chat_messages`, with text, photo, food analysis and vitamin analysis.
- Streaming replies from `/api/nutrition-chat` (NDJSON).
- Photo via camera, gallery, paste or drag, resized client-side.
- "Simpan ke Dashboard" for a meal and per vitamin, with undo ("Hapus").
- Food verdict badge.
- Tap a bubble to copy it (`lib/chatErrors.js` `buildBubbleCopyText`).
- Error notices with "Login ulang".
- Mode-aware copy.

**Problems seen:**
1. **Phone: the thread is tiny.** At 390×844 only ~220px is left for messages. The page header ("CHAT GIZI · AI" + "Chat"), a toolbar row, the composer, and a ~10-line disclaimer paragraph all sit inside a 100dvh column.
2. **Toolbar clutter:** "Riwayat" plus two underlined text links ("Hapus riwayat chat ini", "Hapus semua riwayat") that wrap on phone.
3. **Analysis shown as raw text:**
   - `formatAnalysisText` prints `🍽️ *meal*` (literal asterisks) and one long "Kalori 520kkal · Protein 21g · …" line.
   - The verdict and Save button are stacked under it.
   - Vitamins work the same way, with one "Simpan "X" ke Dashboard" button per item.
4. **AI replies are plain `pre-wrap` text.** Any markdown Gemini returns (`**bold**`, `- list`) shows raw.
5. **Composer:**
   - a "Foto" pill and a text "Kirim" button
   - a long placeholder that gets cut off ("Tulis pesan, atau lampirkan/tempel/…")
   - the textarea doesn't auto-grow
   - on phone the row wraps
6. **Empty state** is one dim sentence, with no prompts to get started.
7. **No sense of time:** no timestamps or day separators; `created_at` isn't even mapped into local state.
8. **Disclaimer:** a long paragraph that's always visible.
9. **Desktop:** OK structurally (sidebar + thread), but the same issues 2–8 apply.
10. **Out of this page's scope:** the desktop top-nav icon and label sit on different baselines (global `AppNav`/CSS) — that affects every page.

## Files likely in scope
- `app/dashboard/chat/page.js` (layout, rendering, composer)
- `app/globals.css` (chat section)
- possibly a new `lib/chatFormat.js` (safe markdown-lite rendering, nutrient chips, day grouping) + tests
- **unchanged:** API route, schema, `lib/gemini.js`

## Ambiguities
- Phone layout: full-height chat (compact header, disclaimer collapsed)?
- Analysis as a structured card vs text?
- Markdown in replies: render a safe subset, or not?
- Suggestion chips in the empty state, and what content?
- Copy: keep tap-anywhere-to-copy, or switch to an explicit copy icon?
- Delete actions: where do they go (a session "⋯" menu)?
- Timestamps / day separators?
- Visual direction: keep the Bloom dark theme (assumed yes).

Triage: COMPLEX — touches several UX behaviors users already rely on (copy, delete, layout), probably a new helper module, and several open design decisions.
