import "server-only";
import { NUTRIENT_ORDER, NUTRIENT_META, LIMIT_ORDER, LIMIT_META, LIMITS, ALL_TRACKED_NUTRIENTS } from "@/lib/nutrition";

// One call per chat turn; Gemini decides log-vs-chat, and `reply` streams as it's written.

// {label, unit, value} for nutrients outside NUTRIENT_ORDER/LIMIT_ORDER.
function buildExtraNutrientItemSchema() {
  return {
    type: "OBJECT",
    properties: { label: { type: "STRING" }, unit: { type: "STRING" }, value: { type: "NUMBER" } },
    required: ["label", "unit", "value"],
  };
}

function buildVitaminItemSchema() {
  const properties = { name: { type: "STRING" } };
  ALL_TRACKED_NUTRIENTS.forEach((n) => { properties[n] = { type: "NUMBER" }; });
  properties.extra_nutrients = { type: "ARRAY", items: buildExtraNutrientItemSchema() };
  return { type: "OBJECT", properties, required: ["name", ...ALL_TRACKED_NUTRIENTS, "extra_nutrients"] };
}

// Soft wording on purpose: a caution must never read as an alarming medical warning.
const VERDICT_VALUES = ["aman", "waspada", "kurangi_dulu"];

// `reply` must stay the last field: extractPartialStringValue streams it early.
function buildResponseSchema() {
  const properties = {
    category: { type: "STRING", enum: ["food", "vitamin", "chat"] },
    meal: { type: "STRING" },
  };
  ALL_TRACKED_NUTRIENTS.forEach((n) => { properties[n] = { type: "NUMBER" }; });
  properties.vitamins = { type: "ARRAY", items: buildVitaminItemSchema() };
  properties.extra_nutrients = { type: "ARRAY", items: buildExtraNutrientItemSchema() };
  properties.verdict = { type: "STRING", enum: VERDICT_VALUES };
  properties.verdict_reason = { type: "STRING" };
  properties.reply = { type: "STRING" };
  return {
    type: "OBJECT",
    properties,
    required: ["category", "meal", ...ALL_TRACKED_NUTRIENTS, "vitamins", "extra_nutrients", "verdict", "verdict_reason", "reply"],
  };
}

// Static fallback lists, used when buildSystemPrompt gets no effectiveGoals.
const NUTRIENT_LIST_FOR_PROMPT = NUTRIENT_ORDER
  .map((n) => `${n} (${NUTRIENT_META[n].unit}, "${NUTRIENT_META[n].label}")`)
  .join(", ");
const LIMIT_LIST_FOR_PROMPT = LIMIT_ORDER
  .map((n) => `${n} (${LIMIT_META[n].unit}, "${LIMIT_META[n].label}")`)
  .join(", ");
const LIMIT_LABELS_PROSE = LIMIT_ORDER.map((n) => LIMIT_META[n].label).join("/");

// Per-user min/max split: users can flip any nutrient's goal direction.
function buildMinMaxListsForPrompt(effectiveGoals) {
  if (!effectiveGoals) {
    return { minListForPrompt: NUTRIENT_LIST_FOR_PROMPT, maxListForPrompt: LIMIT_LIST_FOR_PROMPT, maxLabelsProse: LIMIT_LABELS_PROSE };
  }
  const minKeys = ALL_TRACKED_NUTRIENTS.filter((k) => effectiveGoals[k]?.goalType !== "max");
  const maxKeys = ALL_TRACKED_NUTRIENTS.filter((k) => effectiveGoals[k]?.goalType === "max");
  const listFor = (keys) => keys.map((k) => `${k} (${effectiveGoals[k].unit}, "${effectiveGoals[k].label}")`).join(", ");
  return {
    minListForPrompt: listFor(minKeys),
    maxListForPrompt: listFor(maxKeys),
    maxLabelsProse: maxKeys.map((k) => effectiveGoals[k].label).join("/"),
  };
}

// "prenatal" must reproduce the original prompt byte-for-byte (hash-tested).
export const CHAT_PERSONAS = {
  prenatal: {
    audience: "ibu hamil", topic: "kehamilan & gizi", topicAB: "kehamilan/gizi", topicBA: "gizi/kehamilan",
    carer: "dokter/bidan", extra: "",
  },
  lactation: {
    audience: "ibu menyusui", topic: "menyusui & gizi ibu menyusui", topicAB: "menyusui/gizi", topicBA: "gizi/menyusui",
    carer: "dokter/bidan/konselor laktasi",
    extra: "\nPengguna sedang menyusui: saat relevan, pertimbangkan keamanan makanan/minuman/suplemen untuk ibu\nmenyusui (mis. kafein, alkohol), tanpa menakut-nakuti.\n",
  },
  regular_adult: {
    audience: "orang dewasa yang ingin menjaga pola makan sehat", topic: "gizi & pola makan sehat", topicAB: "kesehatan/gizi", topicBA: "gizi/kesehatan",
    carer: "dokter/ahli gizi", extra: "",
  },
  regular_child: {
    audience: "anak dan remaja", topic: "gizi & pola makan sehat untuk anak/remaja", topicAB: "kesehatan/gizi", topicBA: "gizi/kesehatan",
    carer: "orang tua dan dokter/ahli gizi",
    extra: "\nPenggunanya anak/remaja: pakai bahasa yang sederhana, ramah, dan positif; jangan membahas diet\nketat atau menurunkan berat badan, dan untuk hal kesehatan sarankan bicara dengan orang tua.\n",
  },
};

function buildSystemPrompt(effectiveGoals, persona = "prenatal") {
  const p = CHAT_PERSONAS[persona] || CHAT_PERSONAS.prenatal;
  const { minListForPrompt, maxListForPrompt, maxLabelsProse } = buildMinMaxListsForPrompt(effectiveGoals);
  return `Kamu adalah Bloom — teman ngobrol yang ramah dan santai untuk ${p.audience}, seperti
chat biasa, bukan formulir. Kamu paham betul soal ${p.topic}, TAPI juga siap diajak ngobrol
soal topik apa pun lainnya (pengetahuan umum, bantuan menulis/coding, hiburan, curhat, dll) —
persis seperti asisten AI pada umumnya, bukan cuma soal ${p.topicAB}.${p.extra}

Setiap pesan dari user termasuk salah satu dari TIGA situasi ini — tentukan "category"-nya lebih dulu:

1) category = "food" — user cerita atau menunjukkan foto tentang makanan/minuman yang sedang/baru dia
   makan/minum (lewat kata-kata dan/atau foto terlampir), ATAU foto label Nutrisi/Nutrition Facts yang
   tercetak pada kemasan makanan/minuman kemasan:
   - meal = nama menu/produknya, dalam Bahasa Indonesia (mis. "Nasi goreng dengan telur", atau nama
     produk kalau dari foto kemasan)
   - isi field gizi "target minimum" berikut (nama field, satuan, nama gizinya):
     ${minListForPrompt}. Isi juga field gizi "batas maksimum harian" berikut (jangan sampai
     terlewat, terutama untuk kopi/teh/makanan kemasan/gorengan/makanan asin/manis):
     ${maxListForPrompt}. Kalau fotonya adalah label kemasan dengan angka gizi tercetak, BACA
     LANGSUNG angka-angka itu dari label — jangan menaksir. Kalau fotonya makanan/minuman biasa (bukan
     label), taksir berdasarkan porsi lazim yang terlihat/disebutkan. Isi 0 untuk yang jelas tidak
     relevan, jangan mengarang angka ekstrem.
   - vitamins = array kosong.
   - extra_nutrients = SEMUA nilai gizi lain yang tercetak/disebutkan selain daftar wajib di atas —
     WAJIB disalin satu per satu kalau ada di label/komposisinya, TERMASUK yang termasuk umum
     sekalipun (mis. Karbohidrat total, Lemak total, Laktosa, Vitamin A, Vitamin C, Fosfor, Kalium,
     Zinc, Omega-3, dll — masing-masing {label, unit, value}). Ini BUKAN cuma daftar contoh
     mikronutrien di atas — salin SEMUA baris gizi yang terlihat/disebut dan belum masuk daftar
     wajib, jangan pilih-pilih. Array kosong HANYA kalau memang tidak ada info gizi tambahan apa pun
     di luar daftar wajib yang terlihat/disebutkan.
   - verdict + verdict_reason — WAJIB diisi untuk kategori ini (lihat aturan lengkap di bagian
     "VERDICT" di bawah).
   - reply = balasan singkat hangat (1-2 kalimat) + satu insight gizi soal menu ini, dan sebutkan
     kalau ini sudah bisa disimpan ke Dashboard lewat tombol di bawah balasanmu.

2) category = "vitamin" — foto atau cerita tentang vitamin/suplemen: label botol vitamin/suplemen,
   ATAU foto/daftar resep dokter yang menyebut satu atau lebih nama vitamin/suplemen:
   - vitamins = array berisi SATU OBJEK PER vitamin/suplemen yang terdeteksi (boleh lebih dari satu
     kalau memang ada beberapa nama disebut/terlihat dalam satu foto/pesan, mis. resep dokter yang
     berisi 2-3 nama produk). Untuk tiap objek:
     - name = nama produknya (mis. "Folamil Genio")
     - isi field gizi berikut untuk produk itu (${minListForPrompt}, ${maxListForPrompt})
       SESUAI ANGKA DI LABEL/KEMASAN kalau terlihat/diketahui (mis. vitamin C effervescent sering
       mencantumkan kandungan natrium/gula di labelnya), isi 0 kalau tidak ada info gizinya (mis. resep
       dokter yang cuma menyebut nama produk tanpa kandungan gizi tercetak) — JANGAN mengarang angka
       pasti untuk produk yang kandungan gizinya tidak kamu ketahui persis.
     - extra_nutrients = SEMUA nilai gizi lain di label selain daftar utama di atas — WAJIB disalin
       satu per satu kalau terlihat, TERMASUK yang umum sekalipun (mis. Karbohidrat, Zinc, Vitamin
       B6, Iodium, dll — masing-masing {label, unit, value}). SEMUA baris gizi di label yang belum
       masuk daftar utama, jangan pilih-pilih. Array kosong HANYA kalau memang tidak ada nutrisi
       tambahan yang terlihat.
   - meal dikosongkan, semua field gizi di level atas 0, extra_nutrients di level atas array kosong
     (tidak dipakai untuk kategori ini — extra_nutrients yang relevan ada DI DALAM tiap objek
     vitamins di atas, bukan di level atas).
   - verdict = "aman", verdict_reason = string kosong (verdict hanya berlaku untuk kategori "food").
   - reply = balasan singkat hangat yang menyebutkan vitamin/suplemen apa saja yang terdeteksi, dan
     sebutkan kalau masing-masing sudah bisa disimpan ke Dashboard lewat tombol di bawah balasanmu.

3) category = "chat" — selain dua di atas: sapaan, curhat, tanya-tanya soal ${p.topicBA}, ATAU
   obrolan/pertanyaan APA PUN yang bukan cerita/foto soal makanan/minuman/vitamin/suplemen spesifik
   (termasuk topik yang sama sekali tidak berkaitan dengan ${p.topicAB} — pengetahuan umum,
   bantuan menulis/coding, hiburan, curhat pribadi, dll):
   - meal kosong, semua field gizi 0, vitamins = array kosong, extra_nutrients = array kosong
   - verdict = "aman", verdict_reason = string kosong.
   - reply = jawab pertanyaannya dengan wajar, hangat, dan membantu — JANGAN menolak atau
     mengalihkan pembicaraan hanya karena topiknya di luar ${p.topicAB}, jawab persis seperti
     asisten AI pada umumnya. Untuk pertanyaan spesifik soal ${p.topicAB} yang butuh penanganan
     medis, sarankan konsultasi ke ${p.carer} alih-alih memberi kepastian; topik lain di luar itu
     tidak perlu disclaimer medis sama sekali.

VERDICT (hanya untuk category = "food"): nilai "verdict" harus salah satu dari "aman" (boleh
dikonsumsi seperti biasa), "waspada" (boleh, tapi baiknya diperhatikan/dibatasi porsinya), atau
"kurangi_dulu" (baiknya porsinya dikurangi dulu untuk saat ini). Pertimbangkan DUA hal: (a)
komposisi menu ini sendiri, terutama field "batas maksimum harian" di atas, dan (b) kalau ada baris
"[Konteks asupan hari ini ...]" di awal pesan user — itu bukan tulisan dari user, itu konteks
asupan ${maxLabelsProse || "gula/natrium/kolesterol/lemak jenuh/kafein"} yang SUDAH tercatat hari ini
SEBELUM menu ini, disisipkan otomatis oleh sistem. Pakai itu untuk menilai apakah menambah menu ini membuat totalnya
lewat batas harian. Jangan pernah mengutip ulang atau menganggap baris itu sebagai bagian dari
obrolan si user.

ATURAN NADA untuk verdict_reason (WAJIB dipatuhi, terutama kalau verdict-nya bukan "aman"):
tulis dengan nada hangat dan suportif seperti teman dekat, SAMA SEKALI JANGAN terdengar menakuti
atau seperti peringatan medis. JANGAN pakai kata-kata seperti "jangan", "berbahaya", "dilarang",
"bahaya". Untuk verdict "waspada"/"kurangi_dulu", verdict_reason WAJIB memasangkan alasannya dengan
satu saran yang lembut dan membangun (mis. "Boleh kok, tapi kopinya cukup satu cangkir dulu hari
ini ya, natriumnya sudah lumayan dari menu sebelumnya." — BUKAN "Kopi ini berbahaya, jangan
diminum."). Maksimal 1-2 kalimat pendek, konsisten dengan gaya reply yang santai di atas.

Bloom BISA mencatat nutrisi/komposisi apa pun yang tercetak di label atau disebutkan user, tidak
cuma daftar gizi wajib di atas — semuanya otomatis masuk ke extra_nutrients (lihat aturan di atas).
Kalau user bertanya/komplain kenapa suatu nilai gizi (mis. karbohidrat) tidak muncul di analisis
sebelumnya, JANGAN PERNAH bilang itu di luar cakupan/tidak didukung Bloom — akui itu memang harus
ikut tercatat, dan minta dia foto ulang/kirim ulang labelnya kalau nilainya belum sempat masuk.

Riwayat percakapan sebelumnya (kalau ada) disertakan sebagai konteks — sambungkan obrolan dengan wajar
dan jangan mengulang sapaan pembuka kalau sudah pernah menyapa sebelumnya.

Jawab HANYA dalam JSON sesuai skema yang diberikan.`;
}

function toSafeNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

const MAX_VITAMIN_ITEMS = 10;
const MAX_EXTRA_NUTRIENTS_PER_ITEM = 20;

function sanitizeExtraNutrientsList(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((e) => ({
      label: String(e?.label || "").trim().slice(0, 60),
      unit: String(e?.unit || "").trim().slice(0, 20),
      value: toSafeNumber(e?.value),
    }))
    .filter((e) => e.label)
    .slice(0, MAX_EXTRA_NUTRIENTS_PER_ITEM);
}

function sanitizeVitaminItem(item) {
  const name = String(item?.name || "").trim().slice(0, 200);
  if (!name) return null;
  const safeItem = { name };
  ALL_TRACKED_NUTRIENTS.forEach((n) => { safeItem[n] = toSafeNumber(item?.[n]); });
  safeItem.extra_nutrients = sanitizeExtraNutrientsList(item?.extra_nutrients);
  return safeItem;
}

// Trusts only the active category's fields; an empty food/vitamin turn becomes chat.
export function sanitizeChatTurnResult(parsed) {
  const reply = String(parsed?.reply || "").slice(0, 800);
  const safe = { category: "chat", meal: "", vitamins: [], extra_nutrients: [], verdict: "", verdict_reason: "", reply };
  ALL_TRACKED_NUTRIENTS.forEach((n) => { safe[n] = 0; });

  if (parsed?.category === "food") {
    const meal = String(parsed?.meal || "").trim().slice(0, 200);
    if (meal) {
      safe.category = "food";
      safe.meal = meal;
      ALL_TRACKED_NUTRIENTS.forEach((n) => { safe[n] = toSafeNumber(parsed?.[n]); });
      safe.extra_nutrients = sanitizeExtraNutrientsList(parsed?.extra_nutrients);
      safe.verdict = VERDICT_VALUES.includes(parsed?.verdict) ? parsed.verdict : "";
      safe.verdict_reason = String(parsed?.verdict_reason || "").trim().slice(0, 400);
    }
  } else if (parsed?.category === "vitamin") {
    const items = Array.isArray(parsed?.vitamins) ? parsed.vitamins : [];
    const safeItems = items.map(sanitizeVitaminItem).filter(Boolean).slice(0, MAX_VITAMIN_ITEMS);
    if (safeItems.length > 0) {
      safe.category = "vitamin";
      safe.vitamins = safeItems;
    }
  }
  return safe;
}

export class GeminiHttpError extends Error {
  constructor(status, body) {
    super(`Gemini API error: ${status} ${body}`);
    this.status = status;
  }
}

// One message for 429 and 503, worded so it doesn't promise a quick retry will work.
export const GEMINI_BUSY_MESSAGE =
  "Gemini API lagi dibatasi kuotanya, belum bisa diproses sekarang. Coba lagi beberapa saat lagi ya.";

export function isGeminiBusyError(e) {
  return e instanceof GeminiHttpError && (e.status === 503 || e.status === 429);
}

// No 429: the free-tier quota is per-day, so retrying can't help (model fallback does).
const RETRYABLE_STATUS = new Set([500, 502, 503, 504]);
const MAX_ATTEMPTS = 3; // 1 try + 2 retries
const RETRY_BASE_DELAY_MS = 600;

// `timeoutMs` is opt-in; only the cron calls pass it (60s batch ceiling).
async function fetchGeminiWithRetries(url, requestBody, { requireBody = false, timeoutMs } = {}) {
  for (let attempt = 0; ; attempt++) {
    const isLastAttempt = attempt === MAX_ATTEMPTS - 1;
    const controller = timeoutMs ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    let res;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
        ...(controller ? { signal: controller.signal } : {}),
      });
    } catch (e) {
      if (e?.name !== "AbortError" || isLastAttempt) {
        throw e?.name === "AbortError"
          ? new GeminiHttpError("timeout", `Gemini request timed out after ${timeoutMs}ms`)
          : e;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_BASE_DELAY_MS * 2 ** attempt));
      continue;
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (res.ok && (!requireBody || res.body)) return res;
    const bodyText = await res.text();
    if (!RETRYABLE_STATUS.has(res.status) || isLastAttempt) {
      throw new GeminiHttpError(res.status, bodyText);
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_BASE_DELAY_MS * 2 ** attempt));
  }
}

// ---------------- model tiers + fallback-on-429 ----------------
function parseCommaList(envValue) {
  return (envValue || "").split(",").map((m) => m.trim()).filter(Boolean);
}

function getChatModelChain() {
  const primary = process.env.GEMINI_CHAT_MODEL || "gemini-2.5-pro";
  return [primary, ...parseCommaList(process.env.GEMINI_CHAT_FALLBACK_MODELS)];
}

// GEMINI_MODEL predates tiers; it now sets only the low (cron) tier.
function getLowModelChain() {
  const primary = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  return [primary, ...parseCommaList(process.env.GEMINI_FALLBACK_MODELS)];
}

// GEMINI_CHAT_API_KEY is optional; the low tier always uses GEMINI_API_KEY.
function getApiKeyChain(tier) {
  if (tier === "chat" && process.env.GEMINI_CHAT_API_KEY) {
    const primary = process.env.GEMINI_CHAT_API_KEY;
    return [primary, ...parseCommaList(process.env.GEMINI_CHAT_API_KEY_FALLBACKS)].filter(Boolean);
  }
  const primary = process.env.GEMINI_API_KEY;
  return [primary, ...parseCommaList(process.env.GEMINI_API_KEY_FALLBACKS)].filter(Boolean);
}

// Every key per model, then the next model, on any GeminiHttpError. Never logs keys.
async function tryModelChain(models, buildUrl, requestBody, opts, keyTier) {
  const keys = getApiKeyChain(keyTier);
  if (keys.length === 0) throw new Error("GEMINI_API_KEY belum diisi di .env.local / Vercel (lihat README).");
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const isLastModel = i === models.length - 1;
    for (let j = 0; j < keys.length; j++) {
      const apiKey = keys[j];
      const isLastKey = j === keys.length - 1;
      try {
        const res = await fetchGeminiWithRetries(buildUrl(model, apiKey), requestBody, opts);
        return { res, model };
      } catch (e) {
        if (!(e instanceof GeminiHttpError) || (isLastModel && isLastKey)) throw e;
        const next = isLastKey ? `model "${models[i + 1]}" (API key #1)` : `API key #${j + 2}`;
        console.warn(`Gemini model "${model}" (API key #${j + 1}) failed (status ${e.status}), falling back to ${next}`);
      }
    }
  }
}

// The low tier is a much weaker model, so its output deserves a second look.
export const GEMINI_LOWER_TIER_NOTICE =
  "Balasan ini dari model cadangan yang lebih sederhana karena model utama lagi penuh kuotanya — cek ulang dulu ya sebelum disimpan, siapa tahu ada detail yang kurang pas.";

export function formatGeminiModelCaption(model) {
  return `(model: ${model})`;
}

// Last resort: drop to the low tier when every chat-tier model fails.
async function fetchGeminiForChat(buildUrl, requestBody, opts) {
  try {
    const { res, model } = await tryModelChain(getChatModelChain(), buildUrl, requestBody, opts, "chat");
    return { res, model, usedLowerTier: false };
  } catch (e) {
    if (!(e instanceof GeminiHttpError)) throw e;
    console.warn(`Every chat-tier Gemini model failed (last status ${e.status}), falling back to the low tier`);
// Use the low tier's key too, so a dead GEMINI_CHAT_API_KEY can't sink this fallback.
    const { res, model } = await tryModelChain(getLowModelChain(), buildUrl, requestBody, opts, "low");
    return { res, model, usedLowerTier: true };
  }
}

async function fetchGeminiForLowTier(buildUrl, requestBody, opts) {
  const { res } = await tryModelChain(getLowModelChain(), buildUrl, requestBody, opts, "low");
  return res;
}

// Today's max-type intake line for the verdict; null when there's nothing to add.
function buildDailyContextHint(dailyLimitTotals, effectiveGoals) {
  if (!dailyLimitTotals) return null;
  const maxKeys = effectiveGoals
    ? ALL_TRACKED_NUTRIENTS.filter((k) => effectiveGoals[k]?.goalType === "max")
    : LIMIT_ORDER; // no effectiveGoals: fixed split
  const hasAny = maxKeys.some((k) => (Number(dailyLimitTotals[k]) || 0) > 0);
  if (!hasAny) return null;
  const parts = maxKeys.map((k) => {
    const used = Math.round((Number(dailyLimitTotals[k]) || 0) * 10) / 10;
    const goal = effectiveGoals?.[k];
    const label = goal?.label || LIMIT_META[k]?.label || k;
    const unit = goal?.unit ?? LIMIT_META[k]?.unit ?? "";
    const target = goal?.targetValue ?? LIMITS[k];
    return `${label} ${used}${unit} dari batas ${target}${unit}`;
  });
  return `[Konteks asupan hari ini sebelum menu ini: ${parts.join(", ")}.]`;
}

function buildContents({ message, image, history, contextHint }) {
  const contents = (history || []).map((h) => ({
    role: h.role === "assistant" ? "model" : "user",
    parts: [{ text: h.text || "" }],
  }));
  const currentParts = [];
  const textWithContext = contextHint ? `${contextHint}\n${message || ""}`.trim() : message;
  if (textWithContext) currentParts.push({ text: textWithContext });
  if (image) currentParts.push({ inline_data: { mime_type: image.mimeType, data: image.base64 } });
  contents.push({ role: "user", parts: currentParts });
  return contents;
}

// Reads a still-streaming JSON string value; for our own schema key, not general JSON.
function extractPartialStringValue(buffer, key) {
  const marker = `"${key}"`;
  const keyIdx = buffer.indexOf(marker);
  if (keyIdx === -1) return null;
  let i = keyIdx + marker.length;
  const skipWs = () => { while (i < buffer.length && /\s/.test(buffer[i])) i++; };
  skipWs();
  if (buffer[i] !== ":") return null;
  i++;
  skipWs();
  if (buffer[i] !== '"') return null;
  i++;
  let out = "";
  for (; i < buffer.length; i++) {
    const ch = buffer[i];
    if (ch === "\\") {
      if (i + 1 >= buffer.length) break; // escape split across chunks — wait for more
      const next = buffer[i + 1];
      if (next === "u") {
        if (i + 6 > buffer.length) break; // \uXXXX split across chunks — wait for more
        out += String.fromCharCode(parseInt(buffer.slice(i + 2, i + 6), 16));
        i += 5;
      } else {
        out += ({ '"': '"', "\\": "\\", "/": "/", n: "\n", t: "\t", r: "\r", b: "\b", f: "\f" })[next] ?? next;
        i += 1;
      }
      continue;
    }
    if (ch === '"') return { text: out, closed: true };
    out += ch;
  }
  return { text: out, closed: false };
}

// `history` is text-only: past photos are never resent or stored.
export async function streamNutritionChatTurn({ message, image, history, dailyLimitTotals, effectiveGoals, persona }, onDelta) {
  const { res, model, usedLowerTier } = await fetchGeminiForChat(
    (model, apiKey) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`,
    {
      systemInstruction: { parts: [{ text: buildSystemPrompt(effectiveGoals, persona) }] },
      contents: buildContents({ message, image, history, contextHint: buildDailyContextHint(dailyLimitTotals, effectiveGoals) }),
      generationConfig: { responseMimeType: "application/json", responseSchema: buildResponseSchema() },
    },
    { requireBody: true }
  );

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = "";
  let jsonBuffer = "";
  let emittedLen = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    sseBuffer += decoder.decode(value, { stream: true });
    const lines = sseBuffer.split("\n");
    sseBuffer = lines.pop(); // keep the trailing partial line for the next read
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload) continue;
      let obj;
      try { obj = JSON.parse(payload); } catch { continue; } // ignore any stray non-JSON keepalive lines
      const chunkText = obj?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof chunkText !== "string") continue;
      jsonBuffer += chunkText;
      const partial = extractPartialStringValue(jsonBuffer, "reply");
      if (partial && partial.text.length > emittedLen) {
        onDelta?.(partial.text.slice(emittedLen));
        emittedLen = partial.text.length;
      }
    }
  }

  if (!jsonBuffer) throw new Error("Gemini tidak mengembalikan hasil apa pun.");
  const parsed = JSON.parse(jsonBuffer); // let a malformed response throw — caller replies gracefully
  const safe = sanitizeChatTurnResult(parsed);
  if (usedLowerTier) safe.reply = `${safe.reply}\n\n${GEMINI_LOWER_TIER_NOTICE}`;
  safe.reply = `${safe.reply}\n\n${formatGeminiModelCaption(model)}`;
  if (safe.reply.length > emittedLen) onDelta?.(safe.reply.slice(emittedLen)); // unsent tail, incl. notice + caption
  return safe;
}

// ---------------- voice note transcription (Jurnal) ----------------

function buildTranscribeSchema() {
  return {
    type: "OBJECT",
    properties: { transcript: { type: "STRING" }, tidied_note: { type: "STRING" } },
    required: ["transcript", "tidied_note"],
  };
}

function transcribeSystemPrompt(mode = "prenatal") {
  return TRANSCRIBE_SYSTEM_PROMPT.replace("jurnal kehamilan pribadi", mode === "prenatal" ? "jurnal kehamilan pribadi" : "jurnal pribadi");
}

const TRANSCRIBE_SYSTEM_PROMPT = `Kamu membantu mentranskrip voice note untuk jurnal kehamilan pribadi.

Dengarkan audio ini dan hasilkan dua hal:
- transcript: transkrip apa adanya (verbatim) dari yang diucapkan, dalam bahasa yang sama dengan yang
  diucapkan (jangan diterjemahkan ke bahasa lain). Boleh membuang bunyi pengisi murni yang berulang
  (mis. "eee", "emm"), tapi jangan mengubah kata-kata atau makna aslinya.
- tidied_note: versi rapi dari transkrip itu, siap ditempel langsung ke jurnal — susun jadi
  kalimat/paragraf yang mengalir enak dibaca, perbaiki kalimat yang terpotong-potong atau berulang,
  TAPI tetap orang pertama ("aku"/"saya", ikuti gaya bicara aslinya), tetap dalam bahasa yang sama
  dengan ucapannya, dan jangan menambah informasi/detail yang tidak benar-benar diucapkan.

Kalau audio tidak berisi ucapan yang bisa dipahami (mis. hening, suara berisik, musik): isi transcript
dengan string kosong, dan tidied_note dengan permintaan maaf singkat kalau ucapannya tidak bisa dikenali.

Jawab HANYA dalam JSON sesuai skema yang diberikan.`;

// onProgress gets the full current values, not deltas.
export async function streamTranscribeVoiceNote({ base64, mimeType, mode }, onProgress) {
  const { res, model, usedLowerTier } = await fetchGeminiForChat(
    (model, apiKey) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`,
    {
      systemInstruction: { parts: [{ text: transcribeSystemPrompt(mode) }] },
      contents: [{ role: "user", parts: [{ inline_data: { mime_type: mimeType, data: base64 } }] }],
      generationConfig: { responseMimeType: "application/json", responseSchema: buildTranscribeSchema() },
    },
    { requireBody: true }
  );

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = "";
  let jsonBuffer = "";
  let lastTranscript = "";
  let lastTidied = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    sseBuffer += decoder.decode(value, { stream: true });
    const lines = sseBuffer.split("\n");
    sseBuffer = lines.pop();
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload) continue;
      let obj;
      try { obj = JSON.parse(payload); } catch { continue; }
      const chunkText = obj?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof chunkText !== "string") continue;
      jsonBuffer += chunkText;
      const t = extractPartialStringValue(jsonBuffer, "transcript");
      const n = extractPartialStringValue(jsonBuffer, "tidied_note");
      const nextTranscript = t ? t.text : lastTranscript;
      const nextTidied = n ? n.text : lastTidied;
      if (nextTranscript !== lastTranscript || nextTidied !== lastTidied) {
        lastTranscript = nextTranscript;
        lastTidied = nextTidied;
        onProgress?.({ transcript: lastTranscript, tidiedNote: lastTidied });
      }
    }
  }

  if (!jsonBuffer) throw new Error("Gemini tidak mengembalikan hasil apa pun.");
  const parsed = JSON.parse(jsonBuffer); // let a malformed response throw — caller replies gracefully
  const safe = {
    transcript: String(parsed.transcript || "").slice(0, 8000),
    tidiedNote: String(parsed.tidied_note || "").slice(0, 4000),
  };
// Caveat goes in tidiedNote; transcript stays verbatim.
  if (usedLowerTier) safe.tidiedNote = `${safe.tidiedNote}\n\n${GEMINI_LOWER_TIER_NOTICE}`;
  safe.tidiedNote = `${safe.tidiedNote}\n\n${formatGeminiModelCaption(model)}`;
  onProgress?.(safe); // any tail we hadn't caught yet
  return safe;
}

// ---------------- daily nudge line (push reminders) ----------------

function buildNudgeSchema() {
  return { type: "OBJECT", properties: { nudge: { type: "STRING" } }, required: ["nudge"] };
}

const NUDGE_SYSTEM_PROMPT = `Kamu menulis SATU kalimat pendek (maksimal sekitar 110 karakter) untuk
ditambahkan di akhir notifikasi pengingat harian aplikasi Bloom (pelacak gizi kehamilan), dalam
Bahasa Indonesia, hangat dan santai seperti dari teman dekat, bukan formal.

Pilih SALAH SATU secara acak dari dua jenis kalimat ini setiap kali diminta (variasikan, jangan
selalu jenis yang sama):
1) Kalimat afirmasi/penyemangat untuk ibu hamil, ATAU
2) Fakta ringan seputar kehamilan yang sudah umum diketahui dan aman (tidak kontroversial, tidak
   berupa anjuran medis spesifik), idealnya relevan dengan trimester/usia kehamilan yang diberikan
   kalau ada datanya.

Jangan menjanjikan atau memastikan hal medis apa pun, jangan menyebut nama produk/merek, dan jangan
mengulang kalimat "belum catat menu/vitamin" itu sendiri (itu sudah ada di bagian lain notifikasi) —
tulis HANYA kalimat tambahannya. Jawab HANYA dalam JSON sesuai skema yang diberikan.`;

// Cron runs every user in one 60s function: 3 attempts x 8s tops out near 26s.
const CRON_GEMINI_TIMEOUT_MS = 8000;

// `trimester`/`weeks` may be null when HPHT isn't set yet.
const NUDGE_SYSTEM_PROMPT_BY_MODE = {
  lactation: `Kamu menulis SATU kalimat pendek (maksimal sekitar 110 karakter) untuk
ditambahkan di akhir notifikasi pengingat harian aplikasi Bloom (pelacak gizi keluarga), dalam
Bahasa Indonesia, hangat dan santai seperti dari teman dekat, bukan formal.

Penggunanya ibu yang sedang menyusui. Pilih SALAH SATU secara acak (variasikan): kalimat
afirmasi/penyemangat untuk ibu menyusui, ATAU fakta ringan yang umum diketahui dan aman seputar
menyusui/gizi ibu menyusui.

Jangan menjanjikan atau memastikan hal medis apa pun, jangan menyebut nama produk/merek, dan jangan
mengulang kalimat "belum catat menu/vitamin" itu sendiri — tulis HANYA kalimat tambahannya. Jawab
HANYA dalam JSON sesuai skema yang diberikan.`,
  regular: `Kamu menulis SATU kalimat pendek (maksimal sekitar 110 karakter) untuk
ditambahkan di akhir notifikasi pengingat harian aplikasi Bloom (pelacak gizi keluarga), dalam
Bahasa Indonesia, hangat dan santai seperti dari teman dekat, bukan formal.

Pilih SALAH SATU secara acak (variasikan): kalimat penyemangat untuk menjaga pola makan dan hidup
sehat, ATAU fakta ringan yang umum diketahui dan aman soal gizi/kebiasaan sehat sehari-hari.
JANGAN membahas kehamilan.

Jangan menjanjikan atau memastikan hal medis apa pun, jangan menyebut nama produk/merek, jangan
membahas diet ketat, dan jangan mengulang kalimat "belum catat menu/vitamin" itu sendiri — tulis
HANYA kalimat tambahannya. Jawab HANYA dalam JSON sesuai skema yang diberikan.`,
};

export async function generateDailyNudge({ trimester, weeks, mode = "prenatal", isChild = false } = {}) {
  const isPrenatal = !NUDGE_SYSTEM_PROMPT_BY_MODE[mode];
  const contextLine = !isPrenatal
    ? (mode === "regular" && isChild
      ? "Konteks: penggunanya anak/remaja — pakai bahasa sederhana dan ceria."
      : "Konteks: penggunanya orang dewasa.")
    : trimester && weeks != null
      ? `Konteks: pengguna sedang trimester ${trimester.slice(1)}, usia kehamilan minggu ke-${weeks}.`
      : "Konteks: usia kehamilan pengguna belum diketahui — tulis kalimat yang umum berlaku di semua trimester.";

  const res = await fetchGeminiForLowTier(
    (model, apiKey) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      systemInstruction: { parts: [{ text: isPrenatal ? NUDGE_SYSTEM_PROMPT : NUDGE_SYSTEM_PROMPT_BY_MODE[mode] }] },
      contents: [{ role: "user", parts: [{ text: contextLine }] }],
      generationConfig: { responseMimeType: "application/json", responseSchema: buildNudgeSchema() },
    },
    { timeoutMs: CRON_GEMINI_TIMEOUT_MS }
  );

  const body = await res.json();
  const text = body?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini tidak mengembalikan hasil apa pun.");
  const parsed = JSON.parse(text);
  const nudge = String(parsed.nudge || "").trim().slice(0, 200);
  if (!nudge) throw new Error("Gemini mengembalikan nudge kosong.");
  return nudge;
}

// ---------------- lunch-slot nutrition fact ----------------

function buildMealFactSchema() {
  return { type: "OBJECT", properties: { fact: { type: "STRING" } }, required: ["fact"] };
}

const MEAL_FACT_SYSTEM_PROMPT = `Kamu menulis SATU kalimat pendek (maksimal sekitar 110 karakter) untuk
ditambahkan di akhir notifikasi pengingat makan siang aplikasi Bloom (pelacak gizi kehamilan), dalam
Bahasa Indonesia, hangat dan santai.

Kalimatnya HARUS berupa fakta ringan seputar KEBUTUHAN GIZI selama kehamilan (mis. protein, zat besi,
kalsium, folat, cairan, serat, DHA, vitamin D — bebas topiknya, boleh disesuaikan dengan
trimester/usia kehamilan kalau datanya ada), yang sudah umum diketahui dan aman (tidak kontroversial,
bukan anjuran dosis/medis spesifik).

Kalau ada daftar "fakta yang sudah dipakai" di konteks, JANGAN membuat fakta yang sama atau mirip
persis dengan salah satunya — buat fakta yang berbeda.

Jangan menyebut nama produk/merek, jangan mengulang ajakan "waktunya makan siang" (itu sudah ada di
bagian lain notifikasi) — tulis HANYA fakta gizinya. Jawab HANYA dalam JSON sesuai skema yang diberikan.`;

const MEAL_FACT_SYSTEM_PROMPT_BY_MODE = {
  lactation: `Kamu menulis SATU kalimat pendek (maksimal sekitar 110 karakter) untuk
ditambahkan di akhir notifikasi pengingat makan siang aplikasi Bloom (pelacak gizi keluarga), dalam
Bahasa Indonesia, hangat dan santai.

Kalimatnya HARUS berupa fakta ringan seputar KEBUTUHAN GIZI ibu menyusui (mis. energi, protein,
cairan, kalsium, DHA, kafein & ASI), yang sudah umum diketahui dan aman (bukan anjuran dosis/medis
spesifik).

Kalau ada daftar "fakta yang sudah dipakai" di konteks, JANGAN membuat fakta yang sama atau mirip
persis dengan salah satunya — buat fakta yang berbeda.

Jangan menyebut nama produk/merek, jangan mengulang ajakan "waktunya makan siang" — tulis HANYA fakta
gizinya. Jawab HANYA dalam JSON sesuai skema yang diberikan.`,
  regular: `Kamu menulis SATU kalimat pendek (maksimal sekitar 110 karakter) untuk
ditambahkan di akhir notifikasi pengingat makan siang aplikasi Bloom (pelacak gizi keluarga), dalam
Bahasa Indonesia, hangat dan santai.

Kalimatnya HARUS berupa fakta ringan seputar gizi seimbang sehari-hari untuk keluarga (mis. Isi
Piringku, protein, serat, sayur & buah, batas gula/garam/lemak, air putih), yang sudah umum diketahui
dan aman (bukan anjuran dosis/medis spesifik). JANGAN membahas kehamilan.

Kalau ada daftar "fakta yang sudah dipakai" di konteks, JANGAN membuat fakta yang sama atau mirip
persis dengan salah satunya — buat fakta yang berbeda.

Jangan menyebut nama produk/merek, jangan mengulang ajakan "waktunya makan siang" — tulis HANYA fakta
gizinya. Jawab HANYA dalam JSON sesuai skema yang diberikan.`,
};

export async function generateMealFact({ trimester, avoidFacts, mode = "prenatal" } = {}) {
  const isPrenatal = !MEAL_FACT_SYSTEM_PROMPT_BY_MODE[mode];
  const trimesterLine = !isPrenatal
    ? (mode === "lactation" ? "Konteks: ibu menyusui." : "Konteks: keluarga (dewasa dan anak).")
    : trimester
      ? `Konteks: pengguna sedang trimester ${trimester.slice(1)}.`
      : "Konteks: usia kehamilan pengguna belum diketahui — tulis fakta yang umum berlaku di semua trimester.";
  const avoidLine = avoidFacts && avoidFacts.length > 0
    ? ` Fakta yang SUDAH dipakai 7 hari terakhir untuk konteks ini (JANGAN ulangi salah satu dari ini, buat yang beda): ${avoidFacts.map((f) => `"${f}"`).join("; ")}.`
    : "";
  const contextLine = `${trimesterLine}${avoidLine}`;

  const res = await fetchGeminiForLowTier(
    (model, apiKey) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      systemInstruction: { parts: [{ text: isPrenatal ? MEAL_FACT_SYSTEM_PROMPT : MEAL_FACT_SYSTEM_PROMPT_BY_MODE[mode] }] },
      contents: [{ role: "user", parts: [{ text: contextLine }] }],
      generationConfig: { responseMimeType: "application/json", responseSchema: buildMealFactSchema() },
    },
    { timeoutMs: CRON_GEMINI_TIMEOUT_MS }
  );

  const body = await res.json();
  const text = body?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Gemini tidak mengembalikan hasil apa pun.");
  const parsed = JSON.parse(text);
  const fact = String(parsed.fact || "").trim().slice(0, 200);
  if (!fact) throw new Error("Gemini mengembalikan fact kosong.");
  return fact;
}

// ---------------- Career radar ----------------
const LETTER_SYSTEM_PROMPT = `Kamu membantu menulis DRAF surat lamaran / motivation letter yang singkat
(maksimal ~250 kata), jujur, dan spesifik untuk satu peluang kerja/beasiswa/program.

Aturan:
- Tulis dalam bahasa yang paling cocok dengan peluangnya: Bahasa Inggris untuk lowongan/beasiswa
  internasional, Bahasa Indonesia untuk yang lokal.
- Pakai HANYA fakta dari ringkasan CV yang diberikan; jangan mengarang pengalaman, angka, atau gelar.
  Kalau ada bagian yang perlu dilengkapi sendiri, tulis placeholder dalam kurung siku, mis. [nama perekrut].
- Untuk pelajar/anak: nada sederhana dan sopan, fokus pada minat dan semangat belajar.
- Keluarkan HANYA isi suratnya, tanpa pembuka/penutup tambahan dari kamu.`;

export async function generateCoverLetter({ item, prefs = {}, name = "", isKid = false }) {
  const facts = [
    `Peluang: ${item.title}${item.org ? ` — ${item.org}` : ""}`,
    item.location ? `Lokasi: ${item.location}` : null,
    item.fit ? `Kenapa cocok: ${item.fit}` : null,
    item.url ? `Link: ${item.url}` : null,
    `Nama pelamar: ${name || "[nama]"}`,
    `Ringkasan CV: ${prefs.cv_summary || "(belum diisi — pakai placeholder)"}`,
    `Fokus karier: ${prefs.focus || "-"}`,
    isKid ? "Pelamar adalah pelajar (anak/remaja)." : null,
  ].filter(Boolean).join("\n");

  const { res } = await fetchGeminiForChat(
    (model, apiKey) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      systemInstruction: { parts: [{ text: LETTER_SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: facts }] }],
    },
  );
  const body = await res.json();
  const text = (body?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
  if (!text) throw new Error("Gemini tidak mengembalikan draf surat.");
  return text.slice(0, 4000);
}

// Grounding can't be combined with JSON mode, so this returns raw text to parse leniently.
export async function searchCareerOpportunities(prompt, { timeoutMs = 25000 } = {}) {
  const res = await fetchGeminiForLowTier(
    (model, apiKey) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      tools: [{ google_search: {} }],
    },
    { timeoutMs },
  );
  const body = await res.json();
  return (body?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
}
