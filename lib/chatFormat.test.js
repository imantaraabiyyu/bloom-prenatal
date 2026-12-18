import { describe, it, expect } from "vitest";
import {
  parseInline, parseRichText, stripMarkdown, formatNumberID, nutrientChips, plainAnalysisText,
  dayLabel, formatMsgTime, withDaySeparators, chatSuggestions, isSendKey,
} from "@/lib/chatFormat";

const t = (text, bold = false, italic = false) => ({ text, bold, italic });

describe("parseInline", () => {
  it("bold, italic with * and _, plain text merged", () => {
    expect(parseInline("Coba **ikan kembung** dan *tempe* ya")).toEqual([t("Coba "), t("ikan kembung", true), t(" dan "), t("tempe", false, true), t(" ya")]);
    expect(parseInline("pakai _sedikit_ garam")).toEqual([t("pakai "), t("sedikit", false, true), t(" garam")]);
  });

  it("leaves unbalanced markers, snake_case and lone asterisks alone", () => {
    expect(parseInline("**tidak ditutup")).toEqual([t("**tidak ditutup")]);
    expect(parseInline("nama_file_saya")).toEqual([t("nama_file_saya")]);
    expect(parseInline("2 * 3 = 6")).toEqual([t("2 * 3 = 6")]);
  });

  it("keeps HTML as literal text", () => {
    expect(parseInline("<b>hai</b><script>x</script>")).toEqual([t("<b>hai</b><script>x</script>")]);
  });
});

describe("parseRichText", () => {
  it("splits paragraphs, keeps single line breaks, builds lists", () => {
    const blocks = parseRichText("Halo!\nIni baris dua.\n\nMenu:\n- nasi merah\n* ikan\n• sayur\n\n1. Minum air\n2) Jalan kaki");
    expect(blocks.map((b) => b.type)).toEqual(["p", "p", "ul", "ol"]);
    expect(blocks[0].lines).toHaveLength(2);
    expect(blocks[2].items.map((i) => i[0].text)).toEqual(["nasi merah", "ikan", "sayur"]);
    expect(blocks[3].items.map((i) => i[0].text)).toEqual(["Minum air", "Jalan kaki"]);
  });

  it("turns #-headings into a bold line and tolerates empty input", () => {
    expect(parseRichText("### **Tips**")[0].lines[0]).toEqual([t("Tips", true)]);
    expect(parseRichText("")).toEqual([]);
    expect(parseRichText(null)).toEqual([]);
  });

  it("an *italic* line start is not a bullet", () => {
    expect(parseRichText("*catatan* penting")[0].type).toBe("p");
  });
});

describe("stripMarkdown", () => {
  it("removes markers and normalizes bullets", () => {
    expect(stripMarkdown("**Tips:**\n- *minum* air\n1. tidur")).toBe("Tips:\n\n• minum air\n\n1. tidur");
  });
});

describe("nutrition card helpers", () => {
  const food = {
    category: "food", meal: "Bubur ayam", calories: 520, protein_g: 21, iron_mg: 2.14, calcium_mg: 0, sodium_mg: 1350,
    extra_nutrients: [{ label: "Omega-3", unit: "mg", value: 120 }, { label: "Kosong", value: "" }],
    reply: "Enak! **Tambah buah** ya.", verdict: "waspada", verdict_reason: "natrium tinggi",
  };

  it("formats numbers the Indonesian way", () => {
    expect(formatNumberID(2.14)).toBe("2,1");
    expect(formatNumberID(1350)).toBe("1.350");
    expect(formatNumberID(1234567.25)).toBe("1.234.567,3");
    expect(formatNumberID(21)).toBe("21");
  });

  it("chips: tracked order, zeros and calories skipped, limits flagged, extras last", () => {
    expect(nutrientChips(food)).toEqual([
      { key: "protein_g", label: "Protein", value: "21", unit: "g", limit: false },
      { key: "iron_mg", label: "Zat besi", value: "2,1", unit: "mg", limit: false },
      { key: "sodium_mg", label: "Natrium", value: "1.350", unit: "mg", limit: true },
      { key: "x:Omega-3", label: "Omega-3", value: "120", unit: "mg", limit: false },
    ]);
    expect(nutrientChips(null)).toEqual([]);
  });

  it("plain copy text for food has no markdown", () => {
    const txt = plainAnalysisText(food, "🤔 Boleh, tapi dibatasi");
    expect(txt).toBe("Bubur ayam\n520 kkal · Protein 21 g · Zat besi 2,1 mg · Natrium 1.350 mg · Omega-3 120 mg\n\n🤔 Boleh, tapi dibatasi — natrium tinggi\n\nEnak! Tambah buah ya.");
    expect(txt).not.toContain("*");
  });

  it("plain copy text for vitamins lists each item", () => {
    const txt = plainAnalysisText({ category: "vitamin", vitamins: [{ name: "Prenatal", folate_mcg: 400 }, { name: "DHA" }], reply: "Oke" });
    expect(txt).toBe("Vitamin terdeteksi:\n• Prenatal — Folat 400 mcg\n• DHA\n\nOke");
  });
});

describe("time and day separators", () => {
  it("day labels", () => {
    expect(dayLabel("2026-12-18", "2026-12-18")).toBe("Hari ini");
    expect(dayLabel("2026-12-17", "2026-12-18")).toBe("Kemarin");
    expect(dayLabel("2026-12-14", "2026-12-18")).toBe("Senin, 14 Des");
    expect(dayLabel("2026-12-31", "2027-01-01")).toBe("Kemarin");
    expect(dayLabel("2025-12-14", "2026-01-05")).toBe("14 Des 2025");
  });

  it("message time is HH.MM", () => {
    const d = new Date(2026, 11, 18, 9, 5);
    expect(formatMsgTime(d.toISOString())).toBe("09.05");
    expect(formatMsgTime(null)).toBe("");
    expect(formatMsgTime("nope")).toBe("");
  });

  it("inserts a separator per day; undated messages join the previous day", () => {
    const dateOf = (ts) => ts.slice(0, 10);
    const out = withDaySeparators([
      { id: 1, createdAt: "2026-12-17T10:00" },
      { id: 2, createdAt: "2026-12-17T11:00" },
      { id: 3, createdAt: "2026-12-18T08:00" },
      { id: 4 },
    ], "2026-12-18", dateOf);
    expect(out.map((x) => x.separator ? x.label : x.id)).toEqual(["Kemarin", 1, 2, "Hari ini", 3, 4]);
    expect(withDaySeparators([{ id: "e" }], "2026-12-18", dateOf).map((x) => x.label || x.id)).toEqual(["Hari ini", "e"]);
  });
});

describe("isSendKey", () => {
  it("Enter sends, regardless of device", () => {
    expect(isSendKey({ key: "Enter" })).toBe(true);
    expect(isSendKey({ key: "Enter", shiftKey: false, isComposing: false })).toBe(true);
  });

  it("Shift+Enter, IME composition and other keys don't send", () => {
    expect(isSendKey({ key: "Enter", shiftKey: true })).toBe(false);
    expect(isSendKey({ key: "Enter", isComposing: true })).toBe(false);
    expect(isSendKey({ key: "a" })).toBe(false);
    expect(isSendKey()).toBe(false);
  });
});

describe("chatSuggestions", () => {
  it("gives 4 starters per mode with one photo action", () => {
    for (const args of [{ mode: "prenatal" }, { mode: "lactation" }, { mode: "regular" }, { mode: "regular", isChild: true }]) {
      const s = chatSuggestions(args);
      expect(s).toHaveLength(4);
      expect(s.filter((x) => x.action === "photo")).toHaveLength(1);
      s.filter((x) => !x.action).forEach((x) => expect(x.text.length).toBeGreaterThan(10));
    }
  });

  it("never mentions pregnancy outside prenatal mode", () => {
    for (const args of [{ mode: "lactation" }, { mode: "regular" }, { mode: "regular", isChild: true }]) {
      expect(JSON.stringify(chatSuggestions(args))).not.toMatch(/hamil|trimester|janin/i);
    }
    expect(JSON.stringify(chatSuggestions({ mode: "prenatal" }))).toMatch(/hamil/);
  });
});
