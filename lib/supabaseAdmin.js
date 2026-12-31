import "server-only";
import { createClient } from "@supabase/supabase-js";

// Service-role client, bypasses RLS: server-only, never expose its results to clients.
export function getSupabaseAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY belum diisi di .env.local / Vercel (lihat README) -- ambil dari " +
      "Supabase dashboard -> Project Settings -> API -> service_role secret."
    );
  }
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
