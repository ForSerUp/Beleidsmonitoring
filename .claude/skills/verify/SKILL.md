---
name: verify
description: Drive the Beleidsmonitor web app (Next.js, NL/EU policy-monitoring UI) in headless Chrome in demo mode and capture proof of user-visible behavior. Use after any change to pages, components, search, filters, lists or document views, and before claiming a UI change works. Not for archive backfill, sync or Supabase behavior: demo mode has no database and no live sources.
---

# Verify the Beleidsmonitor

All helpers live in `.claude/skills/verify/scripts/` and are plain Node (no shell syntax), so they run on Linux, macOS and Windows. Run them from that directory. Paths below are relative to it.

What a verification instance is: `next dev` on port 3100 (override with `--port=` or `VERIFY_PORT`) with `NEXT_PUBLIC_DEMO_MODE=true`, seed data from `src/lib/data/seed/`, client auto-sync off, and Supabase, LLM, mail and cron variables forced to empty strings. Empty strings win over a developer's `.env.local`, so the shared Supabase project (it is shared with other internal tools) and live government APIs are never touched. Never point a journey at a developer's own dev server: it runs with live Supabase keys.

## Setup (once per checkout)

```
npm ci                      # at the repo root: app dependencies
npm ci --prefix .claude/skills/verify/scripts   # harness: puppeteer-core, no browser download
```

The harness uses an installed Chrome (or Edge). It searches the usual Linux, macOS and Windows install paths; set `CHROME_PATH` if yours is elsewhere.

## Launch

```
node launch.mjs [--port=3100]
```

Ready when it prints `READY http://localhost:3100 (pid …)`. That line is only printed after `/login` returns 200 and shows the button `Doorgaan in demo-modus`, which proves demo mode. First compile takes 10–60 s. The server log is `<repo>/.verify-run/<port>/dev.log`.

Exit 1 with "Another next dev server is already running": the checkout already has a `next dev` (Next allows one per checkout). Do not reuse it. Make a worktree and verify there: `git worktree add ../beleidsmonitor-verify HEAD`, then `npm ci` and the setup step in that worktree.

## Doctor

```
node doctor.mjs [--port=3100]
```

Read-only. Prints `DOCTOR OK` only if the instance was started by `launch.mjs` (state file present), its pid is alive, `/login` returns 200, the demo button is shown and the page holds no Supabase URL. Run it first whenever anything looks off; on `DOCTOR FOUT` run cleanup and launch again.

## Drive

```
node drive.mjs <journey> [--port=3100] [--headful]
```

A journey is `scripts/journeys/<journey>.mjs` exporting `default async (ctx)`. `ctx` gives `page` (puppeteer), `baseUrl`, `snap(name)` for a numbered full-page screenshot, `step(label, data)` for the step log and `expect(cond, message)` to fail the run. Shared steps live in `journeys/login.mjs`: `loginDemo(ctx)` and `waitForResultCount(page)`.

Existing journeys:

- `login`: demo login reaches `/monitoring/nl` with more than zero results.
- `nl-search`: replaces the default query with `biodiversiteit` (override with `VERIFY_SEARCH_TERM`), expects results and a count that does not grow.

Stable handles in this app: the login submit button is `button[type="submit"]`; the collapsed search panel is a button whose text contains `Klik om te zoeken` or `klik om te bewerken`; the query box is `textarea[aria-label="Zoekopdracht"]` (Enter runs the search); result cards are `article` with the title in `article h3 button`; the toolbar count is a `<p>` reading `<n> resultaten`; the per-card menu is `[aria-label="Meer acties"]`; the NL/EU switch is `[aria-label="Monitoringsgebied"]`. Always read the count through `waitForResultCount`: while loading, the toolbar already says `0 resultaten` next to skeleton cards.

To cover a feature with no journey yet, write one in `journeys/` from the recipe in `features/<feature>.md`. Keep its assertions on what a user sees.

## Evidence

Each drive writes `<repo>/.verify-evidence/<timestamp>-<journey>/`: numbered screenshots (`01-login.png`, …, `NN-failure.png` on failure) and `result.json` with `ok`, `error`, every step with its URL and data, `externalRequests` (every page request not to the instance) and `consoleErrors`.

Proof standards:

- Drive the real user path (clicks, typing, Enter). No test-only routes, no `localStorage` edits, no calling app functions from `page.evaluate` except to read the DOM or click a control a user can click.
- Capture the action and the resulting state: a screenshot before and after, plus the asserted values in `step` data.
- Side effects in demo mode live in the browser's `localStorage` (lists, read state, monitors). Prove a mutation by reloading or navigating away and reading it back through the UI.
- `externalRequests` must be empty. A non-empty list means demo mode leaked to a live source or CDN; report it, do not ignore it.
- Report each verified feature by its ID from `features/` and the entry point used. A feature with an entry point you did not drive is not verified through that entry point.

## Cleanup

```
node cleanup.mjs [--port=3100]
```

Stops only the pid recorded by `launch.mjs` (its whole process group, or `taskkill /T` on Windows) and removes `<repo>/.verify-run/<port>/`. It never touches `.verify-evidence/`. Run it after every run, failed runs included. `.verify-run/`, `.verify-evidence/` and the harness `node_modules/` are in `.gitignore`.

## Limits of demo mode

Demo mode proves the UI against seed data. It does not exercise: Supabase persistence and auth, archive full-text search (the dashboard shows "Archive search uit … lokale cache"), source sync, the archive backfill, extraction and outbox jobs, cron, the assistant's LLM calls or mail. Verify those with the archive scripts in `scripts/` against a separate test Supabase project, never against the shared one.
