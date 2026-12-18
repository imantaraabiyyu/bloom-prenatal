# Improvement Plan — Chat: Enter sends on every device (SIMPLE)

## Goal
Pressing Enter in the chat box sends the message on every device, touch screens included. Shift+Enter inserts a newline.

## Current behavior
On touch screens Enter inserts a newline (`app/dashboard/chat/page.js:864`, gated on `coarsePointer` from L162/L244). See `chat-enter-send-assessment.md`.

## Proposed change
- New pure helper `isSendKey({ key, shiftKey, isComposing })` in `lib/chatFormat.js`: true for Enter without Shift and outside IME composition.
- The textarea uses it, and the `coarsePointer` state and its `matchMedia` check are removed.
- Add `enterKeyHint="send"` so phone keyboards label the key "Kirim/Send".

## Scope
- `lib/chatFormat.js`: add `isSendKey`
- `lib/chatFormat.test.js`: tests for it
- `app/dashboard/chat/page.js`: use it; drop `coarsePointer`; add `enterKeyHint`

## Steps
1. Add the helper and its tests.
2. Wire it into the page.
3. Run the unit suite, the build, and the Playwright check (desktop + phone).

## Test plan
- **Unit:**
  - Enter → send
  - Shift+Enter → no send
  - Enter while composing → no send
  - other keys → no send
- **Browser:** Enter sends on desktop and on a phone (touch). Shift+Enter is still a newline. `enterkeyhint="send"` is present.

## Triage
SIMPLE — one keydown rule in one page plus a tested helper; no schema, no KDOCS area, no other callers.
