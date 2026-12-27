import { execFile } from "node:child_process";
import { mkdirSync } from "node:fs";
import { promisify } from "node:util";
import { loadStudioEnv, type StudioConfig } from "@animation-studio/core";
import type { KaggleQuotaGatekeeper, QuotaGateEvaluation } from "../quota/guard.js";
import {
  assertNoPublicDatasetFlags,
  syncHfTokenToPrivateKaggleDataset,
} from "./secrets.js";

const execFileAsync = promisify(execFile);

export type KaggleExecFileFn = (
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number },
) => Promise<{ stdout: string; stderr: string }>;

const defaultExecFile: KaggleExecFileFn = async (file, args, options) => {
  const res = await execFileAsync(file, args, options);
  return { stdout: res.stdout, stderr: res.stderr };
};

function wrapKaggleError(bin: string, error: unknown): Error {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (code === "ENOENT") {
    return new Error(
      `Kaggle CLI ("${bin}") not found on PATH. Install it via \`pip install kaggle\` and place your credentials at ~/.kaggle/kaggle.json (gitignored), or submit the generated Kaggle MCP job spec to https://www.kaggle.com/mcp.`,
    );
  }
  const message = error instanceof Error ? error.message : String(error);
  return new Error(`Kaggle CLI execution failed: ${message}`);
}

export interface KaggleCliBaseOptions {
  kagglePath?: string;
  timeoutMs?: number;
  execFileFn?: KaggleExecFileFn;
}

export async function pushDataset(
  options: KaggleCliBaseOptions & {
    dir: string;
    createNew: boolean;
    versionMessage?: string;
  },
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
        options.versionMessage ?? "Automated animation-studio job update",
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
    };

/**
 * Quota-gated Kaggle job orchestrator.
 * ALWAYS checks the 80% weekly GPU quota guard before invoking any Kaggle CLI command.
 * Refuses to push when >= 80% and NEVER silently auto-falls back.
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

  await pushKernel({
    dir: options.kernelDir,
    ...(options.kagglePath ? { kagglePath: options.kagglePath } : {}),
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.execFileFn ? { execFileFn: options.execFileFn } : {}),
  });

  const maxAttempts = options.maxPollAttempts ?? 60;
  const pollIntervalMs = options.pollIntervalMs ?? 15_000;
  let finalStatus = "";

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
      break;
    }
    if (lower.includes("error") || lower.includes("cancel")) {
      throw new Error(`Kaggle kernel "${options.kernelSlug}" terminated with status: ${finalStatus}`);
    }
    if (attempt < maxAttempts - 1 && pollIntervalMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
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
  };
}
