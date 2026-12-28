import { CharacterVoiceLockSchema } from "@animation-studio/audio";
import {
  APPROVED_REMBG_MODELS,
  ApprovedRembgModelSchema,
  CategoryIdSchema,
  DEFAULT_REMBG_MODEL,
  FramingModeSchema,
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
export const APPROVED_FORGE_MASTER_REPO_ID = "black-forest-labs/FLUX.2-klein-4B" as const;

export const APPROVED_FORGE_EDIT_MODEL = "Qwen-Image-Edit-2511-GGUF" as const;
export const APPROVED_FORGE_EDIT_REPO_ID = "unsloth/Qwen-Image-Edit-2511-GGUF" as const;
export const APPROVED_FORGE_EDIT_GGUF_FILENAME = "qwen-image-edit-2511-Q4_K_M.gguf" as const;
export const APPROVED_FORGE_EDIT_BASE_PIPELINE_REPO_ID = "Qwen/Qwen-Image-Edit-2511" as const;
export const APPROVED_FORGE_LIGHTNING_REPO_ID = "lightx2v/Qwen-Image-Edit-2511-Lightning" as const;
export const APPROVED_FORGE_LIGHTNING_4STEP_FILENAME =
  "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors" as const;
export const APPROVED_FORGE_LIGHTNING_8STEP_FILENAME =
  "Qwen-Image-Edit-2511-Lightning-8steps-V1.0-bf16.safetensors" as const;

export const ForgeQualityTierSchema = z.enum(["standard", "high", "ultra_detail"]);
export type ForgeQualityTier = z.infer<typeof ForgeQualityTierSchema>;

export const UltraDetailTriggerSchema = z.enum([
  "micro_detail_refraction",
  "hero_closeup_or_thumbnail",
  "checkpoint2_regen_escalation",
  "user_explicit_override",
]);
export type UltraDetailTrigger = z.infer<typeof UltraDetailTriggerSchema>;

export const ULTRA_DETAIL_MIN_STEPS = 28;
export const ULTRA_DETAIL_DEFAULT_STEPS = 32;
export const ULTRA_DETAIL_MAX_STEPS = 40;
export const ULTRA_DETAIL_BATCH_CAP_RATIO = 0.25;

export function maxUltraDetailSlotsForBatch(slotCount: number): number {
  return Math.max(1, Math.ceil(slotCount * ULTRA_DETAIL_BATCH_CAP_RATIO));
}

export const SlotStatusSchema = z.enum(["pending", "approved", "needs_regen"]);
export type SlotStatus = z.infer<typeof SlotStatusSchema>;

export const MouthAnchorSchema = z.strictObject({
  x: z.number(),
  y: z.number(),
  scale: z.number().positive().default(1),
  rotation: z.number().default(0),
});
export type MouthAnchor = z.infer<typeof MouthAnchorSchema>;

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
  prompt_adjustment: z.string().optional(),
  preserve_invariants: z.string().min(1).optional(),
  quality_tier: ForgeQualityTierSchema.default("standard"),
  detail_trigger: UltraDetailTriggerSchema.optional(),
  detail_reason: z.string().min(1).optional(),
  image_path: z.string().min(1).nullable().default(null),
  layer_paths: LocationLayerPathsSchema.optional(),
  seed: z.number().int().nonnegative().nullable().default(null),
  revision: z.number().int().nonnegative().default(0),
  notes: z.string().optional(),
});
export type ForgeSlot = z.infer<typeof ForgeSlotSchema>;

export const CharacterBibleSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  entity_kind: z.literal("character"),
  category: CategoryIdSchema.default("dark_romance"),
  character_id: z.string().min(1),
  series_id: z.string().min(1),
  world_tag: z.string().min(1).optional(),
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
  poses: z.record(z.string().min(1), ForgeSlotSchema).optional(),
  cg_plates: z.record(z.string().min(1), ForgeSlotSchema).optional(),
  contact_sheet_path: z.string().min(1).default("contact_sheet.png"),
  licenses: z.array(LicenseEntrySchema).default([]),
});
export type CharacterBible = z.infer<typeof CharacterBibleSchema>;

export const LocationBibleSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  entity_kind: z.literal("location"),
  category: CategoryIdSchema.default("dark_romance"),
  location_id: z.string().min(1),
  series_id: z.string().min(1),
  world_tag: z.string().min(1).optional(),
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

export const ForgeTargetSlotSchema = z
  .strictObject({
    slot_number: z.number().int().positive(),
    slot_name: z.string().min(1),
    slot_kind: CharacterSlotKindSchema.optional(),
    slot_group: z.enum(["expressions", "poses", "cg_plates", "variants"]).optional(),
    framing_mode: FramingModeSchema.optional(),
    prompt_hint: z.string().min(1),
    prompt_adjustment: z.string().optional(),
    preserve_invariants: z
      .string()
      .trim()
      .min(1, "preserve_invariants is mandatory for every edit slot to prevent drift"),
    quality_tier: ForgeQualityTierSchema.default("standard"),
    detail_trigger: UltraDetailTriggerSchema.optional(),
    detail_reason: z.string().trim().min(1).optional(),
    num_inference_steps: z.number().int().min(4).max(ULTRA_DETAIL_MAX_STEPS).optional(),
    seed: z.number().int().nonnegative().optional(),
  })
  .superRefine((slot, ctx) => {
    if (slot.quality_tier === "ultra_detail") {
      if (!slot.detail_trigger) {
        ctx.addIssue({
          code: "custom",
          path: ["detail_trigger"],
          message:
            'ultra_detail requires an explicit detail_trigger ("micro_detail_refraction" | "hero_closeup_or_thumbnail" | "checkpoint2_regen_escalation" | "user_explicit_override")',
        });
      }
      if (!slot.detail_reason) {
        ctx.addIssue({
          code: "custom",
          path: ["detail_reason"],
          message: "ultra_detail requires a non-empty detail_reason",
        });
      }
      if (
        slot.num_inference_steps !== undefined &&
        (slot.num_inference_steps < ULTRA_DETAIL_MIN_STEPS ||
          slot.num_inference_steps > ULTRA_DETAIL_MAX_STEPS)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["num_inference_steps"],
          message: `ultra_detail num_inference_steps must be between ${ULTRA_DETAIL_MIN_STEPS} and ${ULTRA_DETAIL_MAX_STEPS}`,
        });
      }
    }
  });
export type ForgeTargetSlot = z.infer<typeof ForgeTargetSlotSchema>;

export const ForgeJobSchema = z
  .strictObject({
    schema_version: z.literal("1.0.0"),
    job_id: z.string().min(1),
    category: CategoryIdSchema.default("dark_romance"),
    entity_kind: z.enum(["character", "location"]),
    entity_id: z.string().min(1),
    series_id: z.string().min(1),
    style_prompt: z
      .string()
      .min(1)
      .refine((s) => !isBannedModelName(s), "style_prompt references a banned model"),
    master_model: z.literal(APPROVED_FORGE_MASTER_MODEL),
    master_repo_id: z.literal(APPROVED_FORGE_MASTER_REPO_ID).default(APPROVED_FORGE_MASTER_REPO_ID),
    edit_model: z
      .enum([APPROVED_FORGE_EDIT_MODEL, APPROVED_FORGE_MASTER_MODEL])
      .default(APPROVED_FORGE_EDIT_MODEL),
    edit_repo_id: z
      .enum([APPROVED_FORGE_EDIT_REPO_ID, APPROVED_FORGE_MASTER_REPO_ID])
      .default(APPROVED_FORGE_EDIT_REPO_ID),
    edit_gguf_filename: z.string().min(1).default(APPROVED_FORGE_EDIT_GGUF_FILENAME),
    edit_base_pipeline_repo_id: z
      .string()
      .min(1)
      .default(APPROVED_FORGE_EDIT_BASE_PIPELINE_REPO_ID),
    lightning_repo_id: z.string().min(1).default(APPROVED_FORGE_LIGHTNING_REPO_ID),
    rembg_model: ApprovedRembgModelSchema.default(DEFAULT_REMBG_MODEL),
    master_seed: z.number().int().nonnegative(),
    master_image_path: z.string().min(1).nullable().default(null),
    canvas_width: z.number().int().positive(),
    canvas_height: z.number().int().positive(),
    is_surgical_regen: z.boolean().default(false),
    allow_ultra_detail_cap_override: z.boolean().default(false),
    created_at: z.iso.datetime(),
    target_slots: z.array(ForgeTargetSlotSchema).min(1),
  })
  .superRefine((job, ctx) => {
    const expectedEditRepo =
      job.edit_model === APPROVED_FORGE_MASTER_MODEL
        ? APPROVED_FORGE_MASTER_REPO_ID
        : APPROVED_FORGE_EDIT_REPO_ID;
    if (job.edit_repo_id !== expectedEditRepo) {
      ctx.addIssue({
        code: "custom",
        path: ["edit_repo_id"],
        message: `edit_repo_id "${job.edit_repo_id}" does not match edit_model "${job.edit_model}" (expected "${expectedEditRepo}")`,
      });
    }

    if (!job.is_surgical_regen && !job.allow_ultra_detail_cap_override) {
      const ultraCount = job.target_slots.filter((s) => s.quality_tier === "ultra_detail").length;
      const cap = maxUltraDetailSlotsForBatch(job.target_slots.length);
      if (ultraCount > cap) {
        ctx.addIssue({
          code: "custom",
          path: ["target_slots"],
          message: `Anti-hallucination ultra_detail cap exceeded: ${ultraCount}/${job.target_slots.length} slots marked ultra_detail (max ${cap} = 25% rounded up, min 1). Set allow_ultra_detail_cap_override: true only with explicit user approval.`,
        });
      }
    }
  });
export type ForgeJob = z.infer<typeof ForgeJobSchema>;

export const ForgeOutputItemSchema = z.strictObject({
  slot_number: z.number().int().positive(),
  slot_name: z.string().min(1),
  slot_group: z.enum(["expressions", "poses", "cg_plates", "variants"]).optional(),
  framing_mode: FramingModeSchema.optional(),
  image_relative_path: z.string().min(1),
  seed: z.number().int().nonnegative(),
  model_used: z.string().min(1).refine((m) => !isBannedModelName(m), "Banned model in forge output"),
  quality_tier: ForgeQualityTierSchema.default("standard"),
  background_removed: z.boolean().default(false),
  resumed_from_disk: z.boolean().optional(),
  gpu_device: z.string().optional(),
});
export type ForgeOutputItem = z.infer<typeof ForgeOutputItemSchema>;

export const ForgeOutputManifestSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  job_id: z.string().min(1),
  category: CategoryIdSchema.default("dark_romance"),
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
