import { z } from "zod";
import { CategoryIdSchema, LanguageCodeSchema } from "../config/schema.js";

export const ALLOWED_COMMERCIAL_LICENSES = [
  "Apache-2.0",
  "MIT",
  "CC0-1.0",
  "Public-Domain",
  "YouTube-Audio-Library",
  "Original-Work",
] as const;

export const AllowedCommercialLicenseSchema = z.enum(ALLOWED_COMMERCIAL_LICENSES);
export type AllowedCommercialLicense = z.infer<typeof AllowedCommercialLicenseSchema>;

export const BANNED_NON_COMMERCIAL_MODELS = [
  "XTTS-v2",
  "MMS-TTS",
  "Dia2",
  "VibeVoice",
  "Fish Audio S2-Pro",
  "FLUX.2 Klein 9B",
  "edge-tts",
] as const;

const NORMALIZED_BANNED_TOKENS = [
  "xttsv2",
  "mmstts",
  "dia2",
  "vibevoice",
  "fishaudios2pro",
  "flux2klein9b",
  "edgetts",
] as const;

const BANNED_MODEL_PATTERNS = [/fish.*s2pro/] as const;

function normalizeModelToken(name: string): string {
  return name.toLowerCase().replace(/[\s._\-/:]+/g, "");
}

export function isBannedModelName(value: string): boolean {
  const normalized = normalizeModelToken(value);
  return (
    NORMALIZED_BANNED_TOKENS.some((banned) => normalized.includes(banned)) ||
    BANNED_MODEL_PATTERNS.some((pattern) => pattern.test(normalized))
  );
}

export function isKokoroModelName(value: string): boolean {
  const normalized = normalizeModelToken(value);
  return normalized.includes("kokoro82m") || /kokoro/.test(normalized);
}

export const LicenseAssetKindSchema = z.enum([
  "voice_model",
  "image_model",
  "bgm",
  "sfx",
  "font",
  "artwork",
  "script",
  "code",
  "other",
]);
export type LicenseAssetKind = z.infer<typeof LicenseAssetKindSchema>;

const KOKORO_NON_ENGLISH_FINAL_ERROR =
  "Kokoro-82M is permitted for English or draft voiceovers only and cannot be used as the final Hindi/Hinglish voice model";

export const LicenseEntrySchema = z
  .strictObject({
    asset_id: z.string().min(1),
    kind: LicenseAssetKindSchema,
    name: z
      .string()
      .min(1)
      .refine(
        (name) => !isBannedModelName(name),
        "Banned non-commercial or research-only model/tool is prohibited in published output",
      ),
    provider_or_author: z.string().min(1),
    license: AllowedCommercialLicenseSchema,
    language: LanguageCodeSchema.optional(),
    usage_stage: z.enum(["final", "draft"]).default("final"),
    source_url: z
      .url()
      .refine(
        (url) => !isBannedModelName(url),
        "source_url references a banned non-commercial or research-only model/tool",
      )
      .optional(),
    local_path: z.string().min(1).optional(),
    attribution_required: z.boolean().default(false),
    attribution_text: z.string().min(1).optional(),
    verified_at: z.iso.datetime(),
    notes: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.attribution_required && !val.attribution_text) {
      ctx.addIssue({
        code: "custom",
        path: ["attribution_text"],
        message: "attribution_text is required when attribution_required is true",
      });
    }
    if (
      val.kind === "voice_model" &&
      isKokoroModelName(val.name) &&
      val.usage_stage !== "draft" &&
      (val.language === "hi" || val.language === "hinglish")
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["name"],
        message: KOKORO_NON_ENGLISH_FINAL_ERROR,
      });
    }
  });
export type LicenseEntry = z.infer<typeof LicenseEntrySchema>;

export const EpisodeLicenseManifestSchema = z
  .strictObject({
    schema_version: z.literal("1.0.0"),
    episode_id: z.string().min(1),
    category: CategoryIdSchema,
    language: LanguageCodeSchema.optional(),
    series_id: z.string().min(1).optional(),
    season: z.number().int().positive().optional(),
    episode_number: z.number().int().positive().optional(),
    commercial_safe: z.literal(true),
    generated_at: z.iso.datetime(),
    entries: z.array(LicenseEntrySchema).min(1),
  })
  .superRefine((val, ctx) => {
    val.entries.forEach((entry, idx) => {
      const effectiveLanguage = entry.language ?? val.language;
      if (
        entry.kind === "voice_model" &&
        isKokoroModelName(entry.name) &&
        entry.usage_stage !== "draft" &&
        (effectiveLanguage === "hi" || effectiveLanguage === "hinglish")
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["entries", idx, "name"],
          message: KOKORO_NON_ENGLISH_FINAL_ERROR,
        });
      }
    });
  });
export type EpisodeLicenseManifest = z.infer<typeof EpisodeLicenseManifestSchema>;
export type EpisodeLicenseManifestInput = z.input<typeof EpisodeLicenseManifestSchema>;
