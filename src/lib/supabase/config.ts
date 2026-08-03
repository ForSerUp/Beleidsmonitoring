export function isDemoMode(): boolean {
  const forced = process.env.NEXT_PUBLIC_DEMO_MODE;
  if (forced === "true") return true;
  if (forced === "false") return false;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return !url || !key;
}

/** Bypass Supabase Auth — guest session, no /login redirect. */
export function isAuthSkipped(): boolean {
  return process.env.NEXT_PUBLIC_SKIP_AUTH === "true";
}

/** Live NL sources via sync, no seed data, no registration. */
export function isGuestLiveMode(): boolean {
  return isAuthSkipped() && !isDemoMode();
}

/** In-memory / localStorage catalog (demo seed or guest live sync). */
export function usesLocalCatalog(): boolean {
  return isDemoMode() || isGuestLiveMode();
}

/** EU demo seed is off in live mode unless explicitly opted in. */
export function isEuDemoSeedEnabled(): boolean {
  if (process.env.NEXT_PUBLIC_EU_DEMO_SEED === "true") return true;
  return isDemoMode();
}

export function hasSupabaseConfig(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}
