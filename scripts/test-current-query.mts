import { fetchCellarDocuments } from "../src/lib/sources/eu/cellar-sparql";

async function main() {
  for (const source of ["eur_lex", "official_journal", "cellar"] as const) {
    const docs = await fetchCellarDocuments({
      source,
      dateFrom: "2026-07-01",
      limit: 3,
    });
    console.log(`\n=== ${source} ===`);
    for (const d of docs) {
      console.log({
        title: d.title?.slice(0, 80),
        titleEn: d.titleEn?.slice(0, 80),
        titleNl: d.titleNl?.slice(0, 40),
        celex: d.celexNumber,
        pdf: d.metadata.pdfUrl,
      });
    }
  }
}

main().catch(console.error);
