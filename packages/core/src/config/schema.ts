import { z } from "zod";

export const LanguageCodeSchema = z.enum(["en", "hi", "hinglish"]);
export type LanguageCode = z.infer<typeof LanguageCodeSchema>;

export const ComputeModeSchema = z.enum(["local", "kaggle", "colab_fallback"]);
export type ComputeMode = z.infer<typeof ComputeModeSchema>;

export const KNOWN_STYLE_PACKS = [
  "rg_bucket_comic",
  "oversimplified_vector",
  "webtoon_2_5d_drama",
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
  .regex(/^[a-z][a-z0-9_]*$/, "Category ID must start with a letter and use lowercase snake_case");
export type CategoryId = z.infer<typeof CategoryIdSchema>;

export const LipSyncModeSchema = z.enum(["rhubarb_mouth_flaps", "configurable_per_show"]);
export type LipSyncMode = z.infer<typeof LipSyncModeSchema>;

export const ShowLipSyncModeSchema = z.enum(["mouth_flaps", "motion_comic_cuts"]);
export type ShowLipSyncMode = z.infer<typeof ShowLipSyncModeSchema>;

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
          .describe("Maximum allowed percentage of Kaggle weekly GPU quota before fallback/pause."),
        weekly_gpu_hours_limit: z
          .number()
          .positive()
          .describe("Nominal Kaggle weekly GPU hours limit used to compute quota percentage."),
      })
      .describe("Safety guardrails for free Kaggle weekly GPU quota usage."),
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

export const BrandProfileSchema = z
  .strictObject({
    channel_name: z.string().min(1).describe("Shared channel brand name across languages for this category."),
    watermark: z.strictObject({
      path: z.string().min(1),
      position: z.enum(["top_left", "top_right", "bottom_left", "bottom_right"]),
      opacity: z.number().min(0).max(1),
    }),
    intro_sting_path: z.string().min(1),
    outro_sting_path: z.string().min(1),
    font_family: z.string().min(1),
    color_palette: z.strictObject({
      primary: HexColorSchema,
      secondary: HexColorSchema,
      accent: HexColorSchema,
      background: HexColorSchema,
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
      max_duration_seconds: z.number().positive(),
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

export const StudioConfigSchema = z.strictObject({
  $schema: z.string().optional(),
  schema_version: z.literal("1.0.0"),
  global: GlobalSettingsSchema,
  categories: z
    .record(CategoryIdSchema, CategoryConfigSchema)
    .refine((c) => Object.keys(c).length > 0, "At least one category must be configured"),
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
