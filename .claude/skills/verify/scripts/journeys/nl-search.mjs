// NL search: log in (dashboard opens with a default multi-term query), replace
// the query with one seed term, and check that results appear and the count
// does not grow. Search uses expansion/stemming, so cards are not required to
// contain the literal term; the titles are recorded in result.json instead.
import { firstNumber, loginDemo, waitForResultCount } from "./login.mjs";

const TERM = process.env.VERIFY_SEARCH_TERM ?? "biodiversiteit";

export default async function nlSearch(ctx) {
  const { page } = ctx;
  const before = await loginDemo(ctx);
  await ctx.snap("voor-zoeken");

  // Collapsed search panel is a button with "Klik om te zoeken" / "Bewerken".
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find((b) =>
      /Klik om te zoeken|klik om te bewerken/.test(b.textContent ?? ""),
    );
    btn?.click();
  });
  const box = await page.waitForSelector('textarea[aria-label="Zoekopdracht"]', { timeout: 30_000 });
  await box.click({ clickCount: 3 });
  await box.type(TERM);
  await page.keyboard.press("Enter");
  ctx.step("zoekopdracht uitgevoerd", { term: TERM });

  await page.waitForFunction(
    (prev) => {
      const p = [...document.querySelectorAll("p")].find((el) => /resulta/.test(el.textContent ?? ""));
      return p && p.textContent.replace(/\s+/g, " ").trim() !== prev;
    },
    { timeout: 30_000 },
    before,
  ).catch(() => {});
  const after = await waitForResultCount(page);
  const cards = await page.$$eval("article", (els) =>
    els.map((el) => el.textContent.replace(/\s+/g, " ").trim().slice(0, 400)),
  );
  const titles = await page.$$eval("article h3 button", (els) => els.map((el) => el.textContent.trim()));
  ctx.step("resultaten na zoeken", { before, after, cards: cards.length, titles: titles.slice(0, 5) });
  await ctx.snap("na-zoeken");

  ctx.expect(firstNumber(after) > 0, `zoeken op "${TERM}" levert resultaten (kreeg "${after}")`);
  ctx.expect(firstNumber(after) <= firstNumber(before), `aantal na zoeken (${after}) is niet groter dan ervoor (${before})`);
  ctx.expect(cards.length > 0, "er staan resultaatkaarten op de pagina");
}
