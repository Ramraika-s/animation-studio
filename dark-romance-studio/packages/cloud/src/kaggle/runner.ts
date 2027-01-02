import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import { promisify } from "node:util";
import {
  DEFAULT_MAX_STALL_RESTARTS,
  DEFAULT_QUEUE_STALL_TIMEOUT_MS,
  detectKaggleCredentials,
  loadStudioEnv,
  readKaggleJsonCredentials,
  type StudioConfig,
} from "@dark-romance-studio/core";
import type { KaggleQuotaGatekeeper, QuotaGateEvaluation } from "../quota/guard.js";
import { assertNoPublicDatasetFlags, syncHfTokenToPrivateKaggleDataset } from "./secrets.js";

const execFileAsync = promisify(execFile);

export type KaggleExecFileFn = (
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number },
) => Promise<{ stdout: string; stderr: string }>;

export type KaggleCancelKernelFn = (kernelSlug: string) => Promise<void>;

const defaultExecFile: KaggleExecFileFn = async (file, args, options) => {
  const res = await execFileAsync(file, args, options);
  return { stdout: res.stdout, stderr: res.stderr };
};

export class KaggleQueueStallError extends Error {
  readonly kernelSlug: string;
  readonly stallRestarts: number;
  readonly queueStallTimeoutMs: number;

  constructor(kernelSlug: string, stallRestarts: number, queueStallTimeoutMs: number) {
    super(
      `Kaggle kernel "${kernelSlug}" remained stuck in queued status beyond ${queueStallTimeoutMs}ms and exceeded max stall restarts (${stallRestarts}).`,
    );
    this.name = "KaggleQueueStallError";
    this.kernelSlug = kernelSlug;
    this.stallRestarts = stallRestarts;
    this.queueStallTimeoutMs = queueStallTimeoutMs;
  }
}

function wrapKaggleError(bin: string, error: unknown): Error {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (code === "ENOENT") {
    return new Error(
      `Kaggle CLI ("${bin}") not found on PATH. Install via \`pip install kaggle\` and set KAGGLE_API_TOKEN=KGAT_... or ~/.kaggle/kaggle.json.`,
    );
  }
  const message = error instanceof Error ? error.message : String(error);
  return new Error(`Kaggle CLI execution failed: ${message}`);
}

export function buildKaggleAuthHeader(options: { env?: NodeJS.ProcessEnv; homeDir?: string } = {}): string | null {
  const env = options.env ?? process.env;
  const creds = detectKaggleCredentials({ env, ...(options.homeDir ? { homeDir: options.homeDir } : {}) });
  if (creds.hasValidKgatToken && env.KAGGLE_API_TOKEN) {
    return `Bearer ${env.KAGGLE_API_TOKEN.trim()}`;
  }
  if (creds.hasLegacyKeyPair && env.KAGGLE_USERNAME && env.KAGGLE_KEY) {
    const b64 = Buffer.from(`${env.KAGGLE_USERNAME.trim()}:${env.KAGGLE_KEY.trim()}`).toString("base64");
    return `Basic ${b64}`;
  }
  const jsonCreds = readKaggleJsonCredentials(options.homeDir);
  if (jsonCreds) {
    const b64 = Buffer.from(`${jsonCreds.username}:${jsonCreds.key}`).toString("base64");
    return `Basic ${b64}`;
  }
  return null;
}

export interface KaggleCliBaseOptions {
  kagglePath?: string;
  timeoutMs?: number;
  execFileFn?: KaggleExecFileFn;
}

export async function pushDataset(
  options: KaggleCliBaseOptions & { dir: string; createNew: boolean; versionMessage?: string },
): Promise<{ stdout: string; stderr: string }> {
  loadStudioEnv();
  const bin = options.kagglePath ?? process.env.KAGGLE_BIN ?? "kaggle";
  const timeout = options.timeoutMs ?? 120_000;
  const run = options.execFileFn ?? defaultExecFile;
  const args = options.createNew
    ? ["datasets", "create", "-p", options.dir, "--dir-mode", "zip"]
    : [
        "datasets",
        "version",
        "-p",
        options.dir,
        "-m",
        options.versionMessage ?? "Automated dark-romance-studio dataset update",
        "--dir-mode",
        "zip",
      ];
  assertNoPublicDatasetFlags(args);
  try {
    return await run(bin, args, { timeout, maxBuffer: 8 * 1024 * 1024 });
  } catch (error) {
    throw wrapKaggleError(bin, error);
  }
}

export async function pushKernel(
  options: KaggleCliBaseOptions & { dir: string },
): Promise<{ stdout: string; stderr: string }> {
  loadStudioEnv();
  const bin = options.kagglePath ?? process.env.KAGGLE_BIN ?? "kaggle";
  const timeout = options.timeoutMs ?? 120_000;
  const run = options.execFileFn ?? defaultExecFile;
  try {
    return await run(bin, ["kernels", "push", "-p", options.dir], {
      timeout,
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch (error) {
    throw wrapKaggleError(bin, error);
  }
}

export async function getKernelStatus(
  options: KaggleCliBaseOptions & { kernelSlug: string },
): Promise<{ statusText: string; rawStdout: string }> {
  loadStudioEnv();
  const bin = options.kagglePath ?? process.env.KAGGLE_BIN ?? "kaggle";
  const timeout = options.timeoutMs ?? 60_000;
  const run = options.execFileFn ?? defaultExecFile;
  try {
    const res = await run(bin, ["kernels", "status", options.kernelSlug], {
      timeout,
      maxBuffer: 4 * 1024 * 1024,
    });
    return { statusText: res.stdout.trim(), rawStdout: res.stdout };
  } catch (error) {
    throw wrapKaggleError(bin, error);
  }
}

/**
 * Cancels/aborts a stalled Kaggle kernel run via Kaggle REST API v1
 * (supporting KAGGLE_API_TOKEN=KGAT_... and ~/.kaggle/kaggle.json).
 */
export async function cancelKernel(options: {
  kernelSlug: string;
  fetchFn?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
}): Promise<void> {
  loadStudioEnv();
  const auth = buildKaggleAuthHeader({
    ...(options.env ? { env: options.env } : {}),
    ...(options.homeDir ? { homeDir: options.homeDir } : {}),
  });
  if (!auth) {
    throw new Error("Cannot cancel Kaggle kernel: no KAGGLE_API_TOKEN or ~/.kaggle/kaggle.json credentials found.");
  }
  const [userName, kernelSlugPart] = options.kernelSlug.split("/");
  if (!userName || !kernelSlugPart) {
    throw new Error(`Invalid Kaggle kernelSlug "${options.kernelSlug}": expected <username>/<slug>.`);
  }
  const doFetch = options.fetchFn ?? fetch;
  const resp = await doFetch("https://www.kaggle.com/api/v1/kernels/cancel", {
    method: "POST",
    headers: {
      Authorization: auth,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ userName, kernelSlug: kernelSlugPart }),
  });
  if (!resp.ok && resp.status !== 404) {
    const body = await resp.text().catch(() => "");
    throw new Error(`Kaggle kernel cancel failed (HTTP ${resp.status}): ${body}`);
  }
}

export async function downloadKernelOutput(
  options: KaggleCliBaseOptions & { kernelSlug: string; outDir: string },
): Promise<{ outDir: string; stdout: string }> {
  loadStudioEnv();
  const bin = options.kagglePath ?? process.env.KAGGLE_BIN ?? "kaggle";
  const timeout = options.timeoutMs ?? 300_000;
  const run = options.execFileFn ?? defaultExecFile;
  mkdirSync(options.outDir, { recursive: true });
  try {
    const res = await run(bin, ["kernels", "output", options.kernelSlug, "-p", options.outDir], {
      timeout,
      maxBuffer: 16 * 1024 * 1024,
    });
    return { outDir: options.outDir, stdout: res.stdout };
  } catch (error) {
    throw wrapKaggleError(bin, error);
  }
}

export interface RunKaggleJobOptions extends KaggleCliBaseOptions {
  config: StudioConfig;
  gatekeeper: KaggleQuotaGatekeeper;
  projectedGpuSeconds: number;
  datasetDir?: string;
  createDataset?: boolean;
  versionMessage?: string;
  kernelDir: string;
  kernelSlug: string;
  outputDir: string;
  syncHfSecrets?: boolean;
  secretsDatasetSlug?: string;
  maxPollAttempts?: number;
  pollIntervalMs?: number;
  /** Cancel & resubmit kernel if stuck in queued status longer than this (default 600_000 ms = 10 min). */
  queueStallTimeoutMs?: number;
  /** Max stall cancel+resubmit cycles before throwing KaggleQueueStallError (default 3). */
  maxStallRestarts?: number;
  cancelKernelFn?: KaggleCancelKernelFn;
  nowFn?: () => number;
  sleepFn?: (ms: number) => Promise<void>;
  logFn?: (msg: string) => void;
}

export type RunKaggleJobResult =
  | {
      pushed: false;
      quotaGate: QuotaGateEvaluation;
    }
  | {
      pushed: true;
      quotaGate: QuotaGateEvaluation;
      finalStatus: string;
      outputDir: string;
      stallRestarts: number;
    };

/**
 * Zero-touch quota-gated Kaggle API runner with a 10-minute queue stall watchdog.
 * - Enforces the 80% weekly GPU quota guard before every submission.
 * - Tracks how long a submitted kernel remains in `queued` status without transitioning to `running`.
 * - If queued > `queueStallTimeoutMs` (default 10 min = 600_000 ms), cancels the stalled kernel
 *   and submits a fresh run up to `maxStallRestarts` times.
 */
export async function runKaggleJob(options: RunKaggleJobOptions): Promise<RunKaggleJobResult> {
  loadStudioEnv();
  const quotaGate = options.gatekeeper.evaluateBeforePush(
    options.config,
    options.projectedGpuSeconds,
  );
  if (!quotaGate.allowed) {
    return { pushed: false, quotaGate };
  }

  if (options.syncHfSecrets) {
    const owner = options.kernelSlug.split("/")[0];
    await syncHfTokenToPrivateKaggleDataset({
      config: options.config,
      ...(owner ? { username: owner } : {}),
      ...(options.secretsDatasetSlug ? { secretsDatasetSlug: options.secretsDatasetSlug } : {}),
      ...(options.kagglePath ? { kagglePath: options.kagglePath } : {}),
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.execFileFn ? { execFileFn: options.execFileFn } : {}),
    });
  }

  if (options.datasetDir) {
    await pushDataset({
      dir: options.datasetDir,
      createNew: options.createDataset ?? false,
      ...(options.versionMessage ? { versionMessage: options.versionMessage } : {}),
      ...(options.kagglePath ? { kagglePath: options.kagglePath } : {}),
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.execFileFn ? { execFileFn: options.execFileFn } : {}),
    });
  }

  const doCancel: KaggleCancelKernelFn =
    options.cancelKernelFn ?? ((slug) => cancelKernel({ kernelSlug: slug }));
  const nowFn = options.nowFn ?? (() => Date.now());
  const sleepFn = options.sleepFn ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const log = options.logFn ?? ((m: string) => console.log(m));

  const queueStallTimeoutMs =
    options.queueStallTimeoutMs ??
    options.config.global.kaggle?.queue_stall_timeout_ms ??
    DEFAULT_QUEUE_STALL_TIMEOUT_MS;
  const maxStallRestarts =
    options.maxStallRestarts ??
    options.config.global.kaggle?.max_stall_restarts ??
    DEFAULT_MAX_STALL_RESTARTS;
  const maxAttempts = options.maxPollAttempts ?? 120;
  const pollIntervalMs = options.pollIntervalMs ?? 15_000;

  const submitFresh = async () => {
    await pushKernel({
      dir: options.kernelDir,
      ...(options.kagglePath ? { kagglePath: options.kagglePath } : {}),
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.execFileFn ? { execFileFn: options.execFileFn } : {}),
    });
  };

  await submitFresh();

  let finalStatus = "";
  let queuedSinceMs: number | null = null;
  let stallRestarts = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const statusRes = await getKernelStatus({
      kernelSlug: options.kernelSlug,
      ...(options.kagglePath ? { kagglePath: options.kagglePath } : {}),
      ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.execFileFn ? { execFileFn: options.execFileFn } : {}),
    });
    finalStatus = statusRes.statusText;
    const lower = finalStatus.toLowerCase();

    if (lower.includes("complete")) {
      queuedSinceMs = null;
      break;
    }
    if (lower.includes("error") || lower.includes("cancel")) {
      throw new Error(`Kaggle kernel "${options.kernelSlug}" terminated with status: ${finalStatus}`);
    }

    if (lower.includes("queued")) {
      if (queuedSinceMs === null) {
        queuedSinceMs = nowFn();
      }
      const elapsedQueuedMs = nowFn() - queuedSinceMs;
      if (elapsedQueuedMs > queueStallTimeoutMs) {
        log(
          `[kaggle-watchdog] Kernel "${options.kernelSlug}" stuck in queued for ${elapsedQueuedMs}ms (> ${queueStallTimeoutMs}ms). Aborting and restarting (restart ${stallRestarts + 1}/${maxStallRestarts}).`,
        );
        if (stallRestarts >= maxStallRestarts) {
          await doCancel(options.kernelSlug).catch(() => undefined);
          throw new KaggleQueueStallError(options.kernelSlug, stallRestarts, queueStallTimeoutMs);
        }
        await doCancel(options.kernelSlug);
        stallRestarts += 1;
        queuedSinceMs = null;
        await submitFresh();
        continue;
      }
    } else if (lower.includes("running")) {
      queuedSinceMs = null;
    }

    if (attempt < maxAttempts - 1 && pollIntervalMs > 0) {
      await sleepFn(pollIntervalMs);
    }
  }

  if (!finalStatus.toLowerCase().includes("complete")) {
    throw new Error(
      `Kaggle kernel "${options.kernelSlug}" did not complete within ${maxAttempts} poll attempts (last status: "${finalStatus}").`,
    );
  }

  await downloadKernelOutput({
    kernelSlug: options.kernelSlug,
    outDir: options.outputDir,
    ...(options.kagglePath ? { kagglePath: options.kagglePath } : {}),
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.execFileFn ? { execFileFn: options.execFileFn } : {}),
  });

  return {
    pushed: true,
    quotaGate,
    finalStatus,
    outputDir: options.outputDir,
    stallRestarts,
  };
}
