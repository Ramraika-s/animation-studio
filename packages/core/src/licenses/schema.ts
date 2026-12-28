import { z } from "zod";
import { CategoryIdSchema, LanguageCodeSchema } from "../config/schema.js";

export const MAYA2_MIMI_ATTRIBUTION =
  "Audio codec: Kyutai Mimi (CC-BY-4.0), used by Maya 2 Native (Apache-2.0)." as const;

export const ALLOWED_COMMERCIAL_LICENSES = [
  "Apache-2.0",
  "MIT",
  "CC0-1.0",
  "Public-Domain",
  "YouTube-Audio-Library",
  "Original-Work",
  "Royalty-Free-Commercial",
  "Indic-Open-Model-1.0",
  "SIL-OFL-1.1",
  "CC-BY-4.0",
] as const;

export const AllowedCommercialLicenseSchema = z.enum(ALLOWED_COMMERCIAL_LICENSES);
export const CommercialLicenseSchema = AllowedCommercialLicenseSchema;
export type AllowedCommercialLicense = z.infer<typeof AllowedCommercialLicenseSchema>;

export const BANNED_NON_COMMERCIAL_MODELS = [
  "XTTS-v2",
  "MMS-TTS",
  "Dia2",
  "VibeVoice",
  "Fish Audio S2-Pro",
  "Voxtral",
  "Higgs TTS 3",
  "Chatterbox",
  "FLUX.2 Klein 9B",
  "edge-tts",
  "bria-rmbg",
] as const;

const NORMALIZED_BANNED_TOKENS = [
  "xttsv2",
  "mmstts",
  "dia2",
  "vibevoice",
  "fishaudios2pro",
  "voxtral",
  "higgstts3",
  "chatterbox",
  "flux2klein9b",
  "edgetts",
  "briarmbg",
  "briaairmbg",
  "rmbg14",
  "rmbg20",
] as const;

const BANNED_MODEL_PATTERNS = [
  /fish.*s2pro/,
  /bria[a-z0-9]{0,6}rmbg/,
  /higgs[a-z0-9]{0,6}tts3/,
] as const;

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
    if (val.license === "CC-BY-4.0" && (!val.attribution_required || !val.attribution_text)) {
      ctx.addIssue({
        code: "custom",
        path: ["attribution_text"],
        message: "CC-BY-4.0 entries require attribution_required: true and attribution_text",
      });
    }
    if (val.attribution_required && !val.attribution_text) {
      ctx.addIssue({
        code: "custom",
        path: ["attribution_text"],
        message: "attribution_text is required when attribution_required is true",
      });
    }
  });
export type LicenseEntry = z.infer<typeof LicenseEntrySchema>;

export const EpisodeLicenseManifestSchema = z.strictObject({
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
});
export type EpisodeLicenseManifest = z.infer<typeof EpisodeLicenseManifestSchema>;
export type EpisodeLicenseManifestInput = z.input<typeof EpisodeLicenseManifestSchema>;
