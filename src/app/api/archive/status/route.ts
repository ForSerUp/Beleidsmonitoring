import { NextResponse } from "next/server";
import {
  computeAllCoverageMetrics,
  loadSourceRegistry,
} from "@/lib/archive/coverage";
import { isArchivePipelineEnabled } from "@/lib/archive/config";
import { listEnabledBreadthSources } from "@/lib/archive/breadth-config";
import { getAllSourceStatuses, getSyncFeedCursorInfo } from "@/lib/sources/adapters";

export const runtime = "nodejs";

/** Admin coverage + registry snapshot for /admin/sources. */
export async function GET() {
  try {
    const [registry, coverage, runtimeStatuses] = await Promise.all([
      loadSourceRegistry(),
      computeAllCoverageMetrics(),
      Promise.resolve(getAllSourceStatuses()),
    ]);

    return NextResponse.json({
      ok: true,
      archivePipelineEnabled: isArchivePipelineEnabled(),
      registry,
      coverage,
      runtimeStatuses,
      syncFeedCursor: getSyncFeedCursorInfo(),
      breadthSourcesEnabled: listEnabledBreadthSources().map((gate) => gate.id),
      baselineEndpoint: "/api/archive/baseline",
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Coverage ophalen mislukt",
      },
      { status: 500 },
    );
  }
}
