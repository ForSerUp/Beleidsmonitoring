/**
 * Browser-safe stub for the `pdf-parse` package.
 *
 * PDF-tekstextractie (`enrichDocumentWithResourceText` in
 * `tweede-kamer-resource.ts`) draait uitsluitend server-side. Sommige
 * clientcomponenten importeren dat bestand echter transitief, waardoor
 * Turbopack ook probeert `pdf-parse` naar de browser te bundelen — en dat
 * pakket doet zelf `require("fs"/"http"/"https")`, wat niet in de browser kan.
 *
 * Deze stub wordt via `turbopack.resolveAlias` (zie `next.config.ts`) alleen
 * voor de browser-omgeving ingeladen in plaats van de echte module, zodat de
 * clientbundel bouwt. Hij wordt in de praktijk nooit aangeroepen: de aanroep
 * in `tweede-kamer-resource.ts` loopt alleen op de server.
 */
export default async function pdfParseBrowserStub(): Promise<never> {
  throw new Error(
    "pdf-parse is niet beschikbaar in de browser; tekstextractie gebeurt alleen server-side.",
  );
}
