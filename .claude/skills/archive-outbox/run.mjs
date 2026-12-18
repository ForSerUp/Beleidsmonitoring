#!/usr/bin/env node
// Model-check the archive extract outbox (model/ExtractOutbox.tla) with TLC.
// Usage (from the repo root): node .claude/skills/archive-outbox/run.mjs
// Needs Java 11+ on PATH. Downloads tla2tools.jar v1.8.0 into tools/ once.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..", "..");
const modelDir = join(here, "model");
const jar = join(here, "tools", "tla2tools.jar");
const JAR_URL = "https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar";

// Keep in step with SKILL.md "Coverage record".
const SYNC_COMMIT = "010dcbe90e5163dec238912f506b4d53813a3fed";
const COVERED = [
  "src/lib/archive/jobs/extract-text.ts",
  "src/lib/archive/persist.ts",
  "src/lib/supabase/sync-documents.ts",
  "supabase/migrations/009_outbox_integrity.sql",
];
// Expected result per scenario. "pass" = every property holds; "violation"
// = a known open finding listed in SKILL.md. Change an entry only after
// confirming the code really changed that behavior.
const EXPECTED = {
  Baseline: "pass",
  PersistFails: "pass",
  OtherEventTypes: "pass",
  WorkerCrash: "pass",
  SlowWorkerLease: "pass",
};

if (!existsSync(jar)) {
  mkdirSync(dirname(jar), { recursive: true });
  console.log(`tla2tools.jar ophalen: ${JAR_URL}`);
  const res = await fetch(JAR_URL);
  if (!res.ok) throw new Error(`Download mislukt: HTTP ${res.status}`);
  writeFileSync(jar, Buffer.from(await res.arrayBuffer()));
}

const java = spawnSync("java", ["-version"], { encoding: "utf8" });
if (java.error) {
  console.error("Java niet gevonden. Installeer Java 11+ (bijv. Temurin) en zet `java` op PATH.");
  process.exit(2);
}

let drift = "";
try {
  drift = execFileSync("git", ["diff", "--stat", SYNC_COMMIT, "HEAD", "--", ...COVERED], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();
  const dirty = execFileSync("git", ["status", "--porcelain", "--", ...COVERED], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();
  if (dirty) drift = [drift, "(niet gecommit)", dirty].filter(Boolean).join("\n");
} catch {
  drift = "(git diff mislukt; controleer handmatig)";
}

let allAsExpected = true;
for (const [scenario, expected] of Object.entries(EXPECTED)) {
  const meta = mkdtempSync(join(tmpdir(), `tlc-${scenario}-`));
  const run = spawnSync(
    "java",
    ["-XX:+UseParallelGC", "-cp", jar, "tlc2.TLC", "-noGenerateSpecTE", "-config", `${scenario}.cfg`,
      "-workers", "auto", "-metadir", meta, "ExtractOutbox.tla"],
    { cwd: modelDir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const out = `${run.stdout}${run.stderr}`;
  const actual = /No error has been found/.test(out)
    ? "pass"
    : /Invariant \w+ is violated|Temporal propert(y|ies) \w* ?was violated|Temporal properties were violated/.test(out)
      ? "violation"
      : "error";
  const ok = actual === expected;
  allAsExpected &&= ok;
  console.log(`${ok ? "OK  " : "AFW "} ${scenario}: ${actual} (verwacht: ${expected})`);
  if (!ok || actual === "violation") {
    writeFileSync(join(modelDir, `${scenario}.out.txt`), out);
    console.log(`      volledige TLC-uitvoer: model/${scenario}.out.txt`);
  }
}

console.log(
  drift
    ? `\nGedekte code is veranderd sinds ${SYNC_COMMIT.slice(0, 7)}:\n${drift}\nControleer of het model nog klopt (zie SKILL.md) voordat je deze uitslag vertrouwt.`
    : `\nGedekte code ongewijzigd sinds ${SYNC_COMMIT.slice(0, 7)}.`,
);
console.log(allAsExpected ? "RESULTAAT: zoals verwacht" : "RESULTAAT: AFWIJKING, zie SKILL.md");
process.exit(allAsExpected ? 0 : 1);
