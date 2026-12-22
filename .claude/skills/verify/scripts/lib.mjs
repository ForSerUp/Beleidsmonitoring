// Shared helpers for the Beleidsmonitor verify harness.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(here, "../../../..");
export const RUN_ROOT = join(REPO_ROOT, ".verify-run");
export const EVIDENCE_ROOT = join(REPO_ROOT, ".verify-evidence");
export const DEFAULT_PORT = 3100;
export const DEMO_MARKER = "Doorgaan in demo-modus";

export function argValue(name, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

export function portArg() {
  return Number(argValue("port", process.env.VERIFY_PORT ?? DEFAULT_PORT));
}

export function runDir(port) {
  return join(RUN_ROOT, String(port));
}

export function readRunState(port) {
  const file = join(runDir(port), "state.json");
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8"));
}

export function writeRunState(port, state) {
  mkdirSync(runDir(port), { recursive: true });
  writeFileSync(join(runDir(port), "state.json"), JSON.stringify(state, null, 2));
}

export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Environment for a verification instance: demo mode with seed data, no
 * Supabase, no LLM keys, no client auto-sync. Empty strings are deliberate:
 * Next.js does not let .env.local override variables that are already set,
 * so a developer's .env.local with live Supabase keys cannot leak in.
 */
export function verificationEnv(port) {
  return {
    ...process.env,
    NEXT_PUBLIC_DEMO_MODE: "true",
    NEXT_PUBLIC_SKIP_AUTH: "false",
    NEXT_PUBLIC_AUTO_SYNC: "false",
    NEXT_PUBLIC_SUPABASE_URL: "",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
    OPENAI_API_KEY: "",
    ANTHROPIC_API_KEY: "",
    RESEND_API_KEY: "",
    CRON_SECRET: "",
    ARCHIVE_PIPELINE_ENABLED: "false",
    NEXT_PUBLIC_APP_URL: `http://localhost:${port}`,
    NEXT_TELEMETRY_DISABLED: "1",
  };
}

export async function fetchText(url, timeoutMs = 60_000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  return { status: res.status, text: await res.text() };
}

export function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    process.env.LOCALAPPDATA &&
      join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"),
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);
  const found = candidates.find((p) => existsSync(p));
  if (!found) {
    throw new Error(
      "Geen Chrome/Edge gevonden. Zet CHROME_PATH naar het uitvoerbare bestand.",
    );
  }
  return found;
}

export function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}
