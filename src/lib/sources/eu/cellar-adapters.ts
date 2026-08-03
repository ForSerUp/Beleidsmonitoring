import type { EuropeanSource } from "@/lib/types";
import type { DocumentSourceAdapter } from "@/lib/sources/types";
import { EU_SOURCE_LABELS } from "@/lib/eu/constants";
import { resolveEuSyncDateFrom } from "@/lib/eu/history-config";
import { getEuDocuments } from "@/lib/eu/store";
import {
  fetchCellarDocuments,
  normalizeCellarRow,
  type CellarSparqlRow,
} from "@/lib/sources/eu/cellar-sparql";

type CellarSource = Extract<EuropeanSource, "eur_lex" | "cellar" | "official_journal">;

/** Per-page SPARQL limits — raised toward NL-scale page sizes (~100). */
const SYNC_LIMITS: Record<CellarSource, number> = {
  eur_lex: 100,
  cellar: 100,
  official_journal: 50,
};

const syncState: Record<
  CellarSource,
  { lastSync: string | null; lastCount: number; lastError: string | null }
> = {
  eur_lex: { lastSync: null, lastCount: 0, lastError: null },
  cellar: { lastSync: null, lastCount: 0, lastError: null },
  official_journal: { lastSync: null, lastCount: 0, lastError: null },
};

export function createCellarSourceAdapter(sourceId: CellarSource): DocumentSourceAdapter {
  const name = EU_SOURCE_LABELS[sourceId];

  return {
    id: sourceId,
    name,

    async fetchDocuments(params) {
      try {
        const dateFrom = resolveEuSyncDateFrom(params);
        const page = params?.page ?? 1;
        const limit = SYNC_LIMITS[sourceId];
        const offset = (page - 1) * limit;
        const documents = await fetchCellarDocuments({
          source: sourceId,
          dateFrom,
          limit,
          offset: offset > 0 ? offset : undefined,
          // Prefer identifiable works on every sync so ingest quality stays high.
          requireTitleOrCelex: true,
        });
        syncState[sourceId].lastSync = new Date().toISOString();
        syncState[sourceId].lastCount = documents.length;
        syncState[sourceId].lastError = null;
        return documents;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Cellar SPARQL sync mislukt";
        syncState[sourceId].lastError = message;
        throw error;
      }
    },

    async fetchDocumentById(externalId) {
      const docs = await fetchCellarDocuments({ source: sourceId, limit: 100 });
      return docs.find((doc) => doc.externalId === externalId) ?? null;
    },

    normalizeDocument(raw) {
      return normalizeCellarRow(raw as CellarSparqlRow, sourceId);
    },

    async getLastSyncTimestamp() {
      return syncState[sourceId].lastSync;
    },

    getStatus() {
      const state = syncState[sourceId];
      const localCount = getEuDocuments().filter((doc) => doc.source === sourceId).length;
      return {
        id: sourceId,
        name,
        status: state.lastError ? "error" : state.lastSync ? "ok" : "idle",
        lastSyncedAt: state.lastSync,
        documentCount: Math.max(state.lastCount, localCount),
        errorMessage: state.lastError,
        enabled: true,
        monitoringArea: "EU",
        connectionNote:
          sourceId === "official_journal"
            ? "Live via Cellar SPARQL (Publicatieblad-publicaties). SIG-only zonder CELEX/titel wordt afgewezen bij ingestie."
            : "Live via Cellar SPARQL (publications.europa.eu/webapi/rdf/sparql), geen API-sleutel.",
        syncFrequencyMinutes: 720,
        accessMethod: "cellar_sparql",
        reliability: sourceId === "official_journal" ? "partial" : "high",
      };
    },
  };
}

export const eurLexAdapter = createCellarSourceAdapter("eur_lex");
export const cellarAdapter = createCellarSourceAdapter("cellar");
export const officialJournalAdapter = createCellarSourceAdapter("official_journal");
