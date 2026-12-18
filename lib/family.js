// Family roles, per-member menus and nutrition-mode rules — pure helpers
// shared by the nav (components/AppNav.js), the member hook
// (lib/useMember.js), onboarding and the Profile page. The database
// enforces the same rules (supabase/migrations/*_family_groups_career_radar.sql: one mom + one dad per
// family, mom-only prenatal/lactation modes); this file is the UI's copy.

export const ROLES = ["mom", "dad", "kid"];
export const ROLE_LABEL = { mom: "Ibu", dad: "Ayah", kid: "Anak" };

// Order = nav order. `href` is the page; `prefix` decides which item is
// "active" for nested routes.
export const MENU_ITEMS = [
  { key: "dashboard", label: "Dashboard", href: "/dashboard" },
  { key: "journal", label: "Jurnal", href: "/dashboard/journal" },
  { key: "chat", label: "Chat", href: "/dashboard/chat" },
  { key: "career", label: "Karier", href: "/dashboard/career" },
  { key: "profile", label: "Profil", href: "/dashboard/profile" },
];
export const MENU_KEYS = MENU_ITEMS.map((m) => m.key);

// Profile holds the settings (incl. these toggles) — it can't be hidden.
export const ALWAYS_ON = new Set(["profile"]);

// Role defaults. Everyone gets nutrition tracking, the journal, chat and
// Career radar (what differs by role is the nutrition MODE — see
// canUseMode); each member can then switch items off in Profil → Menu.
const ROLE_DEFAULTS = {
  mom: { dashboard: true, journal: true, chat: true, career: true, profile: true },
  dad: { dashboard: true, journal: true, chat: true, career: true, profile: true },
  kid: { dashboard: true, journal: true, chat: true, career: true, profile: true },
};

export function defaultMenuForRole(role) {
  return { ...(ROLE_DEFAULTS[role] || ROLE_DEFAULTS.mom) };
}

// The member's visible menu items, in nav order. `menuPrefs` is
// profiles.menu_prefs ({ [key]: boolean } overrides; unknown keys ignored).
export function resolveMenu(role, menuPrefs) {
  const defaults = defaultMenuForRole(role);
  const prefs = menuPrefs && typeof menuPrefs === "object" ? menuPrefs : {};
  return MENU_ITEMS.filter((item) => {
    if (ALWAYS_ON.has(item.key)) return true;
    return typeof prefs[item.key] === "boolean" ? prefs[item.key] : defaults[item.key];
  });
}

// Which menu item a pathname belongs to (longest matching href wins, so
// /dashboard/career isn't mistaken for /dashboard).
export function menuKeyForPath(pathname) {
  const match = MENU_ITEMS
    .filter((m) => pathname === m.href || pathname.startsWith(m.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return match ? match.key : null;
}

// Where to send a member who opened a page that isn't in their menu (or
// null if the page is allowed).
export function redirectForPath(pathname, menu) {
  const key = menuKeyForPath(pathname);
  if (!key || menu.some((m) => m.key === key)) return null;
  return (menu[0] || MENU_ITEMS[MENU_ITEMS.length - 1]).href;
}

// ---------------- nutrition modes ----------------
export const NUTRITION_MODES = ["prenatal", "lactation", "regular"];
export const MODE_LABEL = { prenatal: "Kehamilan", lactation: "Menyusui", regular: "Reguler" };

// Prenatal & breastfeeding are mom-only. Someone not in a family yet
// (role null — e.g. an existing prenatal user before onboarding) keeps
// whatever mode they had.
export function canUseMode(role, mode) {
  if (!NUTRITION_MODES.includes(mode)) return false;
  if (mode === "regular") return true;
  return role === "mom" || role == null;
}

export function effectiveMode(role, profileMode) {
  const mode = profileMode || "prenatal";
  return canUseMode(role, mode) ? mode : "regular";
}

// Which lib/gemini.js CHAT_PERSONAS entry the nutrition chat uses for a
// member: prenatal / breastfeeding by mode, else child vs adult by age
// (role "kid" when the birth date isn't known).
export function chatPersonaFor({ mode, ageYears, role } = {}) {
  if (mode === "prenatal") return "prenatal";
  if (mode === "lactation") return "lactation";
  const isChild = ageYears != null ? ageYears < 18 : role === "kid";
  return isChild ? "regular_child" : "regular_adult";
}

// ---------------- invite codes ----------------
// Same alphabet as the family migration's gen_invite_code (no 0/O, 1/I/L).
export const INVITE_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const INVITE_CODE_RE = new RegExp(`^[${INVITE_CODE_ALPHABET}]{6}$`);

export function normalizeInviteCode(input) {
  return String(input || "").toUpperCase().replace(/[\s-]/g, "");
}

export function isValidInviteCode(input) {
  return INVITE_CODE_RE.test(normalizeInviteCode(input));
}

// The family RPCs raise stable machine-readable messages; map them to UI text.
export const FAMILY_ERROR_MESSAGES = {
  not_authenticated: "Sesi kamu sudah habis, silakan masuk lagi.",
  invalid_role: "Pilih peran: Ibu, Ayah, atau Anak.",
  invalid_name: "Isi nama keluarga dulu.",
  already_in_family: "Kamu sudah tergabung di sebuah keluarga.",
  invalid_code: "Kode undangan tidak ditemukan. Cek lagi kodenya.",
  role_taken: "Peran itu sudah dipakai anggota lain di keluarga ini.",
  not_in_family: "Kamu belum tergabung di keluarga mana pun.",
  not_owner: "Hanya pembuat keluarga yang bisa melakukan ini.",
  cannot_remove_self: "Gunakan \"Keluar dari keluarga\" untuk dirimu sendiri.",
  mode_not_allowed: "Mode kehamilan/menyusui hanya untuk peran Ibu.",
};

export function familyErrorMessage(error) {
  const msg = typeof error === "string" ? error : error?.message || "";
  const key = Object.keys(FAMILY_ERROR_MESSAGES).find((k) => msg.includes(k));
  return key ? FAMILY_ERROR_MESSAGES[key] : "Terjadi kesalahan. Coba lagi sebentar lagi.";
}
