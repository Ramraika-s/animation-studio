import { z } from "zod";

export const STUDIO_CATEGORY_ID = "dark_romance" as const;
export const STUDIO_STYLE_PACK_ID = "noir_manhwa_cinema" as const;

export const LanguageCodeSchema = z.enum(["en", "hi", "hinglish"]);
export type LanguageCode = z.infer<typeof LanguageCodeSchema>;

export const ComputeModeSchema = z.enum(["kaggle", "local"]);
export type ComputeMode = z.infer<typeof ComputeModeSchema>;

export const ApprovedVoiceEngineSchema = z.enum(["voxcpm2", "maya2_native"]);
export type ApprovedVoiceEngine = z.infer<typeof ApprovedVoiceEngineSchema>;

export const VoiceModelLicenseSchema = z.enum(["Apache-2.0", "MIT"]);
export type VoiceModelLicense = z.infer<typeof VoiceModelLicenseSchema>;

export const QuotaExceededChoiceSchema = z.enum(["wait_for_reset", "local_assets_only"]);
export type QuotaExceededChoice = z.infer<typeof QuotaExceededChoiceSchema>;

const DISALLOWED_MODEL_PATTERN =
  /kokoro|xtts|mms.?tts|dia2|vibevoice|fish.*s2.?pro|voxtral|higgs.?tts.?3|chatterbox|edge.?tts|bria.?rmbg|briaai\/?rmbg|rmbg.?1\.?4|rmbg.?2\.?0/i;

export const APPROVED_REMBG_MODELS = [
  "birefnet-general",
  "u2net",
  "isnet-general-use",
] as const;
export const ApprovedRembgModelSchema = z.enum(APPROVED_REMBG_MODELS);
export type ApprovedRembgModel = z.infer<typeof ApprovedRembgModelSchema>;
export const DEFAULT_REMBG_MODEL: ApprovedRembgModel = "birefnet-general";
export const DEFAULT_SECRETS_DATASET_SLUG = "dark-romance-studio-secrets";
export const DEFAULT_SECRETS_DATASET_REF = "shivamramraika/dark-romance-studio-secrets";
export const DEFAULT_QUEUE_STALL_TIMEOUT_MS = 600_000;
export const DEFAULT_MAX_STALL_RESTARTS = 3;

export const VoiceModelRouteSchema = z.strictObject({
  engine: ApprovedVoiceEngineSchema,
  model: z
    .string()
    .min(1)
    .refine((m) => !DISALLOWED_MODEL_PATTERN.test(m), "Disallowed voice model"),
  repo_id: z
    .string()
    .min(1)
    .refine((v) => !DISALLOWED_MODEL_PATTERN.test(v), "Disallowed voice repo_id"),
  repo_url: z
    .url()
    .refine((v) => !DISALLOWED_MODEL_PATTERN.test(v), "Disallowed voice repo_url"),
  kaggle_dataset_ref: z.string().min(1),
  mount_path: z.string().min(1),
  license: VoiceModelLicenseSchema,
  default_voice_id: z.string().min(1),
  supports_emotion_tags: z.boolean(),
  required_attribution: z.string().min(1).optional(),
  fallback_engines: z.array(ApprovedVoiceEngineSchema).default([]),
});
export type VoiceModelRoute = z.infer<typeof VoiceModelRouteSchema>;

export const LanguageVoiceRoutingSchema = z.strictObject({
  en: VoiceModelRouteSchema,
  hi: VoiceModelRouteSchema,
  hinglish: VoiceModelRouteSchema,
});
export type LanguageVoiceRouting = z.infer<typeof LanguageVoiceRoutingSchema>;

export const VoiceRoutingSchema = z
  .strictObject({
    kaggle: LanguageVoiceRoutingSchema,
  })
  .describe("Zero-touch Kaggle T4 x2 TTS routing per language (en=VoxCPM2, hi/hinglish=Maya 2 Native).");
export type VoiceRouting = z.infer<typeof VoiceRoutingSchema>;

export const KNOWN_STYLE_PACKS = ["noir_manhwa_cinema"] as const;
export const StylePackSchema = z.literal("noir_manhwa_cinema");
export type StylePack = z.infer<typeof StylePackSchema>;

export const CategoryIdSchema = z.literal("dark_romance");
export type CategoryId = z.infer<typeof CategoryIdSchema>;

export const LipSyncModeSchema = z.enum(["pose_expression_swaps", "motion_comic_cuts"]);
export type LipSyncMode = z.infer<typeof LipSyncModeSchema>;

export const ShowLipSyncModeSchema = z.enum(["pose_expression_swaps", "motion_comic_cuts"]);
export type ShowLipSyncMode = z.infer<typeof ShowLipSyncModeSchema>;

export const HexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Color must be a 6-digit hex code such as #1A2B3C");
export type HexColor = z.infer<typeof HexColorSchema>;

export const AntigravityImageForgeSchema = z
  .strictObject({
    engine: z.literal("nano_banana_3").default("nano_banana_3"),
    max_concurrent_calls: z.number().int().min(1).max(3).default(3),
    persist_prompts_before_run: z.literal(true).default(true),
    fail_fast_on_429: z.literal(true).default(true),
    resume_enabled: z.literal(true).default(true),
    canonical_height_px: z.number().int().positive().default(1000),
    base_anchor_y: z.number().int().positive().default(1000),
  })
  .describe("Antigravity IDE Nano Banana 3 hero-cast/prop RGBA generation guardrails.");
export type AntigravityImageForge = z.infer<typeof AntigravityImageForgeSchema>;

export const GlobalSettingsSchema = z
  .strictObject({
    default_fps: z.number().int().positive(),
    character_animation_cadence_fps: z.number().int().positive(),
    audio_loudness_target_lufs: z.number().min(-24).max(-6),
    compute_mode: ComputeModeSchema,
    series_mode_default: z.boolean().default(true),
    kaggle_quota_guard: z.strictObject({
      max_weekly_quota_percent: z.number().min(1).max(100),
      weekly_gpu_hours_limit: z.number().positive(),
      on_quota_exceeded: z.literal("stop_and_notify"),
      quota_exceeded_choices: z.array(QuotaExceededChoiceSchema).min(2),
    }),
    kaggle: z
      .strictObject({
        secrets_dataset_slug: z
          .string()
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
          .default(DEFAULT_SECRETS_DATASET_SLUG),
        secrets_dataset_ref: z
          .string()
          .regex(/^[a-z0-9][a-z0-9_-]*\/[a-z0-9]+(?:-[a-z0-9]+)*$/)
          .default(DEFAULT_SECRETS_DATASET_REF),
        queue_stall_timeout_ms: z
          .number()
          .int()
          .positive()
          .default(DEFAULT_QUEUE_STALL_TIMEOUT_MS)
          .describe("Cancel and resubmit a Kaggle kernel if stuck in queued status longer than this (default 10 min = 600000 ms)."),
        max_stall_restarts: z.number().int().nonnegative().default(DEFAULT_MAX_STALL_RESTARTS),
        max_wall_clock_sec: z.number().int().positive().default(5400),
      })
      .default({
        secrets_dataset_slug: DEFAULT_SECRETS_DATASET_SLUG,
        secrets_dataset_ref: DEFAULT_SECRETS_DATASET_REF,
        queue_stall_timeout_ms: DEFAULT_QUEUE_STALL_TIMEOUT_MS,
        max_stall_restarts: DEFAULT_MAX_STALL_RESTARTS,
        max_wall_clock_sec: 5400,
      }),
    antigravity_image_forge: AntigravityImageForgeSchema.default({
      engine: "nano_banana_3",
      max_concurrent_calls: 3,
      persist_prompts_before_run: true,
      fail_fast_on_429: true,
      resume_enabled: true,
      canonical_height_px: 1000,
      base_anchor_y: 1000,
    }),
    strict_commercial_licenses: z.literal(true),
  })
  .superRefine((val, ctx) => {
    if (val.character_animation_cadence_fps > val.default_fps) {
      ctx.addIssue({
        code: "custom",
        path: ["character_animation_cadence_fps"],
        message: "character_animation_cadence_fps must not exceed default_fps",
      });
    } else if (val.default_fps % val.character_animation_cadence_fps !== 0) {
      ctx.addIssue({
        code: "custom",
        path: ["character_animation_cadence_fps"],
        message: "default_fps must be an integer multiple of character_animation_cadence_fps",
      });
    }
  });
export type GlobalSettings = z.infer<typeof GlobalSettingsSchema>;

export const CategoryTypographySchema = z.strictObject({
  display_font: z.string().min(1),
  body_font: z.string().min(1),
  devanagari_display_font: z.string().min(1),
  devanagari_body_font: z.string().min(1),
});
export type CategoryTypography = z.infer<typeof CategoryTypographySchema>;

export const BrandProfileSchema = z.strictObject({
  channel_name: z.string().default(""),
  handle: z.string().default(""),
  logo_path: z.string().default(""),
  watermark: z.strictObject({
    path: z.string().default(""),
    position: z.enum(["top_left", "top_right", "bottom_left", "bottom_right"]),
    opacity: z.number().min(0).max(1),
  }),
  watermark_opacity: z.number().min(0.1).max(0.6).default(0.3),
  burn_watermark_16x9: z.boolean().default(false),
  burn_watermark_9x16: z.boolean().default(false),
  burn_captions_16x9: z.boolean().default(false),
  burn_captions_9x16: z.boolean().default(false),
  intro_style: z.enum(["none", "cold_open_then_sting"]).default("cold_open_then_sting"),
  intro_sting_duration_sec: z.number().min(0).max(4).default(2),
  cold_open_default_sec: z.number().min(0).max(30).default(8),
  mid_video_cta: z.enum(["none", "subtle_lower_third"]).default("none"),
  outro_end_screen_sec: z.number().min(0).max(20).default(10),
  intro_sting_path: z.string().default(""),
  outro_sting_path: z.string().default(""),
  intro_video_path: z.string().optional(),
  intro_sting_audio_path: z.string().optional(),
  outro_bgm_path: z.string().optional(),
  font_family: z.string().min(1),
  typography: CategoryTypographySchema.optional(),
  color_palette: z.strictObject({
    primary: HexColorSchema,
    secondary: HexColorSchema,
    accent: HexColorSchema,
    background: HexColorSchema,
    muted: HexColorSchema.optional(),
    surface: HexColorSchema.optional(),
    text: HexColorSchema,
  }),
});
export type BrandProfile = z.infer<typeof BrandProfileSchema>;

export const LanguagePresetSchema = z.strictObject({
  burn_captions_16x9: z.boolean(),
  burn_captions_9x16: z.boolean(),
  export_srt: z.boolean(),
});
export type LanguagePreset = z.infer<typeof LanguagePresetSchema>;

export const LanguagePresetsSchema = z.strictObject({
  en: LanguagePresetSchema,
  hi: LanguagePresetSchema,
  hinglish: LanguagePresetSchema,
});
export type LanguagePresets = z.infer<typeof LanguagePresetsSchema>;

export const FormatPresetsSchema = z
  .strictObject({
    structure: z.enum(["standalone_or_episodic", "narrative_chapters", "serialized_episodes"]),
    series_mode: z.boolean().default(true),
    long_form: z.strictObject({
      aspect_ratio: z.literal("16:9"),
      min_duration_minutes: z.number().positive(),
      max_duration_minutes: z.number().positive(),
      episodes_per_season: z
        .strictObject({
          min: z.number().int().positive(),
          max: z.number().int().positive(),
        })
        .optional(),
      chapters_per_episode: z
        .strictObject({
          min: z.number().int().positive(),
          max: z.number().int().positive(),
        })
        .optional(),
      auto_recap_previously_on: z.boolean().default(false),
      cliffhanger_endings: z.boolean().default(false),
    }),
    shorts: z.strictObject({
      aspect_ratio: z.literal("9:16"),
      min_count_per_episode: z.number().int().nonnegative(),
      max_count_per_episode: z.number().int().positive(),
      min_duration_seconds: z.number().positive(),
      max_duration_seconds: z.number().positive().max(120),
    }),
  })
  .superRefine((val, ctx) => {
    if (val.long_form.max_duration_minutes < val.long_form.min_duration_minutes) {
      ctx.addIssue({
        code: "custom",
        path: ["long_form", "max_duration_minutes"],
        message: "long_form.max_duration_minutes must be >= min_duration_minutes",
      });
    }
    if (val.shorts.max_duration_seconds < val.shorts.min_duration_seconds) {
      ctx.addIssue({
        code: "custom",
        path: ["shorts", "max_duration_seconds"],
        message: "shorts.max_duration_seconds must be >= min_duration_seconds",
      });
    }
  });
export type FormatPresets = z.infer<typeof FormatPresetsSchema>;

export const CategoryConfigSchema = z.strictObject({
  display_name: z.string().min(1),
  brand_profile: BrandProfileSchema,
  style_pack: StylePackSchema,
  lip_sync_mode: LipSyncModeSchema,
  active_language: LanguageCodeSchema,
  language_presets: LanguagePresetsSchema,
  format_presets: FormatPresetsSchema,
});
export type CategoryConfig = z.infer<typeof CategoryConfigSchema>;

export const VoiceModelRegistryEntrySchema = z.strictObject({
  repo_id: z
    .string()
    .min(1)
    .refine((v) => !DISALLOWED_MODEL_PATTERN.test(v), "Disallowed voice model repo_id"),
  repo_url: z
    .url()
    .refine((v) => !DISALLOWED_MODEL_PATTERN.test(v), "Disallowed voice model repo_url"),
  kaggle_dataset_ref: z.string().min(1),
  mount_path: z.string().min(1),
  license: VoiceModelLicenseSchema,
  gated: z.boolean(),
  supports_emotion_tags: z.boolean().optional(),
  supports_cloning: z.boolean().optional(),
  required_attribution: z.string().min(1).optional(),
});
export type VoiceModelRegistryEntry = z.infer<typeof VoiceModelRegistryEntrySchema>;

export const AlignmentModelRegistryEntrySchema = z.strictObject({
  repo_id: z.string().min(1),
  repo_url: z.url(),
  license: z.enum(["Apache-2.0", "MIT"]),
  note: z.string().min(1).optional(),
});
export type AlignmentModelRegistryEntry = z.infer<typeof AlignmentModelRegistryEntrySchema>;

export const PrimaryForgeModelSchema = z.strictObject({
  repo_id: z.literal("cagliostrolab/animagine-xl-4.0"),
  repo_url: z.url(),
  license: z.literal("CreativeML-Open-RAIL++-M"),
  gated: z.literal(false),
  kaggle_dataset_ref: z.literal("shivamramraika/animagine-xl-4-weights"),
  mount_path: z.literal("/kaggle/input/animagine-xl-4-weights"),
  scheduler: z.literal("EulerAncestralDiscreteScheduler").default("EulerAncestralDiscreteScheduler"),
  num_inference_steps: z.number().int().positive().default(28),
  guidance_scale: z.number().positive().default(5.0),
  supports_negative_prompt: z.literal(true).default(true),
  default_width: z.number().int().positive().default(1344),
  default_height: z.number().int().positive().default(768),
  default_width_9x16: z.number().int().positive().default(768),
  default_height_9x16: z.number().int().positive().default(1344),
  note: z.string().min(1).optional(),
});
export type PrimaryForgeModel = z.infer<typeof PrimaryForgeModelSchema>;

export const RembgModelRegistryEntrySchema = z.strictObject({
  repo_url: z.url(),
  license: z.literal("MIT"),
  default_model: ApprovedRembgModelSchema,
  allowed_models: z.array(ApprovedRembgModelSchema).min(1),
});
export type RembgModelRegistryEntry = z.infer<typeof RembgModelRegistryEntrySchema>;

export const MossSoundEffectRegistryEntrySchema = z.strictObject({
  repo_id: z.string().min(1),
  repo_url: z.url(),
  license: z.enum(["Apache-2.0", "MIT"]),
  gated: z.boolean(),
  role: z.literal("on_demand_fallback").default("on_demand_fallback"),
  max_duration_sec: z.number().positive(),
  sample_rate: z.number().int().positive(),
});

export const AceStepRegistryEntrySchema = z.strictObject({
  repo_id: z.string().min(1),
  repo_url: z.url(),
  license: z.enum(["Apache-2.0", "MIT"]),
  gated: z.boolean(),
  role: z.literal("on_demand_fallback").default("on_demand_fallback"),
});

export const ModelRegistrySchema = z.strictObject({
  voice: z.strictObject({
    voxcpm2: VoiceModelRegistryEntrySchema,
    maya2_native: VoiceModelRegistryEntrySchema,
  }),
  alignment: z.strictObject({
    faster_whisper: AlignmentModelRegistryEntrySchema,
  }),
  forge: z.strictObject({
    animagine_xl_4: PrimaryForgeModelSchema,
    rembg: RembgModelRegistryEntrySchema,
  }),
  audio_forge: z.strictObject({
    moss_soundeffect_v2: MossSoundEffectRegistryEntrySchema,
    ace_step_1_5: AceStepRegistryEntrySchema,
  }),
});
export type ModelRegistry = z.infer<typeof ModelRegistrySchema>;

export const StudioConfigSchema = z
  .strictObject({
    $schema: z.string().optional(),
    schema_version: z.literal("3.0.0"),
    global: GlobalSettingsSchema,
    model_registry: ModelRegistrySchema,
    voice_routing: VoiceRoutingSchema,
    categories: z.strictObject({
      dark_romance: CategoryConfigSchema,
    }),
  })
  .superRefine((val, ctx) => {
    for (const lang of ["en", "hi", "hinglish"] as const) {
      const route = val.voice_routing.kaggle[lang];
      const reg = val.model_registry.voice[route.engine];
      if (route.repo_id !== reg.repo_id) {
        ctx.addIssue({
          code: "custom",
          path: ["voice_routing", "kaggle", lang, "repo_id"],
          message: `repo_id "${route.repo_id}" does not match model_registry.voice.${route.engine}.repo_id`,
        });
      }
      if (route.license !== reg.license) {
        ctx.addIssue({
          code: "custom",
          path: ["voice_routing", "kaggle", lang, "license"],
          message: `license "${route.license}" does not match model_registry.voice.${route.engine}.license`,
        });
      }
      if (reg.required_attribution && route.required_attribution !== reg.required_attribution) {
        ctx.addIssue({
          code: "custom",
          path: ["voice_routing", "kaggle", lang, "required_attribution"],
          message: `required_attribution must match model_registry.voice.${route.engine}.required_attribution`,
        });
      }
    }
  });
export type StudioConfig = z.infer<typeof StudioConfigSchema>;

export function generateStudioConfigJsonSchema(): Record<string, unknown> {
  const raw = z.toJSONSchema(StudioConfigSchema, {
    target: "draft-2020-12",
    unrepresentable: "any",
  }) as Record<string, unknown>;

  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "Midnight Alibi (Dark Romance Studio) Configuration",
    description: "Standalone zero-touch v3 configuration for dark-romance-studio.",
    ...raw,
  };
}
