/** Client-safe auto-sync configuration (NEXT_PUBLIC_* only). */

export function isAutoSyncEnabled(): boolean {
  return process.env.NEXT_PUBLIC_AUTO_SYNC !== "false";
}

export function getSyncIntervalHours(): number {
  const raw =
    process.env.NEXT_PUBLIC_SYNC_INTERVAL_HOURS ??
    process.env.SYNC_INTERVAL_HOURS ??
    "24";
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 24;
}

/** How often the open tab re-checks whether a sync is due (default: 1 hour). */
export function getSyncCheckIntervalMs(): number {
  const hours = Number(process.env.NEXT_PUBLIC_SYNC_CHECK_INTERVAL_HOURS ?? "1");
  const parsed = Number.isFinite(hours) && hours > 0 ? hours : 1;
  return parsed * 60 * 60 * 1000;
}

export function getSyncIntervalMs(): number {
  return getSyncIntervalHours() * 60 * 60 * 1000;
}
