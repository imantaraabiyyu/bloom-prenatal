// Pure chat-page display helpers; Gemini history is built in the page, not here.

import { ALL_TRACKED_NUTRIENTS, ALL_TRACKED_META, LIMIT_ORDER } from "@/lib/nutrition";

// ---------------- rich text ----------------

// Unbalanced markers stay literal; `_x_` is italic only at word boundaries (snake_case safe).
export function parseInline(line) {
  const out = [];
  const push = (text, style = {}) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && !!last.bold === !!style.bold && !!last.italic === !!style.italic) last.text += text;
    else out.push({ text, bold: !!style.bold, italic: !!style.italic });
  };
  const re = /\*\*([^*\n]+?)\*\*|\*([^*\s][^*\n]*?)\*|_([^_\s][^_\n]*?)_/g;
  let i = 0;
  let m;
  while ((m = re.exec(line))) {
    if (m[3] !== undefined) {
      const before = line[m.index - 1];
      const after = line[m.index + m[0].length];
      if ((before && /[\p{L}\p{N}]/u.test(before)) || (after && /[\p{L}\p{N}]/u.test(after))) continue;
    }
    push(line.slice(i, m.index));
    if (m[1] !== undefined) push(m[1], { bold: true });
    else push(m[2] ?? m[3], { italic: true });
    i = m.index + m[0].length;
  }
  push(line.slice(i));
  return out;
}

// Returns plain data, never HTML, so markup in a reply stays literal text.
export function parseRichText(text) {
  const blocks = [];
  let cur = null;
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) { cur = null; continue; }
    const bullet = /^\s*(?:[-*•])\s+(.*)$/.exec(line);
    const numbered = /^\s*\d{1,3}[.)]\s+(.*)$/.exec(line);
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const type = bullet ? "ul" : "ol";
      if (!cur || cur.type !== type) { cur = { type, items: [] }; blocks.push(cur); }
      cur.items.push(parseInline((bullet || numbered)[1]));
      continue;
    }
    const spans = heading ? [{ text: heading[1].replace(/\*\*/g, ""), bold: true, italic: false }] : parseInline(line.trim());
    if (!cur || cur.type !== "p") { cur = { type: "p", lines: [] }; blocks.push(cur); }
    cur.lines.push(spans);
  }
  return blocks;
}

export function stripMarkdown(text) {
  return parseRichText(text).map((b) => {
    const flat = (spans) => spans.map((s) => s.text).join("");
    if (b.type === "p") return b.lines.map(flat).join("\n");
    return b.items.map((it, i) => `${b.type === "ol" ? `${i + 1}.` : "•"} ${flat(it)}`).join("\n");
  }).join("\n\n");
}

// ---------------- nutrition card ----------------

const LIMIT_SET = new Set(LIMIT_ORDER);

export function formatNumberID(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return String(n ?? "");
  const rounded = Math.round(v * 10) / 10;
  const [int, dec] = String(Math.abs(rounded)).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${rounded < 0 ? "-" : ""}${grouped}${dec ? `,${dec}` : ""}`;
}

// Calories are left out (the card shows them big); `limit` marks keep-it-low nutrients.
export function nutrientChips(item) {
  if (!item) return [];
  const fixed = ALL_TRACKED_NUTRIENTS
    .filter((n) => n !== "calories" && Number(item[n]) > 0)
    .map((n) => ({ key: n, label: ALL_TRACKED_META[n].label, value: formatNumberID(item[n]), unit: ALL_TRACKED_META[n].unit, limit: LIMIT_SET.has(n) }));
  const extras = (Array.isArray(item.extra_nutrients) ? item.extra_nutrients : [])
    .filter((e) => e && e.label && e.value !== undefined && e.value !== null && e.value !== "")
    .map((e) => ({ key: `x:${e.label}`, label: e.label, value: formatNumberID(e.value), unit: e.unit || "", limit: false }));
  return [...fixed, ...extras];
}

function chipLine(item) {
  return nutrientChips(item).map((c) => `${c.label} ${c.value}${c.unit ? ` ${c.unit}` : ""}`).join(" · ");
}

export function plainAnalysisText(analysis, verdictLabel = "") {
  if (!analysis) return "";
  const reply = analysis.reply ? stripMarkdown(analysis.reply) : "";
  if (analysis.category === "vitamin") {
    const lines = (analysis.vitamins || []).map((v) => {
      const chips = chipLine(v);
      return `• ${v.name}${chips ? ` — ${chips}` : ""}`;
    });
    return ["Vitamin terdeteksi:", ...lines].join("\n") + (reply ? `\n\n${reply}` : "");
  }
  const kcal = Number(analysis.calories) > 0 ? `${formatNumberID(analysis.calories)} kkal` : "";
  const detail = [kcal, chipLine(analysis)].filter(Boolean).join(" · ");
  const verdict = verdictLabel ? `${verdictLabel}${analysis.verdict_reason ? ` — ${analysis.verdict_reason}` : ""}` : "";
  return [[analysis.meal, detail].filter(Boolean).join("\n"), verdict, reply].filter(Boolean).join("\n\n");
}

// ---------------- time & day separators ----------------

const DAYS = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

function isoToUtcDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function dayLabel(dateIso, todayIso) {
  if (!dateIso) return "";
  const d = isoToUtcDate(dateIso);
  const diff = Math.round((isoToUtcDate(todayIso) - d) / 86400000);
  if (diff === 0) return "Hari ini";
  if (diff === 1) return "Kemarin";
  const dm = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return dateIso.slice(0, 4) === todayIso.slice(0, 4) ? `${DAYS[d.getUTCDay()]}, ${dm}` : `${dm} ${d.getUTCFullYear()}`;
}

export function localDateOf(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function formatMsgTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}`;
}

// Messages without createdAt (streaming, local errors) join the previous message's day.
export function withDaySeparators(messages, todayIso, dateOf = localDateOf) {
  const out = [];
  let last = null;
  for (const m of messages || []) {
    const d = m.createdAt ? dateOf(m.createdAt) : (last || todayIso);
    if (d !== last) {
      out.push({ separator: true, id: `sep-${d}`, label: dayLabel(d, todayIso) });
      last = d;
    }
    out.push(m);
  }
  return out;
}

// ---------------- composer ----------------

// Enter sends on every device; Shift+Enter is a newline; never mid-IME composition.
export function isSendKey({ key, shiftKey = false, isComposing = false } = {}) {
  return key === "Enter" && !shiftKey && !isComposing;
}

// ---------------- empty-state suggestions ----------------

// { action: "photo" } opens the photo picker instead of sending text.
export function chatSuggestions({ mode = "prenatal", isChild = false } = {}) {
  const photo = { label: "📷 Foto makananku", action: "photo" };
  if (mode === "prenatal") {
    return [
      { label: "Sarapan sehat ibu hamil?", text: "Apa ide menu sarapan yang sehat dan praktis untuk ibu hamil?" },
      photo,
      { label: "💊 Cek label vitamin", text: "Aku mau cek kandungan vitamin/suplemen yang aku minum. Aku kirim foto labelnya ya." },
      { label: "Camilan tinggi zat besi", text: "Camilan apa saja yang tinggi zat besi untuk ibu hamil?" },
    ];
  }
  if (mode === "lactation") {
    return [
      { label: "Makanan pendukung ASI", text: "Makanan apa saja yang bagus untuk mendukung produksi ASI?" },
      photo,
      { label: "Menu praktis ibu menyusui", text: "Ide menu makan siang yang praktis untuk ibu menyusui?" },
      { label: "Boleh minum kopi?", text: "Berapa banyak kopi yang aman saat menyusui?" },
    ];
  }
  if (isChild) {
    return [
      { label: "Camilan sepulang sekolah", text: "Camilan sehat apa yang enak buat sepulang sekolah?" },
      photo,
      { label: "Bekal sekolah sehat", text: "Ide bekal sekolah yang sehat dan tidak membosankan?" },
      { label: "Kenapa harus makan sayur?", text: "Kenapa kita harus makan sayur setiap hari?" },
    ];
  }
  return [
    { label: "Ide bekal kantor sehat", text: "Ide bekal makan siang kantor yang sehat dan praktis?" },
    photo,
    { label: "Sarapan tinggi protein", text: "Menu sarapan tinggi protein yang cepat dibuat?" },
    { label: "Kurangi gula harian", text: "Bagaimana cara mengurangi asupan gula harian?" },
  ];
}
