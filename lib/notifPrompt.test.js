import { describe, it, expect } from "vitest";
import {
  decideNotifPrompt, snoozeUntilFrom, SNOOZE_DAYS, PROMPT_PREFS_KEY,
  readPromptPrefs, writePromptPrefs, detectIos, detectStandalone,
} from "./notifPrompt.js";

const NOW = 1_700_000_000_000;
const base = { supported: true, permission: "default", subscribed: false, isIos: false, isStandalone: false, prefs: {}, now: NOW };
const decide = (over = {}) => decideNotifPrompt({ ...base, ...over });

function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
  };
}
const throwingStorage = {
  getItem() { throw new Error("blocked"); },
  setItem() { throw new Error("blocked"); },
};

describe("decideNotifPrompt", () => {
  it("asks when supported, not subscribed, permission default", () => {
    expect(decide()).toBe("ask");
  });

  it("does nothing when already subscribed", () => {
    expect(decide({ permission: "granted", subscribed: true })).toBe("none");
  });

  it("resubscribes silently when granted but subscription is missing", () => {
    expect(decide({ permission: "granted" })).toBe("resubscribe");
  });

  it("resubscribes even when snoozed or never-ask (no UI involved)", () => {
    expect(decide({ permission: "granted", prefs: { snoozeUntil: NOW + 1000 } })).toBe("resubscribe");
    expect(decide({ permission: "granted", prefs: { neverAsk: true } })).toBe("resubscribe");
  });

  it("respects an explicit opt-out from the Profil page", () => {
    expect(decide({ permission: "granted", prefs: { optedOut: true } })).toBe("none");
    expect(decide({ prefs: { optedOut: true } })).toBe("none");
  });

  it("shows the denied guide when permission is blocked", () => {
    expect(decide({ permission: "denied" })).toBe("denied");
  });

  it("stays quiet while snoozed and asks again once the snooze ends", () => {
    expect(decide({ prefs: { snoozeUntil: NOW + 1 } })).toBe("none");
    expect(decide({ prefs: { snoozeUntil: NOW - 1 } })).toBe("ask");
    expect(decide({ permission: "denied", prefs: { snoozeUntil: NOW + 1 } })).toBe("none");
  });

  it("never asks again after 'Jangan tanya lagi'", () => {
    expect(decide({ prefs: { neverAsk: true } })).toBe("none");
    expect(decide({ permission: "denied", prefs: { neverAsk: true } })).toBe("none");
  });

  it("shows the install guide on iOS Safari outside the home-screen app", () => {
    expect(decide({ supported: false, isIos: true, isStandalone: false })).toBe("ios-install");
  });

  it("hides on unsupported browsers that the install guide can't fix", () => {
    expect(decide({ supported: false, isIos: true, isStandalone: true })).toBe("none");
    expect(decide({ supported: false, isIos: false })).toBe("none");
  });

  it("applies snooze and never-ask to the install guide too", () => {
    expect(decide({ supported: false, isIos: true, prefs: { snoozeUntil: NOW + 1 } })).toBe("none");
    expect(decide({ supported: false, isIos: true, prefs: { neverAsk: true } })).toBe("none");
  });

  it("treats missing prefs as defaults", () => {
    expect(decide({ prefs: undefined })).toBe("ask");
  });
});

describe("snoozeUntilFrom", () => {
  it("adds SNOOZE_DAYS days", () => {
    expect(SNOOZE_DAYS).toBe(3);
    expect(snoozeUntilFrom(NOW)).toBe(NOW + 3 * 24 * 60 * 60 * 1000);
  });
});

describe("prompt prefs storage", () => {
  it("returns defaults when nothing is stored", () => {
    expect(readPromptPrefs(fakeStorage())).toEqual({ snoozeUntil: 0, neverAsk: false, optedOut: false });
  });

  it("round-trips and merges patches", () => {
    const s = fakeStorage();
    writePromptPrefs({ snoozeUntil: 123 }, s);
    writePromptPrefs({ neverAsk: true }, s);
    expect(readPromptPrefs(s)).toEqual({ snoozeUntil: 123, neverAsk: true, optedOut: false });
    expect(JSON.parse(s.data[PROMPT_PREFS_KEY]).snoozeUntil).toBe(123);
  });

  it("falls back to defaults on corrupt JSON", () => {
    expect(readPromptPrefs(fakeStorage({ [PROMPT_PREFS_KEY]: "{oops" })).neverAsk).toBe(false);
  });

  it("does not throw when storage is blocked", () => {
    expect(readPromptPrefs(throwingStorage).optedOut).toBe(false);
    expect(() => writePromptPrefs({ neverAsk: true }, throwingStorage)).not.toThrow();
  });

  it("tolerates a missing storage", () => {
    expect(readPromptPrefs(null).snoozeUntil).toBe(0);
    expect(writePromptPrefs({ optedOut: true }, null).optedOut).toBe(true);
  });
});

describe("detectIos", () => {
  it("detects iPhone", () => {
    expect(detectIos({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" })).toBe(true);
  });
  it("detects iPadOS posing as a desktop Mac", () => {
    expect(detectIos({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5 })).toBe(true);
  });
  it("does not flag a real Mac", () => {
    expect(detectIos({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0 })).toBe(false);
  });
  it("does not flag Android", () => {
    expect(detectIos({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)", platform: "Linux armv8l", maxTouchPoints: 5 })).toBe(false);
  });
  it("handles a missing navigator", () => {
    expect(detectIos(undefined)).toBe(false);
  });
});

describe("detectStandalone", () => {
  it("is true when display-mode is standalone", () => {
    expect(detectStandalone({ matchMedia: () => ({ matches: true }), navigator: {} })).toBe(true);
  });
  it("is true via the iOS navigator.standalone flag", () => {
    expect(detectStandalone({ matchMedia: () => ({ matches: false }), navigator: { standalone: true } })).toBe(true);
  });
  it("is false in a regular browser tab", () => {
    expect(detectStandalone({ matchMedia: () => ({ matches: false }), navigator: {} })).toBe(false);
  });
  it("handles a missing window", () => {
    expect(detectStandalone(undefined)).toBe(false);
  });
});
