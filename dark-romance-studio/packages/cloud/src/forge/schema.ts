import { CharacterVoiceLockSchema } from "@dark-romance-studio/audio";
import {
  APPROVED_REMBG_MODELS,
  ApprovedRembgModelSchema,
  CategoryIdSchema,
  DEFAULT_REMBG_MODEL,
  FramingModeSchema,
  LicenseEntrySchema,
  isBannedModelName,
  type ApprovedRembgModel,
} from "@dark-romance-studio/core";
import { z } from "zod";

export {
  APPROVED_REMBG_MODELS,
  ApprovedRembgModelSchema,
  DEFAULT_REMBG_MODEL,
  type ApprovedRembgModel,
};

export const APPROVED_FORGE_MODEL = "Animagine XL 4.0" as const;
export const APPROVED_FORGE_REPO_ID = "cagliostrolab/animagine-xl-4.0" as const;
export const APPROVED_FORGE_DATASET = "shivamramraika/animagine-xl-4-weights" as const;
export const APPROVED_FORGE_LICENSE = "CreativeML-Open-RAIL++-M" as const;
export const APPROVED_FORGE_STEPS = 28 as const;
export const APPROVED_FORGE_GUIDANCE = 5.0 as const;

export const DEFAULT_CHARACTER_EXPRESSION_SLOTS = [
  "neutral",
  "smirk",
  "angry",
  "sad",
  "shocked",
  "determined",
  "soft_smile",
  "guarded",
] as const;

export const DEFAULT_LOCATION_VARIANT_SLOTS = ["day", "night", "rain"] as const;

export const SlotStatusSchema = z.enum(["pending", "approved", "needs_regen"]);
export type SlotStatus = z.infer<typeof SlotStatusSchema>;

export const CharacterSlotKindSchema = z.enum(["expression", "bust_closeup", "pose", "cg_plate"]);
export type CharacterSlotKind = z.infer<typeof CharacterSlotKindSchema>;

export const LocationLayerPathsSchema = z.strictObject({
  background: z.string().min(1).optional(),
  midground: z.string().min(1).optional(),
  foreground: z.string().min(1).optional(),
});
export type LocationLayerPaths = z.infer<typeof LocationLayerPathsSchema>;

export const ForgeSlotSchema = z.strictObject({
  slot_number: z.number().int().positive(),
  status: SlotStatusSchema,
  slot_kind: CharacterSlotKindSchema.optional(),
  framing_mode: FramingModeSchema.optional(),
  prompt_hint: z.string().min(1),
  negative_prompt: z.string().optional(),
  prompt_adjustment: z.string().optional(),
  preserve_invariants: z.string().min(1).optional(),
  image_path: z.string().min(1).nullable().default(null),
  layer_paths: LocationLayerPathsSchema.optional(),
  seed: z.number().int().nonnegative().nullable().default(null),
  revision: z.number().int().nonnegative().default(0),
  notes: z.string().optional(),
});
export type ForgeSlot = z.infer<typeof ForgeSlotSchema>;

export const CharacterBibleSchema = z.strictObject({
  schema_version: z.literal("3.0.0"),
  entity_kind: z.literal("character"),
  category: CategoryIdSchema.default("dark_romance"),
  character_id: z.string().min(1),
  series_id: z.string().min(1),
  world_tag: z.string().min(1).optional(),
  name: z.string().min(1),
  style_prompt: z.string().min(1).refine((s) => !isBannedModelName(s), "Banned model"),
  master_seed: z.number().int().nonnegative(),
  master_image_path: z.string().min(1).nullable().default(null),
  canvas_width: z.number().int().positive().default(768),
  canvas_height: z.number().int().positive().default(1000),
  voice_lock: CharacterVoiceLockSchema.optional(),
  expressions: z.record(z.string().min(1), ForgeSlotSchema).refine((r) => Object.keys(r).length > 0),
  poses: z.record(z.string().min(1), ForgeSlotSchema).optional(),
  cg_plates: z.record(z.string().min(1), ForgeSlotSchema).optional(),
  contact_sheet_path: z.string().min(1).default("contact_sheet.png"),
  licenses: z.array(LicenseEntrySchema).default([]),
});
export type CharacterBible = z.infer<typeof CharacterBibleSchema>;

export const LocationBibleSchema = z.strictObject({
  schema_version: z.literal("3.0.0"),
  entity_kind: z.literal("location"),
  category: CategoryIdSchema.default("dark_romance"),
  location_id: z.string().min(1),
  series_id: z.string().min(1),
  world_tag: z.string().min(1).optional(),
  name: z.string().min(1),
  style_prompt: z.string().min(1).refine((s) => !isBannedModelName(s), "Banned model"),
  master_seed: z.number().int().nonnegative(),
  master_image_path: z.string().min(1).nullable().default(null),
  canvas_width: z.number().int().positive().default(1344),
  canvas_height: z.number().int().positive().default(768),
  parallax_layers: z.array(z.string().min(1)).default(["background", "midground", "foreground"]),
  variants: z.record(z.string().min(1), ForgeSlotSchema).refine((r) => Object.keys(r).length > 0),
  contact_sheet_path: z.string().min(1).default("contact_sheet.png"),
  licenses: z.array(LicenseEntrySchema).default([]),
});
export type LocationBible = z.infer<typeof LocationBibleSchema>;

export type ForgeBible = CharacterBible | LocationBible;

export const ForgeTargetSlotSchema = z.strictObject({
  slot_number: z.number().int().positive(),
  slot_name: z.string().min(1),
  slot_kind: CharacterSlotKindSchema.optional(),
  slot_group: z.enum(["expressions", "poses", "cg_plates", "variants"]).optional(),
  framing_mode: FramingModeSchema.optional(),
  prompt_hint: z.string().min(1),
  negative_prompt: z.string().optional(),
  prompt_adjustment: z.string().optional(),
  preserve_invariants: z.string().trim().min(1),
  num_inference_steps: z.number().int().positive().optional(),
  guidance_scale: z.number().nonnegative().optional(),
  seed: z.number().int().nonnegative().optional(),
});
export type ForgeTargetSlot = z.infer<typeof ForgeTargetSlotSchema>;

export const ForgeJobSchema = z.strictObject({
  schema_version: z.literal("3.0.0"),
  job_id: z.string().min(1),
  category: CategoryIdSchema.default("dark_romance"),
  entity_kind: z.enum(["character", "location"]),
  entity_id: z.string().min(1),
  series_id: z.string().min(1),
  style_prompt: z.string().min(1).refine((s) => !isBannedModelName(s), "Banned model"),
  model: z.literal(APPROVED_FORGE_MODEL).default(APPROVED_FORGE_MODEL),
  repo_id: z.literal(APPROVED_FORGE_REPO_ID).default(APPROVED_FORGE_REPO_ID),
  dataset_ref: z.literal(APPROVED_FORGE_DATASET).default(APPROVED_FORGE_DATASET),
  num_inference_steps: z.number().int().positive().default(APPROVED_FORGE_STEPS),
  guidance_scale: z.number().nonnegative().default(APPROVED_FORGE_GUIDANCE),
  rembg_model: ApprovedRembgModelSchema.default(DEFAULT_REMBG_MODEL),
  master_seed: z.number().int().nonnegative(),
  canvas_width: z.number().int().positive().default(1344),
  canvas_height: z.number().int().positive().default(768),
  created_at: z.iso.datetime(),
  target_slots: z.array(ForgeTargetSlotSchema).min(1),
});
export type ForgeJob = z.infer<typeof ForgeJobSchema>;

export const ForgeOutputItemSchema = z.strictObject({
  slot_number: z.number().int().positive(),
  slot_name: z.string().min(1),
  slot_group: z.enum(["expressions", "poses", "cg_plates", "variants"]).optional(),
  framing_mode: FramingModeSchema.optional(),
  image_relative_path: z.string().min(1),
  seed: z.number().int().nonnegative(),
  model_used: z.string().min(1),
  background_removed: z.boolean().default(false),
  resumed_from_disk: z.boolean().optional(),
  gpu_device: z.string().optional(),
});
export type ForgeOutputItem = z.infer<typeof ForgeOutputItemSchema>;

export const ForgeOutputManifestSchema = z.strictObject({
  schema_version: z.literal("3.0.0"),
  job_id: z.string().min(1),
  category: CategoryIdSchema.default("dark_romance"),
  entity_kind: z.enum(["character", "location"]),
  entity_id: z.string().min(1),
  series_id: z.string().min(1),
  compute_backend: z.enum(["kaggle", "local"]),
  gpu_seconds_used: z.number().nonnegative(),
  wall_clock_sec: z.number().nonnegative(),
  completed_at: z.iso.datetime(),
  aborted_timeout: z.boolean().default(false),
  remaining_slots: z.array(z.string().min(1)).default([]),
  items: z.array(ForgeOutputItemSchema),
  licenses: z.array(LicenseEntrySchema).min(1),
});
export type ForgeOutputManifest = z.infer<typeof ForgeOutputManifestSchema>;
