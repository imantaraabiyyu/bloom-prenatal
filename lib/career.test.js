import { describe, it, expect } from "vitest";
import {
  daysLeft, filterOpportunities, sortOpportunities, careerStats, isSafeHttpsUrl, buildDedupeKey,
  sanitizeCareerItems, parseLenientJson, buildCareerSearchPrompt, buildManualOpportunity, isValidIsoDate,
  selectCareerSearchMembers, withDeadline,
} from "@/lib/career";
import { resolveMenu } from "@/lib/family";

const TODAY = "2026-12-18";
const items = [
  { id: "a", kind: "scholarship", title: "LPDP", status: "new", deadline: null, found: "2026-12-18" },
  { id: "b", kind: "remote", title: "ML Eng", status: "saved", deadline: "2026-12-30", found: "2026-12-10" },
  { id: "c", kind: "indonesia", title: "Data Eng", status: "applied", deadline: "2027-01-20", found: "2026-12-15" },
  { id: "d", kind: "remote", title: "Old", status: "dismissed", deadline: "2026-12-20", found: "2026-12-01" },
  { id: "e", kind: "program", title: "Closed", status: "new", deadline: "2026-12-01", found: "2026-11-01" },
];

describe("daysLeft", () => {
  it("counts days, negative when closed, null without a valid deadline", () => {
    expect(daysLeft("2026-12-30", TODAY)).toBe(12);
    expect(daysLeft("2026-12-18", TODAY)).toBe(0);
    expect(daysLeft("2026-12-01", TODAY)).toBe(-17);
    expect(daysLeft(null, TODAY)).toBe(null);
    expect(daysLeft("2026-02-31", TODAY)).toBe(null);
    expect(isValidIsoDate("2026-02-31")).toBe(false);
  });
});

describe("filterOpportunities / sortOpportunities / careerStats", () => {
  it("hides dismissed by default, filters by kind and status", () => {
    expect(filterOpportunities(items).map((i) => i.id)).toEqual(["a", "b", "c", "e"]);
    expect(filterOpportunities(items, { kind: "remote", status: "any" }).map((i) => i.id)).toEqual(["b", "d"]);
    expect(filterOpportunities(items, { status: "dismissed" }).map((i) => i.id)).toEqual(["d"]);
  });

  it("sorts by soonest open deadline, closed/no-deadline last (newest first among them)", () => {
    expect(sortOpportunities(items, "deadline", TODAY).map((i) => i.id)).toEqual(["d", "b", "c", "a", "e"]);
    expect(sortOpportunities(items, "found", TODAY).map((i) => i.id)).toEqual(["a", "c", "b", "d", "e"]);
  });

  it("computes the header numbers ignoring dismissed items", () => {
    expect(careerStats(items, TODAY)).toEqual({ fresh: 2, saved: 1, inProgress: 1, next: { days: 12, title: "ML Eng" } });
  });
});

describe("isSafeHttpsUrl / buildDedupeKey", () => {
  it("accepts only https URLs with a real host", () => {
    expect(isSafeHttpsUrl("https://lpdp.kemenkeu.go.id")).toBe(true);
    expect(isSafeHttpsUrl("http://lpdp.kemenkeu.go.id")).toBe(false);
    expect(isSafeHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsUrl("https://localhost")).toBe(false);
    expect(isSafeHttpsUrl(42)).toBe(false);
  });

  it("normalizes www, trailing slash, case, hash and tracking params", () => {
    const a = buildDedupeKey({ url: "https://www.Chevening.org/application-timeline/?utm_source=x#top" });
    const b = buildDedupeKey({ url: "https://chevening.org/application-timeline" });
    expect(a).toBe(b);
    expect(a).toBe("url:chevening.org/application-timeline");
    expect(buildDedupeKey({ url: "https://x.org/jobs?id=2&utm_medium=a" })).toBe("url:x.org/jobs?id=2");
  });

  it("matches the keys used for the seeded artifact scholarships", () => {
    expect(buildDedupeKey({ url: "https://www.eacea.ec.europa.eu/scholarships/erasmus-mundus-catalogue_en" }))
      .toBe("url:eacea.ec.europa.eu/scholarships/erasmus-mundus-catalogue_en");
  });

  it("falls back to title + org without a URL", () => {
    expect(buildDedupeKey({ title: "  ML  Engineer ", org: "Acme" })).toBe("t:ml engineer|acme");
  });
});

describe("sanitizeCareerItems", () => {
  const good = { kind: "remote", title: "ML Engineer, Credit Risk", org: "Acme", url: "https://acme.com/jobs/1", deadline: "2027-01-31", fit: "Cocok." };

  it("keeps valid items and builds dedupe keys", () => {
    const out = sanitizeCareerItems([good], { todayIso: TODAY });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ kind: "remote", deadline: "2027-01-31", deadline_note: null, dedupe_key: "url:acme.com/jobs/1" });
  });

  it("drops unsafe or unusable items", () => {
    const out = sanitizeCareerItems([
      { ...good, url: "http://acme.com/jobs/2" },
      { ...good, url: "javascript:alert(1)" },
      { ...good, url: undefined },
      { ...good, kind: "freelance", url: "https://a.com/1" },
      { ...good, title: "x", url: "https://a.com/2" },
      { ...good, deadline: "2026-11-01", url: "https://a.com/3" }, // already closed
      null, "junk",
    ], { todayIso: TODAY });
    expect(out).toEqual([]);
  });

  it("keeps an invalid deadline as unknown, clips long fields, dedupes and caps", () => {
    const [one] = sanitizeCareerItems([{ ...good, deadline: "soon", deadline_note: "Feb 2027", fit: "x".repeat(900) }], { todayIso: TODAY });
    expect(one.deadline).toBe(null);
    expect(one.deadline_note).toBe("Feb 2027");
    expect(one.fit).toHaveLength(400);
    const many = Array.from({ length: 20 }, (_, i) => ({ ...good, url: `https://acme.com/jobs/${i}` }));
    expect(sanitizeCareerItems([...many, good, good], { todayIso: TODAY, max: 10 })).toHaveLength(10);
    expect(sanitizeCareerItems([good, { ...good, url: "https://www.acme.com/jobs/1/" }], { todayIso: TODAY })).toHaveLength(1);
  });

  it("accepts { items: [...] } too", () => {
    expect(sanitizeCareerItems({ items: [good] }, { todayIso: TODAY })).toHaveLength(1);
  });
});

describe("parseLenientJson", () => {
  it("reads JSON wrapped in fences or prose", () => {
    expect(parseLenientJson('```json\n[{"a":1}]\n```')).toEqual([{ a: 1 }]);
    expect(parseLenientJson('Berikut hasilnya:\n[{"a":1}]\nSemoga membantu')).toEqual([{ a: 1 }]);
    expect(parseLenientJson("[]")).toEqual([]);
    expect(parseLenientJson("tidak ada")).toBe(null);
    expect(parseLenientJson("[{broken")).toBe(null);
  });
});

describe("buildCareerSearchPrompt", () => {
  it("includes the member's own focus, kinds, location and existing titles", () => {
    const p = buildCareerSearchPrompt({
      prefs: { focus: "remote ML engineer", kinds: ["remote", "scholarship"], locations: "APAC" },
      role: "dad", ageYears: 31, todayIso: TODAY, existing: ["LPDP"],
    });
    expect(p).toContain("remote ML engineer");
    expect(p).toContain("- remote:");
    expect(p).toContain("- scholarship:");
    expect(p).not.toContain("- indonesia:");
    expect(p).toContain("APAC");
    expect(p).toContain('"LPDP"');
    expect(p).toContain("2026-12-18");
    expect(p).not.toContain("tidak ada lowongan kerja");
  });

  it("uses school-level wording for kids", () => {
    const p = buildCareerSearchPrompt({ prefs: { focus: "olimpiade sains" }, role: "kid", ageYears: 13, todayIso: TODAY });
    expect(p).toContain("pelajar berusia 13 tahun");
    expect(p).toContain("tidak ada lowongan kerja");
  });
});

describe("buildManualOpportunity", () => {
  it("builds a saved, manual row", () => {
    const { row } = buildManualOpportunity({ kind: "scholarship", title: "Beasiswa X", url: "https://x.org/b", deadline: "2027-03-01" }, TODAY);
    expect(row).toMatchObject({ kind: "scholarship", status: "saved", source: "manual", found: TODAY, dedupe_key: "url:x.org/b" });
  });

  it("validates kind, title, url and date", () => {
    expect(buildManualOpportunity({ title: "Beasiswa X" }, TODAY).error).toMatch(/jenis/);
    expect(buildManualOpportunity({ kind: "remote", title: "ab" }, TODAY).error).toMatch(/judul/);
    expect(buildManualOpportunity({ kind: "remote", title: "Job", url: "http://x.org" }, TODAY).error).toMatch(/https/);
    expect(buildManualOpportunity({ kind: "remote", title: "Job", deadline: "2027-13-01" }, TODAY).error).toMatch(/deadline/);
  });
});

describe("selectCareerSearchMembers", () => {
  const profiles = [
    { user_id: "mom", menu_prefs: {}, career_prefs: { focus: "admin remote" } },
    { user_id: "dad", menu_prefs: {}, career_prefs: { focus: "ML engineer" } },
    { user_id: "kid", menu_prefs: { career: false }, career_prefs: { focus: "olimpiade" } },
    { user_id: "nofocus", menu_prefs: {}, career_prefs: { focus: "  " } },
    { user_id: "nofamily", menu_prefs: {}, career_prefs: { focus: "x" } },
  ];
  const memberships = [
    { user_id: "mom", role: "mom" }, { user_id: "dad", role: "dad" }, { user_id: "kid", role: "kid" }, { user_id: "nofocus", role: "kid" },
  ];

  it("needs a family, Career radar in the menu, and a focus", () => {
    const out = selectCareerSearchMembers({ profiles, memberships, resolveMenu });
    expect(out.map((m) => m.user_id)).toEqual(["mom", "dad"]);
    expect(out[1].role).toBe("dad");
  });

  it("skips members already searched today unless forced", () => {
    const ranToday = new Set(["dad"]);
    expect(selectCareerSearchMembers({ profiles, memberships, ranToday, resolveMenu }).map((m) => m.user_id)).toEqual(["mom"]);
    expect(selectCareerSearchMembers({ profiles, memberships, ranToday, force: true, resolveMenu }).map((m) => m.user_id)).toEqual(["mom", "dad"]);
  });
});

describe("withDeadline", () => {
  it("passes through a fast result and times out a slow one", async () => {
    await expect(withDeadline(Promise.resolve(7), 50)).resolves.toBe(7);
    await expect(withDeadline(new Promise((r) => setTimeout(() => r(1), 200)), 20, "search")).rejects.toThrow("search timed out");
  });
});
