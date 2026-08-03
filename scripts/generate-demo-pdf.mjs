// Generates a small, valid, self-contained PDF used as the inline preview
// for seed/demo documents (see `src/lib/data/seed/documents.ts`). Run with
// `node scripts/generate-demo-pdf.mjs` whenever the demo copy changes.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, "..", "public", "demo");
const outFile = join(outDir, "sample-document.pdf");

const lines = [
  "BT",
  "/F2 20 Tf",
  "72 700 Td",
  "(Beleidsmonitor - Demo-document) Tj",
  "/F1 11 Tf",
  "0 -34 Td",
  "(Dit is een voorbeeld-PDF voor de demomodus van de Beleidsmonitor.) Tj",
  "0 -18 Td",
  "(Er is geen live verbinding met de Tweede Kamer of andere bronnen.) Tj",
  "0 -18 Td",
  "(De titel, samenvatting en tekst van dit document zijn voorbeelddata.) Tj",
  "0 -34 Td",
  "(Wil je de echte bijlage bekijken?) Tj",
  "0 -18 Td",
  "(Gebruik de knop 'Bron openen' hierboven, of schakel demomodus uit en) Tj",
  "0 -18 Td",
  "(synchroniseer live data via Beheer > Databronnen.) Tj",
  "ET",
];
const streamContent = lines.join("\n") + "\n";

function toBuffer(str) {
  return Buffer.from(str, "latin1");
}

const objects = [];
objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
objects[2] = "<< /Type /Pages /Kids [3 0 R] /Count 1 >>";
objects[3] =
  "<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /MediaBox [0 0 612 792] /Contents 6 0 R >>";
objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
objects[5] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>";
objects[6] = `<< /Length ${toBuffer(streamContent).length} >>\nstream\n${streamContent}endstream`;

const header = "%PDF-1.4\n";
const chunks = [toBuffer(header)];
const offsets = [0];
let cursor = chunks[0].length;

for (let i = 1; i <= 6; i += 1) {
  offsets[i] = cursor;
  const objBuf = toBuffer(`${i} 0 obj\n${objects[i]}\nendobj\n`);
  chunks.push(objBuf);
  cursor += objBuf.length;
}

const xrefStart = cursor;
let xref = `xref\n0 7\r\n0000000000 65535 f\r\n`;
for (let i = 1; i <= 6; i += 1) {
  xref += `${String(offsets[i]).padStart(10, "0")} 00000 n\r\n`;
}
chunks.push(toBuffer(xref));

const trailer = `trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
chunks.push(toBuffer(trailer));

mkdirSync(outDir, { recursive: true });
writeFileSync(outFile, Buffer.concat(chunks));
console.log(`Demo PDF geschreven naar ${outFile}`);
