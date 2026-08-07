/**
 * Feature gates for Polpo-breadth sources (region, stakeholders).
 * Disabled by default until licence/ToS review is complete.
 */

import { envFlag } from "@/lib/archive/env-flags";

export type BreadthSourceGate = {
  id: string;
  label: string;
  envFlag: string;
  defaultEnabled: boolean;
  licenceNote: string;
};

export const BREADTH_SOURCE_GATES: BreadthSourceGate[] = [
  {
    id: "open_raadsinformatie",
    label: "Open Raadsinformatie (gemeenten/provincies)",
    envFlag: "SOURCE_ORI_ENABLED",
    defaultEnabled: false,
    licenceNote: "Valideer licentie/ToS vóór productie-backfill.",
  },
  {
    id: "lokale_bekendmakingen",
    label: "Lokale bekendmakingen (KOOP gemeente/provincieblad)",
    envFlag: "SOURCE_LOKALE_BEKENDMAKINGEN_ENABLED",
    defaultEnabled: false,
    licenceNote: "Doelgerichte KOOP SRU-filters; geen landelijke dekking.",
  },
  {
    id: "stakeholder_feeds",
    label: "Stakeholder- en adviesorganen (SER, VNG, CBS, …)",
    envFlag: "SOURCE_STAKEHOLDER_FEEDS_ENABLED",
    defaultEnabled: false,
    licenceNote: "Per-bron ToS; geen Polpo 200+ lijst impliceren.",
  },
];

export function isBreadthSourceEnabled(gate: BreadthSourceGate): boolean {
  return envFlag(gate.envFlag, gate.defaultEnabled);
}

export function listEnabledBreadthSources(): BreadthSourceGate[] {
  return BREADTH_SOURCE_GATES.filter(isBreadthSourceEnabled);
}
