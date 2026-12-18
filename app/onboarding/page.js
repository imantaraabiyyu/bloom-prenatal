"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useMember } from "@/lib/useMember";
import {
  ROLES, ROLE_LABEL, MODE_LABEL, NUTRITION_MODES,
  normalizeInviteCode, isValidInviteCode, familyErrorMessage,
} from "@/lib/family";

// One-time screen for an account that isn't in a family yet (new sign-ups,
// and every account that existed before family groups): create a family
// and get an invite code, or join one with a code. Existing data is never
// touched — this only adds the membership (and, for Mom, her nutrition mode).
export default function Onboarding() {
  const router = useRouter();
  const member = useMember({ requireFamily: false });
  const { supabase } = member;

  const [tab, setTab] = useState("create"); // "create" | "join"
  const [familyName, setFamilyName] = useState("");
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState(null); // { name, taken_roles }
  const [role, setRole] = useState("");
  const [mode, setMode] = useState("prenatal");
  const [lactationStart, setLactationStart] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Already in a family → nothing to do here.
  useEffect(() => {
    if (!member.loading && member.family) router.replace("/dashboard");
  }, [member.loading, member.family, router]);

  // An existing prenatal-tracker account keeps its mode preselected.
  useEffect(() => {
    if (member.profile?.nutrition_mode) setMode(member.profile.nutrition_mode);
  }, [member.profile?.nutrition_mode]);

  async function lookUpCode() {
    setError(""); setPreview(null); setRole("");
    if (!isValidInviteCode(code)) { setError("Kode undangan terdiri dari 6 huruf/angka, mis. K7Q2MZ."); return; }
    setBusy(true);
    const { data, error: err } = await supabase.rpc("family_preview", { p_code: normalizeInviteCode(code) });
    setBusy(false);
    if (err) { setError(familyErrorMessage(err)); return; }
    setPreview(data);
  }

  async function saveMomMode(userId) {
    const patch = { nutrition_mode: mode, lactation_start: mode === "lactation" && lactationStart ? lactationStart : null };
    await supabase.from("profiles").update(patch).eq("user_id", userId);
  }

  async function submit() {
    setError("");
    if (!role) { setError("Pilih peranmu di keluarga."); return; }
    setBusy(true);
    const { error: err } = tab === "create"
      ? await supabase.rpc("create_family", { p_name: familyName.trim(), p_role: role })
      : await supabase.rpc("join_family", { p_code: normalizeInviteCode(code), p_role: role });
    if (err) { setBusy(false); setError(familyErrorMessage(err)); return; }
    if (role === "mom") await saveMomMode(member.user.id);
    router.replace("/dashboard/profile");
  }

  if (member.loading) return <div className="center-loading">Memuat…</div>;

  const takenRoles = new Set(preview?.taken_roles || []);
  const canPickRole = tab === "create" ? familyName.trim().length > 0 : !!preview;

  return (
    <div className="auth-screen">
      <div className="auth-card onboarding-card">
        <p className="auth-eyebrow">Bloom · keluarga</p>
        <h1 className="auth-title">Satu langkah lagi</h1>
        <p className="auth-sub">
          Bloom sekarang dipakai bersama keluarga. Buat keluarga baru, atau gabung pakai kode
          undangan dari anggota keluargamu. Data pribadimu tetap hanya bisa dilihat olehmu.
        </p>

        <div className="choice-row" role="tablist">
          <button className={`choice-btn ${tab === "create" ? "active" : ""}`} onClick={() => { setTab("create"); setError(""); setRole(""); }}>Buat keluarga</button>
          <button className={`choice-btn ${tab === "join" ? "active" : ""}`} onClick={() => { setTab("join"); setError(""); setRole(""); }}>Gabung dengan kode</button>
        </div>

        {tab === "create" ? (
          <div className="field">
            <label>Nama keluarga</label>
            <input type="text" value={familyName} maxLength={60} onChange={(e) => setFamilyName(e.target.value)} placeholder="mis. Keluarga Imantara" />
          </div>
        ) : (
          <>
            <div className="field">
              <label>Kode undangan</label>
              <div className="inline-field">
                <input type="text" value={code} maxLength={8} autoCapitalize="characters"
                  onChange={(e) => { setCode(e.target.value); setPreview(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") lookUpCode(); }}
                  placeholder="mis. K7Q2MZ" />
                <button className="btn-ghost" disabled={busy} onClick={lookUpCode}>Cek</button>
              </div>
            </div>
            {preview && <p className="auth-info">Bergabung ke <strong>{preview.name}</strong>.</p>}
          </>
        )}

        {canPickRole && (
          <div className="field">
            <label>Peranmu</label>
            <div className="choice-row">
              {ROLES.map((r) => {
                const taken = tab === "join" && takenRoles.has(r);
                return (
                  <button key={r} disabled={taken} title={taken ? "Sudah dipakai anggota lain" : ""}
                    className={`choice-btn ${role === r ? "active" : ""}`} onClick={() => setRole(r)}>
                    {ROLE_LABEL[r]}{taken ? " (terisi)" : ""}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {role === "mom" && (
          <div className="field">
            <label>Mode pelacak gizi</label>
            <div className="choice-row">
              {NUTRITION_MODES.map((m) => (
                <button key={m} className={`choice-btn ${mode === m ? "active" : ""}`} onClick={() => setMode(m)}>{MODE_LABEL[m]}</button>
              ))}
            </div>
            {mode === "lactation" && (
              <div className="field" style={{ marginTop: 10 }}>
                <label>Tanggal lahir bayi (opsional)</label>
                <input type="date" value={lactationStart} onChange={(e) => setLactationStart(e.target.value)} />
              </div>
            )}
          </div>
        )}

        <button className="btn-primary" disabled={busy || !role} onClick={submit}>
          {busy ? "Memproses…" : tab === "create" ? "Buat keluarga" : "Gabung"}
        </button>
        {error && <div className="auth-error">{error}</div>}

        <p className="auth-note">
          Ayah dan Anak memakai pelacak gizi reguler (berdasarkan AKG 2019). Mode kehamilan &
          menyusui khusus untuk Ibu, dan bisa diganti kapan saja di Profil.
        </p>
      </div>
    </div>
  );
}
