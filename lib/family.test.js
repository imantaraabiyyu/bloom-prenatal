import { describe, it, expect } from "vitest";
import {
  defaultMenuForRole, resolveMenu, menuKeyForPath, redirectForPath, MENU_KEYS,
  canUseMode, effectiveMode, normalizeInviteCode, isValidInviteCode, familyErrorMessage, chatPersonaFor,
} from "@/lib/family";

const keys = (menu) => menu.map((m) => m.key);

describe("defaultMenuForRole / resolveMenu", () => {
  it("gives every role nutrition, journal, chat, career and profile by default", () => {
    for (const role of ["mom", "dad", "kid"]) {
      expect(keys(resolveMenu(role, {}))).toEqual(MENU_KEYS);
    }
  });

  it("respects per-member toggles", () => {
    expect(keys(resolveMenu("dad", { journal: false, chat: false }))).toEqual(["dashboard", "career", "profile"]);
    expect(keys(resolveMenu("kid", { career: false }))).not.toContain("career");
  });

  it("never lets Profile be switched off", () => {
    expect(keys(resolveMenu("kid", { profile: false, dashboard: false, journal: false, chat: false, career: false }))).toEqual(["profile"]);
  });

  it("ignores junk prefs and unknown roles", () => {
    expect(keys(resolveMenu("dad", null))).toEqual(MENU_KEYS);
    expect(keys(resolveMenu("dad", { journal: "no", bogus: true }))).toEqual(MENU_KEYS);
    expect(defaultMenuForRole("alien").dashboard).toBe(true);
  });
});

describe("menuKeyForPath / redirectForPath", () => {
  it("matches nested routes to the most specific item", () => {
    expect(menuKeyForPath("/dashboard")).toBe("dashboard");
    expect(menuKeyForPath("/dashboard/career")).toBe("career");
    expect(menuKeyForPath("/dashboard/chat/abc")).toBe("chat");
    expect(menuKeyForPath("/login")).toBe(null);
  });

  it("redirects to the first allowed item when a page is hidden", () => {
    const menu = resolveMenu("dad", { dashboard: false, journal: false });
    expect(redirectForPath("/dashboard", menu)).toBe("/dashboard/chat");
    expect(redirectForPath("/dashboard/career", menu)).toBe(null);
    expect(redirectForPath("/onboarding", menu)).toBe(null);
  });
});

describe("nutrition modes", () => {
  it("allows prenatal and lactation only for mom (or someone with no family yet)", () => {
    expect(canUseMode("mom", "prenatal")).toBe(true);
    expect(canUseMode("mom", "lactation")).toBe(true);
    expect(canUseMode("dad", "prenatal")).toBe(false);
    expect(canUseMode("kid", "lactation")).toBe(false);
    expect(canUseMode(null, "prenatal")).toBe(true);
    expect(canUseMode("dad", "regular")).toBe(true);
    expect(canUseMode("mom", "nonsense")).toBe(false);
  });

  it("falls back to regular when a role can't use the stored mode", () => {
    expect(effectiveMode("dad", "prenatal")).toBe("regular");
    expect(effectiveMode("mom", "lactation")).toBe("lactation");
    expect(effectiveMode(null, undefined)).toBe("prenatal");
  });
});

describe("invite codes", () => {
  it("normalizes case, spaces and dashes", () => {
    expect(normalizeInviteCode(" dema-24 ")).toBe("DEMA24");
  });

  it("accepts only 6 chars from the unambiguous alphabet", () => {
    expect(isValidInviteCode("dema24")).toBe(true);
    expect(isValidInviteCode("DEMA2")).toBe(false);
    expect(isValidInviteCode("DEMA20")).toBe(false); // 0 isn't in the alphabet
    expect(isValidInviteCode("OILDEM")).toBe(false); // O, I, L aren't either
  });

  it("maps RPC errors to Indonesian messages", () => {
    expect(familyErrorMessage({ message: "role_taken" })).toMatch(/sudah dipakai/);
    expect(familyErrorMessage("invalid_code")).toMatch(/tidak ditemukan/);
    expect(familyErrorMessage({ message: "weird" })).toMatch(/Coba lagi/);
  });
});

describe("chatPersonaFor", () => {
  it("picks the persona from mode, then age (or kid role when age is unknown)", () => {
    expect(chatPersonaFor({ mode: "prenatal" })).toBe("prenatal");
    expect(chatPersonaFor({ mode: "lactation", ageYears: 30 })).toBe("lactation");
    expect(chatPersonaFor({ mode: "regular", ageYears: 31, role: "dad" })).toBe("regular_adult");
    expect(chatPersonaFor({ mode: "regular", ageYears: 13, role: "kid" })).toBe("regular_child");
    expect(chatPersonaFor({ mode: "regular", ageYears: null, role: "kid" })).toBe("regular_child");
    expect(chatPersonaFor({ mode: "regular", ageYears: 19, role: "kid" })).toBe("regular_adult");
  });
});
