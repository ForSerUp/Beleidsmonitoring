/**
 * OEP automatic drain coordinator — long-running loop over months in scope.
 *
 * Usage:
 *   npx tsx scripts/run-oep-drain-loop.mts --source=officiele_bekendmakingen --from=2025-01-01 --to=2025-12-31 --maxBatches=30 --pageBudget=2 --log=polpo-full-2y-oep-2025.log
 *   npx tsx scripts/run-oep-drain-loop.mts --source=officiele_bekendmakingen --month=2025-01 --maxBatches=30 --pageBudget=2 --log=polpo-full-2y-oep-2025.log
 *
 * Per month: repeatedly calls run-2year-backfill.mts with --month= and --maxBatches
 * until hasMore:false. On child exit 2 (timeout): sleep ~30s, retry same month.
 * When month done: automatically advances to next month in scope.
 */

import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, readFileSync, type WriteStream } from "node:fs";
import { resolve } from "node:path";

let coordinatorLogStream: WriteStream | null = null;

function loadEnvFile(filePath: string) {
  if (!existsSync(filePath)) return;
  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 0) continue;
    const key = t.slice(0, i).trim();
    let value = t.slice(i + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile(resolve(process.cwd(), ".env"));
loadEnvFile(resolve(process.cwd(), ".env.local"));

function arg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

function monthEnd(isoMonth: string): string {
  const [y, m] = isoMonth.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0));
  return last.toISOString().slice(0, 10);
}

function* monthKeys(from: string, to: string): Generator<string> {
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  let cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  while (cursor <= end) {
    const y = cursor.getUTCFullYear();
    const m = String(cursor.getUTCMonth() + 1).padStart(2, "0");
    yield `${y}-${m}`;
    cursor = new Date(Date.UTC(y, cursor.getUTCMonth() + 1, 1));
  }
}

function status(payload: Record<string, unknown>) {
  const line = JSON.stringify({ phase: "drain", ...payload });
  console.log(line);
  coordinatorLogStream?.write(`${line}\n`);
}

interface BatchLine {
  window?: string;
  batch?: number;
  ok?: boolean;
  hasMore?: boolean;
}

function parseLastBatchForMonth(
  output: string,
  month: string,
): { batch: number; hasMore: boolean } | null {
  const windowPrefix = `${month}-01`;
  let last: BatchLine | null = null;
  for (const line of output.split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith("{")) continue;
    try {
      const obj = JSON.parse(t) as BatchLine;
      if (obj.window?.startsWith(windowPrefix) && typeof obj.batch === "number") {
        last = obj;
      }
    } catch {
      // ignore non-JSON lines
    }
  }
  if (!last) return null;
  return {
    batch: last.batch ?? 0,
    hasMore: last.hasMore ?? true,
  };
}

function yearFromMonth(month: string): string {
  return month.slice(0, 4);
}

function findConflictingProcesses(sourceId: string, months: string[]): string | null {
  if (process.platform !== "win32") return null;
  const selfPid = process.pid;
  const year = yearFromMonth(months[0]);
  const monthChecks = months.map((m) => `$_.CommandLine -like '*--month=${m}*'`).join(" -or ");
  const drainLoopYearChecks = [
    `-or ($_.CommandLine -like '*run-oep-drain-loop*' -and $_.CommandLine -like '*from=${year}*')`,
    ...months.map(
      (m) =>
        `-or ($_.CommandLine -like '*run-oep-drain-loop*' -and $_.CommandLine -like '*--month=${m}*')`,
    ),
  ].join(" ");
  const ps = [
    "Get-CimInstance Win32_Process -Filter \"Name = 'node.exe'\"",
    "| Where-Object {",
    `$_.ProcessId -ne ${selfPid}`,
    "-and (",
    "$_.CommandLine -like '*run-2year-backfill*'",
    "-or $_.CommandLine -like '*run-oep-drain-loop*'",
    ")",
    `-and $_.CommandLine -like '*--source=${sourceId}*'`,
    "-and (",
    monthChecks,
    `-or $_.CommandLine -like '*from=${year}*'`,
    drainLoopYearChecks,
    ")",
    "}",
    "| Select-Object -First 1 ProcessId, CommandLine",
    "| ConvertTo-Json -Compress",
  ].join(" ");
  const result = spawnSync("powershell", ["-NoProfile", "-Command", ps], {
    encoding: "utf8",
  });
  if (result.error || !result.stdout?.trim()) return null;
  try {
    const hit = JSON.parse(result.stdout.trim()) as { ProcessId?: number; CommandLine?: string };
    if (hit.ProcessId) {
      return `PID ${hit.ProcessId}: ${(hit.CommandLine ?? "").slice(0, 160)}`;
    }
  } catch {
    // ignore parse errors
  }
  return result.stdout.trim() || null;
}

async function runBackfillMonth(
  month: string,
  sourceId: string,
  pageBudget: number,
  maxBatches: number,
  logPath?: string,
): Promise<{ exitCode: number; batch: number; hasMore: boolean }> {
  const childArgs = [
    "tsx",
    "scripts/run-2year-backfill.mts",
    `--source=${sourceId}`,
    `--month=${month}`,
    `--maxBatches=${maxBatches}`,
    `--pageBudget=${pageBudget}`,
  ];
  const logStream = logPath ? createWriteStream(logPath, { flags: "a" }) : null;
  let output = "";

  const exitCode = await new Promise<number>((resolvePromise, reject) => {
    const child = spawn(process.platform === "win32" ? "npx.cmd" : "npx", childArgs, {
      cwd: process.cwd(),
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });

    const handleChunk = (chunk: Buffer) => {
      const text = chunk.toString();
      output += text;
      process.stdout.write(text);
      logStream?.write(text);
    };

    child.stdout.on("data", handleChunk);
    child.stderr.on("data", handleChunk);
    child.on("error", reject);
    child.on("close", (code) => {
      logStream?.end();
      resolvePromise(code ?? 1);
    });
  });

  const parsed = parseLastBatchForMonth(output, month);
  const batch = parsed?.batch ?? 0;
  // Child may exit non-2 on Windows/npm wrappers; stopped:true always means retry.
  const effectiveExitCode = output.includes('"stopped":true') ? 2 : exitCode;
  let hasMore: boolean;
  if (effectiveExitCode === 2) {
    hasMore = true;
  } else if (parsed) {
    hasMore = parsed.hasMore;
  } else {
    hasMore = output.includes("incomplete");
  }

  return { exitCode: effectiveExitCode, batch, hasMore };
}

function sleep(ms: number) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

async function drainMonth(
  month: string,
  sourceId: string,
  pageBudget: number,
  maxBatches: number,
  retryWaitMs: number,
  logPath?: string,
): Promise<void> {
  status({ month, batch: 0, hasMore: null, action: "start_month" });

  while (true) {
    const { exitCode, batch, hasMore } = await runBackfillMonth(
      month,
      sourceId,
      pageBudget,
      maxBatches,
      logPath,
    );

    if (exitCode === 1) {
      status({ month, batch, hasMore, action: "fatal_error", exitCode });
      process.exit(1);
    }

    if (!hasMore && exitCode === 0) {
      status({ month, batch, hasMore: false, action: "month_complete" });
      return;
    }

    if (exitCode === 2) {
      status({
        month,
        batch,
        hasMore: true,
        action: "retry_after_wait",
        exitCode,
        retryWaitMs,
      });
      await sleep(retryWaitMs);
      continue;
    }

    status({
      month,
      batch,
      hasMore: true,
      action: "retry_immediately",
      exitCode,
    });
  }
}

async function main() {
  const sourceId = arg("source") ?? "officiele_bekendmakingen";
  const singleMonth = arg("month");
  const from = arg("from") ?? (singleMonth ? `${singleMonth}-01` : undefined);
  const to =
    arg("to") ??
    (singleMonth ? monthEnd(singleMonth) : new Date().toISOString().slice(0, 10));
  const pageBudget = arg("pageBudget") ? Number(arg("pageBudget")) : 2;
  const maxBatches = arg("maxBatches") ? Number(arg("maxBatches")) : 30;
  const retryWaitMs = arg("retryWaitMs") ? Number(arg("retryWaitMs")) : 30_000;
  const logPath = arg("log");
  if (logPath) {
    coordinatorLogStream = createWriteStream(logPath, { flags: "a" });
  }

  if (!from) {
    console.error("Provide --from/--to or --month=YYYY-MM");
    process.exit(1);
  }

  const months = singleMonth ? [singleMonth] : [...monthKeys(from, to)];
  if (months.length === 0) {
    console.error("No months in scope");
    process.exit(1);
  }

  status({
    action: "coordinator_start",
    source: sourceId,
    months,
    pageBudget,
    maxBatches,
    log: logPath ?? null,
  });

  const conflict = findConflictingProcesses(sourceId, months);
  if (conflict) {
    status({
      month: months[0],
      batch: 0,
      hasMore: null,
      action: "skip_duplicate",
      note: `Existing ingest or drain loop detected; not starting second (${conflict})`,
    });
    process.exit(0);
  }

  for (const month of months) {
    await drainMonth(month, sourceId, pageBudget, maxBatches, retryWaitMs, logPath);
    status({ month, batch: 0, hasMore: false, action: "advance_month" });
  }

  status({
    month: months[months.length - 1],
    batch: 0,
    hasMore: false,
    action: "all_complete",
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
