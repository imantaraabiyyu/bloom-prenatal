// Career radar — shared constants + pure helpers (filters, deadlines,
// dedupe, sanitizing the daily search's output, building its prompt). Used
// by the Career radar page (app/dashboard/career/page.js), the Profile
// page's preferences, app/api/cron/career/route.js and
// app/api/career/letter/route.js. Ported from the original Career radar
// artifact's UI logic (days-left, sort/filter) so both behave the same.

export const CAREER_KINDS = ["remote", "indonesia", "scholarship", "program"];
export const CAREER_KIND_LABEL = {
  remote: "Kerja remote",
  indonesia: "Kerja di Indonesia",
  scholarship: "Beasiswa",
  program: "Program & lomba",
};

export const CAREER_STATUSES = ["new", "saved", "applied", "interview", "offer", "dismissed"];
export const CAREER_STATUS_LABEL = {
  new: "Baru", saved: "Disimpan", applied: "Dilamar", interview: "Wawancara", offer: "Tawaran", dismissed: "Diabaikan",
};

// A deadline this close (in days) is highlighted as urgent.
export const URGENT_DAYS = 21;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIsoDate(s) {
  const m = ISO_DATE_RE.exec(s || "");
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  // Reject impossible dates like 2026-02-31 (Date would roll them over).
  return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d : null;
}

export function isValidIsoDate(s) {
  return parseIsoDate(s) !== null;
}

// Whole days from todayIso to deadline (negative = closed), or null when
// there's no (valid) fixed deadline.
export function daysLeft(deadline, todayIso) {
  const d = parseIsoDate(deadline);
  const t = parseIsoDate(todayIso);
  if (!d || !t) return null;
  return Math.round((d - t) / 86400000);
}

// `status`: "active" (everything but dismissed), "any", or one status.
export function filterOpportunities(items, { kind = "all", status = "active" } = {}) {
  return (items || []).filter((i) => {
    const s = i.status || "new";
    if (kind !== "all" && i.kind !== kind) return false;
    if (status === "active") return s !== "dismissed";
    if (status === "any") return true;
    return s === status;
  });
}

// "deadline": soonest open deadline first; closed or no-deadline items go
// last; ties broken by newest found. "found": newest found first.
export function sortOpportunities(items, sort, todayIso) {
  const byFoundDesc = (a, b) => String(b.found || "").localeCompare(String(a.found || ""));
  const list = [...(items || [])];
  if (sort === "found") return list.sort(byFoundDesc);
  const key = (i) => {
    const d = daysLeft(i.deadline, todayIso);
    return d === null || d < 0 ? Infinity : d;
  };
  return list.sort((a, b) => (key(a) - key(b)) || byFoundDesc(a, b));
}

// Header numbers for the page: new to review, saved, applied+interview, and
// the nearest open deadline (ignoring dismissed items).
export function careerStats(items, todayIso) {
  const live = (items || []).filter((i) => i.status !== "dismissed");
  const next = live
    .map((i) => ({ item: i, d: daysLeft(i.deadline, todayIso) }))
    .filter((x) => x.d !== null && x.d >= 0)
    .sort((a, b) => a.d - b.d)[0] || null;
  return {
    fresh: live.filter((i) => (i.status || "new") === "new").length,
    saved: live.filter((i) => i.status === "saved").length,
    inProgress: live.filter((i) => i.status === "applied" || i.status === "interview").length,
    next: next ? { days: next.d, title: next.item.title } : null,
  };
}

export function isSafeHttpsUrl(url) {
  if (typeof url !== "string" || url.length > 500) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !!u.hostname && u.hostname.includes(".");
  } catch {
    return false;
  }
}

// Stable identity for "is this the same posting?": the URL without scheme,
// "www.", trailing slash, hash and tracking params; else title + org.
export function buildDedupeKey({ url, title, org } = {}) {
  if (isSafeHttpsUrl(url)) {
    const u = new URL(url);
    const params = [...u.searchParams.entries()]
      .filter(([k]) => !/^(utm_|ref$|source$|fbclid$|gclid$)/i.test(k))
      .sort(([a], [b]) => a.localeCompare(b));
    const query = params.length ? "?" + params.map(([k, v]) => `${k}=${v}`).join("&") : "";
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    return `url:${host}${path}${query}`;
  }
  const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  return `t:${norm(title)}|${norm(org)}`;
}

const clip = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Turns the daily search's raw model output (already JSON-parsed) into
// insert-ready rows for one member, dropping anything unsafe or unusable:
// unknown kinds, missing/short titles, non-https URLs, malformed or already
// passed deadlines. At most `max` items.
export function sanitizeCareerItems(raw, { todayIso, max = 10 } = {}) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
  const out = [];
  const seen = new Set();
  for (const r of list) {
    if (!r || typeof r !== "object") continue;
    const kind = String(r.kind || "").toLowerCase();
    if (!CAREER_KINDS.includes(kind)) continue;
    const title = clip(r.title, 200);
    if (title.length < 3) continue;
    const url = isSafeHttpsUrl(r.url) ? r.url.trim() : null;
    if (!url) continue; // the search must cite the official posting
    let deadline = isValidIsoDate(r.deadline) ? r.deadline : null;
    if (deadline && todayIso && daysLeft(deadline, todayIso) < 0) continue; // already closed
    const item = {
      kind,
      title,
      org: clip(r.org, 120) || null,
      location: clip(r.location, 120) || null,
      deadline,
      deadline_note: deadline ? null : clip(r.deadline_note, 120) || null,
      fit: clip(r.fit, 400) || null,
      url,
    };
    item.dedupe_key = buildDedupeKey(item);
    if (seen.has(item.dedupe_key)) continue;
    seen.add(item.dedupe_key);
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}

// Gemini with Google Search grounding can't also be forced into JSON mode,
// so its answer is free text that *should* contain one JSON value —
// sometimes wrapped in ``` fences or a sentence. Returns the parsed value,
// or null.
export function parseLenientJson(text) {
  if (typeof text !== "string") return null;
  const unfenced = text.replace(/```(?:json)?/gi, "");
  const start = unfenced.search(/[[{]/);
  if (start === -1) return null;
  const open = unfenced[start];
  const close = open === "[" ? "]" : "}";
  const end = unfenced.lastIndexOf(close);
  if (end <= start) return null;
  try {
    return JSON.parse(unfenced.slice(start, end + 1));
  } catch {
    return null;
  }
}

// The daily search prompt for one member. `existing` = titles they already
// have (so the model looks for new things). Kids get school-level wording.
export function buildCareerSearchPrompt({ prefs = {}, role = null, ageYears = null, todayIso, existing = [] } = {}) {
  const kinds = (Array.isArray(prefs.kinds) && prefs.kinds.length ? prefs.kinds : CAREER_KINDS)
    .filter((k) => CAREER_KINDS.includes(k));
  const isKid = ageYears != null ? ageYears < 18 : role === "kid";
  const who = isKid
    ? `seorang pelajar${ageYears != null ? ` berusia ${ageYears} tahun` : ""} di Indonesia`
    : "seorang profesional di Indonesia";
  const kindLines = kinds.map((k) => `- ${k}: ${CAREER_KIND_LABEL[k]}`).join("\n");
  const avoid = existing.length
    ? `\nSudah ada di daftarnya (JANGAN diulang): ${existing.slice(0, 40).map((t) => `"${t}"`).join("; ")}.`
    : "";
  return `Hari ini ${todayIso}. Cari di web peluang yang MASIH BUKA dan cocok untuk ${who}.
Fokus yang dia tulis sendiri: "${clip(prefs.focus, 500)}".
Lokasi yang diminati: "${clip(prefs.locations, 200) || "Indonesia / remote"}".
Jenis yang dicari (pakai nilai "kind" persis seperti ini):
${kindLines}
${isKid ? "\nIni untuk anak/pelajar: HANYA beasiswa sekolah, olimpiade, lomba, kursus, atau program pelajar yang aman dan resmi — tidak ada lowongan kerja.\n" : ""}${avoid}

Aturan:
- Hanya peluang dari sumber resmi/terpercaya, dengan URL https ke halaman resminya. Jangan mengarang URL.
- Untuk beasiswa: hanya yang dibiayai penuh (fully funded) atau sebagian besar.
- deadline format YYYY-MM-DD kalau pasti; kalau belum pasti, kosongkan deadline dan isi deadline_note.
- fit: 1–2 kalimat kenapa ini cocok untuknya, dalam Bahasa Indonesia.
- Maksimal 8 peluang. Lebih sedikit tidak apa-apa; kalau tidak ada yang cocok, kembalikan [].

Jawab HANYA dengan satu array JSON, tanpa teks lain:
[{"kind":"...","title":"...","org":"...","location":"...","deadline":"YYYY-MM-DD","deadline_note":"...","fit":"...","url":"https://..."}]`;
}

// Manual-add form → insert-ready row (or { error }).
export function buildManualOpportunity(form, todayIso) {
  const kind = CAREER_KINDS.includes(form?.kind) ? form.kind : null;
  if (!kind) return { error: "Pilih jenisnya dulu." };
  const title = clip(form.title, 200);
  if (title.length < 3) return { error: "Isi judul (minimal 3 huruf)." };
  const url = clip(form.url, 500);
  if (url && !isSafeHttpsUrl(url)) return { error: "Link harus diawali https://" };
  const deadline = clip(form.deadline, 10);
  if (deadline && !isValidIsoDate(deadline)) return { error: "Tanggal deadline tidak valid." };
  const row = {
    kind, title,
    org: clip(form.org, 120) || null,
    location: clip(form.location, 120) || null,
    deadline: deadline || null,
    deadline_note: deadline ? null : clip(form.deadline_note, 120) || null,
    fit: clip(form.fit, 400) || null,
    url: url || null,
    found: todayIso,
    status: "saved",
    source: "manual",
  };
  row.dedupe_key = buildDedupeKey(row);
  return { row };
}

// Which members the daily search runs for: in a family, Career radar in
// their menu (lib/family.js's resolveMenu), a search focus filled in, and
// not already searched today (unless `force`). `profiles` rows need
// user_id, menu_prefs, career_prefs; `memberships` rows user_id + role;
// `ranToday` is a Set of user_ids with a career_runs row for today.
export function selectCareerSearchMembers({ profiles, memberships, ranToday = new Set(), force = false, resolveMenu }) {
  const roleByUser = new Map((memberships || []).map((m) => [m.user_id, m.role]));
  return (profiles || []).filter((p) => {
    const role = roleByUser.get(p.user_id);
    if (!role) return false;
    if (!resolveMenu(role, p.menu_prefs).some((m) => m.key === "career")) return false;
    if (!String(p.career_prefs?.focus || "").trim()) return false;
    return force || !ranToday.has(p.user_id);
  }).map((p) => ({ ...p, role: roleByUser.get(p.user_id) }));
}

// Resolves with the promise's value, or rejects with a "timeout" error
// after `ms` — keeps one slow member's search from eating the whole cron's
// time budget.
export function withDeadline(promise, ms, label = "operation") {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms); }),
  ]);
}
