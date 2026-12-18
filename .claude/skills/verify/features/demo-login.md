# Demo login and dashboard

In demo mode a user signs in with one click and lands on the Dutch monitoring dashboard, which lists seed documents for the default query and period.

## Sub-features

- `login-demo` signs in with the prefilled demo account.
- `login-redirect` `/` redirects to `/monitoring/nl` (or `/monitoring/eu` when EU was the last area).
- `dashboard-load` shows result cards and a `<n> resultaten` count after loading.
- `demo-banner` shows the banner `Demonstratiemodus actief`.

## How to get to it (user POV)

- Open `/login` and choose `Doorgaan in demo-modus`.
- Open `/` while signed in.

## Driving it with drive.mjs

Preconditions:

- `node doctor.mjs` prints `DOCTOR OK`.

- **Sign in.** Choose the demo button. Run `node drive.mjs login`. The URL becomes `/monitoring/nl`.
- **Dashboard loads.** Wait for the count. `result.json` step `NL-dashboard geladen` holds `resultsText` greater than zero (19 with the seed data of December 2026).
- **Proof.** `01-login.png` shows the demo button; `02-dashboard.png` shows result cards, the demo banner and the count.

## Gotchas

- The toolbar says `0 resultaten` while skeleton cards are loading. Reading it before `waitForResultCount` returns gives a false zero.
- The default period is the last year relative to today. Seed documents dated outside that window drop out as time passes, so the count shrinks over the months; assert `> 0`, not an exact number.
- The first page load compiles the route and can take up to a minute.
