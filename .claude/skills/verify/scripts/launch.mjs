#!/usr/bin/env node
// Start one demo-mode verification instance of the Beleidsmonitor and wait
// until /login renders the demo button. Usage: node launch.mjs [--port=3100]
import { spawn } from "node:child_process";
import { openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEMO_MARKER,
  REPO_ROOT,
  fetchText,
  isAlive,
  portArg,
  readRunState,
  runDir,
  verificationEnv,
  writeRunState,
} from "./lib.mjs";

const port = portArg();
const existing = readRunState(port);
if (existing && isAlive(existing.pid)) {
  console.error(`Er draait al een verificatie-instance op poort ${port} (pid ${existing.pid}). Gebruik die, of ruim hem op met cleanup.mjs.`);
  process.exit(1);
}

writeRunState(port, { port, pid: null, startedAt: new Date().toISOString() });
const logFile = join(runDir(port), "dev.log");
const out = openSync(logFile, "a");
const nextBin = join(REPO_ROOT, "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, [nextBin, "dev", "-p", String(port)], {
  cwd: REPO_ROOT,
  env: verificationEnv(port),
  detached: process.platform !== "win32",
  stdio: ["ignore", out, out],
  windowsHide: true,
});
child.unref();
writeRunState(port, { port, pid: child.pid, startedAt: new Date().toISOString(), logFile });

const deadline = Date.now() + 180_000;
while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 2000));
  const log = readFileSync(logFile, "utf8");
  if (log.includes("Another next dev server is already running")) {
    console.error(
      "Deze checkout heeft al een draaiende `next dev` (vaak de eigen dev-server van de ontwikkelaar, met live Supabase). Niet die instance gebruiken. Maak een aparte worktree: `git worktree add ../beleidsmonitor-verify HEAD`, daar `npm ci`, en start daar launch.mjs.",
    );
    process.exit(1);
  }
  if (!isAlive(child.pid)) {
    console.error(`next dev is gestopt. Zie ${logFile}`);
    process.exit(1);
  }
  try {
    const { status, text } = await fetchText(`http://localhost:${port}/login`, 90_000);
    if (status === 200 && text.includes(DEMO_MARKER)) {
      console.log(`READY http://localhost:${port} (pid ${child.pid}, log ${logFile})`);
      process.exit(0);
    }
    if (status === 200) {
      console.error("/login antwoordt maar toont geen demo-knop: de instance draait NIET in demomodus. Ruim op en controleer de env.");
      process.exit(1);
    }
  } catch {
    // not up yet
  }
}
console.error(`Niet klaar binnen 180 s. Zie ${logFile}`);
process.exit(1);
