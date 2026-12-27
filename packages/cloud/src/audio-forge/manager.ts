import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { ComputeMode, StudioConfig } from "@animation-studio/core";
import type { KaggleQuotaGatekeeper, QuotaGateEvaluation } from "../quota/guard.js";
import {
  APPROVED_BGM_ENGINE,
  APPROVED_SFX_ENGINE,
  AudioForgeJobSchema,
  type AudioForgeJob,
} from "./schema.js";

export interface AudioForgeTaskInput {
  taskId: string;
  kind: "sfx" | "bgm";
  bucket: string;
  filename: string;
  prompt: string;
  lyrics?: string;
  durationSec: number;
  sampleRate?: number;
  seed?: number;
  tags?: string[];
  moodTags?: string[];
  notes?: string;
}

export interface CreateAudioForgeJobOptions {
  jobId: string;
  config: StudioConfig;
  computeTarget?: ComputeMode;
  kaggleUsername?: string;
  gatekeeper?: KaggleQuotaGatekeeper;
  projectedGpuSeconds?: number;
  tasks: ReadonlyArray<AudioForgeTaskInput>;
  outputPath?: string;
}

export type CreateAudioForgeJobResult =
  | {
      allowed: true;
      quotaGate: QuotaGateEvaluation | null;
      job: AudioForgeJob;
    }
  | {
      allowed: false;
      quotaGate: QuotaGateEvaluation;
      job: null;
    };

/**
 * Builds a validated `audio_forge_job.json` pulling verified commercial-safe repo IDs
 * from `studio_config.json`. When targeting `kaggle` and a `gatekeeper` is provided,
 * enforces the 80% weekly GPU quota guard before emitting the job.
 */
export function createAudioForgeJob(
  options: CreateAudioForgeJobOptions,
): CreateAudioForgeJobResult {
  const computeTarget: ComputeMode = options.computeTarget ?? options.config.global.compute_mode;
  let quotaGate: QuotaGateEvaluation | null = null;

  if (computeTarget === "kaggle" && options.gatekeeper) {
    const projected =
      options.projectedGpuSeconds ?? Math.max(60, options.tasks.length * 45);
    quotaGate = options.gatekeeper.evaluateBeforePush(options.config, projected);
    if (!quotaGate.allowed) {
      return { allowed: false, quotaGate, job: null };
    }
  }

  const sfxReg = options.config.model_registry.audio_forge.moss_soundeffect_v2;
  const bgmReg = options.config.model_registry.audio_forge.ace_step_1_5;

  const job = AudioForgeJobSchema.parse({
    schema_version: "1.0.0",
    job_id: options.jobId,
    compute_target: computeTarget,
    ...(options.kaggleUsername ? { kaggle_username: options.kaggleUsername } : {}),
    created_at: new Date().toISOString(),
    tasks: options.tasks.map((task) => {
      const isSfx = task.kind === "sfx";
      const reg = isSfx ? sfxReg : bgmReg;
      return {
        task_id: task.taskId,
        kind: task.kind,
        engine: isSfx ? APPROVED_SFX_ENGINE : APPROVED_BGM_ENGINE,
        repo_id: reg.repo_id,
        repo_url: reg.repo_url,
        license: reg.license,
        bucket: task.bucket,
        filename: task.filename,
        prompt: task.prompt,
        ...(task.lyrics ? { lyrics: task.lyrics } : {}),
        duration_sec: task.durationSec,
        sample_rate: task.sampleRate ?? sfxReg.sample_rate,
        ...(task.seed !== undefined ? { seed: task.seed } : {}),
        tags: task.tags ?? [],
        mood_tags: task.moodTags ?? [],
        ...(task.notes ? { notes: task.notes } : {}),
      };
    }),
  });

  if (options.outputPath) {
    const full = resolve(options.outputPath);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, `${JSON.stringify(job, null, 2)}\n`, "utf8");
  }

  return { allowed: true, quotaGate, job };
}
