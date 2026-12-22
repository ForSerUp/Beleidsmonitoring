#!/usr/bin/env node
// Drive one journey in headless Chrome against a running verification
// instance and write evidence to .verify-evidence/<stamp>-<journey>/.
// Usage: node drive.mjs <journey> [--port=3100] [--headful]
//   journeys: see ./journeys/*.mjs (file name without extension)
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { EVIDENCE_ROOT, findChrome, portArg, stamp } from "./lib.mjs";

const journeyName = process.argv[2];
if (!journeyName || journeyName.startsWith("--")) {
  console.error("Gebruik: node drive.mjs <journey> [--port=3100]");
  process.exit(2);
}
const { default: journey } = await import(`./journeys/${journeyName}.mjs`);

const port = portArg();
const baseUrl = `http://localhost:${port}`;
const outDir = join(EVIDENCE_ROOT, `${stamp()}-${journeyName}`);
mkdirSync(outDir, { recursive: true });

const steps = [];
const external = [];
const consoleErrors = [];
let shot = 0;

const browser = await puppeteer.launch({
  executablePath: findChrome(),
  headless: !process.argv.includes("--headful"),
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 900 });
page.on("request", (req) => {
  const url = req.url();
  if (!url.startsWith(baseUrl) && !url.startsWith("data:") && !url.startsWith("blob:")) {
    external.push(`${req.method()} ${url}`);
  }
});
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});
page.on("pageerror", (err) => consoleErrors.push(`pageerror: ${err.message}`));

const ctx = {
  page,
  baseUrl,
  async snap(name) {
    shot += 1;
    const file = `${String(shot).padStart(2, "0")}-${name}.png`;
    await page.screenshot({ path: join(outDir, file), fullPage: true });
    return file;
  },
  step(label, data = {}) {
    steps.push({ label, at: new Date().toISOString(), url: page.url(), ...data });
    console.log(`- ${label}${Object.keys(data).length ? ` ${JSON.stringify(data)}` : ""}`);
  },
  expect(condition, message) {
    if (!condition) throw new Error(`Verwachting faalt: ${message}`);
  },
};

let ok = false;
let error = null;
try {
  await journey(ctx);
  ok = true;
} catch (e) {
  error = e.message;
  try {
    await ctx.snap("failure");
  } catch {}
}
await browser.close();

const result = { journey: journeyName, ok, error, baseUrl, steps, externalRequests: external, consoleErrors };
writeFileSync(join(outDir, "result.json"), JSON.stringify(result, null, 2));
console.log(`${ok ? "PASS" : "FAIL"} ${journeyName} -> ${outDir}`);
if (error) console.log(`  ${error}`);
if (external.length) console.log(`  ${external.length} externe requests (zie result.json)`);
process.exit(ok ? 0 : 1);
