// Profil page tabs: Akun + one tab per nav menu that has settings.
// `menuKey` ties a tab to a MENU_ITEMS key; turning that menu off locks the tab.
export const PROFILE_TABS = [
  { key: "akun", label: "Akun", menuKey: null },
  { key: "dashboard", label: "Dashboard", menuKey: "dashboard" },
  { key: "kehamilan", label: "Kehamilan", menuKey: null, prenatalOnly: true },
  { key: "karier", label: "Karier", menuKey: "career" },
];

export const DEFAULT_PROFILE_TAB = "akun";

// menuKeys null/undefined = member still loading → nothing locked.
export function profileTabsFor({ mode, menuKeys } = {}) {
  const enabled = Array.isArray(menuKeys) ? new Set(menuKeys) : null;
  return PROFILE_TABS
    .filter((t) => !t.prenatalOnly || mode === "prenatal")
    .map((t) => ({ ...t, locked: !!(enabled && t.menuKey && !enabled.has(t.menuKey)) }));
}

// Unknown, hidden, or locked tabs fall back to Akun.
export function resolveProfileTab(hash, tabs) {
  const key = String(hash || "").replace(/^#/, "").trim().toLowerCase();
  const tab = (tabs || []).find((t) => t.key === key);
  return tab && !tab.locked ? tab.key : DEFAULT_PROFILE_TAB;
}

export function lockedTabHint(tab) {
  return `Menu ${tab?.label || ""} sedang nonaktif — aktifkan di tab Akun → Menu.`;
}
