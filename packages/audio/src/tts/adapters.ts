import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { ApprovedVoiceEngine, LanguageCode } from "@animation-studio/core";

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

    const { writeFileSync, mkdirSync } = await import("node:fs");
    mkdirSync(dirname(request.outputWavPath), { recursive: true });
    const bytes = Buffer.from(await response.arrayBuffer());
    writeFileSync(request.outputWavPath, bytes);
    return { wavPath: request.outputWavPath };
  }
}

export type LocalPythonEngine = "chatterbox_multilingual" | "indic_f5" | "indic_parler_tts";

export function defaultPythonWorkerPath(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  // Works both from src/tts and dist/tts
  return join(here, "..", "..", "python", "tts_worker.py");
}

export class PythonWorkerTtsAdapter implements TtsAdapter {
  readonly engine: LocalPythonEngine;
  readonly pythonBin: string;
  readonly workerScript: string;

  constructor(
    engine: LocalPythonEngine,
    options?: { pythonBin?: string; workerScript?: string },
  ) {
    this.engine = engine;
    this.pythonBin = options?.pythonBin ?? process.env.STUDIO_PYTHON_BIN ?? "python3";
    this.workerScript = options?.workerScript ?? defaultPythonWorkerPath();
  }

  async synthesize(request: TtsSynthesisRequest): Promise<{ wavPath: string }> {
    if (!existsSync(this.workerScript)) {
      throw new Error(`Python TTS worker script not found at ${this.workerScript}`);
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

    try {
      await execFileAsync(this.pythonBin, args, { maxBuffer: 4 * 1024 * 1024 });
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

export function createLocalTtsAdapter(engine: ApprovedVoiceEngine): TtsAdapter {
  switch (engine) {
    case "orpheus_3b":
      return new OrpheusLocalAdapter();
    case "chatterbox_multilingual":
    case "indic_f5":
    case "indic_parler_tts":
      return new PythonWorkerTtsAdapter(engine);
    case "maya2_native":
      throw new Error(
        "Maya 2 Native (Maya3) is a cloud GPU primary engine. Export uncached lines with exportDialogueJob() for Kaggle/Colab execution instead of running locally.",
      );
  }
}
