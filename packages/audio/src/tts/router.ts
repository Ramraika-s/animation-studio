import {
  ApprovedVoiceEngineSchema,
  LanguageCodeSchema,
  isBannedModelName,
  type AllowedCommercialLicense,
  type ApprovedVoiceEngine,
  type ComputeMode,
  type LanguageCode,
  type LicenseEntry,
  type QuotaExceededChoice,
  type StudioConfig,
} from "@animation-studio/core";
import { z } from "zod";
import { applyPronunciationLexicon, type PronunciationLexicon } from "./lexicon.js";
import { VOICE_ENGINE_METADATA, normalizeDialogueText } from "./normalizer.js";

export function isDisallowedVoiceModel(name: string): boolean {
  if (isBannedModelName(name)) {
    return true;
  }
  const normalized = name.toLowerCase().replace(/[\s._\-/:]+/g, "");
  return /kokoro|chatterbox/.test(normalized);
}

export const VoxCpmModeSchema = z.enum(["controllable_clone", "hifi_continuation"]);
export type VoxCpmMode = z.infer<typeof VoxCpmModeSchema>;

export const DEFAULT_VOXCPM_CFG_BY_CATEGORY = {
  dark_romance: 1.9,
  history: 1.75,
} as const;

export const DEFAULT_DARK_ROMANCE_VOICE_DIRECTION =
  "slow, warm, intimate" as const;

export const DEFAULT_HISTORY_NARRATOR_DIRECTION =
  "lively, witty, conversational" as const;

export const FORBIDDEN_CLONE_REGISTER_PATTERN =
  /\b(?:low|deep|alto|mezzo|baritone|tenor|soprano|bass|contralto|voiced)\b/gi;

export interface StyleOnlyDirectionCheck {
  valid: boolean;
  wordCount: number;
  forbiddenTerms: string[];
  errors: string[];
}

export function validateStyleOnlyVoiceDirection(direction: string): StyleOnlyDirectionCheck {
  const cleaned = direction.trim().replace(/^\(|\)$/g, "").trim();
  const words = cleaned
    .split(/[\s,;/]+/)
    .map((w) => w.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, ""))
    .filter(Boolean);
  const wordCount = words.length;
  const forbiddenSet = new Set<string>();
  for (const match of cleaned.matchAll(FORBIDDEN_CLONE_REGISTER_PATTERN)) {
    forbiddenSet.add(match[0].toLowerCase());
  }
  const forbiddenTerms = Array.from(forbiddenSet).sort();
  const errors: string[] = [];
  if (wordCount === 0) {
    errors.push("Voice direction must contain 1-5 style-only words.");
  } else if (wordCount > 5) {
    errors.push(`Voice direction has ${wordCount} words (max 5 style-only words): "${cleaned}"`);
  }
  if (forbiddenTerms.length > 0) {
    errors.push(
      `Voice direction contains forbidden vocal-register/pitch terms (${forbiddenTerms.join(", ")}) that can fight reference_wav timbre/gender.`,
    );
  }
  return {
    valid: errors.length === 0,
    wordCount,
    forbiddenTerms,
    errors,
  };
}

export function resolveDefaultVoxCpmCfg(category?: string): number {
  if (category === "dark_romance") return DEFAULT_VOXCPM_CFG_BY_CATEGORY.dark_romance;
  if (category === "history") return DEFAULT_VOXCPM_CFG_BY_CATEGORY.history;
  return DEFAULT_VOXCPM_CFG_BY_CATEGORY.history;
}

export const CharacterVoiceLockSchema = z.strictObject({
  engine: ApprovedVoiceEngineSchema,
  model: z
    .string()
    .min(1)
    .refine(
      (name) => !isDisallowedVoiceModel(name),
      "Character voice lock references a banned or removed voice model",
    )
    .optional(),
  voice_id: z.string().min(1),
  language: LanguageCodeSchema.optional(),
  emotion_tag: z.string().min(1).optional(),
  speed: z.number().min(0.5).max(2.0).default(1.0),
  provider_or_author: z.string().min(1).optional(),
  reference_audio_path: z.string().min(1).optional(),
  reference_transcript: z.string().min(1).optional(),
  voice_direction: z.string().min(1).optional(),
  expected_gender: z.enum(["female", "male"]).optional(),
  expected_f0_hz: z.number().positive().optional(),
  voxcpm_mode: VoxCpmModeSchema.optional(),
  cfg_value: z.number().min(0.5).max(5.0).optional(),
  inference_timesteps: z.number().int().min(4).max(50).optional(),
  denoise: z.boolean().optional(),
  retry_badcase: z.boolean().optional(),
  lora_adapter_path: z.string().min(1).optional(),
});
export type CharacterVoiceLock = z.infer<typeof CharacterVoiceLockSchema>;

export const DialogueAltTextsSchema = z.strictObject({
  romanized: z.string().min(1).optional(),
  devanagari: z.string().min(1).optional(),
  english: z.string().min(1).optional(),
});
export type DialogueAltTexts = z.infer<typeof DialogueAltTextsSchema>;

export const DialogueLineSchema = z.strictObject({
  line_id: z.string().min(1),
  character_id: z.string().min(1),
  text: z.string().min(1),
  language: LanguageCodeSchema.optional(),
  emotion_tag: z.string().min(1).optional(),
  voice_direction: z.string().min(1).optional(),
  expected_gender: z.enum(["female", "male"]).optional(),
  expected_f0_hz: z.number().positive().optional(),
  voxcpm_mode: VoxCpmModeSchema.optional(),
  cfg_value: z.number().min(0.5).max(5.0).optional(),
  speed: z.number().min(0.5).max(2.0).default(1.0),
  pause_after_ms: z.number().int().nonnegative().default(250),
  two_speaker: z.boolean().optional(),
  custom_audio_path: z.string().min(1).optional(),
  alt_texts: DialogueAltTextsSchema.optional(),
});
export type DialogueLine = z.infer<typeof DialogueLineSchema>;
export type DialogueLineInput = z.input<typeof DialogueLineSchema>;

export interface ResolvedVoiceLine {
  lineId: string;
  characterId: string;
  language: LanguageCode;
  source: "human_drop_in" | "character_bible_lock" | "studio_config_routing";
  engine: ApprovedVoiceEngine | "human_voice";
  model: string;
  repoId: string | null;
  repoUrl: string | null;
  providerOrAuthor: string;
  license: AllowedCommercialLicense;
  voiceId: string;
  computeTarget: ComputeMode;
  emotionTag: string | null;
  speed: number;
  pauseAfterMs: number;
  rawText: string;
  ttsText: string;
  subtitleText: string;
  rhubarbText: string;
  customAudioPath: string | null;
  referenceAudioPath: string | null;
  referenceTranscript: string | null;
  voiceDirection: string | null;
  expectedGender: "female" | "male" | null;
  expectedF0Hz: number | null;
  voxcpmMode: VoxCpmMode | null;
  cfgValue: number | null;
  inferenceTimesteps: number | null;
  denoise: boolean | null;
  retryBadcase: boolean | null;
  loraAdapterPath: string | null;
  altTexts: DialogueAltTexts | null;
}

export interface ResolveVoiceOptions {
  config: StudioConfig;
  language: LanguageCode;
  category?: string;
  computeTarget?: ComputeMode;
  characterVoiceLocks?: Record<string, CharacterVoiceLock>;
  lexicon?: PronunciationLexicon;
}

export function resolveVoiceForLine(
  lineInput: DialogueLineInput,
  options: ResolveVoiceOptions,
): ResolvedVoiceLine {
  const line = DialogueLineSchema.parse(lineInput);
  const language = line.language ?? options.language;
  const requestedCompute = options.computeTarget ?? options.config.global.compute_mode;
  const lex = applyPronunciationLexicon(line.text, options.lexicon, language);

  // Priority 1: Human Voice Drop-In
  if (line.custom_audio_path) {
    const cleanSubtitle = normalizeDialogueText(lex.subtitleText, {
      target: "subtitle",
      language,
    });
    const cleanRhubarb = normalizeDialogueText(lex.subtitleText, {
      target: "rhubarb",
      language,
    });
    return {
      lineId: line.line_id,
      characterId: line.character_id,
      language,
      source: "human_drop_in",
      engine: "human_voice",
      model: "Human Voice Recording",
      repoId: null,
      repoUrl: null,
      providerOrAuthor: "Studio Voice Actor",
      license: "Original-Work",
      voiceId: `human:${line.character_id}`,
      computeTarget: "local",
      emotionTag: line.emotion_tag ?? null,
      speed: line.speed,
      pauseAfterMs: line.pause_after_ms,
      rawText: line.text,
      ttsText: cleanSubtitle,
      subtitleText: cleanSubtitle,
      rhubarbText: cleanRhubarb,
      customAudioPath: line.custom_audio_path,
      referenceAudioPath: null,
      referenceTranscript: null,
      voiceDirection: null,
      expectedGender: null,
      expectedF0Hz: null,
      voxcpmMode: null,
      cfgValue: null,
      inferenceTimesteps: null,
      denoise: null,
      retryBadcase: null,
      loraAdapterPath: null,
      altTexts: line.alt_texts ?? null,
    };
  }

  // Priority 2: Character Bible voice lock
  const lockRaw =
    options.characterVoiceLocks && Object.hasOwn(options.characterVoiceLocks, line.character_id)
      ? options.characterVoiceLocks[line.character_id]
      : undefined;

  if (lockRaw) {
    const lock = CharacterVoiceLockSchema.parse(lockRaw);
    const meta = VOICE_ENGINE_METADATA[lock.engine];
    const reg = options.config.model_registry.voice[lock.engine];
    const modelName = lock.model ?? meta.model;
    if (isDisallowedVoiceModel(modelName)) {
      throw new Error(`Disallowed voice model "${modelName}" rejected in character voice lock`);
    }
    const ttsText = normalizeDialogueText(lex.ttsText, {
      target: "tts",
      engine: lock.engine,
      language,
    });
    const subtitleText = normalizeDialogueText(lex.subtitleText, {
      target: "subtitle",
      language,
    });
    const rhubarbText = normalizeDialogueText(lex.subtitleText, {
      target: "rhubarb",
      language,
    });
    return {
      lineId: line.line_id,
      characterId: line.character_id,
      language,
      source: "character_bible_lock",
      engine: lock.engine,
      model: modelName,
      repoId: reg.repo_id ?? meta.repoId,
      repoUrl: reg.repo_url ?? meta.repoUrl,
      providerOrAuthor: lock.provider_or_author ?? meta.provider,
      license: meta.license,
      voiceId: lock.voice_id,
      computeTarget: requestedCompute,
      emotionTag: line.emotion_tag ?? lock.emotion_tag ?? null,
      speed: lineInput.speed ?? lock.speed,
      pauseAfterMs: line.pause_after_ms,
      rawText: line.text,
      ttsText,
      subtitleText,
      rhubarbText,
      customAudioPath: null,
      referenceAudioPath: lock.reference_audio_path ?? null,
      referenceTranscript: lock.reference_transcript ?? null,
      voiceDirection: line.voice_direction ?? lock.voice_direction ?? null,
      expectedGender: line.expected_gender ?? lock.expected_gender ?? null,
      expectedF0Hz: line.expected_f0_hz ?? lock.expected_f0_hz ?? null,
      voxcpmMode:
        lock.engine === "voxcpm2"
          ? (line.voxcpm_mode ?? lock.voxcpm_mode ?? "controllable_clone")
          : null,
      cfgValue:
        lock.engine === "voxcpm2"
          ? (line.cfg_value ?? lock.cfg_value ?? resolveDefaultVoxCpmCfg(options.category))
          : null,
      inferenceTimesteps:
        lock.engine === "voxcpm2" ? (lock.inference_timesteps ?? 15) : null,
      denoise: lock.engine === "voxcpm2" ? (lock.denoise ?? false) : null,
      retryBadcase: lock.engine === "voxcpm2" ? (lock.retry_badcase ?? true) : null,
      loraAdapterPath: lock.lora_adapter_path ?? null,
      altTexts: line.alt_texts ?? null,
    };
  }

  // Priority 3: 2-speaker cold-open skit routing -> Dia 1.6B (Apache-2.0)
  if (line.two_speaker) {
    const meta = VOICE_ENGINE_METADATA.dia_1_6b;
    const reg = options.config.model_registry.voice.dia_1_6b;
    const ttsText = normalizeDialogueText(lex.ttsText, {
      target: "tts",
      engine: "dia_1_6b",
      language,
    });
    const subtitleText = normalizeDialogueText(lex.subtitleText, {
      target: "subtitle",
      language,
    });
    const rhubarbText = normalizeDialogueText(lex.subtitleText, {
      target: "rhubarb",
      language,
    });
    return {
      lineId: line.line_id,
      characterId: line.character_id,
      language,
      source: "studio_config_routing",
      engine: "dia_1_6b",
      model: meta.model,
      repoId: reg.repo_id ?? meta.repoId,
      repoUrl: reg.repo_url ?? meta.repoUrl,
      providerOrAuthor: meta.provider,
      license: reg.license,
      voiceId: "dia_two_speaker_default",
      computeTarget: requestedCompute,
      emotionTag: line.emotion_tag ?? null,
      speed: line.speed,
      pauseAfterMs: line.pause_after_ms,
      rawText: line.text,
      ttsText,
      subtitleText,
      rhubarbText,
      customAudioPath: null,
      referenceAudioPath: null,
      referenceTranscript: null,
      voiceDirection: line.voice_direction ?? null,
      expectedGender: line.expected_gender ?? null,
      expectedF0Hz: line.expected_f0_hz ?? null,
      voxcpmMode: null,
      cfgValue: null,
      inferenceTimesteps: null,
      denoise: null,
      retryBadcase: null,
      loraAdapterPath: null,
      altTexts: line.alt_texts ?? null,
    };
  }

  // Priority 4: studio_config.json voice_routing
  const routingBucket = requestedCompute === "local" ? "local" : "kaggle";
  const route = options.config.voice_routing[routingBucket][language];
  const meta = VOICE_ENGINE_METADATA[route.engine];
  if (isDisallowedVoiceModel(route.model)) {
    throw new Error(`Disallowed voice model "${route.model}" rejected in studio_config voice_routing`);
  }

  const ttsText = normalizeDialogueText(lex.ttsText, {
    target: "tts",
    engine: route.engine,
    language,
  });
  const subtitleText = normalizeDialogueText(lex.subtitleText, {
    target: "subtitle",
    language,
  });
  const rhubarbText = normalizeDialogueText(lex.subtitleText, {
    target: "rhubarb",
    language,
  });

  return {
    lineId: line.line_id,
    characterId: line.character_id,
    language,
    source: "studio_config_routing",
    engine: route.engine,
    model: route.model,
    repoId: route.repo_id,
    repoUrl: route.repo_url,
    providerOrAuthor: meta.provider,
    license: route.license,
    voiceId: route.default_voice_id,
    computeTarget: requestedCompute,
    emotionTag: line.emotion_tag ?? null,
    speed: line.speed,
    pauseAfterMs: line.pause_after_ms,
    rawText: line.text,
    ttsText,
    subtitleText,
    rhubarbText,
    customAudioPath: null,
    referenceAudioPath: null,
    referenceTranscript: null,
    voiceDirection: line.voice_direction ?? null,
    expectedGender: line.expected_gender ?? null,
    expectedF0Hz: line.expected_f0_hz ?? null,
    voxcpmMode:
      route.engine === "voxcpm2" ? (line.voxcpm_mode ?? "controllable_clone") : null,
    cfgValue:
      route.engine === "voxcpm2"
        ? (line.cfg_value ?? resolveDefaultVoxCpmCfg(options.category))
        : null,
    inferenceTimesteps: route.engine === "voxcpm2" ? 15 : null,
    denoise: route.engine === "voxcpm2" ? false : null,
    retryBadcase: route.engine === "voxcpm2" ? true : null,
    loraAdapterPath: null,
    altTexts: line.alt_texts ?? null,
  };
}

export function buildVoiceLicenseEntries(
  resolvedLines: ReadonlyArray<ResolvedVoiceLine>,
  verifiedAt: string = new Date().toISOString(),
): LicenseEntry[] {
  const seen = new Map<string, LicenseEntry>();

  for (const line of resolvedLines) {
    const dedupeKey =
      line.source === "human_drop_in"
        ? `human:${line.characterId}:${line.customAudioPath ?? ""}`
        : `model:${line.engine}:${line.model}:${line.language}`;

    if (seen.has(dedupeKey)) {
      continue;
    }

    if (line.source === "human_drop_in") {
      seen.set(dedupeKey, {
        asset_id: `human_voice_${line.characterId}_${seen.size + 1}`,
        kind: "artwork",
        name: `Human Voice Recording (${line.characterId})`,
        provider_or_author: line.providerOrAuthor,
        license: "Original-Work",
        language: line.language,
        usage_stage: "final",
        ...(line.customAudioPath ? { local_path: line.customAudioPath } : {}),
        attribution_required: false,
        verified_at: verifiedAt,
      });
    } else {
      const meta =
        line.engine !== "human_voice" ? VOICE_ENGINE_METADATA[line.engine] : undefined;
      const requiredAttribution = meta?.requiredAttribution;
      seen.set(dedupeKey, {
        asset_id: `voice_model_${line.engine}_${line.language}`,
        kind: "voice_model",
        name: line.model,
        provider_or_author: line.providerOrAuthor,
        license: line.license,
        language: line.language,
        usage_stage: "final",
        ...(line.repoUrl ? { source_url: line.repoUrl } : {}),
        attribution_required: Boolean(requiredAttribution),
        ...(requiredAttribution ? { attribution_text: requiredAttribution } : {}),
        verified_at: verifiedAt,
      });
    }
  }

  return Array.from(seen.values());
}

export interface KaggleQuotaGuardResult {
  exceeded: boolean;
  usedGpuHours: number;
  weeklyLimitHours: number;
  maxAllowedPercent: number;
  usedPercent: number;
  action: "proceed_kaggle" | "prompt_user";
  choices: readonly QuotaExceededChoice[];
  promptMessage: string | null;
}

export function checkKaggleQuotaGuard(
  config: StudioConfig,
  usedGpuHours: number,
): KaggleQuotaGuardResult {
  if (!Number.isFinite(usedGpuHours) || usedGpuHours < 0) {
    throw new Error(`usedGpuHours must be a non-negative finite number, received ${usedGpuHours}`);
  }

  const guard = config.global.kaggle_quota_guard;
  const usedPercent = Number(((usedGpuHours / guard.weekly_gpu_hours_limit) * 100).toFixed(2));
  const exceeded = usedPercent > guard.max_weekly_quota_percent;

  return {
    exceeded,
    usedGpuHours,
    weeklyLimitHours: guard.weekly_gpu_hours_limit,
    maxAllowedPercent: guard.max_weekly_quota_percent,
    usedPercent,
    action: exceeded ? "prompt_user" : "proceed_kaggle",
    choices: exceeded ? [...guard.quota_exceeded_choices] : [],
    promptMessage: exceeded
      ? `Kaggle weekly GPU quota is at ${usedPercent}% (${usedGpuHours}/${guard.weekly_gpu_hours_limit}h), exceeding the ${guard.max_weekly_quota_percent}% guard. Stop and ask the user whether to proceed via Google Colab ("colab_fallback") or Local laptop compute ("local").`
      : null,
  };
}
