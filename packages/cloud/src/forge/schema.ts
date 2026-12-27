import { CharacterVoiceLockSchema } from "@animation-studio/audio";
import {
  APPROVED_REMBG_MODELS,
  ApprovedRembgModelSchema,
  DEFAULT_REMBG_MODEL,
  LicenseEntrySchema,
  isBannedModelName,
  type ApprovedRembgModel,
} from "@animation-studio/core";
import { z } from "zod";

export {
  APPROVED_REMBG_MODELS,
  ApprovedRembgModelSchema,
  DEFAULT_REMBG_MODEL,
  type ApprovedRembgModel,
};

export const DEFAULT_CHARACTER_EXPRESSION_SLOTS = [
  "neutral",
  "cold_smirk",
  "intense_glare",
  "vulnerable",
  "shocked",
  "furious",
  "soft_smile",
  "guarded",
] as const;

export const DEFAULT_LOCATION_VARIANT_SLOTS = ["day", "night", "rain"] as const;

export const APPROVED_FORGE_MASTER_MODEL = "FLUX.2 Klein 4B" as const;
export const APPROVED_FORGE_EDIT_MODEL = "Qwen-Image-Edit" as const;
export const APPROVED_FORGE_MASTER_REPO_ID = "black-forest-labs/FLUX.2-klein-4B" as const;
export const APPROVED_FORGE_EDIT_REPO_ID = "Qwen/Qwen-Image-Edit" as const;

export const SlotStatusSchema = z.enum(["pending", "approved", "needs_regen"]);
export type SlotStatus = z.infer<typeof SlotStatusSchema>;

export const MouthAnchorSchema = z.strictObject({
  x: z.number(),
  y: z.number(),
  scale: z.number().positive().default(1),
  rotation: z.number().default(0),
});
export type MouthAnchor = z.infer<typeof MouthAnchorSchema>;

export const ForgeSlotSchema = z.strictObject({
  slot_number: z.number().int().positive(),
  status: SlotStatusSchema,
  prompt_hint: z.string().min(1),
  prompt_adjustment: z.string().optional(),
  image_path: z.string().min(1).nullable().default(null),
  seed: z.number().int().nonnegative().nullable().default(null),
  revision: z.number().int().nonnegative().default(0),
  notes: z.string().optional(),
});
export type ForgeSlot = z.infer<typeof ForgeSlotSchema>;

export const CharacterBibleSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  entity_kind: z.literal("character"),
  character_id: z.string().min(1),
  series_id: z.string().min(1),
  name: z.string().min(1),
  style_prompt: z
    .string()
    .min(1)
    .refine(
      (s) => !isBannedModelName(s),
      "style_prompt references a banned non-commercial model",
    ),
  master_seed: z.number().int().nonnegative(),
  master_image_path: z.string().min(1).nullable().default(null),
  canvas_width: z.number().int().positive().default(768),
  canvas_height: z.number().int().positive().default(1024),
  voice_lock: CharacterVoiceLockSchema.optional(),
  mouth_anchor: MouthAnchorSchema.optional(),
  expressions: z
    .record(z.string().min(1), ForgeSlotSchema)
    .refine((r) => Object.keys(r).length > 0, "Character Bible must define at least one expression slot"),
  contact_sheet_path: z.string().min(1).default("contact_sheet.png"),
  licenses: z.array(LicenseEntrySchema).default([]),
});
export type CharacterBible = z.infer<typeof CharacterBibleSchema>;

export const LocationBibleSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  entity_kind: z.literal("location"),
  location_id: z.string().min(1),
  series_id: z.string().min(1),
  name: z.string().min(1),
  style_prompt: z
    .string()
    .min(1)
    .refine(
      (s) => !isBannedModelName(s),
      "style_prompt references a banned non-commercial model",
    ),
  master_seed: z.number().int().nonnegative(),
  master_image_path: z.string().min(1).nullable().default(null),
  canvas_width: z.number().int().positive().default(1920),
  canvas_height: z.number().int().positive().default(1080),
  parallax_layers: z.array(z.string().min(1)).default(["background", "midground", "foreground"]),
  variants: z
    .record(z.string().min(1), ForgeSlotSchema)
    .refine((r) => Object.keys(r).length > 0, "Location Bible must define at least one variant slot"),
  contact_sheet_path: z.string().min(1).default("contact_sheet.png"),
  licenses: z.array(LicenseEntrySchema).default([]),
});
export type LocationBible = z.infer<typeof LocationBibleSchema>;

export type ForgeBible = CharacterBible | LocationBible;

export const ForgeTargetSlotSchema = z.strictObject({
  slot_number: z.number().int().positive(),
  slot_name: z.string().min(1),
  prompt_hint: z.string().min(1),
  prompt_adjustment: z.string().optional(),
  seed: z.number().int().nonnegative().optional(),
});
export type ForgeTargetSlot = z.infer<typeof ForgeTargetSlotSchema>;

export const ForgeJobSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  job_id: z.string().min(1),
  entity_kind: z.enum(["character", "location"]),
  entity_id: z.string().min(1),
  series_id: z.string().min(1),
  style_prompt: z
    .string()
    .min(1)
    .refine((s) => !isBannedModelName(s), "style_prompt references a banned model"),
  master_model: z.literal(APPROVED_FORGE_MASTER_MODEL),
  master_repo_id: z.literal(APPROVED_FORGE_MASTER_REPO_ID).default(APPROVED_FORGE_MASTER_REPO_ID),
  edit_model: z.literal(APPROVED_FORGE_EDIT_MODEL),
  edit_repo_id: z.literal(APPROVED_FORGE_EDIT_REPO_ID).default(APPROVED_FORGE_EDIT_REPO_ID),
  rembg_model: ApprovedRembgModelSchema.default(DEFAULT_REMBG_MODEL),
  master_seed: z.number().int().nonnegative(),
  master_image_path: z.string().min(1).nullable().default(null),
  canvas_width: z.number().int().positive(),
  canvas_height: z.number().int().positive(),
  is_surgical_regen: z.boolean().default(false),
  created_at: z.iso.datetime(),
  target_slots: z.array(ForgeTargetSlotSchema).min(1),
});
export type ForgeJob = z.infer<typeof ForgeJobSchema>;

export const ForgeOutputItemSchema = z.strictObject({
  slot_number: z.number().int().positive(),
  slot_name: z.string().min(1),
  image_relative_path: z.string().min(1),
  seed: z.number().int().nonnegative(),
  model_used: z.string().min(1).refine((m) => !isBannedModelName(m), "Banned model in forge output"),
  background_removed: z.boolean().default(false),
  gpu_device: z.string().optional(),
});
export type ForgeOutputItem = z.infer<typeof ForgeOutputItemSchema>;

export const ForgeOutputManifestSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  job_id: z.string().min(1),
  entity_kind: z.enum(["character", "location"]),
  entity_id: z.string().min(1),
  series_id: z.string().min(1),
  compute_backend: z.enum(["kaggle", "colab_fallback", "local"]),
  gpu_seconds_used: z.number().nonnegative(),
  wall_clock_sec: z.number().nonnegative(),
  completed_at: z.iso.datetime(),
  aborted_timeout: z.boolean().default(false),
  remaining_slots: z.array(z.string().min(1)).default([]),
  master_regenerated: z.boolean().optional(),
  items: z.array(ForgeOutputItemSchema),
  licenses: z.array(LicenseEntrySchema).min(1),
});
export type ForgeOutputManifest = z.infer<typeof ForgeOutputManifestSchema>;
