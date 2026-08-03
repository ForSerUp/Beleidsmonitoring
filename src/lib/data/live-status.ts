"use client";

import { useEffect, useState } from "react";
import { getAllDocuments } from "@/lib/data/repository";
import { getEuDocuments, getEuDossiers } from "@/lib/eu/store";
import { isEuDemoSeedEnabled } from "@/lib/supabase/config";

const EVENT_NAME = "bm:documents-updated";

/** Notifies subscribers (e.g. the navbar) that the in-memory catalog changed. */
export function emitDocumentsUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(EVENT_NAME));
  }
}

function countLiveDocuments(): number {
  return getAllDocuments().filter(
    (doc) => doc.source !== "demo" && !doc.metadata.isDemoSeed,
  ).length;
}

/** Live document count in the catalog, reactive to sync/import events. */
export function useLiveDocumentCount(): number {
  const [count, setCount] = useState<number>(() => countLiveDocuments());

  useEffect(() => {
    function handleUpdate() {
      setCount(countLiveDocuments());
    }
    window.addEventListener(EVENT_NAME, handleUpdate);
    return () => window.removeEventListener(EVENT_NAME, handleUpdate);
  }, []);

  return count;
}

function countLiveEuDocuments(): number {
  return getEuDocuments().filter(
    (doc) => !doc.metadata.isDemoSeed,
  ).length;
}

/** Live EU document count in the catalog, reactive to sync/import events. */
export function useEuLiveDocumentCount(): number {
  const [count, setCount] = useState<number>(() => countLiveEuDocuments());

  useEffect(() => {
    function handleUpdate() {
      setCount(countLiveEuDocuments());
    }
    window.addEventListener(EVENT_NAME, handleUpdate);
    return () => window.removeEventListener(EVENT_NAME, handleUpdate);
  }, []);

  return count;
}

function countLiveEuDossiers(): number {
  return getEuDossiers().filter((dossier) =>
    isEuDemoSeedEnabled() ? true : dossier.id.startsWith("eu-dos-live-"),
  ).length;
}

/** Live EU dossier count, reactive to sync/rebuild events. */
export function useEuLiveDossierCount(): number {
  const [count, setCount] = useState<number>(() => countLiveEuDossiers());

  useEffect(() => {
    function handleUpdate() {
      setCount(countLiveEuDossiers());
    }
    window.addEventListener(EVENT_NAME, handleUpdate);
    return () => window.removeEventListener(EVENT_NAME, handleUpdate);
  }, []);

  return count;
}

/**
 * Increments whenever the in-memory document catalog changes (sync, local
 * storage hydration on reload, ...). Plain module state (e.g. `store.ts`)
 * isn't reactive on its own, so components deriving data from
 * `getDocuments()`/`search()` in a `useMemo` should include this value in
 * their dependency array to recompute after a sync happens elsewhere in the
 * app (e.g. on `/admin/sources`) or after reload-persisted documents load.
 */
export function useDocumentsVersion(): number {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    function handleUpdate() {
      setVersion((v) => v + 1);
    }
    window.addEventListener(EVENT_NAME, handleUpdate);
    return () => window.removeEventListener(EVENT_NAME, handleUpdate);
  }, []);

  return version;
}
