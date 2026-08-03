import { tweedeKamerAdapter } from "../src/lib/sources/tweede-kamer";
import { internetconsultatieAdapter } from "../src/lib/sources/internetconsultatie";
import { officieleBekendmakingenAdapter } from "../src/lib/sources/officiele-bekendmakingen";

async function main() {
  const tk = await tweedeKamerAdapter.fetchDocuments({ page: 1 });
  console.log("TK", tk.length, tk[0]?.title);

  const ic = await internetconsultatieAdapter.fetchDocuments();
  console.log("IC", ic.length, ic[0]?.title);

  const ob = await officieleBekendmakingenAdapter.fetchDocuments({
    dateFrom: "2026-07-01",
    page: 1,
  });
  console.log("OB", ob.length, ob[0]?.title);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
