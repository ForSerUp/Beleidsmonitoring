#!/usr/bin/env node
// Stop the instance that launch.mjs started on this port (by its recorded pid,
// never by process name) and remove its run state. Evidence stays in
// .verify-evidence/. Usage: node cleanup.mjs [--port=3100]
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { isAlive, portArg, readRunState, runDir } from "./lib.mjs";

const port = portArg();
const state = readRunState(port);
if (state?.pid && isAlive(state.pid)) {
  if (process.platform === "win32") {
    execFileSync("taskkill", ["/PID", String(state.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      process.kill(-state.pid, "SIGTERM");
    } catch {
      process.kill(state.pid, "SIGTERM");
    }
  }
  const deadline = Date.now() + 10_000;
  while (isAlive(state.pid) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 300));
  }
  if (isAlive(state.pid)) {
    try {
      process.kill(-state.pid, "SIGKILL");
    } catch {
      process.kill(state.pid, "SIGKILL");
    }
  }
  console.log(`Gestopt: pid ${state.pid} (poort ${port})`);
} else {
  console.log(`Geen levende verificatie-instance op poort ${port}.`);
}
rmSync(runDir(port), { recursive: true, force: true });
console.log("Run-state verwijderd; bewijs blijft in .verify-evidence/.");
