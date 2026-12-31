// Soft-prompt rules for the "turn on notifications" modal; browser APIs are passed in so this stays testable.
export const SNOOZE_DAYS = 3;
export const PROMPT_PREFS_KEY = "bloom.notifPrompt";
const DAY_MS = 24 * 60 * 60 * 1000;

const DEFAULT_PREFS = { snoozeUntil: 0, neverAsk: false, optedOut: false };

// Returns "none" | "resubscribe" | "ask" | "denied" | "ios-install".
export function decideNotifPrompt({ supported, permission, subscribed, isIos, isStandalone, prefs, now } = {}) {
  const p = { ...DEFAULT_PREFS, ...(prefs || {}) };
  if (p.optedOut) return "none";
  if (supported && subscribed) return "none";
  if (supported && permission === "granted") return "resubscribe";
  if (p.neverAsk || (Number(p.snoozeUntil) || 0) > (now ?? Date.now())) return "none";
  if (!supported) return isIos && !isStandalone ? "ios-install" : "none";
  return permission === "denied" ? "denied" : "ask";
}

export function snoozeUntilFrom(now = Date.now()) {
  return now + SNOOZE_DAYS * DAY_MS;
}

function defaultStorage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readPromptPrefs(storage = defaultStorage()) {
  try {
    const raw = storage?.getItem(PROMPT_PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? { ...DEFAULT_PREFS, ...parsed } : { ...DEFAULT_PREFS };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function writePromptPrefs(patch, storage = defaultStorage()) {
  const next = { ...readPromptPrefs(storage), ...(patch || {}) };
  try {
    storage?.setItem(PROMPT_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked (private mode): the modal may simply reappear next session.
  }
  return next;
}

// iPadOS reports a desktop Mac UA, so touch support tells them apart.
export function detectIos(nav) {
  if (!nav) return false;
  const ua = String(nav.userAgent || "");
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return nav.platform === "MacIntel" && Number(nav.maxTouchPoints) > 1;
}

export function detectStandalone(win) {
  if (!win) return false;
  try {
    if (win.matchMedia?.("(display-mode: standalone)")?.matches) return true;
  } catch {
    // matchMedia unavailable: fall through to the iOS flag
  }
  return win.navigator?.standalone === true;
}
