import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  ApprovedVoiceEngineSchema,
  CategoryIdSchema,
  LanguageCodeSchema,
  isBannedModelName,
  type ApprovedVoiceEngine,
  type LanguageCode,
} from "@animation-studio/core";
import { z } from "zod";
import {
  AcousticPerspectiveSchema,
  AgeCameoTuningPresetSchema,
} from "../mastering/perspective.js";
import type { CharacterVoiceLock } from "./router.js";

export const MoodReferenceEntrySchema = z.strictObject({
  reference_wav: z.string().min(1),
  reference_transcript: z.string().min(1),
  duration_sec: z.number().positive().optional(),
  sample_rate_hz: z.number().int().positive().optional(),
  pitch_hz: z.number().positive().optional(),
  exceeds_10s_warning: z.boolean().optional(),
});
export type MoodReferenceEntry = z.infer<typeof MoodReferenceEntrySchema>;

export const ClonePromptParamsSchema = z.strictObject({
  temperature: z.number().positive().max(2).optional(),
  top_p: z.number().positive().max(1).optional(),
  repetition_penalty: z.number().positive().max(2).optional(),
  guidance_scale: z.number().positive().max(10).optional(),
  cfg_weight: z.number().nonnegative().max(5).optional(),
  cfg_value: z.number().min(0.5).max(5).optional(),
  inference_timesteps: z.number().int().min(4).max(50).optional(),
  denoise: z.boolean().optional(),
  retry_badcase: z.boolean().optional(),
  voxcpm_mode: z.enum(["controllable_clone", "hifi_continuation"]).optional(),
  speaker_hint: z.string().min(1).optional(),
});
export type ClonePromptParams = z.infer<typeof ClonePromptParamsSchema>;

export const VoiceProfileSchema = z
  .strictObject({
    schema_version: z.literal("2.0.0"),
    voice_id: z
      .string()
      .regex(/^[a-z0-9][a-z0-9_-]*$/, "voice_id must be lowercase alphanumeric/underscore/hyphen"),
    character_id: z.string().min(1),
    category: CategoryIdSchema,
    model_preference: ApprovedVoiceEngineSchema,
    fallback_engines: z.array(ApprovedVoiceEngineSchema).default([]),
    language: LanguageCodeSchema.optional(),
    reference_wav: z.string().min(1).optional(),
    reference_transcript: z.string().min(1).optional(),
    clone_prompt_params: ClonePromptParamsSchema.optional(),
    accent: z.string().min(1).optional(),
    register: z.string().min(1).optional(),
    default_wpm: z.number().positive().max(300).optional(),
    speed: z.number().min(0.5).max(2.0).default(1.0),
    role: z.string().min(1).optional(),
    gender: z.enum(["female", "male"]).optional(),
    pitch_hz: z.number().positive().optional(),
    post_preset: z.enum(["velvet_boy", "velvet_girl", "history_boy", "maya2"]).optional(),
    perspective: AcousticPerspectiveSchema.optional(),
    tuning_preset: AgeCameoTuningPresetSchema.optional(),
    clone_mode: z
      .enum(["controllable_clone", "hifi_continuation", "icl_spk", "icl", "spk", "built_in"])
      .optional(),
    built_in_voice: z.string().min(1).optional(),
    attribution_text: z.string().min(1).optional(),
    source_provenance: z.string().min(1).optional(),
    mood_references: z.record(z.string().min(1), MoodReferenceEntrySchema).optional(),
    voice_direction: z.string().min(1).optional(),
    lora_adapter_path: z.string().min(1).optional(),
    usage_notes: z.string().min(1).optional(),
    world_tag: z.string().min(1).optional(),
    series_id: z.string().min(1).optional(),
    mini_story_id: z.string().min(1).optional(),
  })
  .superRefine((val, ctx) => {
    if (isBannedModelName(val.model_preference)) {
      ctx.addIssue({
        code: "custom",
        path: ["model_preference"],
        message: `Banned model "${val.model_preference}" is not allowed in voice_profile.json`,
      });
    }
    if (val.series_id && val.mini_story_id) {
      ctx.addIssue({
        code: "custom",
        path: ["mini_story_id"],
        message: "Voice profile cannot specify both series_id and mini_story_id",
      });
    }
  });
export type VoiceProfile = z.infer<typeof VoiceProfileSchema>;

export interface VoiceProfileLookupOptions {
  workspaceRoot: string;
  category: string;
  characterId: string;
  voiceId?: string;
  seriesId?: string;
  miniStoryId?: string;
}

/**
 * Resolves the canonical `voice_profile.json` path:
 *   1. Dark Romance / serialized cast: `shows/<category>/series/<series_id>/cast/<character_id>/voice_profile.json`
 *   2. Mini-story cast: `shows/<category>/mini_stories/<mini_story_id>/cast/<character_id>/voice_profile.json`
 *   3. Sharded library voice bank: `assets/library/<category>/voices/<voice_id>/voice_profile.json`
 */
export function resolveVoiceProfilePath(options: VoiceProfileLookupOptions): string {
  const root = resolve(options.workspaceRoot);
  if (options.seriesId) {
    return join(
      root,
      "shows",
      options.category,
      "series",
      options.seriesId,
      "cast",
      options.characterId,
      "voice_profile.json",
    );
  }
  if (options.miniStoryId) {
    return join(
      root,
      "shows",
      options.category,
      "mini_stories",
      options.miniStoryId,
      "cast",
      options.characterId,
      "voice_profile.json",
    );
  }
  const vid = options.voiceId ?? options.characterId;
  return join(root, "assets", "library", options.category, "voices", vid, "voice_profile.json");
}

export function loadVoiceProfile(filePath: string): VoiceProfile {
  const abs = resolve(filePath);
  const raw = JSON.parse(readFileSync(abs, "utf8")) as unknown;
  return VoiceProfileSchema.parse(raw);
}

export function saveVoiceProfile(filePath: string, profile: VoiceProfile): string {
  const validated = VoiceProfileSchema.parse(profile);
  const abs = resolve(filePath);
  mkdirSync(dirname(abs), { recursive: true });
  const tmpPath = `${abs}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmpPath, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
  renameSync(tmpPath, abs);
  return abs;
}

/**
 * Checks serialized show/mini-story isolated cast path first, then falls back to
 * the genre's sharded `assets/library/<category>/voices/` library.
 */
export function resolveVoiceProfile(
  options: VoiceProfileLookupOptions,
): { profile: VoiceProfile; path: string; scope: "series" | "mini_story" | "library" } | null {
  const candidates: Array<{ path: string; scope: "series" | "mini_story" | "library" }> = [];
  if (options.seriesId) {
    candidates.push({
      path: resolveVoiceProfilePath({
        workspaceRoot: options.workspaceRoot,
        category: options.category,
        characterId: options.characterId,
        seriesId: options.seriesId,
      }),
      scope: "series",
    });
  }
  if (options.miniStoryId) {
    candidates.push({
      path: resolveVoiceProfilePath({
        workspaceRoot: options.workspaceRoot,
        category: options.category,
        characterId: options.characterId,
        miniStoryId: options.miniStoryId,
      }),
      scope: "mini_story",
    });
  }
  candidates.push({
    path: resolveVoiceProfilePath({
      workspaceRoot: options.workspaceRoot,
      category: options.category,
      characterId: options.characterId,
      ...(options.voiceId ? { voiceId: options.voiceId } : {}),
    }),
    scope: "library",
  });

  for (const cand of candidates) {
    if (existsSync(cand.path)) {
      return { profile: loadVoiceProfile(cand.path), path: cand.path, scope: cand.scope };
    }
  }
  return null;
}

export function voiceProfileToCharacterLock(
  profile: VoiceProfile,
  profilePath?: string,
): CharacterVoiceLock {
  const baseDir = profilePath ? dirname(resolve(profilePath)) : undefined;
  const resolvedRefWav = profile.reference_wav
    ? baseDir
      ? resolve(baseDir, profile.reference_wav)
      : profile.reference_wav
    : undefined;
  const engine: ApprovedVoiceEngine = profile.model_preference;
  const language: LanguageCode | undefined = profile.language;

  const params = profile.clone_prompt_params;
  const inferredGender: "female" | "male" | undefined =
    profile.gender ??
    (profile.post_preset === "velvet_girl"
      ? "female"
      : profile.post_preset === "velvet_boy" || profile.post_preset === "history_boy"
        ? "male"
        : profile.pitch_hz !== undefined
          ? profile.pitch_hz >= 165
            ? "female"
            : profile.pitch_hz <= 145
              ? "male"
              : undefined
          : undefined);
  return {
    engine,
    voice_id: profile.voice_id,
    speed: profile.speed,
    ...(language ? { language } : {}),
    ...(resolvedRefWav ? { reference_audio_path: resolvedRefWav } : {}),
    ...(profile.reference_transcript ? { reference_transcript: profile.reference_transcript } : {}),
    ...(profile.voice_direction ? { voice_direction: profile.voice_direction } : {}),
    ...(inferredGender ? { expected_gender: inferredGender } : {}),
    ...(profile.pitch_hz !== undefined ? { expected_f0_hz: profile.pitch_hz } : {}),
    ...(params?.voxcpm_mode ? { voxcpm_mode: params.voxcpm_mode } : {}),
    ...(params?.cfg_value !== undefined ? { cfg_value: params.cfg_value } : {}),
    ...(params?.inference_timesteps !== undefined
      ? { inference_timesteps: params.inference_timesteps }
      : {}),
    ...(params?.denoise !== undefined ? { denoise: params.denoise } : {}),
    ...(params?.retry_badcase !== undefined ? { retry_badcase: params.retry_badcase } : {}),
    ...(profile.lora_adapter_path ? { lora_adapter_path: profile.lora_adapter_path } : {}),
  };
}
