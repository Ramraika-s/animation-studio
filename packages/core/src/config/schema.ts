import { z } from "zod";

export const LanguageCodeSchema = z.enum(["en", "hi", "hinglish"]);
export type LanguageCode = z.infer<typeof LanguageCodeSchema>;

export const ComputeModeSchema = z.enum(["local", "kaggle", "colab_fallback"]);
export type ComputeMode = z.infer<typeof ComputeModeSchema>;

export const ApprovedVoiceEngineSchema = z.enum([
  "voxcpm2",
  "maya2_native",
  "qwen3_tts",
  "dia_1_6b",
  "orpheus_3b",
  "indic_parler_tts",
  "indic_speak",
]);
export type ApprovedVoiceEngine = z.infer<typeof ApprovedVoiceEngineSchema>;

export const VoiceModelLicenseSchema = z.enum(["Apache-2.0", "MIT", "Indic-Open-Model-1.0"]);
export type VoiceModelLicense = z.infer<typeof VoiceModelLicenseSchema>;

export const QuotaExceededChoiceSchema = z.enum(["colab_fallback", "local"]);
export type QuotaExceededChoice = z.infer<typeof QuotaExceededChoiceSchema>;

const DISALLOWED_MODEL_PATTERN =
  /kokoro|xtts|mms.?tts|dia2|vibevoice|fish.*s2.?pro|voxtral|higgs.?tts.?3|chatterbox|klein.?9b|edge.?tts|bria.?rmbg|briaai\/?rmbg|rmbg.?1\.?4|rmbg.?2\.?0/i;
const RESERVED_CATEGORY_IDS = new Set(["__proto__", "constructor", "prototype"]);

export const APPROVED_REMBG_MODELS = [
  "birefnet-general",
  "u2net",
  "isnet-general-use",
] as const;
export const ApprovedRembgModelSchema = z.enum(APPROVED_REMBG_MODELS);
export type ApprovedRembgModel = z.infer<typeof ApprovedRembgModelSchema>;
export const DEFAULT_REMBG_MODEL: ApprovedRembgModel = "birefnet-general";
export const DEFAULT_SECRETS_DATASET_SLUG = "animation-studio-secrets";
export const DEFAULT_SECRETS_DATASET_REF = "shivamramraika/animation-studio-secrets";

export const VoiceModelRouteSchema = z.strictObject({
  engine: ApprovedVoiceEngineSchema,
  model: z
    .string()
    .min(1)
    .refine(
      (m) => !DISALLOWED_MODEL_PATTERN.test(m),
      "Disallowed non-commercial or removed voice model is not allowed in voice_routing",
    ),
  repo_id: z
    .string()
    .min(1)
    .refine(
      (v) => !DISALLOWED_MODEL_PATTERN.test(v),
      "Disallowed non-commercial or removed voice model repo_id",
    ),
  repo_url: z
    .url()
    .refine(
      (v) => !DISALLOWED_MODEL_PATTERN.test(v),
      "Disallowed non-commercial or removed voice model repo_url",
    ),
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
    local: LanguageVoiceRoutingSchema,
  })
  .describe(
    "Explicit default TTS model routing per language for cloud (kaggle) and local compute modes.",
  );
export type VoiceRouting = z.infer<typeof VoiceRoutingSchema>;

export const KNOWN_STYLE_PACKS = [
  "snappy_flat_toon",
  "parchment_doodle_atlas",
  "noir_manhwa_cinema",
] as const;

export const StylePackSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/, "Style pack must be lowercase snake_case")
  .describe(
    `Visual style pack identifier. Launch packs: ${KNOWN_STYLE_PACKS.join(", ")}. Additional packs may be added without core code changes.`,
  );
export type StylePack = z.infer<typeof StylePackSchema>;

export const CategoryIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/, "Category ID must start with a letter and use lowercase snake_case")
  .refine(
    (s) => !RESERVED_CATEGORY_IDS.has(s),
    "Reserved property name is not allowed as a category ID",
  );
export type CategoryId = z.infer<typeof CategoryIdSchema>;

export const LipSyncModeSchema = z.enum(["rhubarb_mouth_flaps", "configurable_per_show"]);
export type LipSyncMode = z.infer<typeof LipSyncModeSchema>;

export const ShowLipSyncModeSchema = z.enum([
  "expression_swaps",
  "mouth_flaps",
  "motion_comic_cuts",
]);
export type ShowLipSyncMode = z.infer<typeof ShowLipSyncModeSchema>;

export const DEFAULT_LOCAL_VLM_CONFIG = {
  backend: "llama_cpp" as const,
  server_binary: "llama.cpp/build/bin/llama-server",
  model_path: "models/Qwen3.5-4B-UD-Q8_K_XL.gguf",
  mmproj_path: "models/mmproj-F16.gguf",
  reasoning_budget: 0,
  lifecycle: "on_demand" as const,
};

export const LocalVlmConfigSchema = z
  .strictObject({
    backend: z.literal("llama_cpp").default(DEFAULT_LOCAL_VLM_CONFIG.backend),
    server_binary: z.string().min(1).default(DEFAULT_LOCAL_VLM_CONFIG.server_binary),
    model_path: z.string().min(1).default(DEFAULT_LOCAL_VLM_CONFIG.model_path),
    mmproj_path: z.string().min(1).default(DEFAULT_LOCAL_VLM_CONFIG.mmproj_path),
    reasoning_budget: z.number().int().min(0).default(DEFAULT_LOCAL_VLM_CONFIG.reasoning_budget),
    lifecycle: z.literal("on_demand").default(DEFAULT_LOCAL_VLM_CONFIG.lifecycle),
  })
  .describe("Local llama.cpp VLM visual QA critic configuration (zero Ollama).");
export type LocalVlmConfig = z.infer<typeof LocalVlmConfigSchema>;

export const HexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Color must be a 6-digit hex code such as #1A2B3C");
export type HexColor = z.infer<typeof HexColorSchema>;

export const GlobalSettingsSchema = z
  .strictObject({
    default_fps: z
      .number()
      .int()
      .positive()
      .describe("Default timeline output FPS (e.g., 24)."),
    character_animation_cadence_fps: z
      .number()
      .int()
      .positive()
      .describe("Character animation cadence FPS on the timeline (e.g., 12 for animating on twos)."),
    audio_loudness_target_lufs: z
      .number()
      .min(-24)
      .max(-6)
      .describe("Target integrated loudness in LUFS for mastered output (YouTube standard: -14)."),
    compute_mode: ComputeModeSchema.describe("Execution backend for heavy generation tasks."),
    kaggle_quota_guard: z
      .strictObject({
        max_weekly_quota_percent: z
          .number()
          .min(1)
          .max(100)
          .describe("Maximum allowed percentage of Kaggle weekly GPU quota before prompting the user."),
        weekly_gpu_hours_limit: z
          .number()
          .positive()
          .describe("Nominal Kaggle weekly GPU hours limit used to compute quota percentage."),
        on_quota_exceeded: z
          .literal("prompt_user")
          .describe("Must stop and prompt the user before switching compute backend when quota exceeds limit."),
        quota_exceeded_choices: z
          .array(QuotaExceededChoiceSchema)
          .min(2)
          .refine(
            (choices) =>
              new Set(choices).size === choices.length &&
              choices.includes("colab_fallback") &&
              choices.includes("local"),
            'quota_exceeded_choices must contain unique entries including both "colab_fallback" and "local"',
          )
          .describe("Valid fallback choices presented to the user when Kaggle quota exceeds max_weekly_quota_percent."),
      })
      .describe("Safety guardrails for free Kaggle weekly GPU quota usage."),
    kaggle: z
      .strictObject({
        secrets_dataset_slug: z
          .string()
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "secrets_dataset_slug must be lowercase hyphenated")
          .default(DEFAULT_SECRETS_DATASET_SLUG)
          .describe("Private Kaggle dataset slug storing hf_token.txt (<username>/<slug>)."),
        secrets_dataset_ref: z
          .string()
          .regex(
            /^[a-z0-9][a-z0-9_-]*\/[a-z0-9]+(?:-[a-z0-9]+)*$/,
            "secrets_dataset_ref must be <lowercase-username>/<lowercase-hyphenated-slug>",
          )
          .default(DEFAULT_SECRETS_DATASET_REF)
          .describe("Pinned default private Kaggle dataset ref (<username>/<slug>)."),
      })
      .default({
        secrets_dataset_slug: DEFAULT_SECRETS_DATASET_SLUG,
        secrets_dataset_ref: DEFAULT_SECRETS_DATASET_REF,
      })
      .describe("Kaggle cloud integration settings."),
    local_vlm: LocalVlmConfigSchema.default(DEFAULT_LOCAL_VLM_CONFIG).describe(
      "On-demand local llama.cpp VLM critic configuration (zero Ollama).",
    ),
    strict_commercial_licenses: z
      .literal(true)
      .describe("Enforces commercial-safe licenses only across all models, voices, and assets."),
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

export const BrandProfileSchema = z
  .strictObject({
    channel_name: z
      .string()
      .default("")
      .describe("Shared channel brand name across languages for this category (empty until finalized)."),
    handle: z
      .string()
      .default("")
      .describe("Channel handle (e.g., @zero_survivalskills) shown in subtle 9:16 safe-zone watermark."),
    logo_path: z.string().default("").describe("Optional channel logo path relative to repo root."),
    watermark: z.strictObject({
      path: z.string().default(""),
      position: z.enum(["top_left", "top_right", "bottom_left", "bottom_right"]),
      opacity: z.number().min(0).max(1),
    }),
    watermark_opacity: z
      .number()
      .min(0.1)
      .max(0.6)
      .default(0.3)
      .describe("Opacity (0.1-0.6) for subtle anti-reupload watermark badge."),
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
  })
  .describe("Shared brand identity used across all languages within a category.");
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
    if (
      val.long_form.episodes_per_season &&
      val.long_form.episodes_per_season.max < val.long_form.episodes_per_season.min
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["long_form", "episodes_per_season", "max"],
        message: "episodes_per_season.max must be >= min",
      });
    }
    if (val.shorts.max_count_per_episode < val.shorts.min_count_per_episode) {
      ctx.addIssue({
        code: "custom",
        path: ["shorts", "max_count_per_episode"],
        message: "shorts.max_count_per_episode must be >= min_count_per_episode",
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

export const CategoryConfigSchema = z
  .strictObject({
    display_name: z.string().min(1),
    brand_profile: BrandProfileSchema,
    style_pack: StylePackSchema,
    lip_sync_mode: LipSyncModeSchema,
    supported_show_lip_sync_modes: z.array(ShowLipSyncModeSchema).min(1).optional(),
    default_show_lip_sync_mode: ShowLipSyncModeSchema.optional(),
    active_language: LanguageCodeSchema,
    language_presets: LanguagePresetsSchema,
    format_presets: FormatPresetsSchema,
  })
  .superRefine((val, ctx) => {
    if (val.lip_sync_mode === "configurable_per_show") {
      if (!val.supported_show_lip_sync_modes || val.supported_show_lip_sync_modes.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["supported_show_lip_sync_modes"],
          message:
            "supported_show_lip_sync_modes must list at least one mode when lip_sync_mode is configurable_per_show",
        });
      } else if (
        val.default_show_lip_sync_mode &&
        !val.supported_show_lip_sync_modes.includes(val.default_show_lip_sync_mode)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["default_show_lip_sync_mode"],
          message: "default_show_lip_sync_mode must be included in supported_show_lip_sync_modes",
        });
      }
    }
  });
export type CategoryConfig = z.infer<typeof CategoryConfigSchema>;

export const VoiceModelRegistryEntrySchema = z.strictObject({
  repo_id: z
    .string()
    .min(1)
    .refine(
      (v) => !DISALLOWED_MODEL_PATTERN.test(v),
      "Disallowed non-commercial or removed voice model repo_id",
    ),
  repo_url: z
    .url()
    .refine(
      (v) => !DISALLOWED_MODEL_PATTERN.test(v),
      "Disallowed non-commercial or removed voice model repo_url",
    ),
  license: VoiceModelLicenseSchema,
  gated: z.boolean(),
  supports_emotion_tags: z.boolean().optional(),
  supports_cloning: z.boolean().optional(),
  required_attribution: z.string().min(1).optional(),
  gguf_repo_id: z.string().min(1).optional(),
  gguf_filename: z.string().min(1).optional(),
  gguf_quant: z.string().min(1).optional(),
});
export type VoiceModelRegistryEntry = z.infer<typeof VoiceModelRegistryEntrySchema>;

export const AlignmentModelRegistryEntrySchema = z.strictObject({
  repo_id: z
    .string()
    .min(1)
    .refine(
      (v) => !DISALLOWED_MODEL_PATTERN.test(v),
      "Disallowed non-commercial or removed alignment model repo_id",
    ),
  repo_url: z
    .url()
    .refine(
      (v) => !DISALLOWED_MODEL_PATTERN.test(v),
      "Disallowed non-commercial or removed alignment model repo_url",
    ),
  license: z.enum(["Apache-2.0", "MIT"]),
  note: z.string().min(1).optional(),
});
export type AlignmentModelRegistryEntry = z.infer<typeof AlignmentModelRegistryEntrySchema>;

export const ForgeModelRegistryEntrySchema = z.strictObject({
  repo_id: z
    .string()
    .min(1)
    .refine(
      (v) => !DISALLOWED_MODEL_PATTERN.test(v),
      "Disallowed non-commercial or removed forge model repo_id",
    ),
  repo_url: z
    .url()
    .refine(
      (v) => !DISALLOWED_MODEL_PATTERN.test(v),
      "Disallowed non-commercial or removed forge model repo_url",
    ),
  license: z.enum(["Apache-2.0", "MIT"]),
  gated: z.boolean(),
  role: z.enum(["primary", "general_master", "optional_fallback"]).optional(),
  primary_for_categories: z.array(CategoryIdSchema).optional(),
  default_lora_checkpoint: z.string().min(1).optional(),
  scene_beat_base_multiplier: z.number().positive().optional(),
  scene_beat_ci_multiplier: z.number().positive().optional(),
  character_lora_multiplier: z.number().positive().optional(),
  env_prop_multiplier: z.number().positive().optional(),
  env_lora_multiplier: z.number().positive().optional(),
  prop_lora_multiplier: z.number().positive().optional(),
  default_steps: z.number().int().positive().optional(),
  default_guidance: z.number().positive().optional(),
  precision: z.enum(["bf16", "fp8", "q4_k_m"]).optional(),
  preferred_cloud_runtime: z.string().min(1).optional(),
  fallback_cloud_runtime: z.string().min(1).optional(),
  blocked_cloud_gpus: z.array(z.string().min(1)).optional(),
  note: z.string().min(1).optional(),
  gguf_filename: z.string().min(1).optional(),
  base_pipeline_repo_id: z.string().min(1).optional(),
  lightning_repo_id: z.string().min(1).optional(),
  lightning_repo_url: z.url().optional(),
  lightning_4step_filename: z.string().min(1).optional(),
  lightning_8step_filename: z.string().min(1).optional(),
});
export type ForgeModelRegistryEntry = z.infer<typeof ForgeModelRegistryEntrySchema>;

export const RembgModelRegistryEntrySchema = z
  .strictObject({
    repo_url: z
      .url()
      .refine(
        (v) => !DISALLOWED_MODEL_PATTERN.test(v),
        "Disallowed non-commercial rembg repo_url",
      ),
    license: z.literal("MIT"),
    default_model: ApprovedRembgModelSchema,
    allowed_models: z
      .array(ApprovedRembgModelSchema)
      .min(1)
      .refine(
        (arr) => new Set(arr).size === arr.length,
        "allowed_models must contain unique entries",
      ),
  })
  .superRefine((val, ctx) => {
    if (!val.allowed_models.includes(val.default_model)) {
      ctx.addIssue({
        code: "custom",
        path: ["default_model"],
        message: "default_model must be included in allowed_models",
      });
    }
  });
export type RembgModelRegistryEntry = z.infer<typeof RembgModelRegistryEntrySchema>;

export const MossSoundEffectRegistryEntrySchema = z.strictObject({
  repo_id: z
    .string()
    .min(1)
    .refine(
      (v) => !DISALLOWED_MODEL_PATTERN.test(v),
      "Disallowed non-commercial or removed audio forge model repo_id",
    ),
  repo_url: z
    .url()
    .refine(
      (v) => !DISALLOWED_MODEL_PATTERN.test(v),
      "Disallowed non-commercial or removed audio forge model repo_url",
    ),
  license: z.enum(["Apache-2.0", "MIT"]),
  gated: z.boolean(),
  max_duration_sec: z.number().positive(),
  sample_rate: z.number().int().positive(),
});
export type MossSoundEffectRegistryEntry = z.infer<typeof MossSoundEffectRegistryEntrySchema>;

export const AceStepRegistryEntrySchema = z.strictObject({
  repo_id: z
    .string()
    .min(1)
    .refine(
      (v) => !DISALLOWED_MODEL_PATTERN.test(v),
      "Disallowed non-commercial or removed audio forge model repo_id",
    ),
  repo_url: z
    .url()
    .refine(
      (v) => !DISALLOWED_MODEL_PATTERN.test(v),
      "Disallowed non-commercial or removed audio forge model repo_url",
    ),
  license: z.enum(["Apache-2.0", "MIT"]),
  gated: z.boolean(),
});
export type AceStepRegistryEntry = z.infer<typeof AceStepRegistryEntrySchema>;

export const ModelRegistrySchema = z
  .strictObject({
    voice: z.strictObject({
      voxcpm2: VoiceModelRegistryEntrySchema,
      maya2_native: VoiceModelRegistryEntrySchema,
      qwen3_tts: VoiceModelRegistryEntrySchema,
      dia_1_6b: VoiceModelRegistryEntrySchema,
      orpheus_3b: VoiceModelRegistryEntrySchema,
      indic_parler_tts: VoiceModelRegistryEntrySchema,
      indic_speak: VoiceModelRegistryEntrySchema,
    }),
    alignment: z.strictObject({
      maya_transcribe: AlignmentModelRegistryEntrySchema,
      faster_whisper: AlignmentModelRegistryEntrySchema,
    }),
    forge: z.strictObject({
      flux2_klein_base_4b: ForgeModelRegistryEntrySchema.optional(),
      flux2_klein_4b: ForgeModelRegistryEntrySchema,
      qwen_image_edit: ForgeModelRegistryEntrySchema,
      rembg: RembgModelRegistryEntrySchema,
    }),
    audio_forge: z.strictObject({
      moss_soundeffect_v2: MossSoundEffectRegistryEntrySchema,
      ace_step_1_5: AceStepRegistryEntrySchema,
    }),
  })
  .describe("Verified commercial-safe model repository IDs, URLs, licenses, and gating metadata.");
export type ModelRegistry = z.infer<typeof ModelRegistrySchema>;

export const StudioConfigSchema = z
  .strictObject({
    $schema: z.string().optional(),
    schema_version: z.literal("1.0.0"),
    global: GlobalSettingsSchema,
    model_registry: ModelRegistrySchema,
    voice_routing: VoiceRoutingSchema,
    categories: z
      .record(CategoryIdSchema, CategoryConfigSchema)
      .refine((c) => Object.keys(c).length > 0, "At least one category must be configured"),
  })
  .superRefine((val, ctx) => {
    for (const bucket of ["kaggle", "local"] as const) {
      for (const lang of ["en", "hi", "hinglish"] as const) {
        const route = val.voice_routing[bucket][lang];
        const reg = val.model_registry.voice[route.engine];
        if (route.repo_id !== reg.repo_id) {
          ctx.addIssue({
            code: "custom",
            path: ["voice_routing", bucket, lang, "repo_id"],
            message: `repo_id "${route.repo_id}" does not match model_registry.voice.${route.engine}.repo_id ("${reg.repo_id}")`,
          });
        }
        if (route.repo_url !== reg.repo_url) {
          ctx.addIssue({
            code: "custom",
            path: ["voice_routing", bucket, lang, "repo_url"],
            message: `repo_url "${route.repo_url}" does not match model_registry.voice.${route.engine}.repo_url ("${reg.repo_url}")`,
          });
        }
        if (route.license !== reg.license) {
          ctx.addIssue({
            code: "custom",
            path: ["voice_routing", bucket, lang, "license"],
            message: `license "${route.license}" does not match model_registry.voice.${route.engine}.license ("${reg.license}")`,
          });
        }
        if (reg.required_attribution && route.required_attribution !== reg.required_attribution) {
          ctx.addIssue({
            code: "custom",
            path: ["voice_routing", bucket, lang, "required_attribution"],
            message: `required_attribution must match model_registry.voice.${route.engine}.required_attribution ("${reg.required_attribution}")`,
          });
        }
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
    title: "Animation Studio Configuration",
    description:
      "Single-source-of-truth control plane for the 100% free, commercial-safe, multi-genre 2D animation studio.",
    ...raw,
  };
}
