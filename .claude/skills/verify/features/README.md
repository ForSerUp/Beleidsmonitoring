# Beleidsmonitor verification map

This directory is the maintained source for verifying the user-facing behavior of the Beleidsmonitor. Read the index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- A verification instance started with `node launch.mjs` (demo mode, port 3100) and `node doctor.mjs` printing `DOCTOR OK`.
- A fresh headless browser per drive (`drive.mjs` starts one), so `localStorage` starts empty and seed data is the only data.
- Never drive an instance that was not started by `launch.mjs`.

## Driving conventions

- Start every recipe with `loginDemo(ctx)` from `journeys/login.mjs`.
- Prefer ARIA labels and visible text over CSS classes or DOM position.
- Read result counts only through `waitForResultCount(page)`.
- The dashboard opens with a default multi-term query and a one-year period; replace the query instead of appending to it.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- Mutation proof is a second read through the UI after reload or navigation.
- `externalRequests` in `result.json` must be empty.
- Record the feature ID and entry point with every artifact.
- Report an unreachable path with the attempted step and the unmet precondition. Do not report it as verified through another path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior, then exactly four H2 sections: `Sub-features`, `How to get to it (user POV)`, `Driving it with drive.mjs`, `Gotchas`.

## Features

- [Demo login and dashboard](./demo-login.md): `login`, landing on the NL dashboard. Journey: `login`.
- [NL search](./nl-search.md): query editing, counts, highlighting, load more. Journey: `nl-search`.
- [Document detail](./document-detail.md): opening a result, text and attachment tabs, back to results. No journey yet.
- [Lists](./lists.md): adding a result to a list and reading it back on `/lists`. No journey yet.
