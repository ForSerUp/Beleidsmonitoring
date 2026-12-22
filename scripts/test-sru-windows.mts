/**
 * Checks the SRU queries the OEP and BWB adapters send for a backfill window:
 * both bounds present, and OEP limited to the in-scope publication names.
 * No network: fetch is replaced by a recorder that returns an empty result.
 * Usage: npx tsx scripts/test-sru-windows.mts
 */
import { officieleBekendmakingenAdapter } from "@/lib/sources/officiele-bekendmakingen";
import { bwbAdapter } from "@/lib/sources/bwb";

const EMPTY = "<searchRetrieveResponse><numberOfRecords>0</numberOfRecords><records/></searchRetrieveResponse>";
const DIAGNOSTIC =
  "<searchRetrieveResponse><numberOfRecords>0</numberOfRecords><diagnostics><diagnostic><uri>info:srw/diagnostic/1/16</uri><message>Unsupported index</message></diagnostic></diagnostics></searchRetrieveResponse>";
let responseBody = EMPTY;
const requested: string[] = [];
globalThis.fetch = (async (input: string | URL | Request) => {
  requested.push(String(input instanceof Request ? input.url : input));
  return new Response(responseBody, { status: 200, headers: { "content-type": "text/xml" } });
}) as typeof fetch;

let failures = 0;
function check(label: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${ok ? "" : ` -> ${JSON.stringify(detail)}`}`);
  if (!ok) failures += 1;
}
function lastQuery(): string {
  const url = new URL(requested.at(-1) ?? "http://none");
  return url.searchParams.get("query") ?? "";
}

const window = { page: 1, dateFrom: "2024-08-01", dateTo: "2024-08-31" };

await officieleBekendmakingenAdapter.fetchDocuments(window);
const oep = lastQuery();
check("OEP: ondergrens van het venster", oep.includes("dt.modified>=2024-08-01"), oep);
check("OEP: bovengrens van het venster", oep.includes("dt.modified<=2024-08-31"), oep);
for (const name of ["Staatsblad", "Staatscourant", "Tractatenblad"]) {
  check(`OEP: ${name} in scope`, oep.includes(`w.publicatienaam=="${name}"`), oep);
}
check("OEP: decentrale bladen niet in scope", !/Gemeenteblad|Provinciaal blad|Waterschapsblad/.test(oep), oep);

await bwbAdapter.fetchDocuments(window);
const bwb = lastQuery();
check("BWB: ondergrens van het venster", bwb.includes("dcterms.modified>=2024-08-01"), bwb);
check("BWB: bovengrens van het venster", bwb.includes("dcterms.modified<=2024-08-31"), bwb);

await bwbAdapter.fetchDocuments({ page: 1, dateFrom: "2024-08-01" });
check("BWB incrementeel (geen dateTo): geen bovengrens", !lastQuery().includes("<="), lastQuery());

process.env.OEP_PUBLICATIENAMEN = " , ";
await officieleBekendmakingenAdapter.fetchDocuments(window);
check("OEP: lege OEP_PUBLICATIENAMEN valt terug op de standaardlijst", lastQuery().includes('w.publicatienaam=="Staatsblad"'), lastQuery());
delete process.env.OEP_PUBLICATIENAMEN;

responseBody = DIAGNOSTIC;
for (const [name, adapter] of [["OEP", officieleBekendmakingenAdapter], ["BWB", bwbAdapter]] as const) {
  let threw = false;
  try {
    await adapter.fetchDocuments(window);
  } catch {
    threw = true;
  }
  check(`${name}: afgewezen query (SRU diagnostics) geeft een fout, geen stille 0`, threw);
}

responseBody =
  "<searchRetrieveResponse><numberOfRecords>0</numberOfRecords><diagnostics><diagnostic><uri>info:srw/diagnostic/1/61</uri><message>First record position out of range</message></diagnostic></diagnostics></searchRetrieveResponse>";
for (const [name, adapter] of [["OEP", officieleBekendmakingenAdapter], ["BWB", bwbAdapter]] as const) {
  let docs: unknown[] | null = null;
  try {
    docs = await adapter.fetchDocuments({ ...window, page: 2 });
  } catch {
    docs = null;
  }
  check(`${name}: pagina voorbij het einde (diagnostic 61) is een lege pagina, geen fout`, Array.isArray(docs) && docs.length === 0, docs);
}

console.log(failures === 0 ? "\nALLE CHECKS GESLAAGD" : `\n${failures} CHECK(S) GEFAALD`);
process.exit(failures === 0 ? 0 : 1);
