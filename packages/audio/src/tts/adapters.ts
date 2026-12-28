import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { ApprovedVoiceEngine, LanguageCode } from "@animation-studio/core";
import { ensureLocalTtsRuntime, resolveLocalTtsPython, resolveOrpheusGgufPath } from "./bootstrap.js";

const execFileAsync = promisify(execFile);

export interface TtsSynthesisRequest {
  engine: ApprovedVoiceEngine;
  text: string;
  voiceId: string;
  language: LanguageCode;
  speed: number;
  emotionTag?: string | null;
  outputWavPath: string;
}

export interface TtsAdapter {
  readonly engine: ApprovedVoiceEngine;
  synthesize(request: TtsSynthesisRequest): Promise<{ wavPath: string }>;
}

export class OrpheusLocalAdapter implements TtsAdapter {
  readonly engine: ApprovedVoiceEngine = "orpheus_3b";
  readonly serverUrl: string;

  constructor(serverUrl: string = process.env.ORPHEUS_SERVER_URL ?? "http://127.0.0.1:5005") {
    this.serverUrl = serverUrl.replace(/\/+$/, "");
  }

  async synthesize(request: TtsSynthesisRequest): Promise<{ wavPath: string }> {
    const endpoint = `${this.serverUrl}/v1/audio/speech`;
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: "orpheus-3b",
          input: request.text,
          voice: request.voiceId,
          speed: request.speed,
          response_format: "wav",
        }),
      });
    } catch (error) {
      throw new Error(
        `Could not reach local Orpheus 3B server at ${endpoint}. Start a local GGUF/llama.cpp Orpheus 3B server or set ORPHEUS_SERVER_URL (original error: ${error instanceof Error ? error.message : String(error)}).`,
      );
    }

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`Orpheus 3B server returned HTTP ${response.status}: ${body}`);
    }

    mkdirSync(dirname(request.outputWavPath), { recursive: true });
    const bytes = Buffer.from(await response.arrayBuffer());
    writeFileSync(request.outputWavPath, bytes);
    return { wavPath: request.outputWavPath };
  }
}

export type LocalPythonEngine = "orpheus_3b" | "indic_parler_tts" | "indic_speak";

export function defaultPythonWorkerPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  // Works both from src/tts and dist/tts
  return join(here, "..", "..", "python", "tts_worker.py");
}

export interface PythonWorkerAdapterOptions {
  pythonBin?: string;
  workerScript?: string;
  autoBootstrap?: boolean;
  workspaceRoot?: string;
  llamaServerPath?: string;
  ggufPath?: string;
  serverUrl?: string;
  mockBackend?: boolean;
}

export class PythonWorkerTtsAdapter implements TtsAdapter {
  readonly engine: LocalPythonEngine;
  readonly pythonBin: string | undefined;
  readonly workerScript: string;
  readonly autoBootstrap: boolean;
  readonly workspaceRoot: string | undefined;
  readonly llamaServerPath: string | undefined;
  readonly ggufPath: string | undefined;
  readonly serverUrl: string | undefined;
  readonly mockBackend: boolean;

  constructor(engine: LocalPythonEngine, options?: PythonWorkerAdapterOptions) {
    this.engine = engine;
    this.pythonBin = options?.pythonBin;
    this.workerScript = options?.workerScript ?? defaultPythonWorkerPath();
    this.autoBootstrap = options?.autoBootstrap === true;
    this.workspaceRoot = options?.workspaceRoot;
    this.llamaServerPath = options?.llamaServerPath;
    this.ggufPath = options?.ggufPath;
    this.serverUrl = options?.serverUrl;
    this.mockBackend = options?.mockBackend === true;
  }

  async synthesize(request: TtsSynthesisRequest): Promise<{ wavPath: string }> {
    if (!existsSync(this.workerScript)) {
      throw new Error(`Python TTS worker script not found at ${this.workerScript}`);
    }

    let pythonBin = resolveLocalTtsPython({
      ...(this.pythonBin ? { pythonBin: this.pythonBin } : {}),
      ...(this.workspaceRoot ? { workspaceRoot: this.workspaceRoot } : {}),
    });
    let ggufPath =
      this.engine === "orpheus_3b"
        ? resolveOrpheusGgufPath({
            ...(this.ggufPath ? { ggufPath: this.ggufPath } : {}),
            ...(this.workspaceRoot ? { workspaceRoot: this.workspaceRoot } : {}),
          })
        : undefined;

    if (this.autoBootstrap && !this.mockBackend) {
      const boot = await ensureLocalTtsRuntime({
        engine: this.engine,
        ...(this.workspaceRoot ? { workspaceRoot: this.workspaceRoot } : {}),
        ...(this.ggufPath ? { ggufPath: this.ggufPath } : {}),
        ...(this.serverUrl ? { serverUrl: this.serverUrl } : {}),
      });
      pythonBin = boot.pythonBin;
      if (boot.ggufPath) {
        ggufPath = boot.ggufPath;
      }
    }

    const args = [
      this.workerScript,
      "--engine",
      this.engine,
      "--text",
      request.text,
      "--voice-id",
      request.voiceId,
      "--language",
      request.language,
      "--speed",
      String(request.speed),
      "--output",
      request.outputWavPath,
    ];
    if (request.emotionTag) {
      args.push("--emotion-tag", request.emotionTag);
    }
    if (this.llamaServerPath) {
      args.push("--llama-server", this.llamaServerPath);
    }
    if (ggufPath && !this.serverUrl) {
      args.push("--gguf-path", ggufPath);
    }
    if (this.serverUrl) {
      args.push("--server-url", this.serverUrl);
    }
    if (this.mockBackend) {
      args.push("--mock-backend");
    }

    try {
      await execFileAsync(pythonBin, args, { maxBuffer: 4 * 1024 * 1024 });
    } catch (error) {
      const stderr =
        error && typeof error === "object" && "stderr" in error ? String(error.stderr) : "";
      throw new Error(
        `Local TTS worker failed for ${this.engine}. ${stderr || (error instanceof Error ? error.message : String(error))}`,
      );
    }

    return { wavPath: request.outputWavPath };
  }
}

export function createLocalTtsAdapter(
  engine: ApprovedVoiceEngine,
  options?: PythonWorkerAdapterOptions,
): TtsAdapter {
  switch (engine) {
    case "orpheus_3b":
    case "indic_parler_tts":
    case "indic_speak":
      return new PythonWorkerTtsAdapter(engine, options);
    case "voxcpm2":
    case "maya2_native":
    case "qwen3_tts":
    case "dia_1_6b":
      throw new Error(
        `${engine} is a cloud GPU primary engine. Export uncached lines with exportDialogueJob() for Kaggle/Colab execution instead of running locally.`,
      );
  }
}
