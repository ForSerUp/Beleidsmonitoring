"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  EU_DEFAULT_CONTEXT_SCORE,
  EU_DEFAULT_DATE_FROM,
  EU_DEFAULT_DATE_TO,
  EU_DEFAULT_QUERY,
} from "@/lib/eu/constants";
import { filtersFromEuMonitor } from "@/lib/eu/search";
import type {
  EuDocumentType,
  EuPolicyArea,
  EuStatus,
  EuropeanInstitution,
  EuropeanSource,
  LegislativeStage,
  Monitor,
  ProcedureType,
  SortOption,
} from "@/lib/types";

export type EuMainTab = "search" | "analysis";
export type EuResultView = "documents" | "dossiers";
export type MonitorStatusFilter = "all" | "active" | "paused";

interface EuDashboardState {
  query: string;
  dateFrom: string;
  dateTo: string;
  minimumContextScore: number;
  institutions: EuropeanInstitution[];
  documentTypes: EuDocumentType[];
  policyAreas: EuPolicyArea[];
  euSources: EuropeanSource[];
  legislativeStages: LegislativeStage[];
  procedureTypes: ProcedureType[];
  euStatuses: EuStatus[];
  committees: string[];
  sort: SortOption;
  mainTab: EuMainTab;
  resultView: EuResultView;
  selectedMonitorId: string | null;
  monitorStatusFilter: MonitorStatusFilter;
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
  toggleInstitution: (value: EuropeanInstitution) => void;
  toggleDocumentType: (value: EuDocumentType) => void;
  togglePolicyArea: (value: EuPolicyArea) => void;
  toggleEuSource: (value: EuropeanSource) => void;
  toggleLegislativeStage: (value: LegislativeStage) => void;
  toggleProcedureType: (value: ProcedureType) => void;
  toggleEuStatus: (value: EuStatus) => void;
  toggleCommittee: (value: string) => void;
  setSort: (sort: SortOption) => void;
  setMainTab: (tab: EuMainTab) => void;
  setResultView: (view: EuResultView) => void;
  setSelectedMonitorId: (id: string | null) => void;
  setMonitorStatusFilter: (filter: MonitorStatusFilter) => void;
  setFiltersOpen: (open: boolean) => void;
  setMonitorsOpen: (open: boolean) => void;
  setIsSearching: (value: boolean) => void;
  setPage: (page: number) => void;
  applyMonitor: (monitor: Monitor) => void;
  resetFilters: () => void;
  removeInstitution: (value: EuropeanInstitution) => void;
  removeDocumentType: (value: EuDocumentType) => void;
  removePolicyArea: (value: EuPolicyArea) => void;
  removeEuSource: (value: EuropeanSource) => void;
  removeLegislativeStage: (value: LegislativeStage) => void;
  removeProcedureType: (value: ProcedureType) => void;
  removeEuStatus: (value: EuStatus) => void;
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

export const useEuDashboardStore = create<EuDashboardState>()(
  persist(
    (set, get) => ({
      query: EU_DEFAULT_QUERY,
      dateFrom: EU_DEFAULT_DATE_FROM,
      dateTo: EU_DEFAULT_DATE_TO,
      minimumContextScore: EU_DEFAULT_CONTEXT_SCORE,
      institutions: [],
      documentTypes: [],
      policyAreas: [],
      euSources: [],
      legislativeStages: [],
      procedureTypes: [],
      euStatuses: [],
      committees: [],
      sort: "newest",
      mainTab: "search",
      resultView: "dossiers",
      selectedMonitorId: null,
      monitorStatusFilter: "all",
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
      toggleInstitution: (value) =>
        set((state) => ({
          institutions: toggleValue(state.institutions, value),
          page: 1,
        })),
      toggleDocumentType: (value) =>
        set((state) => ({
          documentTypes: toggleValue(state.documentTypes, value),
          page: 1,
        })),
      togglePolicyArea: (value) =>
        set((state) => ({
          policyAreas: toggleValue(state.policyAreas, value),
          page: 1,
        })),
      toggleEuSource: (value) =>
        set((state) => ({
          euSources: toggleValue(state.euSources, value),
          page: 1,
        })),
      toggleLegislativeStage: (value) =>
        set((state) => ({
          legislativeStages: toggleValue(state.legislativeStages, value),
          page: 1,
        })),
      toggleProcedureType: (value) =>
        set((state) => ({
          procedureTypes: toggleValue(state.procedureTypes, value),
          page: 1,
        })),
      toggleEuStatus: (value) =>
        set((state) => ({
          euStatuses: toggleValue(state.euStatuses, value),
          page: 1,
        })),
      toggleCommittee: (value) =>
        set((state) => ({
          committees: toggleValue(state.committees, value),
          page: 1,
        })),
      setSort: (sort) => set({ sort }),
      setMainTab: (mainTab) => set({ mainTab }),
      setResultView: (resultView) => set({ resultView }),
      setSelectedMonitorId: (selectedMonitorId) => set({ selectedMonitorId }),
      setMonitorStatusFilter: (monitorStatusFilter) =>
        set({ monitorStatusFilter }),
      setFiltersOpen: (filtersOpen) => set({ filtersOpen }),
      setMonitorsOpen: (monitorsOpen) => set({ monitorsOpen }),
      setIsSearching: (isSearching) => set({ isSearching }),
      setPage: (page) => set({ page }),
      applyMonitor: (monitor) => {
        const filters = filtersFromEuMonitor(monitor);
        set({
          query: monitor.query,
          minimumContextScore: monitor.minimumContextScore,
          selectedMonitorId: monitor.id,
          institutions: (filters.organisations ?? []) as EuropeanInstitution[],
          documentTypes: (filters.documentTypes ?? []) as EuDocumentType[],
          policyAreas: (filters.topics ?? []) as EuPolicyArea[],
          committees: filters.committees ?? [],
          euSources: filters.euSources ?? [],
          legislativeStages: filters.legislativeStages ?? [],
          procedureTypes: filters.procedureTypes ?? [],
          euStatuses: filters.euStatuses ?? [],
          page: 1,
          mainTab: "search",
          resultView: "dossiers",
        });
      },
      resetFilters: () =>
        set({
          dateFrom: EU_DEFAULT_DATE_FROM,
          dateTo: EU_DEFAULT_DATE_TO,
          minimumContextScore: EU_DEFAULT_CONTEXT_SCORE,
          institutions: [],
          documentTypes: [],
          policyAreas: [],
          euSources: [],
          legislativeStages: [],
          procedureTypes: [],
          euStatuses: [],
          committees: [],
          page: 1,
        }),
      removeInstitution: (value) =>
        set((state) => ({
          institutions: state.institutions.filter((item) => item !== value),
        })),
      removeDocumentType: (value) =>
        set((state) => ({
          documentTypes: state.documentTypes.filter((item) => item !== value),
        })),
      removePolicyArea: (value) =>
        set((state) => ({
          policyAreas: state.policyAreas.filter((item) => item !== value),
        })),
      removeEuSource: (value) =>
        set((state) => ({
          euSources: state.euSources.filter((item) => item !== value),
        })),
      removeLegislativeStage: (value) =>
        set((state) => ({
          legislativeStages: state.legislativeStages.filter(
            (item) => item !== value,
          ),
        })),
      removeProcedureType: (value) =>
        set((state) => ({
          procedureTypes: state.procedureTypes.filter((item) => item !== value),
        })),
      removeEuStatus: (value) =>
        set((state) => ({
          euStatuses: state.euStatuses.filter((item) => item !== value),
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
        const next: Partial<EuDashboardState> = {};
        const q = params.get("q");
        if (q !== null) next.query = q;
        const from = params.get("from");
        if (from) next.dateFrom = from;
        const to = params.get("to");
        if (to) next.dateTo = to;
        const score = params.get("score");
        if (score) {
          const parsed = Number(score);
          // Legacy default 30 blocked single-term title matches; remap to the new default.
          next.minimumContextScore =
            parsed === 30 ? EU_DEFAULT_CONTEXT_SCORE : parsed;
        }
        const sort = params.get("sort") as SortOption | null;
        if (sort) next.sort = sort;
        const tab = params.get("tab") as EuMainTab | null;
        if (tab === "search" || tab === "analysis") next.mainTab = tab;
        const view = params.get("view") as EuResultView | null;
        if (view === "documents" || view === "dossiers") next.resultView = view;
        const inst = params.get("inst");
        if (inst)
          next.institutions = inst
            .split("|")
            .filter(Boolean) as EuropeanInstitution[];
        const types = params.get("types");
        if (types)
          next.documentTypes = types.split("|").filter(Boolean) as EuDocumentType[];
        const areas = params.get("areas");
        if (areas)
          next.policyAreas = areas.split("|").filter(Boolean) as EuPolicyArea[];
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
        params.set("view", state.resultView);
        if (state.institutions.length)
          params.set("inst", state.institutions.join("|"));
        if (state.documentTypes.length)
          params.set("types", state.documentTypes.join("|"));
        if (state.policyAreas.length)
          params.set("areas", state.policyAreas.join("|"));
        return params;
      },
    }),
    {
      name: "beleidsmonitor-eu-dashboard",
      version: 3,
      migrate: (persisted, fromVersion) => {
        const state = (persisted ?? {}) as Record<string, unknown>;
        // Product default: dossiers as primary EU view.
        state.resultView = "dossiers";
        // v3: widen default period to ~2 years (matches EU sync lookback).
        state.dateFrom = EU_DEFAULT_DATE_FROM;
        state.dateTo = EU_DEFAULT_DATE_TO;
        // v1 default (30) sat above a single title match, hiding most term hits.
        if (
          fromVersion < 2 &&
          (state.minimumContextScore === 30 ||
            state.minimumContextScore == null ||
            typeof state.minimumContextScore !== "number")
        ) {
          state.minimumContextScore = EU_DEFAULT_CONTEXT_SCORE;
        }
        return state as unknown as EuDashboardState;
      },
      partialize: (state) => ({
        query: state.query,
        dateFrom: state.dateFrom,
        dateTo: state.dateTo,
        minimumContextScore: state.minimumContextScore,
        institutions: state.institutions,
        documentTypes: state.documentTypes,
        policyAreas: state.policyAreas,
        euSources: state.euSources,
        legislativeStages: state.legislativeStages,
        procedureTypes: state.procedureTypes,
        euStatuses: state.euStatuses,
        committees: state.committees,
        sort: state.sort,
        mainTab: state.mainTab,
        resultView: state.resultView,
        readDocumentIds: state.readDocumentIds,
        hiddenDocumentIds: state.hiddenDocumentIds,
      }),
    },
  ),
);
