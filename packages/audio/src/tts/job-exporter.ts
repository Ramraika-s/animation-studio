import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { CategoryIdSchema, ComputeModeSchema, LanguageCodeSchema } from "@animation-studio/core";
import { z } from "zod";
import type { AudioLineCache } from "./cache.js";
import type { ResolvedVoiceLine } from "./router.js";

export const DialogueJobLineSchema = z.strictObject({
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  line_id: z.string().min(1),
  character_id: z.string().min(1),
  engine: z.string().min(1),
  model: z.string().min(1),
  repo_id: z.string().min(1).optional(),
  repo_url: z.url().optional(),
  license: z.enum(["Apache-2.0", "MIT", "Original-Work", "Indic-Open-Model-1.0"]),
  voice_id: z.string().min(1),
  language: LanguageCodeSchema,
  emotion_tag: z.string().nullable(),
  speed: z.number().positive(),
  pause_after_ms: z.number().int().nonnegative(),
  text: z.string().min(1),
  subtitle_text: z.string().min(1),
  rhubarb_text: z.string().min(1),
  reference_audio_path: z.string().min(1).optional(),
  reference_transcript: z.string().min(1).optional(),
  voice_direction: z.string().min(1).optional(),
  expected_gender: z.enum(["female", "male"]).optional(),
  expected_f0_hz: z.number().positive().optional(),
  voxcpm_mode: z.enum(["controllable_clone", "hifi_continuation"]).optional(),
  cfg_value: z.number().min(0.5).max(5.0).optional(),
  inference_timesteps: z.number().int().min(4).max(50).optional(),
  denoise: z.boolean().optional(),
  retry_badcase: z.boolean().optional(),
  lora_adapter_path: z.string().min(1).optional(),
  output_relative_path: z.string().min(1),
});
export type DialogueJobLine = z.infer<typeof DialogueJobLineSchema>;

export const DialogueJobSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  job_id: z.string().min(1),
  episode_id: z.string().min(1),
  category: CategoryIdSchema,
  language: LanguageCodeSchema,
  compute_target: ComputeModeSchema,
  created_at: z.iso.datetime(),
  total_lines: z.number().int().nonnegative(),
  cached_lines: z.number().int().nonnegative(),
  pending_lines: z.number().int().nonnegative(),
  lines: z.array(DialogueJobLineSchema),
});
export type DialogueJob = z.infer<typeof DialogueJobSchema>;

export interface ExportDialogueJobOptions {
  jobId: string;
  episodeId: string;
  category: string;
  language: z.infer<typeof LanguageCodeSchema>;
  computeTarget: z.infer<typeof ComputeModeSchema>;
  resolvedLines: ReadonlyArray<ResolvedVoiceLine>;
  cache: AudioLineCache;
  outputPath?: string;
}

export function exportDialogueJob(options: ExportDialogueJobOptions): DialogueJob {
  const { cached, dirty } = options.cache.partitionLines(options.resolvedLines);

  // Exclude human drop-ins from cloud synthesis job; those must be ingested locally.
  const synthesisDirty = dirty.filter((item) => item.line.source !== "human_drop_in");

  const job = DialogueJobSchema.parse({
    schema_version: "1.0.0",
    job_id: options.jobId,
    episode_id: options.episodeId,
    category: options.category,
    language: options.language,
    compute_target: options.computeTarget,
    created_at: new Date().toISOString(),
    total_lines: options.resolvedLines.length,
    cached_lines: cached.length,
    pending_lines: synthesisDirty.length,
    lines: synthesisDirty.map((item) => ({
      hash: item.hash,
      line_id: item.line.lineId,
      character_id: item.line.characterId,
      engine: item.line.engine,
      model: item.line.model,
      ...(item.line.repoId ? { repo_id: item.line.repoId } : {}),
      ...(item.line.repoUrl ? { repo_url: item.line.repoUrl } : {}),
      license: item.line.license,
      voice_id: item.line.voiceId,
      language: item.line.language,
      emotion_tag: item.line.emotionTag,
      speed: item.line.speed,
      pause_after_ms: item.line.pauseAfterMs,
      text: item.line.ttsText,
      subtitle_text: item.line.subtitleText,
      rhubarb_text: item.line.rhubarbText,
      ...(item.line.referenceAudioPath
        ? { reference_audio_path: item.line.referenceAudioPath }
        : {}),
      ...(item.line.referenceTranscript
        ? { reference_transcript: item.line.referenceTranscript }
        : {}),
      ...(item.line.voiceDirection ? { voice_direction: item.line.voiceDirection } : {}),
      ...(item.line.expectedGender ? { expected_gender: item.line.expectedGender } : {}),
      ...(item.line.expectedF0Hz !== null ? { expected_f0_hz: item.line.expectedF0Hz } : {}),
      ...(item.line.voxcpmMode ? { voxcpm_mode: item.line.voxcpmMode } : {}),
      ...(item.line.cfgValue !== null ? { cfg_value: item.line.cfgValue } : {}),
      ...(item.line.inferenceTimesteps !== null
        ? { inference_timesteps: item.line.inferenceTimesteps }
        : {}),
      ...(item.line.denoise !== null ? { denoise: item.line.denoise } : {}),
      ...(item.line.retryBadcase !== null ? { retry_badcase: item.line.retryBadcase } : {}),
      ...(item.line.loraAdapterPath ? { lora_adapter_path: item.line.loraAdapterPath } : {}),
      output_relative_path: `${item.hash}/audio.wav`,
    })),
  });

  if (options.outputPath) {
    mkdirSync(dirname(options.outputPath), { recursive: true });
    writeFileSync(options.outputPath, `${JSON.stringify(job, null, 2)}\n`, "utf8");
  }

  return job;
}
