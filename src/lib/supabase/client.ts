import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasSupabaseConfig } from "@/lib/supabase/config";

// NOTE: this Supabase project is SHARED with 3 other tools. Beleidsmonitor
// only owns tables prefixed `bm_` in the default `public` schema (see
// supabase/migrations/001_initial.sql). Always query `bm_`-prefixed tables,
// e.g. `.from("bm_documents")`, never generic names like `documents`.
let browserClient: SupabaseClient | undefined;

/** Memoized so the app reuses one GoTrueClient/session per browser tab. */
export function createClient(): SupabaseClient {
  if (!hasSupabaseConfig()) {
    throw new Error(
      "Supabase is not configured. De applicatie draait in demo-modus.",
    );
  }

  if (!browserClient) {
    browserClient = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );
  }

  return browserClient;
}
