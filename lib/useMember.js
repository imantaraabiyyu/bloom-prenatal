"use client";
import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { getSupabaseClient } from "@/lib/supabaseClient";
import { resolveMenu, redirectForPath, effectiveMode } from "@/lib/family";

// Gating: no session → /login, no family → /onboarding, page not in menu → first allowed.
export function useMember({ requireFamily = true } = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const supabase = useMemo(() => {
    try { return getSupabaseClient(); } catch (e) { return null; }
  }, []);
  const [state, setState] = useState({ loading: true });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!supabase) { router.replace("/login"); return; }
    let cancelled = false;
    (async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const user = sessionData?.session?.user;
      if (!user) { router.replace("/login"); return; }

      let { data: profile } = await supabase.from("profiles").select("*").eq("user_id", user.id).maybeSingle();
      if (!profile) {
        const { data: created } = await supabase.from("profiles").insert({ user_id: user.id }).select().maybeSingle();
        profile = created;
      }
      const { data: membership } = await supabase
        .from("family_members")
        .select("role, family_id, families(id, name, invite_code, owner_id)")
        .eq("user_id", user.id)
        .maybeSingle();
      if (cancelled) return;

      const role = membership?.role || null;
      const family = membership?.families || null;
      if (requireFamily && !membership) { router.replace("/onboarding"); return; }

      const menu = resolveMenu(role, profile?.menu_prefs);
      const redirect = membership ? redirectForPath(pathname, menu) : null;
      if (redirect) { router.replace(redirect); return; }

      setState({
        loading: false,
        user,
        profile,
        role,
        family,
        isOwner: !!family && family.owner_id === user.id,
        menu,
        mode: effectiveMode(role, profile?.nutrition_mode),
      });
    })();
    return () => { cancelled = true; };
  }, [supabase, router, pathname, requireFamily, reloadKey]);

  return { ...state, supabase, reload: () => setReloadKey((k) => k + 1) };
}
