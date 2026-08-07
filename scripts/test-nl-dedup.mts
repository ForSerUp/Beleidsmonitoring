/**
 * Unit/contract tests for Fase C NL quality helpers.
 *
 * Run: npx tsx scripts/test-nl-dedup.mts
 *
 * Live KOOP probes are optional (set RUN_LIVE_KOOP=1). Secrets not required.
 */
import {
  attachNlIdentifiersToDocument,
  extractNlIdentifiers,
  findNlCrossWalkLinks,
  preferCanonicalDocument,
} from "../src/lib/sources/nl-dedup";
import {
  mapDocumentType,
  mapOrganisation,
} from "../src/lib/sources/normalize";
import {
  buildRijksoverheidQuery,
  isRijkMinistryCreator,
  RIJK_MINISTRY_CREATORS,
} from "../src/lib/sources/rijksoverheid";
import { _ekQueryForTests } from "../src/lib/sources/officiele-bekendmakingen";
import { DOCUMENT_TYPES, ORGANISATIONS } from "../src/lib/constants";
import type { Document } from "../src/lib/types";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function baseDoc(partial: Partial<Document>): Document {
  return {
    id: "x",
    externalId: "x",
    source: "officiele_bekendmakingen",
    title: "t",
    documentType: "Officiële bekendmaking",
    publishedAt: new Date().toISOString(),
    modifiedAt: new Date().toISOString(),
    organisation: "Algemene Zaken",
    author: null,
    summary: "",
    bodyText: "",
    sourceUrl: "https://example.nl",
    topics: [],
    politicalParty: null,
    politician: null,
    committee: null,
    metadata: {},
    createdAt: new Date().toISOString(),
    ...partial,
  };
}

function main() {
  // --- identifier extraction ---
  const kst = extractNlIdentifiers({
    externalId: "kst-36600-V",
    source: "officiele_bekendmakingen",
  });
  assert(
    kst.some((i) => i.idType === "oep_id" && i.idValue === "kst-36600-V"),
    "oep_id from kst id",
  );
  assert(
    kst.some((i) => i.idType === "dossier" && i.idValue === "36600"),
    "dossier from kst",
  );

  const stb = extractNlIdentifiers({ externalId: "stb-2024-123" });
  assert(stb.some((i) => i.idType === "oep_id"), "stb is oep_id");

  const bwb = extractNlIdentifiers({
    externalId: "BWBR0002221",
    source: "bwb",
  });
  assert(bwb.some((i) => i.idType === "bwb_id"), "bwb_id");

  const cvdr = extractNlIdentifiers({
    externalId: "CVDR123456",
    source: "cvdr",
  });
  assert(cvdr.some((i) => i.idType === "cvdr_id"), "cvdr_id");

  const fromUrl = extractNlIdentifiers({
    sourceUrl: "https://zoek.officielebekendmakingen.nl/kst-36600-1.html",
  });
  assert(
    fromUrl.some((i) => i.idType === "kamerstuk"),
    "kamerstuk from preferred URL",
  );

  // --- cross-walk linking (no merge) ---
  const docs = [
    baseDoc({
      id: "ob-1",
      externalId: "kst-36600-V",
      source: "officiele_bekendmakingen",
    }),
    baseDoc({
      id: "ek-1",
      externalId: "kst-36600-V",
      source: "eerste_kamer",
    }),
    baseDoc({
      id: "tk-1",
      externalId: "guid-1",
      source: "tweede_kamer",
      metadata: { nummer: "36600-V" },
      title: "Kamerstuk 36600-V",
    }),
  ];
  const linked = findNlCrossWalkLinks(docs);
  assert(linked.length >= 1, "shared identifier yields a link group");
  assert(
    linked.some((g) => g.documents.length >= 2),
    "link group has multiple sources",
  );
  assert(
    preferCanonicalDocument(docs) === "tweede_kamer",
    "TK preferred as process canonical",
  );

  const attached = attachNlIdentifiersToDocument(
    baseDoc({ externalId: "kst-36600-V" }),
  );
  assert(
    typeof attached.metadata.id_crosswalk === "string" &&
      String(attached.metadata.id_crosswalk).includes("oep_id:"),
    "metadata gets id_crosswalk",
  );

  // --- normalize types / orgs ---
  assert(
    mapDocumentType("wetgevingskalender") === "Wetgevingskalender",
    "WGK type",
  );
  assert(
    mapDocumentType("lokale regeling") === "Lokale regeling",
    "CVDR type",
  );
  assert(mapDocumentType("raadsinformatie") === "Raadsinformatie", "ORI type");
  assert(mapDocumentType("regeling") === "Wetsvoorstel", "BWB regeling stays wet");
  assert(mapOrganisation("Gemeente Amsterdam") === "Gemeente", "gemeente org");
  assert(mapOrganisation("Provincie Utrecht") === "Provincie", "provincie org");
  assert(
    mapOrganisation("Waterschap Aa en Maas") === "Waterschap",
    "waterschap org",
  );
  assert(DOCUMENT_TYPES.includes("Wetgevingskalender"), "filter list WGK");
  assert(DOCUMENT_TYPES.includes("Lokale regeling"), "filter list CVDR");
  assert(ORGANISATIONS.includes("Gemeente"), "org filter Gemeente");

  // --- CQL builders ---
  const ekQ = _ekQueryForTests.buildEersteKamerQuery("2025-01-01");
  assert(ekQ.includes('dt.creator="Eerste Kamer"'), "EK uses creator filter");
  assert(!ekQ.includes("cql.textAndIndexes"), "EK drops noisy phrase filter");
  assert(
    _ekQueryForTests.isEersteKamerCreator("Eerste Kamer der Staten-Generaal"),
    "EK creator accept",
  );
  assert(
    !_ekQueryForTests.isEersteKamerCreator("Tweede Kamer der Staten-Generaal"),
    "EK rejects TK creator",
  );

  const rijkQ = buildRijksoverheidQuery("2025-07-01");
  assert(
    !rijkQ.includes("cql.textAndIndexes=ministerie"),
    "Rijk drops loose ministerie text filter",
  );
  assert(
    RIJK_MINISTRY_CREATORS.every((c) => rijkQ.includes(c)),
    "Rijk query lists all ministries",
  );
  assert(
    isRijkMinistryCreator("Ministerie van Economische Zaken"),
    "rijk creator allow",
  );
  assert(
    !isRijkMinistryCreator("Eerste Kamer"),
    "rijk rejects non-ministry",
  );

  console.log("ok: nl-dedup / Fase C unit tests passed");
}

async function optionalLiveProbe() {
  if (process.env.RUN_LIVE_KOOP !== "1") {
    console.log(
      "skip: live KOOP probe (set RUN_LIVE_KOOP=1 to enable; not run in CI by default)",
    );
    return;
  }
  const since = "2025-07-01";
  const query = buildRijksoverheidQuery(since);
  const url =
    `https://repository.overheid.nl/sru?operation=searchRetrieve&version=2.0` +
    `&query=${encodeURIComponent(query)}&maximumRecords=1`;
  const res = await fetch(url);
  assert(res.ok, `live KOOP HTTP ${res.status}`);
  const xml = await res.text();
  const m = xml.match(/numberOfRecords>(\d+)</);
  assert(m, "live KOOP returned numberOfRecords");
  console.log(`ok: live KOOP Rijk strict query → ${m[1]} records`);
}

main();
void optionalLiveProbe().catch((err) => {
  console.warn("live probe failed (non-fatal):", err);
  process.exitCode = 0;
});
