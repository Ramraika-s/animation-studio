import { z } from "zod";
import { LicenseEntrySchema } from "../licenses/schema.js";

export const LIBRARY_MAX_ITEMS_PER_SHARD = 25 as const;

export const LIBRARY_LAUNCH_CATEGORIES = ["history", "comedy", "dark_romance"] as const;

export const LIBRARY_ASSET_TYPES = [
  "characters",
  "archetypes",
  "props",
  "vehicles",
  "locations",
  "fx",
  "voices",
] as const;

export const LibraryAssetTypeSchema = z.enum(LIBRARY_ASSET_TYPES);
export type LibraryAssetType = z.infer<typeof LibraryAssetTypeSchema>;

export const FramingModeSchema = z.enum([
  "full_body",
  "waist_up",
  "desk_lean",
  "full_bleed_cg",
]);
export type FramingMode = z.infer<typeof FramingModeSchema>;

export const LibraryApprovalStatusSchema = z.enum(["pending", "approved", "needs_regen"]);
export type LibraryApprovalStatus = z.infer<typeof LibraryApprovalStatusSchema>;

export const LibraryOriginTypeSchema = z.enum([
  "series_squad",
  "one_off_anthology",
  "historical_figure",
  "archetype",
  "shared_prop",
  "location_plate",
  "voice_reference",
  "fx_pack",
]);
export type LibraryOriginType = z.infer<typeof LibraryOriginTypeSchema>;

export const AnchorPointSchema = z.strictObject({
  x: z.number(),
  y: z.number(),
  normalized: z.boolean().default(false),
  scale: z.number().positive().default(1),
  rotation: z.number().default(0),
});
export type AnchorPoint = z.infer<typeof AnchorPointSchema>;

export const VisualDescriptorsSchema = z.strictObject({
  dominant_colors: z.array(z.string().min(1)).default([]),
  silhouette_shape: z.string().min(1),
  era: z.string().min(1).optional(),
  style_notes: z.string().min(1).optional(),
  tags: z.array(z.string().min(1)).default([]),
});
export type VisualDescriptors = z.infer<typeof VisualDescriptorsSchema>;

export const LayoutMetricsSchema = z.strictObject({
  scale_ratio: z.number().positive().default(1),
  facing_default: z.enum(["left", "right", "front", "none"]).default("right"),
  ground_anchor_y: z.number().min(0).max(1).default(0.95),
  waist_occlusion_y: z.number().min(0).max(1).optional(),
  framing_mode: FramingModeSchema.default("full_body"),
  anchor_points: z.record(z.string().min(1), AnchorPointSchema).optional(),
});
export type LayoutMetrics = z.infer<typeof LayoutMetricsSchema>;

export const AssociatedSfxBindingSchema = z.strictObject({
  sfx_id: z.string().min(1),
  trigger: z.string().min(1),
  gain_db: z.number().min(-60).max(12).default(0),
  loop: z.boolean().default(false),
  notes: z.string().min(1).optional(),
});
export type AssociatedSfxBinding = z.infer<typeof AssociatedSfxBindingSchema>;

export const AssetPoseEntrySchema = z.strictObject({
  pose_id: z.string().min(1),
  path: z.string().min(1),
  framing_mode: FramingModeSchema.default("full_body"),
  approval_status: LibraryApprovalStatusSchema.default("pending"),
  notes: z.string().min(1).optional(),
});
export type AssetPoseEntry = z.infer<typeof AssetPoseEntrySchema>;

export const ActionCycleEntrySchema = z.strictObject({
  cycle_id: z.string().min(1),
  frames: z.array(z.string().min(1)).min(2),
  fps: z.number().int().positive().default(12),
  loop: z.boolean().default(true),
  approval_status: LibraryApprovalStatusSchema.default("pending"),
  notes: z.string().min(1).optional(),
});
export type ActionCycleEntry = z.infer<typeof ActionCycleEntrySchema>;

export const ModularPartEntrySchema = z.strictObject({
  part_id: z.string().min(1),
  slot: z.string().min(1),
  path: z.string().min(1),
  z_index: z.number().int().default(0),
  approval_status: LibraryApprovalStatusSchema.default("pending"),
});
export type ModularPartEntry = z.infer<typeof ModularPartEntrySchema>;

export const WardrobeLayerEntrySchema = z.strictObject({
  layer_id: z.string().min(1),
  z_order: z.number().int().min(1).max(8),
  slot: z.string().min(1),
  path: z.string().min(1),
  neutral_key_lit: z.boolean().default(true),
  approval_status: LibraryApprovalStatusSchema.default("pending"),
  notes: z.string().min(1).optional(),
});
export type WardrobeLayerEntry = z.infer<typeof WardrobeLayerEntrySchema>;

export const LightingProfileHookSchema = z.strictObject({
  profile_id: z.string().min(1),
  key_color: z.string().min(1),
  rim_color: z.string().min(1).optional(),
  ambient_color: z.string().min(1).optional(),
  shadow_opacity: z.number().min(0).max(1).optional(),
  notes: z.string().min(1).optional(),
});
export type LightingProfileHook = z.infer<typeof LightingProfileHookSchema>;

export const VoiceProfileHookSchema = z.strictObject({
  voice_id: z.string().min(1),
  model_preference: z.string().min(1),
  reference_wav: z.string().min(1).optional(),
  reference_transcript: z.string().min(1).optional(),
  accent: z.string().min(1).optional(),
  register: z.string().min(1).optional(),
  default_wpm: z.number().positive().optional(),
  usage_notes: z.string().min(1).optional(),
});
export type VoiceProfileHook = z.infer<typeof VoiceProfileHookSchema>;

export const AssetManifestSchema = z.strictObject({
  schema_version: z.literal("2.0.0"),
  asset_id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]*$/, "asset_id must be lowercase alphanumeric/underscore/hyphen"),
  category: z.string().regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/, "category must be lowercase snake_case"),
  asset_type: LibraryAssetTypeSchema,
  name: z.string().min(1),
  master_reference: z.string().min(1).optional(),
  visual_descriptors: VisualDescriptorsSchema,
  layout_metrics: LayoutMetricsSchema.default({
    scale_ratio: 1,
    facing_default: "right",
    ground_anchor_y: 0.95,
    framing_mode: "full_body",
  }),
  associated_sfx: z.array(AssociatedSfxBindingSchema).default([]),
  world_tag: z.string().min(1),
  origin_type: LibraryOriginTypeSchema.default("shared_prop"),
  reusable_as_cameo: z.boolean().default(false),
  approval_status: LibraryApprovalStatusSchema.default("pending"),
  license: LicenseEntrySchema,
  poses: z.array(AssetPoseEntrySchema).default([]),
  action_cycles: z.array(ActionCycleEntrySchema).default([]),
  parts: z.array(ModularPartEntrySchema).default([]),
  wardrobe: z.array(WardrobeLayerEntrySchema).default([]),
  lighting_profiles: z.array(LightingProfileHookSchema).default([]),
  voice_profile: VoiceProfileHookSchema.optional(),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});
export type AssetManifest = z.infer<typeof AssetManifestSchema>;

export const LibraryShardEntrySchema = z.strictObject({
  asset_id: z.string().min(1),
  asset_type: LibraryAssetTypeSchema,
  name: z.string().min(1),
  manifest_path: z.string().min(1),
  master_reference: z.string().min(1).optional(),
  world_tag: z.string().min(1),
  origin_type: LibraryOriginTypeSchema,
  reusable_as_cameo: z.boolean(),
  approval_status: LibraryApprovalStatusSchema,
  silhouette_shape: z.string().min(1),
  dominant_colors: z.array(z.string().min(1)),
  era: z.string().min(1).optional(),
  tags: z.array(z.string().min(1)),
  associated_sfx_ids: z.array(z.string().min(1)),
  pose_count: z.number().int().nonnegative(),
  cycle_count: z.number().int().nonnegative(),
  wardrobe_count: z.number().int().nonnegative(),
  updated_at: z.iso.datetime(),
});
export type LibraryShardEntry = z.infer<typeof LibraryShardEntrySchema>;

export const LibraryShardFileSchema = z.strictObject({
  schema_version: z.literal("2.0.0"),
  category: z.string().min(1),
  asset_type: LibraryAssetTypeSchema,
  shard_id: z.string().min(1),
  shard_index: z.number().int().positive(),
  max_items: z.literal(LIBRARY_MAX_ITEMS_PER_SHARD),
  updated_at: z.iso.datetime(),
  items: z.array(LibraryShardEntrySchema).max(LIBRARY_MAX_ITEMS_PER_SHARD),
});
export type LibraryShardFile = z.infer<typeof LibraryShardFileSchema>;

export const CatalogRouterShardRefSchema = z.strictObject({
  shard_id: z.string().min(1),
  asset_type: LibraryAssetTypeSchema,
  path: z.string().min(1),
  item_count: z.number().int().nonnegative().max(LIBRARY_MAX_ITEMS_PER_SHARD),
  asset_ids: z.array(z.string().min(1)).max(LIBRARY_MAX_ITEMS_PER_SHARD),
});
export type CatalogRouterShardRef = z.infer<typeof CatalogRouterShardRefSchema>;

export const CatalogRouterSchema = z.strictObject({
  schema_version: z.literal("2.0.0"),
  category: z.string().min(1),
  max_items_per_shard: z.literal(LIBRARY_MAX_ITEMS_PER_SHARD),
  total_assets: z.number().int().nonnegative(),
  approved_assets: z.number().int().nonnegative(),
  counts_by_type: z.record(z.string().min(1), z.number().int().nonnegative()),
  updated_at: z.iso.datetime(),
  shards: z.array(CatalogRouterShardRefSchema),
});
export type CatalogRouter = z.infer<typeof CatalogRouterSchema>;
