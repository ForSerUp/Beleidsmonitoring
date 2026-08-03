import type { Document, DocumentSource, SourceSyncStatus } from "@/lib/types";

export interface DocumentSourceAdapter {
  id: DocumentSource;
  name: string;
  fetchDocuments(params?: {
    dateFrom?: string;
    dateTo?: string;
    since?: string;
    page?: number;
    historical?: boolean;
    maxPages?: number;
  }): Promise<Document[]>;
  fetchDocumentById(externalId: string): Promise<Document | null>;
  normalizeDocument(raw: unknown): Document;
  getLastSyncTimestamp(): Promise<string | null>;
  getStatus(): SourceSyncStatus;
}
