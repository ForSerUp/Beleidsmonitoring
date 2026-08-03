// One-off diagnostic: verifies Next.js-style env loading (.env + .env.local)
// resolves Supabase config correctly, without ever printing secret values.
import pkg from "@next/env";
const { loadEnvConfig } = pkg;

const projectDir = process.cwd();
loadEnvConfig(projectDir, true);

function mask(name) {
  const v = process.env[name];
  return v && v.length > 0 ? "set" : "empty";
}

// Mirrors src/lib/supabase/config.ts logic exactly.
function isDemoMode() {
  const forced = process.env.NEXT_PUBLIC_DEMO_MODE;
  if (forced === "true") return true;
  if (forced === "false") return false;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return !url || !key;
}

function hasSupabaseConfig() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

function isAuthSkipped() {
  return process.env.NEXT_PUBLIC_SKIP_AUTH === "true";
}

function isGuestLiveMode() {
  return isAuthSkipped() && !isDemoMode();
}

function usesLocalCatalog() {
  return isDemoMode() || isGuestLiveMode();
}

function isEuDemoSeedEnabled() {
  if (process.env.NEXT_PUBLIC_EU_DEMO_SEED === "true") return true;
  return isDemoMode();
}

console.log("NEXT_PUBLIC_SUPABASE_URL=" + mask("NEXT_PUBLIC_SUPABASE_URL"));
console.log("NEXT_PUBLIC_SUPABASE_ANON_KEY=" + mask("NEXT_PUBLIC_SUPABASE_ANON_KEY"));
console.log("SUPABASE_SERVICE_ROLE_KEY=" + mask("SUPABASE_SERVICE_ROLE_KEY"));
console.log("NEXT_PUBLIC_DEMO_MODE(raw)=" + JSON.stringify(process.env.NEXT_PUBLIC_DEMO_MODE ?? null));
console.log("NEXT_PUBLIC_SKIP_AUTH(raw)=" + JSON.stringify(process.env.NEXT_PUBLIC_SKIP_AUTH ?? null));
console.log("NEXT_PUBLIC_EU_DEMO_SEED(raw)=" + JSON.stringify(process.env.NEXT_PUBLIC_EU_DEMO_SEED ?? null));
console.log("hasSupabaseConfig() =>", hasSupabaseConfig());
console.log("isDemoMode()        =>", isDemoMode());
console.log("isAuthSkipped()     =>", isAuthSkipped());
console.log("isGuestLiveMode()   =>", isGuestLiveMode());
console.log("usesLocalCatalog()  =>", usesLocalCatalog());
console.log("isEuDemoSeedEnabled() =>", isEuDemoSeedEnabled());

const mode = isDemoMode()
  ? "demo (seed data)"
  : isGuestLiveMode()
    ? "guest live (echte bronnen, geen auth)"
    : isAuthSkipped()
      ? "auth skipped (onverwacht — geen demo)"
      : "supabase live (account + database)";
console.log("MODE =>", mode);
