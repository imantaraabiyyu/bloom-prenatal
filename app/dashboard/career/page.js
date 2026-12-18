"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import AppNav from "@/components/AppNav";
import ConfirmButton from "@/components/ConfirmButton";
import HelpTip from "@/components/HelpTip";
import { useMember } from "@/lib/useMember";
import { todayISO } from "@/lib/nutrition";
import { ExternalLink, Plus, Copy, Sparkles, AlertTriangle, Briefcase } from "lucide-react";
import {
  CAREER_KINDS, CAREER_KIND_LABEL, CAREER_STATUSES, CAREER_STATUS_LABEL, URGENT_DAYS,
  daysLeft, filterOpportunities, sortOpportunities, careerStats, buildManualOpportunity, isSafeHttpsUrl,
} from "@/lib/career";

const EMPTY_FORM = { kind: "remote", title: "", org: "", location: "", url: "", deadline: "", deadline_note: "", fit: "" };

// Career radar — each member's private list of jobs, scholarships and
// programs. Filled every morning by app/api/cron/career/route.js from the
// member's own preferences (Profil → Preferensi Career radar), plus items
// added by hand here. Status, notes and a drafted cover letter per item.
export default function CareerRadarPage() {
  const router = useRouter();
  const member = useMember();
  const { supabase } = member;
  const today = todayISO();

  const [items, setItems] = useState([]);
  const [lastRun, setLastRun] = useState(null);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState("all");
  const [status, setStatus] = useState("active");
  const [sort, setSort] = useState("deadline");
  const [openIds, setOpenIds] = useState(() => new Set());
  const [noteDrafts, setNoteDrafts] = useState({});
  const [noteSaved, setNoteSaved] = useState({});
  const [letterBusy, setLetterBusy] = useState({});
  const [letterError, setLetterError] = useState({});
  const [copied, setCopied] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [formSaving, setFormSaving] = useState(false);

  useEffect(() => {
    if (member.loading || !member.user) return;
    (async () => {
      const [{ data: rows }, { data: runs }] = await Promise.all([
        supabase.from("career_opportunities").select("*").eq("user_id", member.user.id),
        supabase.from("career_runs").select("run_date, added, error, created_at").eq("user_id", member.user.id)
          .order("created_at", { ascending: false }).limit(1),
      ]);
      setItems(rows || []);
      setLastRun(runs?.[0] || null);
      setLoading(false);
    })();
  }, [member.loading, member.user, supabase]);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  const stats = useMemo(() => careerStats(items, today), [items, today]);
  const visible = useMemo(
    () => sortOpportunities(filterOpportunities(items, { kind, status }), sort, today),
    [items, kind, status, sort, today],
  );
  const hasPrefs = !!member.profile?.career_prefs?.focus;

  async function patchItem(id, patch) {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
    const { error } = await supabase.from("career_opportunities")
      .update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
    return error;
  }

  async function saveNote(id) {
    const draft = noteDrafts[id];
    const item = items.find((i) => i.id === id);
    if (draft === undefined || !item || draft === (item.notes || "")) return;
    const error = await patchItem(id, { notes: draft });
    setNoteSaved((prev) => ({ ...prev, [id]: error ? "Gagal menyimpan. Coba lagi." : "Tersimpan" }));
  }

  async function draftLetter(id) {
    setLetterError((prev) => ({ ...prev, [id]: "" }));
    setLetterBusy((prev) => ({ ...prev, [id]: true }));
    try {
      const res = await fetch("/api/career/letter", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Gagal membuat draf surat.");
      setItems((prev) => prev.map((i) => (i.id === id ? { ...i, letter: data.letter } : i)));
    } catch (e) {
      setLetterError((prev) => ({ ...prev, [id]: e.message }));
    } finally {
      setLetterBusy((prev) => ({ ...prev, [id]: false }));
    }
  }

  async function copyLetter(item) {
    try {
      await navigator.clipboard.writeText(item.letter || "");
      setCopied(item.id);
      setTimeout(() => setCopied(null), 2000);
    } catch (e) { /* clipboard blocked — the text is selectable */ }
  }

  async function addManual() {
    setFormError("");
    const { row, error } = buildManualOpportunity(form, today);
    if (error) { setFormError(error); return; }
    setFormSaving(true);
    const { data, error: dbError } = await supabase.from("career_opportunities")
      .insert({ ...row, user_id: member.user.id }).select().maybeSingle();
    setFormSaving(false);
    if (dbError) {
      setFormError(dbError.code === "23505" ? "Peluang ini sudah ada di daftarmu." : dbError.message);
      return;
    }
    setItems((prev) => [...prev, data]);
    setForm(EMPTY_FORM);
    setFormOpen(false);
  }

  function toggleOpen(id) {
    setOpenIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  if (member.loading || loading) return <div className="center-loading">Memuat…</div>;

  return (
    <div className="wrap">
      <AppNav member={member} onLogout={handleLogout} />

      <div className="bloom-header">
        <p className="bloom-eyebrow">Karier · radar</p>
        <h1 className="bloom-title">Career radar</h1>
        <p className="bloom-sub">
          Lowongan kerja, beasiswa, dan program yang cocok untukmu — ditambahkan otomatis tiap pagi
          pukul 06:30 WIB. Atur statusnya sambil jalan. Bloom tidak pernah melamar atas namamu.
        </p>
        <p className="career-run">
          {lastRun
            ? `Pencarian terakhir ${lastRun.run_date} · ${lastRun.error ? "gagal, dicoba lagi besok" : `${lastRun.added} baru`}`
            : "Pencarian pertama: besok pagi pukul 06:30 WIB"}
        </p>
      </div>

      {!hasPrefs && (
        <div className="limit-warning-banner">
          <AlertTriangle size={16} />
          <span>
            Isi dulu <Link href="/dashboard/profile">Profil → Preferensi Career radar</Link> (fokus, jenis, lokasi)
            supaya pencarian harian tahu apa yang kamu cari.
          </span>
        </div>
      )}

      <div className="career-stats">
        <div className="career-stat hot"><span className="career-stat-num">{stats.fresh}</span><span>Baru untuk dicek</span></div>
        <div className="career-stat"><span className="career-stat-num">{stats.saved}</span><span>Disimpan</span></div>
        <div className="career-stat"><span className="career-stat-num">{stats.inProgress}</span><span>Dilamar / wawancara</span></div>
        <div className="career-stat">
          <span className="career-stat-num">{stats.next ? stats.next.days : "–"}</span>
          <span>{stats.next ? `Hari ke deadline: ${stats.next.title}` : "Hari ke deadline terdekat"}</span>
        </div>
      </div>

      <div className="career-bar">
        <div className="choice-row career-tabs" role="group" aria-label="Jenis">
          {["all", ...CAREER_KINDS].map((k) => (
            <button key={k} type="button" className={`choice-btn ${kind === k ? "active" : ""}`} aria-pressed={kind === k}
              onClick={() => setKind(k)}>
              {k === "all" ? "Semua" : CAREER_KIND_LABEL[k]}
            </button>
          ))}
        </div>
        <div className="career-selects">
          <select className="babyname-gender-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="active">Aktif (sembunyikan yang diabaikan)</option>
            {CAREER_STATUSES.map((s) => <option key={s} value={s}>{CAREER_STATUS_LABEL[s]}</option>)}
            <option value="any">Semua status</option>
          </select>
          <select className="babyname-gender-select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Urutkan">
            <option value="deadline">Deadline terdekat</option>
            <option value="found">Terbaru ditemukan</option>
          </select>
          <button type="button" className="manual-form-save career-add-btn" onClick={() => setFormOpen((o) => !o)}>
            <Plus size={15} /> Tambah manual
          </button>
        </div>
      </div>

      {formOpen && (
        <div className="panel full career-form">
          <h2>Tambah peluang</h2>
          <div className="choice-row">
            {CAREER_KINDS.map((k) => (
              <button key={k} type="button" className={`choice-btn ${form.kind === k ? "active" : ""}`}
                onClick={() => setForm((f) => ({ ...f, kind: k }))}>{CAREER_KIND_LABEL[k]}</button>
            ))}
          </div>
          <input className="profile-input" placeholder="Judul (mis. ML Engineer, Beasiswa LPDP)" value={form.title} maxLength={200}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          <div className="career-form-grid">
            <input className="profile-input" placeholder="Organisasi" value={form.org} maxLength={120}
              onChange={(e) => setForm((f) => ({ ...f, org: e.target.value }))} />
            <input className="profile-input" placeholder="Lokasi" value={form.location} maxLength={120}
              onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))} />
            <input className="profile-input" placeholder="https://link-resmi" value={form.url} maxLength={500}
              onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))} />
            <input className="profile-input" type="date" aria-label="Deadline" value={form.deadline}
              onChange={(e) => setForm((f) => ({ ...f, deadline: e.target.value }))} />
          </div>
          {!form.deadline && (
            <input className="profile-input" placeholder="Catatan deadline (mis. biasanya Februari)" value={form.deadline_note} maxLength={120}
              onChange={(e) => setForm((f) => ({ ...f, deadline_note: e.target.value }))} />
          )}
          <textarea className="profile-textarea" rows={2} placeholder="Kenapa cocok (opsional)" value={form.fit} maxLength={400}
            onChange={(e) => setForm((f) => ({ ...f, fit: e.target.value }))} />
          {formError && <div className="error-box"><AlertTriangle size={13} /> {formError}</div>}
          <div className="manual-form-actions">
            <button className="manual-form-save" onClick={addManual} disabled={formSaving}>{formSaving ? "Menyimpan…" : "Simpan"}</button>
            <button className="manual-form-cancel" onClick={() => { setFormOpen(false); setFormError(""); }}>Batal</button>
          </div>
        </div>
      )}

      <div className="career-list" aria-live="polite">
        {visible.length === 0 ? (
          <div className="rings-empty career-empty">
            <div style={{ color: "var(--lilac)" }}><Briefcase size={26} /></div>
            <p>
              {items.length
                ? "Tidak ada yang cocok dengan filter ini."
                : "Belum ada peluang. Pencarian harian akan menambahkannya, atau tambahkan sendiri lewat \"Tambah manual\"."}
            </p>
          </div>
        ) : visible.map((item) => {
          const d = daysLeft(item.deadline, today);
          const s = item.status || "new";
          const url = isSafeHttpsUrl(item.url) ? item.url : null;
          const urgent = d !== null && d >= 0 && d <= URGENT_DAYS;
          const isOpen = openIds.has(item.id);
          const note = noteDrafts[item.id] ?? item.notes ?? "";
          return (
            <article className="career-item" key={item.id}>
              <div className={`career-days ${urgent ? "urgent" : ""}`}>
                <span className="career-days-num">{d === null ? "–" : d < 0 ? "×" : d}</span>
                <span className="career-days-unit">
                  {d === null ? (item.deadline_note || "Tanpa deadline pasti") : d < 0 ? "Sudah tutup" : d === 0 ? "Hari ini" : "hari lagi"}
                </span>
              </div>
              <div className="career-body">
                <div className="career-meta">
                  <span className="career-kind">{CAREER_KIND_LABEL[item.kind] || item.kind}</span>
                  {item.location && <span>{item.location}</span>}
                  {item.deadline && <span>Deadline {item.deadline}</span>}
                  {item.found && <span>Ditemukan {item.found}</span>}
                  {item.found === today && <span className="career-fresh">Hari ini</span>}
                </div>
                <h2 className="career-title">{item.title}</h2>
                {item.org && <div className="career-org">{item.org}</div>}
                {item.fit && <p className="career-fit">{item.fit}</p>}
                <div className="career-actions">
                  {url && (
                    <a className="manual-form-save career-link" href={url} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={14} /> Buka
                    </a>
                  )}
                  <select className={`babyname-gender-select career-status s-${s}`} value={s}
                    aria-label={`Status ${item.title}`} onChange={(e) => patchItem(item.id, { status: e.target.value })}>
                    {CAREER_STATUSES.map((x) => <option key={x} value={x}>{CAREER_STATUS_LABEL[x]}</option>)}
                  </select>
                  {s !== "dismissed" && (
                    <ConfirmButton className="manual-form-cancel" confirmLabel="Ya, abaikan" onConfirm={() => patchItem(item.id, { status: "dismissed" })}>
                      Abaikan
                    </ConfirmButton>
                  )}
                  <button type="button" className="manual-form-cancel" aria-expanded={isOpen} onClick={() => toggleOpen(item.id)}>
                    {isOpen ? "Tutup" : item.letter ? "Catatan & surat" : "Catatan"}
                  </button>
                </div>
                {isOpen && (
                  <div className="career-details">
                    <label className="extra-nutrient-label" htmlFor={`note-${item.id}`}>Catatanmu</label>
                    <textarea id={`note-${item.id}`} className="profile-textarea" rows={3} value={note}
                      placeholder="Kontak, dokumen yang perlu disiapkan, jadwal wawancara…"
                      onChange={(e) => { setNoteDrafts((p) => ({ ...p, [item.id]: e.target.value })); setNoteSaved((p) => ({ ...p, [item.id]: "" })); }}
                      onBlur={() => saveNote(item.id)} />
                    {noteSaved[item.id] && <p className="format-hint" style={{ marginTop: -6 }}>{noteSaved[item.id]}</p>}

                    <label className="extra-nutrient-label">
                      Draf surat lamaran
                      <HelpTip>Dibuat AI dari ringkasan CV di Profil. Periksa dan sesuaikan dulu sebelum dikirim.</HelpTip>
                    </label>
                    {item.letter ? (
                      <>
                        <div className="career-letter">{item.letter}</div>
                        <div className="manual-form-actions">
                          <button type="button" className="manual-form-save" onClick={() => copyLetter(item)}>
                            <Copy size={14} /> {copied === item.id ? "Tersalin" : "Salin surat"}
                          </button>
                          <button type="button" className="manual-form-cancel" disabled={letterBusy[item.id]} onClick={() => draftLetter(item.id)}>
                            {letterBusy[item.id] ? "Membuat…" : "Buat ulang"}
                          </button>
                        </div>
                      </>
                    ) : (
                      <button type="button" className="manual-form-save" disabled={letterBusy[item.id]} onClick={() => draftLetter(item.id)}>
                        <Sparkles size={14} /> {letterBusy[item.id] ? "Membuat draf…" : "Buat draf surat"}
                      </button>
                    )}
                    {letterError[item.id] && <div className="error-box"><AlertTriangle size={13} /> {letterError[item.id]}</div>}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
