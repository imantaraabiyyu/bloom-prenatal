# Implementation Log — Chat: Enter sends on every device

**Branch:** `feat/family-career-radar` (existing)
**Track:** SIMPLE, no approval gate. Triage: one keydown rule in one page plus a tested helper; no schema, no KDOCS area, no other callers.

## Steps
1. **`lib/chatFormat.js`:** added `isSendKey({ key, shiftKey, isComposing })`. It is true only for Enter without Shift, outside IME composition.
2. **`app/dashboard/chat/page.js`:**
   - The textarea's `onKeyDown` now uses `isSendKey`.
   - Removed the `coarsePointer` state and its `matchMedia("(pointer: coarse)")` check, so touch screens are treated like desktop.
   - Added `enterKeyHint="send"` so phone keyboards show a send key.
3. **`lib/chatFormat.test.js`:** 2 tests.
   - Enter sends.
   - Shift+Enter, IME composition, other keys and an empty call don't send.

## Behavior change
On phones and tablets Enter now sends instead of inserting a newline. This reverses the touch rule from `chat-page-redesign` on purpose. A newline is still possible with Shift+Enter, on keyboards that have Shift.

## Test results
- `npx vitest run`: **10 files, 267 tests passed** (was 265, +2).
- Playwright against the local Docker stack (`scratchpad/e2e/enter.mjs`), mom account:

  | Case | Before | After |
  |---|---|---|
  | Desktop 1280×860: Enter sends | PASS | PASS |
  | Phone 390×844 (`isMobile`, `hasTouch`, coarse pointer): Enter sends | **FAIL** (`"ENTERTEST phone\n"` left in the box) | PASS |
  | Shift+Enter inserts a newline (both viewports) | PASS | PASS |
  | `enterkeyhint="send"` present | — | yes |

- Cleanup: the 3 `ENTERTEST …` messages the check created were deleted from the local DB. The user's own session and message were left alone.
- `next build` was not run. Local `node_modules` now holds an uncommitted dependency upgrade (Next 16.5.3) that isn't part of this change, so a build would test that upgrade, not this fix. The Docker dev server compiled the page and the browser check passed.
