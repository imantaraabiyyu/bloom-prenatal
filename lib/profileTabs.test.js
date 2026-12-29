import { describe, it, expect } from "vitest";
import { PROFILE_TABS, DEFAULT_PROFILE_TAB, profileTabsFor, resolveProfileTab, lockedTabHint } from "@/lib/profileTabs";
import { MENU_KEYS } from "@/lib/family";

const ALL_MENUS = ["dashboard", "journal", "chat", "career", "profile"];
const keys = (tabs) => tabs.map((t) => t.key);

describe("PROFILE_TABS", () => {
  it("only references real nav menu keys", () => {
    PROFILE_TABS.filter((t) => t.menuKey).forEach((t) => expect(MENU_KEYS).toContain(t.menuKey));
  });
});

describe("profileTabsFor", () => {
  it("prenatal with every menu on → all four tabs in order, none locked", () => {
    const tabs = profileTabsFor({ mode: "prenatal", menuKeys: ALL_MENUS });
    expect(keys(tabs)).toEqual(["akun", "dashboard", "kehamilan", "karier"]);
    expect(tabs.every((t) => !t.locked)).toBe(true);
  });

  it.each(["lactation", "regular"])("%s mode hides the Kehamilan tab", (mode) => {
    expect(keys(profileTabsFor({ mode, menuKeys: ALL_MENUS }))).toEqual(["akun", "dashboard", "karier"]);
  });

  it("career menu off → Karier tab stays but is locked", () => {
    const tabs = profileTabsFor({ mode: "regular", menuKeys: ["dashboard", "profile"] });
    expect(tabs.find((t) => t.key === "karier").locked).toBe(true);
    expect(tabs.find((t) => t.key === "dashboard").locked).toBe(false);
  });

  it("dashboard menu off → Dashboard tab locked; Akun never locked", () => {
    const tabs = profileTabsFor({ mode: "prenatal", menuKeys: ["profile"] });
    expect(tabs.find((t) => t.key === "dashboard").locked).toBe(true);
    expect(tabs.find((t) => t.key === "akun").locked).toBe(false);
    expect(tabs.find((t) => t.key === "kehamilan").locked).toBe(false);
  });

  it("menuKeys not loaded yet → nothing locked", () => {
    expect(profileTabsFor({ mode: "regular" }).some((t) => t.locked)).toBe(false);
    expect(profileTabsFor({ mode: "regular", menuKeys: null }).some((t) => t.locked)).toBe(false);
  });
});

describe("resolveProfileTab", () => {
  const prenatal = profileTabsFor({ mode: "prenatal", menuKeys: ALL_MENUS });

  it("resolves a hash with or without # and ignores case", () => {
    expect(resolveProfileTab("#karier", prenatal)).toBe("karier");
    expect(resolveProfileTab("kehamilan", prenatal)).toBe("kehamilan");
    expect(resolveProfileTab("#Dashboard", prenatal)).toBe("dashboard");
  });

  it("falls back to Akun for empty or unknown hashes", () => {
    expect(resolveProfileTab("", prenatal)).toBe(DEFAULT_PROFILE_TAB);
    expect(resolveProfileTab(undefined, prenatal)).toBe("akun");
    expect(resolveProfileTab("#jurnal", prenatal)).toBe("akun");
  });

  it("falls back to Akun for a locked tab", () => {
    const tabs = profileTabsFor({ mode: "regular", menuKeys: ["dashboard", "profile"] });
    expect(resolveProfileTab("#karier", tabs)).toBe("akun");
  });

  it("falls back to Akun for a tab hidden by mode", () => {
    const tabs = profileTabsFor({ mode: "regular", menuKeys: ALL_MENUS });
    expect(resolveProfileTab("#kehamilan", tabs)).toBe("akun");
  });
});

describe("lockedTabHint", () => {
  it("names the locked menu and points to Akun → Menu", () => {
    expect(lockedTabHint({ label: "Karier" })).toBe("Menu Karier sedang nonaktif — aktifkan di tab Akun → Menu.");
  });
});
