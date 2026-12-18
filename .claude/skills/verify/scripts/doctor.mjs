#!/usr/bin/env node
// Read-only check: is the verification instance on this port ours, alive,
// in demo mode, and free of Supabase config? Usage: node doctor.mjs [--port=3100]
import { DEMO_MARKER, fetchText, isAlive, portArg, readRunState } from "./lib.mjs";

const port = portArg();
const checks = [];
const state = readRunState(port);
checks.push(["state-bestand van launch.mjs aanwezig", Boolean(state?.pid)]);
checks.push(["proces leeft", Boolean(state?.pid && isAlive(state.pid))]);

let html = "";
try {
  const res = await fetchText(`http://localhost:${port}/login`, 90_000);
  html = res.text;
  checks.push(["/login geeft HTTP 200", res.status === 200]);
} catch (e) {
  checks.push([`/login bereikbaar (${e.message})`, false]);
}
checks.push(["demomodus actief (demo-knop zichtbaar)", html.includes(DEMO_MARKER)]);
checks.push(["geen Supabase-URL in de pagina", !/supabase\.co/i.test(html)]);

let ok = true;
for (const [label, pass] of checks) {
  console.log(`${pass ? "OK  " : "FOUT"} ${label}`);
  ok &&= pass;
}
console.log(ok ? "DOCTOR OK" : "DOCTOR FOUT: niet besturen; ruim op en start opnieuw.");
process.exit(ok ? 0 : 1);
