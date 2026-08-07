/**
 * Offline tests for EU sync depth budgets (no network, no DB).
 *
 * Run: npm run test:eu-sync-depth
 */
import assert from "node:assert/strict";
import {
  describeEuSyncDepthLimits,
  getEuDepthTier,
  getEuHardMaxPages,
  getEuHistoricalMaxPages,
  getEuInteractiveMaxPages,
  getEuSourceTierPageBudget,
  resolveEuFetchPages,
  resolveEuStartPage,
} from "../src/lib/eu/history-config.ts";

const saved = { ...process.env };

function resetEnv(): void {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("EU_")) delete process.env[key];
  }
}

function restoreEnv(): void {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("EU_") && !(key in saved)) delete process.env[key];
  }
  Object.assign(process.env, saved);
}

let passed = 0;
function check(name: string, fn: () => void): void {
  resetEnv();
  try {
    fn();
    passed += 1;
    console.log(`  OK  ${name}`);
  } catch (error) {
    console.error(`  FAIL  ${name}`);
    throw error;
  } finally {
    restoreEnv();
  }
}

console.log("=== test-eu-sync-depth ===\n");

check("tiers classify priority / standard / proxy", () => {
  assert.equal(getEuDepthTier("have_your_say"), "priority");
  assert.equal(getEuDepthTier("eur_lex"), "priority");
  assert.equal(getEuDepthTier("ep_open_data"), "priority");
  assert.equal(getEuDepthTier("official_journal"), "standard");
  assert.equal(getEuDepthTier("council_register"), "proxy");
  assert.equal(getEuDepthTier("comitology_register"), "proxy");
});

check("default interactive: priority 15 > standard 10 > proxy 3", () => {
  assert.equal(getEuInteractiveMaxPages(), 15);
  assert.equal(getEuSourceTierPageBudget("have_your_say", "interactive"), 15);
  assert.equal(getEuSourceTierPageBudget("cellar", "interactive"), 15);
  assert.equal(
    getEuSourceTierPageBudget("official_journal", "interactive"),
    10,
  );
  assert.equal(
    getEuSourceTierPageBudget("council_register", "interactive"),
    3,
  );
});

check("default historical: priority 20, standard 12, proxy 5", () => {
  assert.equal(getEuHistoricalMaxPages(), 20);
  assert.equal(getEuSourceTierPageBudget("have_your_say", "historical"), 20);
  assert.equal(
    getEuSourceTierPageBudget("ep_legislative_observatory", "historical"),
    20,
  );
  assert.equal(
    getEuSourceTierPageBudget("delegated_acts_register", "historical"),
    12,
  );
  assert.equal(
    getEuSourceTierPageBudget("comitology_register", "historical"),
    5,
  );
});

check("resolveEuFetchPages: since alone → 1 page", () => {
  assert.equal(
    resolveEuFetchPages({ since: "2026-08-01", sourceId: "have_your_say" }),
    1,
  );
});

check("resolveEuFetchPages: cold interactive uses tier", () => {
  assert.equal(resolveEuFetchPages({ sourceId: "have_your_say" }), 15);
  assert.equal(resolveEuFetchPages({ sourceId: "council_register" }), 3);
  assert.equal(resolveEuFetchPages({ sourceId: "official_journal" }), 10);
});

check("resolveEuFetchPages: historical uses historical tier", () => {
  assert.equal(
    resolveEuFetchPages({ historical: true, sourceId: "eur_lex" }),
    20,
  );
  assert.equal(
    resolveEuFetchPages({ historical: true, sourceId: "council_register" }),
    5,
  );
});

check("explicit maxPages wins but stays hard-capped", () => {
  assert.equal(
    resolveEuFetchPages({ maxPages: 7, sourceId: "have_your_say" }),
    7,
  );
  assert.equal(resolveEuFetchPages({ maxPages: 99 }), getEuHardMaxPages());
});

check("env ceilings clamp tiers", () => {
  process.env.EU_SYNC_INTERACTIVE_MAX_PAGES = "8";
  assert.equal(getEuInteractiveMaxPages(), 8);
  assert.equal(getEuSourceTierPageBudget("have_your_say", "interactive"), 8);
  assert.equal(
    getEuSourceTierPageBudget("council_register", "interactive"),
    3,
  );

  process.env.EU_SYNC_HISTORICAL_MAX_PAGES = "10";
  assert.equal(getEuHistoricalMaxPages(), 10);
  assert.equal(getEuSourceTierPageBudget("cellar", "historical"), 10);

  process.env.EU_SYNC_PROXY_MAX_PAGES = "2";
  assert.equal(
    getEuSourceTierPageBudget("council_register", "interactive"),
    2,
  );
});

check("hard cap env respects ceiling 40", () => {
  process.env.EU_SYNC_HARD_MAX_PAGES = "30";
  assert.equal(getEuHardMaxPages(), 30);
  process.env.EU_SYNC_HARD_MAX_PAGES = "99";
  assert.equal(getEuHardMaxPages(), 40);
});

check("start page for checkpoint resume", () => {
  assert.equal(resolveEuStartPage(undefined), 1);
  assert.equal(resolveEuStartPage({ page: 4 }), 4);
  assert.equal(resolveEuStartPage({ page: 0 }), 1);
});

check("describeEuSyncDepthLimits returns coherent summary", () => {
  const summary = describeEuSyncDepthLimits();
  assert.equal(summary.tierInteractive.priority, 15);
  assert.equal(summary.tierInteractive.proxy, 3);
  assert.equal(summary.tierHistorical.priority, 20);
  assert.ok(summary.historyYears >= 2);
});

console.log(`\n${passed} checks passed.`);
