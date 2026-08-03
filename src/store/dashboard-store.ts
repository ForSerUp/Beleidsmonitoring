"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  DEFAULT_CONTEXT_SCORE,
  DEFAULT_DATE_FROM,
  DEFAULT_DATE_TO,
  DEFAULT_QUERY,
} from "@/lib/constants";
import type {
  DocumentType,
  Monitor,
  Organisation,
  SortOption,
  Topic,
} from "@/lib/types";

export type MainTab = "search" | "analysis";
export type MonitorStatusFilter = "all" | "active" | "paused";

interface DashboardState {
  query: string;
  dateFrom: string;
  dateTo: string;
  minimumContextScore: number;
  organisations: Organisation[];
  documentTypes: DocumentType[];
  topics: Topic[];
  politicalParties: string[];
  politicians: string[];
  committees: string[];
  sort: SortOption;
  mainTab: MainTab;
  selectedMonitorId: string | null;
  monitorStatusFilter: MonitorStatusFilter;
  /** NL-only regional sub-scope (national / EU-impact / provincial). */
  regionalScopeId: string;
  filtersOpen: boolean;
  monitorsOpen: boolean;
  isSearching: boolean;
  page: number;
  pageSize: number;
  readDocumentIds: string[];
  hiddenDocumentIds: string[];
  setQuery: (query: string) => void;
  setDateRange: (from: string, to: string) => void;
  setMinimumContextScore: (score: number) => void;
  toggleOrganisation: (value: Organisation) => void;
  toggleDocumentType: (value: DocumentType) => void;
  toggleTopic: (value: Topic) => void;
  togglePoliticalParty: (value: string) => void;
  togglePolitician: (value: string) => void;
  toggleCommittee: (value: string) => void;
  setSort: (sort: SortOption) => void;
  setMainTab: (tab: MainTab) => void;
  setSelectedMonitorId: (id: string | null) => void;
  setMonitorStatusFilter: (filter: MonitorStatusFilter) => void;
  setRegionalScopeId: (id: string) => void;
  setFiltersOpen: (open: boolean) => void;
  setMonitorsOpen: (open: boolean) => void;
  setIsSearching: (value: boolean) => void;
  setPage: (page: number) => void;
  applyMonitor: (monitor: Monitor) => void;
  resetFilters: () => void;
  removeOrganisation: (value: Organisation) => void;
  removeDocumentType: (value: DocumentType) => void;
  removeTopic: (value: Topic) => void;
  markRead: (documentId: string) => void;
  markHidden: (documentId: string) => void;
  syncFromUrl: (params: URLSearchParams) => void;
  toUrlParams: () => URLSearchParams;
}

function toggleValue<T>(list: T[], value: T): T[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

export const useDashboardStore = create<DashboardState>()(
  persist(
    (set, get) => ({
      query: DEFAULT_QUERY,
      dateFrom: DEFAULT_DATE_FROM,
      dateTo: DEFAULT_DATE_TO,
      minimumContextScore: DEFAULT_CONTEXT_SCORE,
      organisations: [],
      documentTypes: [],
      topics: [],
      politicalParties: [],
      politicians: [],
      committees: [],
      sort: "newest",
      mainTab: "search",
      selectedMonitorId: null,
      monitorStatusFilter: "all",
      regionalScopeId: "nl-national",
      filtersOpen: false,
      monitorsOpen: false,
      isSearching: false,
      page: 1,
      pageSize: 10,
      readDocumentIds: [],
      hiddenDocumentIds: [],
      setQuery: (query) => set({ query, page: 1 }),
      setDateRange: (dateFrom, dateTo) => set({ dateFrom, dateTo, page: 1 }),
      setMinimumContextScore: (minimumContextScore) =>
        set({ minimumContextScore, page: 1 }),
      toggleOrganisation: (value) =>
        set((state) => ({
          organisations: toggleValue(state.organisations, value),
          page: 1,
        })),
      toggleDocumentType: (value) =>
        set((state) => ({
          documentTypes: toggleValue(state.documentTypes, value),
          page: 1,
        })),
      toggleTopic: (value) =>
        set((state) => ({
          topics: toggleValue(state.topics, value),
          page: 1,
        })),
      togglePoliticalParty: (value) =>
        set((state) => ({
          politicalParties: toggleValue(state.politicalParties, value),
          page: 1,
        })),
      togglePolitician: (value) =>
        set((state) => ({
          politicians: toggleValue(state.politicians, value),
          page: 1,
        })),
      toggleCommittee: (value) =>
        set((state) => ({
          committees: toggleValue(state.committees, value),
          page: 1,
        })),
      setSort: (sort) => set({ sort }),
      setMainTab: (mainTab) => set({ mainTab }),
      setSelectedMonitorId: (selectedMonitorId) => set({ selectedMonitorId }),
      setMonitorStatusFilter: (monitorStatusFilter) =>
        set({ monitorStatusFilter }),
      setRegionalScopeId: (regionalScopeId) => set({ regionalScopeId }),
      setFiltersOpen: (filtersOpen) => set({ filtersOpen }),
      setMonitorsOpen: (monitorsOpen) => set({ monitorsOpen }),
      setIsSearching: (isSearching) => set({ isSearching }),
      setPage: (page) => set({ page }),
      applyMonitor: (monitor) =>
        set({
          query: monitor.query,
          minimumContextScore: monitor.minimumContextScore,
          selectedMonitorId: monitor.id,
          organisations: monitor.filters
            .filter((f) => f.filterType === "organisation")
            .map((f) => f.filterValue as Organisation),
          documentTypes: monitor.filters
            .filter((f) => f.filterType === "document_type")
            .map((f) => f.filterValue as DocumentType),
          topics: monitor.filters
            .filter((f) => f.filterType === "topic")
            .map((f) => f.filterValue as Topic),
          politicalParties: monitor.filters
            .filter((f) => f.filterType === "political_party")
            .map((f) => f.filterValue),
          politicians: monitor.filters
            .filter((f) => f.filterType === "politician")
            .map((f) => f.filterValue),
          committees: monitor.filters
            .filter((f) => f.filterType === "committee")
            .map((f) => f.filterValue),
          page: 1,
          mainTab: "search",
        }),
      resetFilters: () =>
        set({
          dateFrom: DEFAULT_DATE_FROM,
          dateTo: DEFAULT_DATE_TO,
          minimumContextScore: DEFAULT_CONTEXT_SCORE,
          organisations: [],
          documentTypes: [],
          topics: [],
          politicalParties: [],
          politicians: [],
          committees: [],
          page: 1,
        }),
      removeOrganisation: (value) =>
        set((state) => ({
          organisations: state.organisations.filter((item) => item !== value),
        })),
      removeDocumentType: (value) =>
        set((state) => ({
          documentTypes: state.documentTypes.filter((item) => item !== value),
        })),
      removeTopic: (value) =>
        set((state) => ({
          topics: state.topics.filter((item) => item !== value),
        })),
      markRead: (documentId) =>
        set((state) => ({
          readDocumentIds: state.readDocumentIds.includes(documentId)
            ? state.readDocumentIds
            : [...state.readDocumentIds, documentId],
        })),
      markHidden: (documentId) =>
        set((state) => ({
          hiddenDocumentIds: state.hiddenDocumentIds.includes(documentId)
            ? state.hiddenDocumentIds
            : [...state.hiddenDocumentIds, documentId],
        })),
      syncFromUrl: (params) => {
        const next: Partial<DashboardState> = {};
        const q = params.get("q");
        if (q !== null) next.query = q;
        const from = params.get("from");
        if (from) next.dateFrom = from;
        const to = params.get("to");
        if (to) next.dateTo = to;
        const score = params.get("score");
        if (score) {
          const parsed = Number(score);
          // Legacy default 40 blocked single-term title matches; remap to the new default.
          next.minimumContextScore =
            parsed === 40 ? DEFAULT_CONTEXT_SCORE : parsed;
        }
        const sort = params.get("sort") as SortOption | null;
        if (sort) next.sort = sort;
        const tab = params.get("tab") as MainTab | null;
        if (tab === "search" || tab === "analysis") next.mainTab = tab;
        const orgs = params.get("orgs");
        if (orgs)
          next.organisations = orgs.split("|").filter(Boolean) as Organisation[];
        const types = params.get("types");
        if (types)
          next.documentTypes = types
            .split("|")
            .filter(Boolean) as DocumentType[];
        const topics = params.get("topics");
        if (topics)
          next.topics = topics.split("|").filter(Boolean) as Topic[];
        set(next);
      },
      toUrlParams: () => {
        const state = get();
        const params = new URLSearchParams();
        if (state.query) params.set("q", state.query);
        params.set("from", state.dateFrom);
        params.set("to", state.dateTo);
        params.set("score", String(state.minimumContextScore));
        params.set("sort", state.sort);
        params.set("tab", state.mainTab);
        if (state.organisations.length)
          params.set("orgs", state.organisations.join("|"));
        if (state.documentTypes.length)
          params.set("types", state.documentTypes.join("|"));
        if (state.topics.length) params.set("topics", state.topics.join("|"));
        return params;
      },
    }),
    {
      name: "beleidsmonitor-dashboard",
      version: 2,
      migrate: (persisted, fromVersion) => {
        const state = (persisted ?? {}) as Record<string, unknown>;
        // Refresh stale hardcoded date windows so new sync docs are not excluded.
        state.dateFrom = DEFAULT_DATE_FROM;
        state.dateTo = DEFAULT_DATE_TO;
        // v1 default (40) was higher than a single title match (~28–35), killing recall.
        if (
          fromVersion < 2 &&
          (state.minimumContextScore === 40 ||
            state.minimumContextScore == null ||
            typeof state.minimumContextScore !== "number")
        ) {
          state.minimumContextScore = DEFAULT_CONTEXT_SCORE;
        }
        return state as unknown as DashboardState;
      },
      partialize: (state) => ({
        query: state.query,
        dateFrom: state.dateFrom,
        dateTo: state.dateTo,
        minimumContextScore: state.minimumContextScore,
        organisations: state.organisations,
        documentTypes: state.documentTypes,
        topics: state.topics,
        politicalParties: state.politicalParties,
        politicians: state.politicians,
        committees: state.committees,
        sort: state.sort,
        mainTab: state.mainTab,
        regionalScopeId: state.regionalScopeId,
        readDocumentIds: state.readDocumentIds,
        hiddenDocumentIds: state.hiddenDocumentIds,
      }),
    },
  ),
);
