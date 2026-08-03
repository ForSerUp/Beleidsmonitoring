import { XMLParser } from "fast-xml-parser";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { Document, SourceSyncStatus } from "@/lib/types";
import {
  normalizeTweedeKamerDocument,
  type TkDocumentRaw,
} from "@/lib/sources/tweede-kamer";

/**
 * Incrementele sync via de Tweede Kamer SyncFeed (Atom 2.0) in plaats van
 * herhaalde one-shot OData-pulls. De feed is een complete changelog vanaf
 * 2008 (miljoenen entries), dus we bewaren een `skiptoken`-cursor tussen
 * aanroepen en runs door, en "bootstrappen" bij de eerste run naar een punt
 * dicht bij "nu" in plaats van de hele historie te verwerken.
 *
 * Zie docs/DATA_SOURCES.md §2 (SyncFeed) voor de geverifieerde endpoints.
 */

const SYNCFEED_BASE =
  "https://gegevensmagazijn.tweedekamer.nl/SyncFeed/2.0/Feed";
const CURSOR_FILE = path.join(process.cwd(), ".data", "tk-syncfeed.json");
const CHECKPOINT_STREAM = "syncfeed";

/** Maximaal aantal feedpagina's (≤250 entries elk) per synchronisatie-aanroep.
 * Configurable via SOURCE_TWEEDE_KAMER_WORKER_PAGES; interactive/backfill budgets
 * live in `@/lib/archive/config`. */
const MAX_PAGES_PER_SYNC = 20;
/** Hoeveel dagen terug de bootstrap-cursor moet mikken bij de allereerste run.
 * Historical backfill from 2008 uses a separate archive job — not this bootstrap. */
const BOOTSTRAP_LOOKBACK_DAYS = 365;
/** Veiligheidslimiet op het aantal proefaanroepen tijdens het bootstrappen. */
const BOOTSTRAP_MAX_PROBES = 24;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  trimValues: true,
});

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function pickText(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  if (typeof value === "object" && "#text" in (value as Record<string, unknown>)) {
    return String((value as { "#text": string })["#text"]);
  }
  return null;
}

function pickNumber(value: unknown): number | null {
  const text = pickText(value);
  if (text === null) return null;
  const num = Number(text);
  return Number.isFinite(num) ? num : null;
}

export interface SyncFeedCursor {
  skiptoken: string | null;
  updatedAt: string;
  bootstrapped: boolean;
  totalProcessed: number;
}

export interface SyncFeedCursorInfo {
  skiptoken: string | null;
  updatedAt: string | null;
  caughtUp: boolean;
  totalProcessed: number;
  lastPageEntries: number;
}

let memoryCursor: SyncFeedCursor | null = null;
let lastCursorInfo: SyncFeedCursorInfo | null = null;

let lastSync: string | null = null;
let lastCount = 0;
let lastError: string | null = null;
let lastStatus: SourceSyncStatus["status"] = "idle";

function defaultCursor(): SyncFeedCursor {
  return {
    skiptoken: null,
    updatedAt: new Date().toISOString(),
    bootstrapped: false,
    totalProcessed: 0,
  };
}

async function loadCursor(): Promise<SyncFeedCursor> {
  if (memoryCursor) return memoryCursor;

  // Prefer durable DB checkpoint when archive pipeline is enabled.
  try {
    const { isArchivePipelineEnabled } = await import("@/lib/archive/config");
    if (isArchivePipelineEnabled()) {
      const { getCheckpoint } = await import("@/lib/archive/persist");
      const cp = await getCheckpoint("tweede_kamer", CHECKPOINT_STREAM);
      if (cp) {
        const meta = (cp.metadata ?? {}) as Partial<SyncFeedCursor>;
        memoryCursor = {
          skiptoken: cp.cursor_value ?? meta.skiptoken ?? null,
          updatedAt: cp.updated_at ?? meta.updatedAt ?? new Date().toISOString(),
          bootstrapped: meta.bootstrapped ?? Boolean(cp.cursor_value),
          totalProcessed: meta.totalProcessed ?? 0,
        };
        return memoryCursor;
      }
    }
  } catch (error) {
    console.warn(
      "SyncFeed DB-checkpoint laden mislukt; val terug op bestand:",
      error instanceof Error ? error.message : error,
    );
  }

  try {
    const raw = await fs.readFile(CURSOR_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Partial<SyncFeedCursor>;
    memoryCursor = {
      skiptoken: parsed.skiptoken ?? null,
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
      bootstrapped: parsed.bootstrapped ?? false,
      totalProcessed: parsed.totalProcessed ?? 0,
    };
  } catch {
    memoryCursor = defaultCursor();
  }
  return memoryCursor;
}

async function saveCursor(cursor: SyncFeedCursor): Promise<void> {
  memoryCursor = cursor;

  try {
    const { isArchivePipelineEnabled } = await import("@/lib/archive/config");
    if (isArchivePipelineEnabled()) {
      const { upsertCheckpoint } = await import("@/lib/archive/persist");
      await upsertCheckpoint({
        sourceId: "tweede_kamer",
        streamKey: CHECKPOINT_STREAM,
        cursorValue: cursor.skiptoken,
        watermark: cursor.updatedAt,
        status: "active",
        metadata: {
          skiptoken: cursor.skiptoken,
          updatedAt: cursor.updatedAt,
          bootstrapped: cursor.bootstrapped,
          totalProcessed: cursor.totalProcessed,
        },
      });
    }
  } catch (error) {
    console.warn(
      "SyncFeed DB-checkpoint schrijven mislukt:",
      error instanceof Error ? error.message : error,
    );
  }

  // Keep file as local/dev fallback (stateless deploys should use DB).
  try {
    await fs.mkdir(path.dirname(CURSOR_FILE), { recursive: true });
    await fs.writeFile(CURSOR_FILE, JSON.stringify(cursor, null, 2), "utf-8");
  } catch (error) {
    console.warn(
      "Kon SyncFeed-cursor niet naar .data/tk-syncfeed.json wegschrijven (alleen in-memory):",
      error instanceof Error ? error.message : error,
    );
  }
}

/** Reset de cursor volledig (o.a. handig voor tests / handmatige herstart). */
export async function resetSyncFeedCursor(): Promise<void> {
  await saveCursor(defaultCursor());
}

interface FeedEntry {
  updatedAt: string | null;
  deleted: boolean;
  raw: TkDocumentRaw | null;
}

interface FeedPage {
  entries: FeedEntry[];
  nextSkiptoken: string | null;
  resumeSkiptoken: string | null;
}

function extractSkiptoken(href: string): string | null {
  try {
    const url = new URL(href);
    return url.searchParams.get("skiptoken");
  } catch {
    return null;
  }
}

function buildFeedUrl(skiptoken: string | null): string {
  const url = new URL(SYNCFEED_BASE);
  url.searchParams.set("category", "Document");
  if (skiptoken) url.searchParams.set("skiptoken", skiptoken);
  return url.toString();
}

interface RawLink {
  "@_rel"?: string;
  "@_href"?: string;
}

interface RawEntry {
  updated?: unknown;
  content?: {
    document?: Record<string, unknown>;
  };
}

async function fetchFeedPage(skiptoken: string | null): Promise<FeedPage> {
  const response = await fetch(buildFeedUrl(skiptoken), {
    headers: { Accept: "application/atom+xml" },
    next: { revalidate: 0 },
  });
  if (!response.ok) {
    throw new Error(`SyncFeed HTTP ${response.status}`);
  }
  const xml = await response.text();
  const parsed = parser.parse(xml) as {
    feed?: { link?: RawLink | RawLink[]; entry?: RawEntry | RawEntry[] };
  };
  const feed = parsed.feed ?? {};
  const links = asArray(feed.link);
  const nextHref = links.find((l) => l["@_rel"] === "next")?.["@_href"] ?? null;
  const resumeHref =
    links.find((l) => l["@_rel"] === "resume")?.["@_href"] ?? null;

  const entries = asArray(feed.entry).map((entry): FeedEntry => {
    const doc = entry.content?.document ?? {};
    const attrs = doc as Record<string, unknown>;
    const id = pickText(attrs["@_id"]);
    const deleted =
      (pickText(attrs["@_verwijderd"]) ?? "false").toLowerCase() === "true";
    const bijgewerkt = pickText(attrs["@_bijgewerkt"]);
    const updatedAt = pickText(entry.updated) ?? bijgewerkt;

    if (deleted || !id) {
      return { updatedAt, deleted: true, raw: null };
    }

    const raw: TkDocumentRaw = {
      Id: id,
      Soort: pickText(doc.soort),
      Nummer: pickText(doc.documentNummer),
      Titel: pickText(doc.titel),
      Onderwerp: pickText(doc.onderwerp),
      Datum: pickText(doc.datum),
      Vergaderjaar: pickText(doc.vergaderjaar),
      Kamer: pickText(doc.organisatie) ?? pickText(doc.kamer),
      GewijzigdOp: bijgewerkt,
      ApiGewijzigdOp: bijgewerkt,
      Verwijderd: false,
      ContentType: pickText(attrs["@_contentType"]),
      ContentLength: pickNumber(attrs["@_contentLength"]),
    };
    return { updatedAt, deleted: false, raw };
  });

  return {
    entries,
    nextSkiptoken: nextHref ? extractSkiptoken(nextHref) : null,
    resumeSkiptoken: resumeHref ? extractSkiptoken(resumeHref) : null,
  };
}

/**
 * Zoekt via "gallop + binary search" op skiptoken-niveau naar een punt in de
 * feed dat ongeveer `BOOTSTRAP_LOOKBACK_DAYS` dagen terugkijkt, zodat we niet
 * de volledige historie (2008–nu, miljoenen entries) hoeven te verwerken bij
 * de allereerste synchronisatie. Begrensd op `BOOTSTRAP_MAX_PROBES` requests.
 */
async function bootstrapRecentSkiptoken(): Promise<string | null> {
  const cutoff = Date.now() - BOOTSTRAP_LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
  let probes = 0;

  async function isPastCutoff(
    token: string | null,
  ): Promise<{ pastCutoff: boolean; caughtUp: boolean }> {
    probes += 1;
    const page = await fetchFeedPage(token);
    const lastUpdated = page.entries[page.entries.length - 1]?.updatedAt;
    const caughtUp = !page.nextSkiptoken && !!page.resumeSkiptoken;
    if (caughtUp) return { pastCutoff: true, caughtUp: true };
    if (!lastUpdated) return { pastCutoff: false, caughtUp: false };
    const time = new Date(lastUpdated).getTime();
    return { pastCutoff: Number.isFinite(time) && time >= cutoff, caughtUp: false };
  }

  let low = 0;
  let high: number | null = null;
  let step = 1_000_000;
  let pointer = step;

  while (probes < BOOTSTRAP_MAX_PROBES / 2) {
    const { pastCutoff } = await isPastCutoff(String(pointer));
    if (pastCutoff) {
      high = pointer;
      break;
    }
    low = pointer;
    pointer += step;
    step *= 2;
  }

  if (high === null) {
    // Nooit binnen het budget de cutoff gehaald; start conservatief bij `low`.
    return low > 0 ? String(low) : null;
  }

  while (high - low > 200_000 && probes < BOOTSTRAP_MAX_PROBES) {
    const mid = Math.floor((low + high) / 2);
    const { pastCutoff } = await isPastCutoff(String(mid));
    if (pastCutoff) {
      high = mid;
    } else {
      low = mid;
    }
  }

  return low > 0 ? String(low) : null;
}

export interface IncrementalSyncResult {
  documents: Document[];
  cursor: SyncFeedCursor;
  caughtUp: boolean;
}

/**
 * Haalt nieuwe/gewijzigde Tweede Kamer-documenten op sinds de laatst
 * bewaarde `skiptoken`. Bij de allereerste run wordt eerst gebootstrapt naar
 * een recent startpunt (zie `bootstrapRecentSkiptoken`).
 */
export async function fetchDocumentsIncremental(options?: {
  maxPages?: number;
}): Promise<IncrementalSyncResult> {
  lastStatus = "syncing";
  lastError = null;
  try {
    let cursor = await loadCursor();
    if (!cursor.bootstrapped) {
      const bootstrapSkiptoken = await bootstrapRecentSkiptoken();
      cursor = {
        skiptoken: bootstrapSkiptoken,
        updatedAt: new Date().toISOString(),
        bootstrapped: true,
        totalProcessed: 0,
      };
      await saveCursor(cursor);
    }

    const maxPages = options?.maxPages ?? MAX_PAGES_PER_SYNC;
    const documents: Document[] = [];
    let skiptoken = cursor.skiptoken;
    let caughtUp = false;
    let pagesFetched = 0;
    let lastPageEntries = 0;

    while (pagesFetched < maxPages) {
      const page = await fetchFeedPage(skiptoken);
      pagesFetched += 1;
      lastPageEntries = page.entries.length;

      for (const entry of page.entries) {
        if (entry.raw) {
          documents.push(normalizeTweedeKamerDocument(entry.raw));
        }
      }
      cursor.totalProcessed += page.entries.length;

      if (page.nextSkiptoken) {
        skiptoken = page.nextSkiptoken;
      } else if (page.resumeSkiptoken) {
        skiptoken = page.resumeSkiptoken;
        caughtUp = true;
        break;
      } else {
        break;
      }
    }

    cursor.skiptoken = skiptoken;
    cursor.updatedAt = new Date().toISOString();
    await saveCursor(cursor);

    lastSync = cursor.updatedAt;
    lastCount = documents.length;
    lastStatus = "ok";
    lastCursorInfo = {
      skiptoken: cursor.skiptoken,
      updatedAt: cursor.updatedAt,
      caughtUp,
      totalProcessed: cursor.totalProcessed,
      lastPageEntries,
    };

    return { documents, cursor, caughtUp };
  } catch (error) {
    lastStatus = "error";
    lastError =
      error instanceof Error ? error.message : "Onbekende SyncFeed-fout";
    throw error;
  }
}

export function getSyncFeedCursorInfo(): SyncFeedCursorInfo | null {
  return lastCursorInfo;
}

export function getSyncFeedStatus(): SourceSyncStatus {
  return {
    id: "tweede_kamer",
    name: "Tweede Kamer SyncFeed (incrementeel)",
    status: lastStatus,
    lastSyncedAt: lastSync,
    documentCount: lastCount,
    errorMessage: lastError,
    enabled: true,
  };
}
