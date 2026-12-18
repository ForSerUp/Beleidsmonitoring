# NL search

A user edits the search query on the NL dashboard, runs it with Enter or `Zoeken`, and sees a narrowed, highlighted result list with a count and a `Meer laden` button.

## Sub-features

- `search-edit` opens the query editor from the collapsed search panel.
- `search-run` runs the query with Enter or the `Zoeken` button.
- `search-count` updates the `<n> resultaten` count.
- `search-highlight` highlights matched terms in card summaries.
- `search-more` loads further results with `Meer laden` (`10 van <n> geladen`).
- `search-help` opens search help via `Zoekhulp openen`.

## How to get to it (user POV)

- On `/monitoring/nl`, click the search panel (text `klik om te bewerken`) or its `Bewerken` button, type, press Enter.
- Same panel, then the `Zoeken` button.

## Driving it with drive.mjs

Preconditions:

- `node doctor.mjs` prints `DOCTOR OK`.

- **Run the journey.** Run `node drive.mjs nl-search` (term from `VERIFY_SEARCH_TERM`, default `biodiversiteit`). It signs in, records the default count, replaces the query and presses Enter.
- **Narrowed results.** Step `resultaten na zoeken` holds `before`, `after` (after ≤ before, after > 0) and the first five titles. With the December 2026 seed: 19 before, 11 after.
- **Proof.** `03-na-zoeken.png` shows the query `biodiversiteit`, `1 zoektermen`, the count, highlighted terms and `10 van 11 geladen` with `Meer laden`.
- **Not yet driven:** `search-more` and `search-help`. Add steps that click `Meer laden` and assert the card count grows, and that click `[aria-label="Zoekhulp openen"]` and assert the dialog title.

## Gotchas

- In demo mode search runs on the local cache; the notice `Archive search uit … lokale cache (max ~3000)` is expected. Archive FTS is not covered here.
- Search expands and stems terms, so a card can match without the literal term in its title. Do not assert the literal term on every card.
- Triple-click the textarea before typing; otherwise the term is appended to the default ten-term query.
