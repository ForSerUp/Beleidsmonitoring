# Document detail

A user opens a search result and reads it on its own page, with the document title, metadata, a `Tekst` and `Bijlage` tab, and a way back to the result list.

## Sub-features

- `detail-open` opens `/documents/<id>?from=search&q=<query>` from a result title.
- `detail-heading` shows the document title as the page `h1`.
- `detail-tabs` switches between the text and attachment tabs.
- `detail-read` marks the document as read (the card is dimmed on return).

## How to get to it (user POV)

- Click a result title (`article h3 button`) on `/monitoring/nl`.

## Driving it with drive.mjs

Preconditions:

- `node doctor.mjs` prints `DOCTOR OK`.
- No journey exists yet; write `journeys/document-detail.mjs` from these steps.

- **Open.** After `loginDemo(ctx)`, record the first title from `article h3 button`, click it, wait for the URL to match `/documents/`. The `h1` text equals the recorded title.
- **Tabs.** Click the tab with text `Bijlage`, then `Tekst`; each shows its panel. Screenshot both.
- **Read state.** Go back (`page.goBack()`), wait for the count, and check that the first card now has the dimmed read style (class `opacity-75` on its `article`).
- **Proof.** Screenshots of the detail page with both tabs and of the dimmed card after returning.

## Gotchas

- The `Bijlage` tab may fetch `/api/documents/pdf` or `/api/documents/html` for the seed file `public/demo/sample-document.pdf`; a request to any other host shows up in `externalRequests` and must be reported.
- Read state lives in `localStorage` and resets with each fresh browser.
