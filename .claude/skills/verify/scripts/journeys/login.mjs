// Demo login: /login -> "Doorgaan in demo-modus" -> NL dashboard with seed results.
export async function loginDemo(ctx) {
  const { page, baseUrl } = ctx;
  await page.goto(`${baseUrl}/login`, { waitUntil: "networkidle2", timeout: 120_000 });
  ctx.step("login-pagina geopend");
  await ctx.snap("login");
  await page.click('button[type="submit"]');
  await page.waitForFunction(() => location.pathname.startsWith("/monitoring/nl"), {
    timeout: 120_000,
  });
  const resultsText = await waitForResultCount(page);
  ctx.step("NL-dashboard geladen", { resultsText });
  return resultsText;
}

/**
 * Waits until the results list has finished loading (no skeleton cards with
 * `animate-pulse`) and the toolbar text "<n> resultaten" has been stable for
 * 1.5 s, then returns that text. While loading, the toolbar shows "0
 * resultaten" next to skeletons, so reading it earlier gives a false zero.
 */
export async function waitForResultCount(page) {
  const handle = await page.waitForFunction(
    () => {
      const read = () => {
        const p = [...document.querySelectorAll("p")].find((el) =>
          /\d[\d.]*\s*(\/\s*[\d.]+\s*)?resultat(en)?\b|\d\s+resultaat\b/.test(el.textContent ?? ""),
        );
        return p ? p.textContent.replace(/\s+/g, " ").trim() : null;
      };
      const text = read();
      const loading = document.querySelector("main .animate-pulse, .animate-pulse");
      const w = window;
      if (!text || loading) {
        w.__verifyCount = null;
        return false;
      }
      if (w.__verifyCount?.text !== text) {
        w.__verifyCount = { text, since: Date.now() };
        return false;
      }
      return Date.now() - w.__verifyCount.since >= 1500 ? text : false;
    },
    { timeout: 120_000, polling: 250 },
  );
  return handle.jsonValue();
}

export function firstNumber(text) {
  return Number((text.match(/\d[\d.]*/)?.[0] ?? "0").replace(/\./g, ""));
}

export default async function login(ctx) {
  const resultsText = await loginDemo(ctx);
  ctx.expect(firstNumber(resultsText) > 0, `dashboard toont resultaten (kreeg "${resultsText}")`);
  await ctx.snap("dashboard");
}
