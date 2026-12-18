# Lists

A user saves search results to a named list and finds them back on the `Lijsten` page, where lists can be created, shared and exported.

## Sub-features

- `list-add` adds a result to a list via the card's `Lijst` action or `Meer acties` → `Toevoegen aan lijst`.
- `list-create` creates a list with `Nieuwe lijst` on `/lists`.
- `list-view` shows a list's documents on `/lists`.
- `list-export` and `list-share` export or share the selected list.

## How to get to it (user POV)

- On a result card, choose `Lijst`, or `Meer acties` and then `Toevoegen aan lijst`.
- Top navigation `Lijsten`, or open `/lists`.

## Driving it with drive.mjs

Preconditions:

- `node doctor.mjs` prints `DOCTOR OK`.
- No journey exists yet; write `journeys/lists.mjs` from these steps.

- **Create.** Open `/lists`, choose `Nieuwe lijst`, name it `Verify-lijst`, save. The list appears in the overview.
- **Add.** Return to `/monitoring/nl`, wait for the count, choose `Lijst` on the first card, pick `Verify-lijst` in the dialog `Toevoegen aan lijst`, confirm. A success toast appears.
- **Read back.** Open `/lists`, select `Verify-lijst`; the recorded card title is listed. Reload the page and check it again (persistence proof).
- **Proof.** Screenshots after create, after add (toast) and after reload of `/lists`.

## Gotchas

- In demo mode lists are stored in `localStorage`, so persistence only holds within one browser session; a new `drive.mjs` run starts empty.
- Seed lists from `src/lib/data/seed/lists.ts` already exist; use a unique name so the assertion cannot pass on seed data.
