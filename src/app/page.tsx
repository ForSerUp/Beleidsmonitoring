"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getStoredMonitoringArea } from "@/lib/eu/use-monitoring-area";

/**
 * `/` has no monitoring area of its own — it immediately redirects to the
 * last-selected area's dedicated route (`/monitoring/nl` or
 * `/monitoring/eu`), defaulting to NL. Keeping this as a redirect (rather
 * than rendering the NL dashboard directly) means the URL always reflects
 * the active monitoring area, per the area-switching requirements.
 */
export default function Home() {
  const router = useRouter();

  useEffect(() => {
    const area = getStoredMonitoringArea();
    router.replace(area === "EU" ? "/monitoring/eu" : "/monitoring/nl");
  }, [router]);

  return (
    <div className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500">
      Doorverwijzen…
    </div>
  );
}
