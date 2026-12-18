# Improvement Plan — Chat page: cleaner UI and better UX

## Goal
Make Bloom's chat feel like a real chat app, in Bloom's dark theme, with every current capability kept. Your choices:
- **Layout:** full-height on phones, with a slim chat bar and the disclaimer collapsed.
- **Analysis:** a **nutrition card** for food and vitamin analyses.
- **Copy:** a **copy icon** instead of tap-anywhere, with a **"✓ Tersalin" pop-up** when copied.
- **Extras:** **suggestion chips**, **formatted AI replies** (safe markdown subset), **day separators and times**, and an **auto-growing composer** with icon buttons.

## Current behavior
See `chat-page-redesign-assessment.md`.
- **Phone:** the thread is ~220px tall at 390×844.
- **Toolbar:** two underlined delete links.
- **Analysis:** raw text with literal `*asterisks*` (`formatAnalysisText`, `app/dashboard/chat/page.js:53`).
- **Replies:** plain `pre-wrap` text.
- **Copy:** tap-anywhere (`handleBubbleClick`, L302).
- **Composer:** single-row textarea with a truncated placeholder.
- **Missing:** timestamps and an empty-state helper.

## Proposed change

### New pure helpers: `lib/chatFormat.js` (+ `lib/chatFormat.test.js`)
- **`parseRichText(text)`** splits text into blocks: `{type:"p", lines:[spans]}`, `{type:"ul"|"ol", items:[spans]}`.
  - Spans are `{text, bold, italic}`.
  - Supports `**bold**`, `*italic*`/`_italic_`, `- `/`* `/`• ` bullets, `1.` numbered lists, blank-line paragraphs and single line breaks.
  - The page renders blocks as React elements; **no `dangerouslySetInnerHTML`**, so any HTML in a reply stays literal text.
- **`nutrientChips(item)`** returns `[{key, label, value, unit}]` in `ALL_TRACKED_NUTRIENTS` order, skipping zero values and calories (shown separately), plus `extra_nutrients`. Numbers use Indonesian formatting (`2,1 mg`).
- **`plainAnalysisText(analysis)`** produces the copy text for a card, without markdown asterisks.
- **`dayLabel(dateIso, todayIso)`** returns "Hari ini" / "Kemarin" / "Senin, 14 Des".
- **`withDaySeparators(messages, todayIso)`** inserts `{separator, label}` entries before the first message of each local day.
- **`formatMsgTime(iso)`** returns "14.47".
- **`chatSuggestions({mode, isChild})`** returns 4 starters per mode, each `{label, text}` or `{label, action:"photo"}`:
  - **Prenatal:** "Menu sarapan sehat untuk ibu hamil?", "📷 Foto makananku", "💊 Cek label vitamin", "Camilan tinggi zat besi?"
  - **Lactation:** includes "Makanan pendukung ASI?"
  - **Regular adult:** "Ide bekal kantor sehat", …
  - **Regular child:** "Camilan sehat sepulang sekolah", …
  - Regular modes never mention pregnancy (test).

### Page: `app/dashboard/chat/page.js` (rendering and layout only; data flow unchanged)
- **Layout (all sizes):**
  - The big "CHAT GIZI · AI / Chat" header and intro paragraph are replaced by a **slim chat bar** inside the chat pane:
    - phone: `[☰ Riwayat]` · session title · `[+ Chat baru]` · `[⋯]`
    - desktop: title · `[⋯]`, since the sessions sidebar stays visible
  - A visually hidden `<h1>Chat</h1>` remains for accessibility.
- **Phone:** the chat fills the screen between the top bar and the bottom tabs. The composer is pinned at the bottom and the thread scrolls.
- **Sessions:** the desktop sidebar and phone drawer stay; the list rows are tidied up.
- **⋯ menu:**
  - "Hapus chat ini" and "Hapus semua riwayat" move here from the toolbar. Both keep the confirm step and the "menu yang sudah tersimpan tidak ikut terhapus" note.
  - On phone it also holds "Chat baru".
- **Messages:**
  - Assistant rows get a small Bloom avatar (sprout icon). User bubbles stay gold.
  - A small time sits under each message, with "Hari ini / Kemarin / tanggal" separators. `created_at` is now kept in local state.
- **Formatted replies:** assistant text goes through `parseRichText`. While streaming it stays plain text with the blinking cursor, and shows three typing dots until the first words arrive.
- **Nutrition card (food):**
  - meal name, big kcal number, nutrient chips
  - verdict pill (green "Aman", amber "Boleh, tapi dibatasi" / "Porsinya dikurangi dulu"), with the reason
  - the AI comment (formatted)
  - a full-width **"Simpan ke menu hari ini"** button; once saved: "✓ Tersimpan ke menu hari ini · Batalkan" (with confirm)
- **Vitamin card:** one row per detected item, with its name, chips and its own Save / saved / undo state. Then the AI comment.
- **Copy:**
  - Tap-anywhere is removed.
  - Each assistant reply and card gets a copy icon button in a small action row.
  - User messages get one on hover (desktop), and always on touch screens (subtle).
  - On copy, a **"✓ Tersalin" toast** pops up above the composer (aria-live) and fades after ~1.6s.
- **Empty state:** Bloom avatar, "Hai {nama}! Mau ngobrol soal gizi apa hari ini?", the suggestion chips and a one-line hint about photos and labels. Text chips send immediately; the photo chip opens the gallery picker.
- **Composer:**
  - one rounded bar: `[📎 attach → Kamera / Galeri]` `[textarea]` `[➤ round send button]`
  - the textarea auto-grows up to ~5 lines; placeholder "Tulis pesan…"
  - a photo preview chip sits above the bar with an ✕
  - Enter sends on desktop and inserts a newline on touch devices (`pointer: coarse`); Shift+Enter is always a newline
  - paste and drag-and-drop photos still work, with the drop highlight kept
- **Scrolling:**
  - The thread auto-scrolls to new messages only when you're already near the bottom.
  - A round "↓" button appears when you've scrolled up.
  - Opening or switching a session jumps to the latest message.
- **Disclaimer:** one line under the composer, "ⓘ Jawaban AI — bukan pengganti konsultasi dokter/bidan. Selengkapnya". It expands (`<details>`) to the current full text.

### Styling: `app/globals.css`
The chat section is rewritten in place: chat bar, avatar rows, bubbles, cards, chips, separators, toast, composer, typing dots and the scroll-down button. The phone full-height rules keep the existing `100dvh` approach, now accounting for the bottom tab bar. Respects `prefers-reduced-motion`.

## Scope

### In scope
- `lib/chatFormat.js` + test (new)
- `app/dashboard/chat/page.js`
- `app/globals.css` (chat section)
- `docs/improver/chat-page-redesign-*`
- README file-map line

### Out of scope / non-goals
- API route, Gemini prompts, the schema: no changes.
- **What Gemini sees as conversation history:** `toHistoryEntry` / `formatAnalysisText` stay byte-identical, so model behavior doesn't change.
- Session titles, search, voice input.
- The global nav icon/label alignment and other pages.

## Steps → commits
1. `lib/chatFormat.js` + tests
2. Chat page layout, chat bar, ⋯ menu, disclaimer, scroll behavior
3. Messages: avatars, times, separators, formatted replies, copy icon + toast
4. Nutrition and vitamin cards
5. Composer, empty state and suggestion chips
6. Docs

## Data / schema impact
None.

## Risks & mitigations
| Risk | Mitigation |
|---|---|
| Regressions in saving, undo, sessions or streaming | Handlers and data flow are kept as-is; only rendering changes. The browser test covers every action. |
| Gemini behaving differently | History text is unchanged (`formatAnalysisText` kept for `toHistoryEntry`). |
| Markdown rendering pitfalls | Parsed into React elements, never injected HTML; tests cover HTML staying literal and unbalanced `**`. |
| Phone keyboard covering the composer | The `100dvh` layout is kept; checked at 390×844. |

## Test plan
- **Unit (`lib/chatFormat.test.js`):**
  - rich text: bold, italic, bullets, numbered lists, paragraphs and line breaks, unbalanced markers, HTML kept as literal text
  - nutrient chips: order, zero skipping, extras, Indonesian decimals
  - plain copy text without asterisks
  - day labels across a month or year edge; separators
  - times
  - suggestions per mode, with no pregnancy words in regular modes
- **Full suite** stays green (249 tests plus the new ones).
- **Browser (local Docker, Playwright), mom at 390×844 and 1280×860, with the seeded session and the Gemini error path, since the local key is invalid:**
  - The thread takes most of the screen.
  - The nutrition card shows chips and the verdict.
  - Simpan → saved → Batalkan works.
  - The copy icon shows the "Tersalin" toast, and the clipboard holds plain text.
  - A new chat shows the suggestion chips; a chip sends and the error bubble appears.
  - ⋯ → Hapus chat ini (confirm) works.
  - Switching sessions in the drawer works.
  - The composer grows with long text.
  - No horizontal overflow.
- **Screenshots before and after** for review.

## Standards notes
No kredivo-docs areas touched.
