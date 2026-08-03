import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { hasSupabaseConfig } from "@/lib/supabase/config";

// NOTE: this Supabase project is SHARED with 3 other tools. Beleidsmonitor
// only owns tables prefixed `bm_` in the default `public` schema (see
// supabase/migrations/001_initial.sql). Always query `bm_`-prefixed tables,
// e.g. `.from("bm_documents")`, never generic names like `documents`.
export async function createClient() {
  if (!hasSupabaseConfig()) {
    throw new Error(
      "Supabase is not configured. De applicatie draait in demo-modus.",
    );
  }

  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            // Called from a Server Component; middleware can refresh sessions.
          }
        },
      },
    },
  );
}
