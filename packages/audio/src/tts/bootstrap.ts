import { execFile } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import {
  findWorkspaceRoot,
  resolveUvBinary,
  type ApprovedVoiceEngine,
} from "@animation-studio/core";

const execFileAsync = promisify(execFile);

export const LOCAL_TTS_PYTHON_VERSION = "3.12" as const;
export const ORPHEUS_GGUF_REPO_ID = "unsloth/orpheus-3b-0.1-ft-GGUF" as const;
export const ORPHEUS_GGUF_FILENAME = "orpheus-3b-0.1-ft-Q8_0.gguf" as const;

export const ORPHEUS_PYTHON_PACKAGES = [
  "snac",
  "soundfile",
  "numpy",
  "requests",
  "huggingface_hub",
] as const;

export const INDIC_SPEAK_PYTHON_PACKAGES = [
  "torch",
  "transformers",
  "accelerate",
  "soundfile",
  "huggingface_hub",
] as const;

export const INDIC_PARLER_TTS_PYTHON_PACKAGES = [
  "parler-tts",
  "transformers",
  "soundfile",
  "torch",
] as const;

export type LocalBootstrapEngine = "orpheus_3b" | "indic_parler_tts" | "indic_speak";

export type BootstrapExecFn = (
  file: string,
  args: string[],
  options?: { env?: NodeJS.ProcessEnv; maxBuffer?: number },
) => Promise<{ stdout: string; stderr: string }>;

const defaultBootstrapExec: BootstrapExecFn = async (file, args, options) => {
  const res = await execFileAsync(file, args, {
    env: options?.env,
    maxBuffer: options?.maxBuffer ?? 8 * 1024 * 1024,
  });
  return { stdout: res.stdout, stderr: res.stderr };
};

function safeRoot(workspaceRoot?: string): string {
  if (workspaceRoot) return resolve(workspaceRoot);
  try {
    return findWorkspaceRoot();
  } catch {
    return process.cwd();
  }
}

export function getPackagesForLocalEngine(engine: LocalBootstrapEngine): readonly string[] {
  switch (engine) {
    case "orpheus_3b":
      return ORPHEUS_PYTHON_PACKAGES;
    case "indic_parler_tts":
      return INDIC_PARLER_TTS_PYTHON_PACKAGES;
    case "indic_speak":
      return INDIC_SPEAK_PYTHON_PACKAGES;
  }
}

export function resolveLocalTtsPython(options?: {
  pythonBin?: string;
  workspaceRoot?: string;
  env?: NodeJS.ProcessEnv;
}): string {
  const env = options?.env ?? process.env;
  const root = safeRoot(options?.workspaceRoot);

  if (options?.pythonBin?.trim()) {
    return options.pythonBin.trim();
  }
  if (env.LOCAL_TTS_PYTHON?.trim()) {
    const val = env.LOCAL_TTS_PYTHON.trim();
    return val.startsWith("/") ? val : resolve(root, val);
  }
  if (env.STUDIO_PYTHON_BIN?.trim()) {
    return env.STUDIO_PYTHON_BIN.trim();
  }
  const repoVenvPython = join(root, ".venv", "bin", "python");
  if (existsSync(repoVenvPython)) {
    return repoVenvPython;
  }
  return "python3";
}

export function resolveOrpheusGgufPath(options?: {
  ggufPath?: string;
  workspaceRoot?: string;
  env?: NodeJS.ProcessEnv;
}): string {
  const env = options?.env ?? process.env;
  const root = safeRoot(options?.workspaceRoot);

  if (options?.ggufPath?.trim()) {
    const val = options.ggufPath.trim();
    return val.startsWith("/") ? val : resolve(root, val);
  }
  if (env.ORPHEUS_GGUF_PATH?.trim()) {
    const val = env.ORPHEUS_GGUF_PATH.trim();
    return val.startsWith("/") ? val : resolve(root, val);
  }
  return join(root, ".models", ORPHEUS_GGUF_FILENAME);
}

export interface LocalTtsBootstrapPlan {
  engine: LocalBootstrapEngine;
  workspaceRoot: string;
  uvBin: string;
  venvDir: string;
  venvPython: string;
  ggufPath: string | null;
  needsVenv: boolean;
  packagesToInstall: string[];
  needsGgufDownload: boolean;
  commands: Array<{ bin: string; args: string[]; description: string }>;
}

/**
 * Pure read-only planner describing the exact lazy on-demand `uv` Python 3.12
 * bootstrap steps required before running local TTS synthesis. NEVER creates
 * `.venv/` or downloads model weights by itself.
 */
export function planLocalTtsBootstrap(options: {
  engine: LocalBootstrapEngine;
  workspaceRoot?: string;
  env?: NodeJS.ProcessEnv;
  uvPath?: string;
  ggufPath?: string;
  serverUrl?: string;
  downloadGgufIfMissing?: boolean;
}): LocalTtsBootstrapPlan {
  const env = options.env ?? process.env;
  const root = safeRoot(options.workspaceRoot);
  const uv = resolveUvBinary({ uvPath: options.uvPath, env });
  const venvDir = join(root, ".venv");
  const venvPython = join(venvDir, "bin", "python");
  const needsVenv = !existsSync(venvPython);
  const packagesToInstall = [...getPackagesForLocalEngine(options.engine)];

  const usesExternalServer = Boolean(options.serverUrl?.trim() || env.ORPHEUS_SERVER_URL?.trim());
  const ggufPath =
    options.engine === "orpheus_3b"
      ? resolveOrpheusGgufPath({ ggufPath: options.ggufPath, workspaceRoot: root, env })
      : null;
  const needsGgufDownload =
    options.engine === "orpheus_3b" &&
    !usesExternalServer &&
    options.downloadGgufIfMissing !== false &&
    ggufPath !== null &&
    !existsSync(ggufPath);

  const commands: LocalTtsBootstrapPlan["commands"] = [];
  if (needsVenv) {
    commands.push({
      bin: uv.bin,
      args: ["venv", "--python", LOCAL_TTS_PYTHON_VERSION, venvDir],
      description: `Create dedicated Python ${LOCAL_TTS_PYTHON_VERSION} .venv for local TTS (avoids system Python wheel breakage)`,
    });
  }
  commands.push({
    bin: uv.bin,
    args: ["pip", "install", "--python", venvPython, ...packagesToInstall],
    description: `Install minimal packages required for ${options.engine}`,
  });
  if (needsGgufDownload && ggufPath) {
    const modelsDir = join(root, ".models");
    const downloadScript = [
      "import os, pathlib, sys",
      "from huggingface_hub import hf_hub_download",
      "models_dir = pathlib.Path(sys.argv[1])",
      "models_dir.mkdir(parents=True, exist_ok=True)",
      "token = os.environ.get('HF_TOKEN') or os.environ.get('HUGGING_FACE_HUB_TOKEN') or None",
      "path = hf_hub_download(repo_id=sys.argv[2], filename=sys.argv[3], local_dir=str(models_dir), token=token)",
      "print(path)",
    ].join("; ");
    commands.push({
      bin: venvPython,
      args: ["-c", downloadScript, modelsDir, ORPHEUS_GGUF_REPO_ID, ORPHEUS_GGUF_FILENAME],
      description: `Lazily download ${ORPHEUS_GGUF_FILENAME} from ${ORPHEUS_GGUF_REPO_ID} into .models/`,
    });
  }

  return {
    engine: options.engine,
    workspaceRoot: root,
    uvBin: uv.bin,
    venvDir,
    venvPython,
    ggufPath,
    needsVenv,
    packagesToInstall,
    needsGgufDownload,
    commands,
  };
}

export interface EnsureLocalTtsRuntimeResult {
  plan: LocalTtsBootstrapPlan;
  pythonBin: string;
  ggufPath: string | null;
  executedCommands: number;
}

/**
 * Lazy on-demand bootstrap invoked ONLY when the user explicitly requests local
 * TTS synthesis with `autoBootstrap: true`. NEVER called by tests or `doctor`.
 */
export async function ensureLocalTtsRuntime(options: {
  engine: LocalBootstrapEngine;
  workspaceRoot?: string;
  env?: NodeJS.ProcessEnv;
  uvPath?: string;
  ggufPath?: string;
  serverUrl?: string;
  downloadGgufIfMissing?: boolean;
  execFileFn?: BootstrapExecFn;
}): Promise<EnsureLocalTtsRuntimeResult> {
  const env = options.env ?? process.env;
  const plan = planLocalTtsBootstrap(options);
  const run = options.execFileFn ?? defaultBootstrapExec;

  if (plan.commands.length === 0) {
    return {
      plan,
      pythonBin: plan.venvPython,
      ggufPath: plan.ggufPath,
      executedCommands: 0,
    };
  }

  if (plan.needsGgufDownload) {
    mkdirSync(join(plan.workspaceRoot, ".models"), { recursive: true });
  }

  for (const cmd of plan.commands) {
    try {
      await run(cmd.bin, cmd.args, { env });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      throw new Error(
        `On-demand local TTS bootstrap step failed (${cmd.description}): ${msg}`,
      );
    }
  }

  return {
    plan,
    pythonBin: plan.venvPython,
    ggufPath: plan.ggufPath,
    executedCommands: plan.commands.length,
  };
}
