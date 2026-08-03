import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { hasSupabaseConfig } from "@/lib/supabase/config";

/**
 * Service-role client for server jobs (cron) that have no user session.
 * Bypasses RLS — only use for trusted server-side catalog writes to `bm_*`.
 * Returns null when SUPABASE_SERVICE_ROLE_KEY is unset.
 */
export function createServiceClient(): SupabaseClient | null {
  if (!hasSupabaseConfig()) return null;

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!serviceKey) return null;

  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    serviceKey,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  );
}
