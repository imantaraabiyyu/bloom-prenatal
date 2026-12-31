"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSupabaseClient } from "@/lib/supabaseClient";
import AppNav from "@/components/AppNav";
import { useMember } from "@/lib/useMember";
import ConfirmButton from "@/components/ConfirmButton";
import { classifyChatError } from "@/lib/chatErrors";
import {
  parseRichText, stripMarkdown, nutrientChips, plainAnalysisText, formatNumberID,
  withDaySeparators, formatMsgTime, chatSuggestions, isSendKey,
} from "@/lib/chatFormat";
import { ageInYears } from "@/lib/akg";
import {
  ALL_TRACKED_NUTRIENTS, ALL_TRACKED_META,
  todayISO, vitaminItemToRow, buildExtraNutrientsMap,
} from "@/lib/nutrition";
import {
  X, Check, Paperclip, Camera, Images, AlertTriangle, Plus, Image as ImageIcon, // aliased: would shadow the global Image used by resizeImageForChat
  Copy, MoreVertical, PanelLeft, SquarePen, SendHorizontal, Sprout, ArrowDown, UtensilsCrossed, Pill, Info, Trash2,
} from "lucide-react";

// Phone photos can be 5-10MB+; a canvas downscale is plenty for Gemini
function resizeImageForChat(file, maxDim = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(objectUrl);
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      resolve({ base64: dataUrl.split(",")[1], mimeType: "image/jpeg" });
    };
    img.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error("Gagal memuat foto.")); };
    img.src = objectUrl;
  });
}

function formatAnalysisText(result) {
  const detail = [
    ...ALL_TRACKED_NUTRIENTS.filter((n) => result[n] > 0).map((n) => `${ALL_TRACKED_META[n].label} ${result[n]}${ALL_TRACKED_META[n].unit}`),
    ...(result.extra_nutrients || []).map((e) => `${e.label} ${e.value}${e.unit || ""}`),
  ].join(" · ");
  return `🍽️ *${result.meal}*\n${detail}\n\n💬 ${result.reply}`;
}

// extra_nutrients here is still the raw {label,unit,value} array, not the DB map
function formatVitaminAnalysisText(result) {
  const lines = (result.vitamins || []).map((v) => {
    const detail = [
      ...ALL_TRACKED_NUTRIENTS.filter((n) => v[n] > 0).map((n) => `${ALL_TRACKED_META[n].label} ${v[n]}${ALL_TRACKED_META[n].unit}`),
      ...(v.extra_nutrients || []).map((e) => `${e.label} ${e.value}${e.unit || ""}`),
    ].join(" · ");
    return `• *${v.name}*${detail ? ` — ${detail}` : ""}`;
  });
  return `💊 *Vitamin terdeteksi:*\n${lines.join("\n")}\n\n💬 ${result.reply}`;
}

// Deliberately soft: red is reserved for the Dashboard's exact exceeded-limit banner
const VERDICT_BADGES = {
  aman: { label: "✅ Aman dikonsumsi", className: "verdict-pill verdict-safe" },
  waspada: { label: "🤔 Boleh, tapi dibatasi", className: "verdict-pill verdict-caution" },
  kurangi_dulu: { label: "🍃 Porsinya dikurangi dulu ya", className: "verdict-pill verdict-caution" },
};

// Safe markdown subset as React elements, never injected HTML
function RichText({ text }) {
  const spans = (list) => list.map((sp, i) => {
    if (sp.bold) return <strong key={i}>{sp.text}</strong>;
    if (sp.italic) return <em key={i}>{sp.text}</em>;
    return <span key={i}>{sp.text}</span>;
  });
  return (
    <div className="rich-text">
      {parseRichText(text).map((b, i) => {
        if (b.type === "ul") return <ul key={i}>{b.items.map((it, j) => <li key={j}>{spans(it)}</li>)}</ul>;
        if (b.type === "ol") return <ol key={i}>{b.items.map((it, j) => <li key={j}>{spans(it)}</li>)}</ol>;
        return <p key={i}>{b.lines.map((ln, j) => <span key={j}>{j > 0 && <br />}{spans(ln)}</span>)}</p>;
      })}
    </div>
  );
}

function NutrientChips({ item }) {
  const chips = nutrientChips(item);
  if (!chips.length) return null;
  return (
    <ul className="nutri-chips">
      {chips.map((c) => (
        <li key={c.key} className={c.limit ? "limit" : ""}><span>{c.label}</span><b>{c.value}{c.unit ? ` ${c.unit}` : ""}</b></li>
      ))}
    </ul>
  );
}

// Past photos aren't stored, so history only carries a placeholder
function toHistoryEntry(m) {
  if (m.isError) return null;
  if (m.analysis?.category === "vitamin") return { role: m.role, text: formatVitaminAnalysisText(m.analysis) };
  if (m.analysis) return { role: m.role, text: formatAnalysisText(m.analysis) };
  if (m.text) return { role: m.role, text: m.text };
  if (m.hadImage) return { role: m.role, text: "(mengirim foto makanan)" };
  return null;
}

let nextTypingId = 1;

// Fallback for non-secure contexts / webviews without navigator.clipboard
async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export default function ChatPage() {
  const router = useRouter();
  const member = useMember();
  const supabase = useMemo(() => {
    try { return getSupabaseClient(); } catch (e) { return null; }
  }, []);

  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [messages, setMessages] = useState([]);
  const [sessions, setSessions] = useState([]); // chat_sessions rows, newest-updated first
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [sessionDrawerOpen, setSessionDrawerOpen] = useState(false); // mobile/tablet-only slide-in (<820px)
  const [input, setInput] = useState("");
  const [pendingImage, setPendingImage] = useState(null); // { file, url }
  const [sending, setSending] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false); // tap-to-toggle on mobile; CSS :hover also reveals it on desktop
  const [copiedId, setCopiedId] = useState(null);
  const [toast, setToast] = useState(null); // "✓ Tersalin" pop-up (a key, so it re-animates)
  const [menuOpen, setMenuOpen] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const threadRef = useRef(null);
  const nearBottomRef = useRef(true);
  const forceScrollRef = useRef(true);
  const attachMenuRef = useRef(null);
  const menuRef = useRef(null);
  const textareaRef = useRef(null);
  const photoInputRef = useRef(null);
  const toastTimer = useRef(null);

  function rowToMessage(r) {
    return {
      id: r.id, role: r.role, text: r.text, hadImage: r.had_image,
      analysis: r.analysis, savedMealId: r.saved_meal_id, createdAt: r.created_at,
    };
  }

  // Gemini's context comes from `messages`, so switching sessions gives it a clean slate
  async function loadMessagesForSession(sessionId) {
    const { data: rows } = await supabase
      .from("chat_messages")
      .select("*")
      .eq("session_id", sessionId)
      .order("created_at", { ascending: true });
    forceScrollRef.current = true;
    setMessages((rows || []).map(rowToMessage));
  }

  useEffect(() => {
    if (!supabase) { router.replace("/login"); return; }
    (async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) { router.replace("/login"); return; }
      const u = sessionData.session.user;
      setUser(u);

      // Newest first; create an empty session if there are none
      let { data: sessionRows } = await supabase
        .from("chat_sessions")
        .select("*")
        .eq("user_id", u.id)
        .order("updated_at", { ascending: false });
      if (!sessionRows || sessionRows.length === 0) {
        const { data: created } = await supabase
          .from("chat_sessions").insert({ user_id: u.id }).select().maybeSingle();
        sessionRows = created ? [created] : [];
      }
      setSessions(sessionRows);
      const active = sessionRows[0] || null;
      setActiveSessionId(active?.id || null);
      // Photos aren't stored, so reloaded image messages show a placeholder
      if (active) await loadMessagesForSession(active.id);
      setLoading(false);
    })();
  }, [supabase, router]);

  // Auto-scroll only near the bottom, so reading older messages isn't yanked away
  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    if (forceScrollRef.current || nearBottomRef.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: forceScrollRef.current ? "auto" : "smooth" });
      forceScrollRef.current = false;
      nearBottomRef.current = true;
      setShowJump(false);
    }
  }, [messages, loading]);

  function handleThreadScroll() {
    const el = threadRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    nearBottomRef.current = near;
    setShowJump(!near);
  }

  function jumpToLatest() {
    const el = threadRef.current;
    el?.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }

  useEffect(() => {
    return () => clearTimeout(toastTimer.current);
  }, []);

  // Composer grows with its text, up to ~5 lines.
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`;
  }, [input]);

  // Escape closes the ⋯ menu, the attach menu and the sessions drawer.
  useEffect(() => {
    function onKey(e) {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      setAttachMenuOpen(false);
      setSessionDrawerOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [menuOpen]);

  // Mobile opens it by tap, so it needs outside-click dismissal
  useEffect(() => {
    if (!attachMenuOpen) return;
    function handleOutside(e) {
      if (attachMenuRef.current && !attachMenuRef.current.contains(e.target)) setAttachMenuOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [attachMenuOpen]);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  function pickImage(file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return;
    if (pendingImage?.url) URL.revokeObjectURL(pendingImage.url);
    setPendingImage({ file, url: URL.createObjectURL(file) });
  }

  // Attach via button, drag-and-drop, or paste
  function handleDragOver(e) { e.preventDefault(); setDragActive(true); }
  function handleDragLeave() { setDragActive(false); }
  function handleDrop(e) {
    e.preventDefault();
    setDragActive(false);
    pickImage(e.dataTransfer.files?.[0]);
  }
  function handlePaste(e) {
    const item = Array.from(e.clipboardData?.items || []).find((it) => it.type.startsWith("image/"));
    if (item) pickImage(item.getAsFile());
  }

  function removePendingImage() {
    if (pendingImage?.url) URL.revokeObjectURL(pendingImage.url);
    setPendingImage(null);
  }

  async function saveMessage(fields, extraLocal = {}) {
    const { data, error } = await supabase
      .from("chat_messages")
      .insert({ user_id: user.id, session_id: activeSessionId, ...fields })
      .select()
      .maybeSingle();
    if (error || !data) {
      console.error("chat_messages insert error:", error);
      return null;
    }
    setMessages((prev) => [...prev, {
      id: data.id, role: data.role, text: data.text, hadImage: data.had_image,
      analysis: data.analysis, savedMealId: data.saved_meal_id, createdAt: data.created_at, ...extraLocal,
    }]);
    return data;
  }

  // Title from the first message (no extra Gemini call); bump updated_at so it sorts first
  async function touchSession(sessionId, { text, hadImage }) {
    const current = sessions.find((s) => s.id === sessionId);
    const updates = { updated_at: new Date().toISOString() };
    if (current && !current.title) {
      updates.title = text ? text.slice(0, 60) : (hadImage ? "Chat dari foto" : "Chat baru");
    }
    const { data } = await supabase.from("chat_sessions").update(updates).eq("id", sessionId).select().maybeSingle();
    if (!data) return;
    setSessions((prev) => prev
      .map((s) => (s.id === sessionId ? data : s))
      .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)));
  }

  // Errors stay local so they never pollute history or Gemini's context
  function showErrorNotice({ status, code, serverMessage, networkFailure }) {
    const { kind, message, needsLogin } = classifyChatError({ status, code, serverMessage, networkFailure });
    setMessages((prev) => [...prev, {
      id: `error-${nextTypingId++}`, role: "assistant", isError: true, errorKind: kind, needsLogin, text: message,
    }]);
  }

  async function copyMessage(id, text) {
    if (!text) return;
    if (await copyToClipboard(text)) {
      setCopiedId(id);
      setToast(Date.now());
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => { setToast(null); setCopiedId(null); }, 1600);
    }
  }

  // `overrideText`: a suggestion chip's text, sent without touching the box.
  async function handleSend(overrideText) {
    const text = (typeof overrideText === "string" ? overrideText : input).trim();
    if (!text && !pendingImage) return;

    // Capture history now: saveMessage() state won't reach this closure until next render
    const history = messages.map(toHistoryEntry).filter(Boolean).slice(-12);

    const imageUrl = pendingImage?.url;
    const file = pendingImage?.file;
    const hadImage = !!pendingImage;
    forceScrollRef.current = true;
    const savedUserMsg = await saveMessage({ role: "user", text: text || null, had_image: hadImage }, hadImage ? { imageUrl } : {});
    if (savedUserMsg) touchSession(activeSessionId, { text, hadImage });
    setInput("");
    setPendingImage(null);
    setSending(true);
    // Local placeholder grows with deltas, then is swapped for the saved message
    const streamId = `stream-${nextTypingId++}`;
    setMessages((prev) => [...prev, { id: streamId, role: "assistant", text: "", streaming: true }]);
    function appendDelta(delta) {
      setMessages((prev) => prev.map((m) => (m.id === streamId ? { ...m, text: (m.text || "") + delta } : m)));
    }

    try {
      const image = file ? await resizeImageForChat(file) : null;
      const res = await fetch("/api/nutrition-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Browser-local date so the route can weigh today's saved totals in the verdict
        body: JSON.stringify({ message: text || null, image, history, today: todayISO() }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setMessages((prev) => prev.filter((m) => m.id !== streamId));
        showErrorNotice({ status: res.status, code: data.code, serverMessage: data.error });
        return;
      }

      // Newline-delimited JSON events: {type:"delta"|"done"|"error", ...}
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalResult = null;
      let streamError = null;
      let streamErrorCode = null;

      function handleLine(line) {
        if (!line.trim()) return;
        let evt;
        try { evt = JSON.parse(line); } catch { return; }
        if (evt.type === "delta") appendDelta(evt.text);
        else if (evt.type === "done") finalResult = evt.result;
        else if (evt.type === "error") { streamError = evt.error; streamErrorCode = evt.code; }
      }

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop();
        lines.forEach(handleLine);
      }
      if (buffer.trim()) handleLine(buffer);

      setMessages((prev) => prev.filter((m) => m.id !== streamId));

      if (streamError) {
        showErrorNotice({ code: streamErrorCode, serverMessage: streamError });
      } else if (!finalResult) {
        showErrorNotice({});
      } else if (
        (finalResult.category === "food" && finalResult.meal) ||
        (finalResult.category === "vitamin" && finalResult.vitamins?.length > 0)
      ) {
        // Nothing is logged until the user taps "Simpan ke Dashboard"
        await saveMessage({ role: "assistant", had_image: false, analysis: finalResult });
      } else {
        await saveMessage({ role: "assistant", had_image: false, text: finalResult.reply || "…" });
      }
    } catch (e) {
      setMessages((prev) => prev.filter((m) => m.id !== streamId));
      // fetch() rejects with a TypeError when the request never reached the server
      showErrorNotice({ networkFailure: e instanceof TypeError });
    } finally {
      setSending(false);
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    }
  }

  async function saveAnalysisToMeals(msgId, analysis) {
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, saving: true, saveError: "" } : m)));
    const row = { user_id: user.id, date: todayISO(), meal: analysis.meal, source: "chat" };
    ALL_TRACKED_NUTRIENTS.forEach((n) => { row[n] = analysis[n]; });
    row.extra_nutrients = buildExtraNutrientsMap(analysis.extra_nutrients);
    const { data: saved, error } = await supabase.from("meals").insert(row).select().maybeSingle();
    if (error) {
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, saving: false, saveError: "Gagal menyimpan, coba lagi." } : m)));
      return;
    }
    await supabase.from("chat_messages").update({ saved_meal_id: saved.id }).eq("id", msgId);
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, saving: false, savedMealId: saved.id } : m)));
  }

  async function undoSavedMeal(msgId, mealId) {
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, savedMealId: null, undone: true } : m)));
    await supabase.from("meals").delete().eq("id", mealId);
    await supabase.from("chat_messages").update({ saved_meal_id: null }).eq("id", msgId);
  }

  // Returns the whole analysis to persist; chat_messages has no per-vitamin column
  function updateVitaminItemLocal(msgId, itemIndex, updater) {
    let updatedAnalysis = null;
    setMessages((prev) => prev.map((m) => {
      if (m.id !== msgId || !m.analysis?.vitamins) return m;
      const vitamins = m.analysis.vitamins.map((v, i) => (i === itemIndex ? updater(v) : v));
      updatedAnalysis = { ...m.analysis, vitamins };
      return { ...m, analysis: updatedAnalysis };
    }));
    return updatedAnalysis;
  }

  // Per-item state so each "Simpan" button works independently
  async function saveVitaminItemToDashboard(msgId, itemIndex, item) {
    setMessages((prev) => prev.map((m) => (m.id === msgId ? {
      ...m,
      vitaminSaving: { ...(m.vitaminSaving || {}), [itemIndex]: true },
      vitaminErrors: { ...(m.vitaminErrors || {}), [itemIndex]: "" },
    } : m)));
    const row = vitaminItemToRow(item, user.id);
    const { data: saved, error } = await supabase.from("vitamins").insert(row).select().maybeSingle();
    if (error) {
      setMessages((prev) => prev.map((m) => (m.id === msgId ? {
        ...m,
        vitaminSaving: { ...(m.vitaminSaving || {}), [itemIndex]: false },
        vitaminErrors: { ...(m.vitaminErrors || {}), [itemIndex]: "Gagal menyimpan, coba lagi." },
      } : m)));
      return;
    }
    const updatedAnalysis = updateVitaminItemLocal(msgId, itemIndex, (v) => ({ ...v, saved_vitamin_id: saved.id }));
    setMessages((prev) => prev.map((m) => (m.id === msgId ? {
      ...m, vitaminSaving: { ...(m.vitaminSaving || {}), [itemIndex]: false },
    } : m)));
    if (updatedAnalysis) await supabase.from("chat_messages").update({ analysis: updatedAnalysis }).eq("id", msgId);
  }

  async function undoSavedVitaminItem(msgId, itemIndex, vitaminId) {
    const updatedAnalysis = updateVitaminItemLocal(msgId, itemIndex, (v) => {
      const { saved_vitamin_id, ...rest } = v;
      return { ...rest, undone: true };
    });
    await supabase.from("vitamins").delete().eq("id", vitaminId);
    if (updatedAnalysis) await supabase.from("chat_messages").update({ analysis: updatedAnalysis }).eq("id", msgId);
  }

  async function startNewSession() {
    const { data: created } = await supabase.from("chat_sessions").insert({ user_id: user.id }).select().maybeSingle();
    if (!created) return;
    setSessions((prev) => [created, ...prev]);
    setActiveSessionId(created.id);
    setMessages([]);
    setSessionDrawerOpen(false);
  }

  async function switchSession(sessionId) {
    if (sessionId !== activeSessionId) {
      setActiveSessionId(sessionId);
      await loadMessagesForSession(sessionId);
    }
    setSessionDrawerOpen(false);
  }

  // Messages cascade-delete; always leave at least one session
  async function deleteSession(sessionId) {
    await supabase.from("chat_sessions").delete().eq("id", sessionId);
    const remaining = sessions.filter((s) => s.id !== sessionId);
    if (remaining.length === 0) {
      const { data: created } = await supabase.from("chat_sessions").insert({ user_id: user.id }).select().maybeSingle();
      setSessions(created ? [created] : []);
      setActiveSessionId(created?.id || null);
      setMessages([]);
      return;
    }
    setSessions(remaining);
    if (sessionId === activeSessionId) {
      setActiveSessionId(remaining[0].id);
      await loadMessagesForSession(remaining[0].id);
    }
  }

  // Wipes every session (and via cascade, every message) for this user
  async function deleteAllHistory() {
    await supabase.from("chat_sessions").delete().eq("user_id", user.id);
    const { data: created } = await supabase.from("chat_sessions").insert({ user_id: user.id }).select().maybeSingle();
    setSessions(created ? [created] : []);
    setActiveSessionId(created?.id || null);
    setMessages([]);
  }

  function formatSessionMeta(s) {
    return new Date(s.updated_at).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  if (loading) return <div className="center-loading">Memuat data…</div>;

  const mode = member.mode || "prenatal";
  const age = ageInYears(member.profile?.birth_date || null, todayISO());
  const isChild = age != null ? age < 18 : member.role === "kid";
  const suggestions = chatSuggestions({ mode, isChild });
  const firstName = (member.profile?.name || "").split(" ")[0];
  const activeSession = sessions.find((s) => s.id === activeSessionId);
  const timeline = withDaySeparators(messages, todayISO());

  function closeMenuThen(fn) {
    return () => { setMenuOpen(false); fn(); };
  }

  // Plain text a message's copy icon puts on the clipboard ("" = no icon).
  function copyTextFor(m) {
    if (m.streaming || m.isError) return "";
    if (m.analysis) {
      const verdict = m.analysis.category === "food" ? VERDICT_BADGES[m.analysis.verdict]?.label : "";
      return plainAnalysisText(m.analysis, verdict);
    }
    if (!m.text) return "";
    return m.role === "assistant" ? stripMarkdown(m.text) : m.text;
  }

  function renderFoodCard(m) {
    const a = m.analysis;
    const verdict = VERDICT_BADGES[a.verdict];
    return (
      <>
        <div className="nutri-card">
          <div className="nutri-head">
            <span className="nutri-icon"><UtensilsCrossed size={16} /></span>
            <span className="nutri-title">{a.meal}</span>
            {Number(a.calories) > 0 && (
              <span className="nutri-kcal"><b>{formatNumberID(a.calories)}</b> kkal</span>
            )}
          </div>
          <NutrientChips item={a} />
          {verdict && (
            <div className={verdict.className}>
              <span>{verdict.label}</span>
              {a.verdict_reason && <span className="verdict-reason">{a.verdict_reason}</span>}
            </div>
          )}
        </div>
        {a.reply && <RichText text={a.reply} />}
        {!m.savedMealId && !m.undone && (
          <button type="button" className="nutri-save" onClick={() => saveAnalysisToMeals(m.id, a)} disabled={m.saving}>
            <Plus size={15} /> {m.saving ? "Menyimpan…" : "Simpan ke menu hari ini"}
          </button>
        )}
        {m.saveError && <div className="chat-save-error"><AlertTriangle size={12} /> {m.saveError}</div>}
        {m.savedMealId && !m.undone && (
          <div className="nutri-saved">
            <span><Check size={14} /> Tersimpan ke menu hari ini</span>
            <ConfirmButton className="nutri-undo" confirmLabel="Ya, batalkan" confirmTitle="Batalkan simpan menu ini?" note="Menu ini dihapus lagi dari catatan hari ini." onConfirm={() => undoSavedMeal(m.id, m.savedMealId)}>Batalkan</ConfirmButton>
          </div>
        )}
        {m.undone && <div className="nutri-saved muted">Dihapus dari menu</div>}
      </>
    );
  }

  function renderVitaminCard(m) {
    const a = m.analysis;
    return (
      <>
        <div className="nutri-card">
          <div className="nutri-head">
            <span className="nutri-icon"><Pill size={16} /></span>
            <span className="nutri-title">Vitamin terdeteksi</span>
          </div>
          <ul className="vit-list">
            {a.vitamins.map((v, i) => (
              <li key={i} className="vit-row">
                <div className="vit-name">{v.name}</div>
                <NutrientChips item={v} />
                <div className="vit-action">
                  {!v.saved_vitamin_id && !v.undone && (
                    <button type="button" className="nutri-save small" onClick={() => saveVitaminItemToDashboard(m.id, i, v)} disabled={!!m.vitaminSaving?.[i]}>
                      <Plus size={14} /> {m.vitaminSaving?.[i] ? "Menyimpan…" : "Simpan ke vitamin"}
                    </button>
                  )}
                  {m.vitaminErrors?.[i] && <div className="chat-save-error"><AlertTriangle size={12} /> {m.vitaminErrors[i]}</div>}
                  {v.saved_vitamin_id && !v.undone && (
                    <div className="nutri-saved">
                      <span><Check size={14} /> Tersimpan ke vitamin</span>
                      <ConfirmButton className="nutri-undo" confirmLabel="Ya, batalkan" confirmTitle="Batalkan simpan vitamin ini?" note="Vitamin ini dihapus lagi dari daftarmu." onConfirm={() => undoSavedVitaminItem(m.id, i, v.saved_vitamin_id)}>Batalkan</ConfirmButton>
                    </div>
                  )}
                  {v.undone && <div className="nutri-saved muted">Dihapus dari vitamin</div>}
                </div>
              </li>
            ))}
          </ul>
        </div>
        {a.reply && <RichText text={a.reply} />}
      </>
    );
  }

  function renderBubbleBody(m) {
    if (m.streaming) {
      return m.text
        ? <span className="stream-text">{m.text}<span className="chat-cursor" /></span>
        : <span className="typing-dots" aria-label="Bloom sedang mengetik"><i /><i /><i /></span>;
    }
    if (m.isError) {
      return (
        <>
          <div className="chat-error-text"><AlertTriangle size={14} /> <span>{m.text}</span></div>
          {m.needsLogin && <Link href="/login" className="chat-relogin-btn">Login ulang</Link>}
        </>
      );
    }
    return (
      <>
        {m.imageUrl && <img className="chat-bubble-image" src={m.imageUrl} alt="Foto yang dikirim" />}
        {!m.imageUrl && m.hadImage && <div className="chat-photo-placeholder"><ImageIcon size={13} /> Foto (tidak disimpan)</div>}
        {m.analysis?.category === "vitamin" && m.analysis.vitamins?.length ? renderVitaminCard(m)
          : m.analysis ? renderFoodCard(m)
            : m.text ? (m.role === "assistant" ? <RichText text={m.text} /> : <span className="user-text">{m.text}</span>) : null}
      </>
    );
  }

  return (
    <div className="wrap chat-page">
      <AppNav member={member} onLogout={handleLogout} />
      <h1 className="sr-only">Chat gizi</h1>

      <div className="chat-shell">
        {/* <820px the session list is a slide-in drawer (app/globals.css) */}
        <div className={`chat-session-backdrop ${sessionDrawerOpen ? "open" : ""}`} onClick={() => setSessionDrawerOpen(false)} />
        <aside className={`panel chat-session-panel ${sessionDrawerOpen ? "open" : ""}`} aria-label="Daftar sesi chat">
          <div className="chat-session-header">
            <h2>Riwayat chat</h2>
            <button type="button" className="chat-new-session-btn" onClick={startNewSession}>
              <SquarePen size={14} /> Chat baru
            </button>
          </div>
          <div className="chat-session-list">
            {sessions.map((s) => (
              <div key={s.id} className={`chat-session-item ${s.id === activeSessionId ? "active" : ""}`} onClick={() => switchSession(s.id)}>
                <div className="chat-session-info">
                  <div className="chat-session-title">{s.title || "Chat baru"}</div>
                  <div className="chat-session-meta">{formatSessionMeta(s)}</div>
                </div>
                <div onClick={(e) => e.stopPropagation()}>
                  <ConfirmButton className="action-btn danger compact" title="Hapus sesi chat ini" note="Menu yang sudah tersimpan tidak ikut terhapus." onConfirm={() => deleteSession(s.id)}>
                    <Trash2 size={12} /> Hapus
                  </ConfirmButton>
                </div>
              </div>
            ))}
          </div>
        </aside>

        <section
          className={`panel chat-main ${dragActive ? "chat-drag-active" : ""}`}
          onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}
        >
          <header className="chat-bar">
            <button type="button" className="chat-icon-btn chat-bar-history" onClick={() => setSessionDrawerOpen(true)} aria-label="Riwayat chat">
              <PanelLeft size={19} />
            </button>
            <span className="chat-avatar"><Sprout size={17} /></span>
            <div className="chat-bar-title">
              <strong>{activeSession?.title || "Chat baru"}</strong>
              <span>{sending ? "Bloom sedang mengetik…" : "Bloom · asisten gizi AI"}</span>
            </div>
            <button type="button" className="chat-icon-btn chat-bar-new" onClick={startNewSession} aria-label="Chat baru">
              <SquarePen size={18} />
            </button>
            <div className="chat-menu" ref={menuRef}>
              <button type="button" className="chat-icon-btn" onClick={() => setMenuOpen((o) => !o)} aria-label="Menu lainnya" aria-expanded={menuOpen}>
                <MoreVertical size={19} />
              </button>
              {menuOpen && (
                <div className="chat-menu-list" role="menu">
                  <button type="button" className="chat-menu-item" onClick={closeMenuThen(startNewSession)}>
                    <SquarePen size={15} /> Chat baru
                  </button>
                  <ConfirmButton className="chat-menu-item danger" confirmLabel="Ya, hapus" confirmTitle="Hapus chat ini?"
                    note="Menu yang sudah tersimpan tidak ikut terhapus."
                    onConfirm={closeMenuThen(() => deleteSession(activeSessionId))}>
                    <Trash2 size={15} /> Hapus chat ini
                  </ConfirmButton>
                  {sessions.length > 1 && (
                    <ConfirmButton className="chat-menu-item danger" confirmLabel="Ya, hapus semua" confirmTitle="Hapus semua riwayat chat?"
                      note="Semua sesi chat dihapus. Menu yang tersimpan tetap ada."
                      onConfirm={closeMenuThen(deleteAllHistory)}>
                      <Trash2 size={15} /> Hapus semua riwayat
                    </ConfirmButton>
                  )}
                </div>
              )}
            </div>
          </header>

          <div className="chat-thread-wrap">
            <div className="chat-thread" ref={threadRef} onScroll={handleThreadScroll} aria-live="polite">
              {messages.length === 0 ? (
                <div className="chat-empty">
                  <span className="chat-avatar big"><Sprout size={28} /></span>
                  <h2>Hai{firstName ? ` ${firstName}` : ""}! Mau ngobrol soal gizi apa hari ini?</h2>
                  <p>Tanya apa saja, ceritakan menumu, atau kirim foto makanan dan label vitamin — Bloom bantu hitung gizinya.</p>
                  <div className="chat-suggestions">
                    {suggestions.map((sg) => (
                      <button key={sg.label} type="button" className="chat-suggestion" disabled={sending}
                        onClick={() => (sg.action === "photo" ? photoInputRef.current?.click() : handleSend(sg.text))}>
                        {sg.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : timeline.map((m) => {
                if (m.separator) return <div key={m.id} className="chat-day"><span>{m.label}</span></div>;
                const copyText = copyTextFor(m);
                const wide = !!m.analysis;
                return (
                  <div className={`cmsg ${m.role}`} key={m.id}>
                    {m.role === "assistant" && <span className="chat-avatar small" aria-hidden="true"><Sprout size={14} /></span>}
                    <div className={`cmsg-col ${wide ? "wide" : ""}`}>
                      <div className={`cmsg-bubble ${m.isError ? "error" : ""}`}>{renderBubbleBody(m)}</div>
                      {(m.createdAt || copyText) && (
                        <div className="cmsg-meta">
                          {m.createdAt && <time dateTime={m.createdAt}>{formatMsgTime(m.createdAt)}</time>}
                          {copyText && (
                            <button type="button" className="cmsg-copy" onClick={() => copyMessage(m.id, copyText)}
                              aria-label="Salin pesan" title="Salin">
                              {copiedId === m.id ? <Check size={14} /> : <Copy size={14} />}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {showJump && (
              <button type="button" className="chat-jump" onClick={jumpToLatest} aria-label="Ke pesan terbaru">
                <ArrowDown size={18} />
              </button>
            )}
            {toast && <div key={toast} className="chat-toast" role="status"><Check size={14} /> Tersalin</div>}
          </div>

          <div className="chat-composer">
            {pendingImage && (
              <div className="composer-photo">
                <img src={pendingImage.url} alt="Foto yang akan dikirim" />
                <button type="button" onClick={removePendingImage} aria-label="Hapus foto"><X size={12} /></button>
              </div>
            )}
            <div className="composer-bar">
              <div className={`attach-menu ${attachMenuOpen ? "open" : ""}`} ref={attachMenuRef}>
                <button type="button" className="composer-icon" onClick={() => setAttachMenuOpen((o) => !o)}
                  aria-label="Lampirkan foto" aria-expanded={attachMenuOpen}>
                  <Paperclip size={19} />
                </button>
                <div className="attach-menu-list">
                  <label className="attach-menu-item" onClick={() => setAttachMenuOpen(false)}>
                    <Camera size={16} /> Kamera
                    <input type="file" accept="image/*" capture="environment"
                      onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                  <label className="attach-menu-item" onClick={() => setAttachMenuOpen(false)}>
                    <Images size={16} /> Galeri
                    <input type="file" accept="image/*" onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                </div>
              </div>
              <input ref={photoInputRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true"
                onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = ""; }} />
              <textarea
                ref={textareaRef}
                rows={1}
                placeholder={pendingImage ? "Tambahkan keterangan (opsional)…" : "Tulis pesan…"}
                aria-label="Pesan"
                enterKeyHint="send"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (isSendKey({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing })) { e.preventDefault(); handleSend(); }
                }}
                onPaste={handlePaste}
              />
              <button type="button" className="composer-send" onClick={() => handleSend()}
                disabled={sending || (!input.trim() && !pendingImage)} aria-label="Kirim">
                <SendHorizontal size={18} />
              </button>
            </div>
          </div>

          <details className="chat-disclaimer">
            <summary><Info size={12} /> Jawaban AI, bukan pengganti {mode === "regular" ? "dokter/ahli gizi" : "dokter/bidan"}. <u>Selengkapnya</u></summary>
            <p>
              Balasan Bloom dibuat oleh AI (Gemini) — obrolan umum soal {mode === "prenatal" ? "gizi/kehamilan" : "gizi/kesehatan"} bersifat informasi
              umum, bukan pengganti konsultasi {mode === "regular" ? "dokter/ahli gizi" : "dokter/bidan"}. Perkiraan gizi dari menu yang diceritakan/difoto
              juga estimasi kasar, bukan pengukuran presisi; hasil baca label kemasan/vitamin juga bisa
              salah baca — cek lagi ke kemasan aslinya kalau ragu. Tekan &quot;Simpan&quot; untuk
              menambahkan menu atau vitamin yang terdeteksi (bisa dihapus dari Dashboard kapan saja).
              Fotonya sendiri tidak disimpan di Bloom — cuma dikirim ke Gemini untuk dianalisis lalu
              dibuang; riwayat chat menyimpan teks dan hasil analisisnya saja.
            </p>
          </details>
        </section>
      </div>
    </div>
  );
}
