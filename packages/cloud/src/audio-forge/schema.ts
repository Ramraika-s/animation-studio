import { LicenseEntrySchema, isBannedModelName } from "@animation-studio/core";
import { z } from "zod";

export const APPROVED_SFX_ENGINE = "moss_soundeffect_v2" as const;
export const APPROVED_SFX_REPO_ID = "OpenMOSS-Team/MOSS-SoundEffect-v2.0" as const;
export const APPROVED_SFX_REPO_URL =
  "https://huggingface.co/OpenMOSS-Team/MOSS-SoundEffect-v2.0" as const;
export const APPROVED_SFX_MAX_DURATION_SEC = 30;
export const APPROVED_SFX_SAMPLE_RATE = 48000;

export const APPROVED_BGM_ENGINE = "ace_step_1_5" as const;
export const APPROVED_BGM_REPO_ID = "ACE-Step/acestep-v15-xl-turbo-diffusers" as const;
export const APPROVED_BGM_REPO_URL =
  "https://huggingface.co/ACE-Step/acestep-v15-xl-turbo-diffusers" as const;

export const AudioForgeEngineSchema = z.enum([APPROVED_SFX_ENGINE, APPROVED_BGM_ENGINE]);
export type AudioForgeEngine = z.infer<typeof AudioForgeEngineSchema>;

const SAFE_BUCKET_RE = /^[a-z0-9][a-z0-9_-]*$/;
const SAFE_WAV_FILENAME_RE = /^[a-z0-9][a-z0-9_.-]*\.wav$/;

export const AudioForgeTaskSchema = z
  .strictObject({
    task_id: z.string().min(1),
    kind: z.enum(["sfx", "bgm"]),
    engine: AudioForgeEngineSchema,
    repo_id: z.string().min(1),
    repo_url: z.url(),
    license: z.enum(["Apache-2.0", "MIT"]),
    bucket: z.string().regex(SAFE_BUCKET_RE, "bucket must be lowercase alphanumeric/underscore/hyphen"),
    filename: z
      .string()
      .regex(SAFE_WAV_FILENAME_RE, "filename must be a safe lowercase .wav name")
      .refine((f) => !f.includes(".."), "filename must not contain '..'"),
    prompt: z
      .string()
      .min(1)
      .refine((s) => !isBannedModelName(s), "prompt references a banned model"),
    lyrics: z.string().optional(),
    duration_sec: z.number().positive(),
    sample_rate: z.number().int().positive().default(APPROVED_SFX_SAMPLE_RATE),
    seed: z.number().int().nonnegative().optional(),
    tags: z.array(z.string().min(1)).default([]),
    mood_tags: z.array(z.string().min(1)).default([]),
    notes: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.kind === "sfx") {
      if (val.engine !== APPROVED_SFX_ENGINE) {
        ctx.addIssue({
          code: "custom",
          path: ["engine"],
          message: `SFX tasks must use "${APPROVED_SFX_ENGINE}"`,
        });
      }
      if (val.repo_id !== APPROVED_SFX_REPO_ID) {
        ctx.addIssue({
          code: "custom",
          path: ["repo_id"],
          message: `SFX tasks must pin repo_id "${APPROVED_SFX_REPO_ID}"`,
        });
      }
      if (val.duration_sec > APPROVED_SFX_MAX_DURATION_SEC) {
        ctx.addIssue({
          code: "custom",
          path: ["duration_sec"],
          message: `SFX duration_sec must be <= ${APPROVED_SFX_MAX_DURATION_SEC}s for MOSS-SoundEffect-v2.0`,
        });
      }
    } else {
      if (val.engine !== APPROVED_BGM_ENGINE) {
        ctx.addIssue({
          code: "custom",
          path: ["engine"],
          message: `BGM tasks must use "${APPROVED_BGM_ENGINE}"`,
        });
      }
      if (val.repo_id !== APPROVED_BGM_REPO_ID) {
        ctx.addIssue({
          code: "custom",
          path: ["repo_id"],
          message: `BGM tasks must pin repo_id "${APPROVED_BGM_REPO_ID}"`,
        });
      }
      if (val.duration_sec > 240) {
        ctx.addIssue({
          code: "custom",
          path: ["duration_sec"],
          message: "BGM duration_sec must be <= 240s",
        });
      }
    }
  });
export type AudioForgeTask = z.infer<typeof AudioForgeTaskSchema>;

export const AudioForgeJobSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  job_id: z.string().min(1),
  compute_target: z.enum(["kaggle", "colab_fallback", "local"]),
  kaggle_username: z.string().min(1).optional(),
  created_at: z.iso.datetime(),
  tasks: z.array(AudioForgeTaskSchema).min(1),
});
export type AudioForgeJob = z.infer<typeof AudioForgeJobSchema>;

export const AudioForgeOutputItemSchema = z.strictObject({
  task_id: z.string().min(1),
  kind: z.enum(["sfx", "bgm"]),
  engine: AudioForgeEngineSchema,
  model: z.string().min(1),
  repo_id: z.string().min(1),
  license: z.enum(["Apache-2.0", "MIT"]),
  bucket: z.string().regex(SAFE_BUCKET_RE),
  filename: z.string().regex(SAFE_WAV_FILENAME_RE),
  wav_relative_path: z.string().min(1),
  duration_sec: z.number().positive(),
  sample_rate: z.number().int().positive(),
  prompt: z.string().min(1),
  tags: z.array(z.string().min(1)).default([]),
  mood_tags: z.array(z.string().min(1)).default([]),
  notes: z.string().nullable().optional(),
  gpu_device: z.string().min(1).optional(),
});
export type AudioForgeOutputItem = z.infer<typeof AudioForgeOutputItemSchema>;

export const AudioForgeOutputManifestSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  job_id: z.string().min(1),
  compute_backend: z.enum(["kaggle", "colab_fallback", "local"]),
  gpu_seconds_used: z.number().nonnegative(),
  wall_clock_sec: z.number().nonnegative(),
  completed_at: z.iso.datetime(),
  aborted_timeout: z.boolean().default(false),
  remaining_task_ids: z.array(z.string().min(1)).default([]),
  items: z.array(AudioForgeOutputItemSchema),
  licenses: z.array(LicenseEntrySchema).min(1),
});
export type AudioForgeOutputManifest = z.infer<typeof AudioForgeOutputManifestSchema>;
