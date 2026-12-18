# Assessment — Chat: Enter should send

## Report
"di chat input enter bukan send": pressing Enter in the chat box doesn't send the message.

## Current behavior
- `app/dashboard/chat/page.js:162`: `coarsePointer` state, set once from `matchMedia("(pointer: coarse)")` (L244).
- `app/dashboard/chat/page.js:863-864`: the textarea's `onKeyDown` sends on `Enter` only when **not** Shift, **not** `coarsePointer`, and **not** IME composing.
- So on touch screens (phones, tablets, touch laptops, DevTools mobile emulation), Enter inserts a newline. This was intentional in the chat redesign (`chat-page-redesign-improvement-plan.md:70`), and it is exactly what the user hit.
- Reproduced with Playwright on the local Docker stack:
  - desktop 1280×860: Enter sends ✔
  - phone 390×844 with `hasTouch`: Enter leaves `"ENTERTEST phone\n"` in the box ✘
- The textarea has no `enterKeyHint`, so mobile keyboards show a generic ↵ key.

## In scope
- `app/dashboard/chat/page.js`: the keydown rule and the `coarsePointer` state.
- `lib/chatFormat.js` + test: a small pure `isSendKey` helper, so the rule is unit-tested.

## Ambiguities
None. The report asks for Enter to send. Shift+Enter stays a newline; IME composition (e.g. a Japanese or Chinese keyboard confirming text) must still not send.

Triage: SIMPLE — one keydown rule in one page plus a tested helper; no schema, no KDOCS area, no other callers.
