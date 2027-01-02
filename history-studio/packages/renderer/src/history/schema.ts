import { z } from "zod";

export const HistoryHeadAngleSchema = z.enum([
  "front",
  "three_quarter_left",
  "three_quarter_right",
  "tilt_left",
  "tilt_right",
  "gaze_up",
  "gaze_down",
]);
export type HistoryHeadAngle = z.infer<typeof HistoryHeadAngleSchema>;

export const HistoryComicFxKindSchema = z.enum([
  "sigh_cloud",
  "anger_vein",
  "sweat_drop",
  "exclamation",
  "question",
  "sparkle",
  "splash",
]);
export type HistoryComicFxKind = z.infer<typeof HistoryComicFxKindSchema>;

export const HistoryMiniCycleKindSchema = z.enum([
  "marching",
  "walk_hop_slide",
  "slamming_desk",
  "waving_flag",
  "shrugging",
  "laughing",
  "panic_shaking",
  "throwing_prop",
]);
export type HistoryMiniCycleKind = z.infer<typeof HistoryMiniCycleKindSchema>;

export const HistoryMiniCycleSpecSchema = z.strictObject({
  kind: HistoryMiniCycleKindSchema,
  mode: z.enum(["sprite_sheet", "action_pair", "single_stride_hop_slide", "procedural"]).optional(),
  sprite_sheet_src: z.string().min(1).optional(),
  frame_srcs: z.array(z.string().min(1)).min(2).max(4).optional(),
  cycle_fps: z.number().int().positive().max(24).optional(),
  slide_distance_px: z.number().optional(),
  hop_height_px: z.number().min(0).max(80).optional(),
  layout: z.enum(["2x2", "2x1"]).default("2x2"),
  frame_count: z.union([z.literal(2), z.literal(4)]).default(4),
  hold_steps: z.number().int().min(1).max(6).default(1),
});
export type HistoryMiniCycleSpec = z.infer<typeof HistoryMiniCycleSpecSchema>;

export const HistoryPoseSwapSchema = z.strictObject({
  at_frame: z.number().int().nonnegative().default(0),
  direction: z.enum(["left", "right", "up", "down"]).default("right"),
  from_pose: z.string().min(1).optional(),
  to_pose: z.string().min(1).optional(),
  show_smear_accent: z.boolean().default(true),
});
export type HistoryPoseSwap = z.infer<typeof HistoryPoseSwapSchema>;

export const HistoryCharacterNameplateSchema = z.strictObject({
  name: z.string().min(1),
  title: z.string().min(1).optional(),
  rank_badge: z.string().min(1).optional(),
  dates: z.string().min(1).optional(),
});
export type HistoryCharacterNameplate = z.infer<typeof HistoryCharacterNameplateSchema>;

export const HistoryFlf2vClipSchema = z.strictObject({
  video_src: z.string().min(1).optional(),
  start_frame_src: z.string().min(1).optional(),
  end_frame_src: z.string().min(1).optional(),
  quantized_fps: z.number().int().positive().default(12),
  model_id: z.enum(["wan_2_1_flf2v", "wan_2_2_flf2v", "ltx_video"]).default("wan_2_2_flf2v"),
  ink_match_opacity: z.number().min(0).max(0.4).default(0.14),
  label: z.string().min(1).optional(),
});
export type HistoryFlf2vClip = z.infer<typeof HistoryFlf2vClipSchema>;

export const HistoryBackdropPresetSchema = z.enum([
  "parchment_stage",
  "war_room",
  "battleship_bridge",
  "parliament_hall",
  "tavern",
  "archival_desk",
]);
export type HistoryBackdropPreset = z.infer<typeof HistoryBackdropPresetSchema>;

export const HistoryOcclusionPropSchema = z.enum([
  "none",
  "map_table",
  "ship_railing",
  "podium",
  "counter",
]);
export type HistoryOcclusionProp = z.infer<typeof HistoryOcclusionPropSchema>;

export const HistoryVehicleRigSchema = z.strictObject({
  kind: z.enum(["battleship", "biplane", "cannon"]),
  x_pct: z.number().min(0).max(1).default(0.5),
  y_pct: z.number().min(0).max(1).default(0.68),
  scale: z.number().positive().default(1),
  facing: z.enum(["left", "right"]).default("right"),
  hull_color: z.string().min(1).optional(),
  flag_color: z.string().min(1).optional(),
  turret_sweep: z.boolean().default(true),
  smoke_puffs: z.boolean().default(true),
  recoil_at_frame: z.number().int().nonnegative().optional(),
});
export type HistoryVehicleRig = z.infer<typeof HistoryVehicleRigSchema>;

export const FakeChatMessageSchema = z.strictObject({
  sender: z.string().min(1),
  role: z.string().min(1).optional(),
  text: z.string().min(1),
  avatar_color: z.string().min(1).optional(),
  side: z.enum(["left", "right"]),
  appear_at_ms: z.number().int().nonnegative(),
  timestamp: z.string().min(1).optional(),
});

export const FakeChatGagSchema = z.strictObject({
  kind: z.literal("fake_chat"),
  channel_name: z.string().min(1),
  platform_badge: z.string().min(1).optional(),
  messages: z.array(FakeChatMessageSchema).min(1),
  typing_sender: z.string().min(1).optional(),
});
export type FakeChatGagSpec = z.infer<typeof FakeChatGagSchema>;

export const VersusFighterSchema = z.strictObject({
  name: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  hp_percent: z.number().min(0).max(100),
  accent_color: z.string().min(1).optional(),
  character_id: z.string().min(1).optional(),
  hat: z.enum(["none", "bicorne", "crown", "helmet", "top_hat", "turban"]).optional(),
});

export const VersusClashGagSchema = z.strictObject({
  kind: z.literal("versus_clash"),
  round_label: z.string().min(1).optional(),
  left: VersusFighterSchema,
  right: VersusFighterSchema,
  vs_label: z.string().min(1).optional(),
});
export type VersusClashGagSpec = z.infer<typeof VersusClashGagSchema>;

export const ChecklistItemSchema = z.strictObject({
  text: z.string().min(1),
  strike_at_ms: z.number().int().nonnegative().optional(),
  status: z.enum(["pending", "checked", "crossed"]),
});

export const ChecklistStrikeGagSchema = z.strictObject({
  kind: z.literal("checklist_strike"),
  title: z.string().min(1),
  subtitle: z.string().min(1).optional(),
  items: z.array(ChecklistItemSchema).min(1),
  stamp_text: z.string().min(1).optional(),
  stamp_at_ms: z.number().int().nonnegative().optional(),
  stamp_color: z.string().min(1).optional(),
});
export type ChecklistStrikeGagSpec = z.infer<typeof ChecklistStrikeGagSchema>;

export const PropPopupGagSchema = z.strictObject({
  kind: z.literal("prop_popup"),
  side: z.enum(["left", "right", "bottom"]),
  prop_kind: z.enum(["newspaper", "telegram", "treaty", "map_scroll", "receipt"]),
  headline: z.string().min(1),
  subtext: z.string().min(1).optional(),
  date_tag: z.string().min(1).optional(),
  stamp_text: z.string().min(1).optional(),
});
export type PropPopupGagSpec = z.infer<typeof PropPopupGagSchema>;

export const HistoryGagOverlaySchema = z.discriminatedUnion("kind", [
  FakeChatGagSchema,
  VersusClashGagSchema,
  ChecklistStrikeGagSchema,
  PropPopupGagSchema,
]);
export type HistoryGagOverlay = z.infer<typeof HistoryGagOverlaySchema>;

export const EraTimelineHeaderSchema = z.strictObject({
  kind: z.literal("era_header"),
  era_title: z.string().min(1),
  start_year: z.number().int(),
  end_year: z.number().int().optional(),
  milestone_labels: z.array(z.string().min(1)).optional(),
  position: z.enum(["top", "bottom"]).optional(),
});
export type EraTimelineHeaderSpec = z.infer<typeof EraTimelineHeaderSchema>;

export const HistoricalPortraitCardSchema = z.strictObject({
  kind: z.literal("portrait_card"),
  character_id: z.string().min(1),
  name: z.string().min(1),
  rank_badge: z.string().min(1),
  title: z.string().min(1).optional(),
  dates: z.string().min(1).optional(),
  faction_color: z.string().min(1).optional(),
  side: z.enum(["left", "right", "center"]).optional(),
  hat: z.enum(["none", "bicorne", "crown", "helmet", "top_hat", "turban"]).optional(),
  expression: z.string().min(1).optional(),
  image_src: z.string().min(1).optional(),
});
export type HistoricalPortraitCardSpec = z.infer<typeof HistoricalPortraitCardSchema>;

export const HistorySplitCompareSchema = z.strictObject({
  kind: z.literal("split_compare"),
  header: z.string().min(1).optional(),
  left_label: z.string().min(1),
  left_value: z.string().min(1),
  left_detail: z.string().min(1).optional(),
  right_label: z.string().min(1),
  right_value: z.string().min(1),
  right_detail: z.string().min(1).optional(),
  left_accent: z.string().min(1).optional(),
  right_accent: z.string().min(1).optional(),
});
export type HistorySplitCompareSpec = z.infer<typeof HistorySplitCompareSchema>;

export const BattleStatRowSchema = z.strictObject({
  label: z.string().min(1),
  from_value: z.number(),
  to_value: z.number(),
  unit: z.string().min(1).optional(),
  accent_color: z.string().min(1).optional(),
});

export const BattleStatCalloutSchema = z.strictObject({
  kind: z.literal("battle_stat"),
  title: z.string().min(1),
  icon: z.enum(["swords", "anchor", "skull", "coins", "scroll"]).optional(),
  rows: z.array(BattleStatRowSchema).min(1),
  verdict_stamp: z.string().min(1).optional(),
});
export type BattleStatCalloutSpec = z.infer<typeof BattleStatCalloutSchema>;

export const TacticalArrowSchema = z.strictObject({
  from: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
  to: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
  label: z.string().min(1).optional(),
  color: z.string().min(1).optional(),
});

export const TacticalXMarkerSchema = z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  label: z.string().min(1).optional(),
  appear_at_ms: z.number().int().nonnegative().optional(),
});

export const TacticalInkMarkersSchema = z.strictObject({
  kind: z.literal("tactical_markers"),
  arrows: z.array(TacticalArrowSchema).default([]),
  x_markers: z.array(TacticalXMarkerSchema).default([]),
});
export type TacticalInkMarkersSpec = z.infer<typeof TacticalInkMarkersSchema>;

export const HistoricalQuoteCardSchema = z.strictObject({
  kind: z.literal("quote_card"),
  quote: z.string().min(1),
  attribution: z.string().min(1),
  role_badge: z.string().min(1).optional(),
  speaker_voice: z.enum(["authority_elder", "narrator_prime"]),
  year_tag: z.string().min(1).optional(),
});
export type HistoricalQuoteCardSpec = z.infer<typeof HistoricalQuoteCardSchema>;

export const DeadpanBeatOverlaySchema = z.strictObject({
  kind: z.literal("deadpan_beat"),
  headline: z.string().min(1),
  punchline: z.string().min(1).optional(),
  freeze_tint: z.boolean().optional(),
});
export type DeadpanBeatOverlaySpec = z.infer<typeof DeadpanBeatOverlaySchema>;

export const HistoryActingModeSchema = z.enum([
  "narrated_pose_swaps",
  "active_dialogue",
]);
export type HistoryActingMode = z.infer<typeof HistoryActingModeSchema>;

export const HistorySpeechSegmentSchema = z.strictObject({
  start_ms: z.number().int().nonnegative(),
  end_ms: z.number().int().positive(),
});
export type HistorySpeechSegment = z.infer<typeof HistorySpeechSegmentSchema>;

export const HistoryRackFocusSchema = z.strictObject({
  from_bg_blur_px: z.number().min(0).max(18).default(0),
  to_bg_blur_px: z.number().min(0).max(18).default(6),
  from_fg_blur_px: z.number().min(0).max(18).default(5),
  to_fg_blur_px: z.number().min(0).max(18).default(0),
  shift_start_progress: z.number().min(0).max(1).default(0.15),
  shift_end_progress: z.number().min(0).max(1).default(0.65),
  silhouette_frame: z
    .enum(["none", "council_chairs", "ship_railing", "war_room_arch"])
    .default("none"),
});
export type HistoryRackFocusSpec = z.infer<typeof HistoryRackFocusSchema>;

export const ArchivalFrameOverlaySchema = z.strictObject({
  kind: z.literal("archival_frame"),
  frame_style: z
    .enum(["brass_photo_mat", "vintage_crt", "film_projector"])
    .default("brass_photo_mat"),
  image_src: z.string().min(1).optional(),
  caption: z.string().min(1),
  date_tag: z.string().min(1).optional(),
  source_credit: z.string().min(1).optional(),
  aspect_ratio: z.enum(["4:3", "16:9"]).optional(),
});
export type ArchivalFrameOverlaySpec = z.infer<typeof ArchivalFrameOverlaySchema>;

export const RunningGagCounterSchema = z.strictObject({
  kind: z.literal("running_gag_counter"),
  title: z.string().min(1),
  total_boxes: z.number().int().min(2).max(8),
  filled_count: z.number().int().min(0).max(8),
  slam_latest_at_ms: z.number().int().nonnegative().optional(),
  stamp_glyph: z.enum(["X", "CHECK", "SKULL"]).optional(),
  subtext: z.string().min(1).optional(),
  position: z.enum(["top_right", "bottom_left", "bottom_right"]).optional(),
});
export type RunningGagCounterSpec = z.infer<typeof RunningGagCounterSchema>;

export const HistoryStoryOverlaySchema = z.discriminatedUnion("kind", [
  EraTimelineHeaderSchema,
  HistoricalPortraitCardSchema,
  HistorySplitCompareSchema,
  BattleStatCalloutSchema,
  TacticalInkMarkersSchema,
  HistoricalQuoteCardSchema,
  DeadpanBeatOverlaySchema,
  ArchivalFrameOverlaySchema,
  RunningGagCounterSchema,
]);
export type HistoryStoryOverlay = z.infer<typeof HistoryStoryOverlaySchema>;

export const SeriesOutroSpecSchema = z.strictObject({
  eyebrow: z.string().min(1),
  next_episode_title: z.string().min(1),
  teaser_line: z.string().min(1),
  continue_cta: z.string().min(1).optional(),
  plate_image_src: z.string().min(1).optional(),
  accent_color: z.string().min(1).optional(),
  title_color: z.string().min(1).optional(),
  zoom_from: z.number().min(1.0).max(1.25).default(1.0),
  zoom_to: z.number().min(1.0).max(1.3).default(1.05),
  letterbox: z.boolean().default(true),
  fade_out_ms: z.number().int().nonnegative().default(900),
});
export type SeriesOutroSpec = z.infer<typeof SeriesOutroSpecSchema>;
export type SeriesOutroSpecInput = z.input<typeof SeriesOutroSpecSchema>;


export const FlagFaceSpecSchema = z.strictObject({
  pattern: z.enum(["tricolor_h", "tricolor_v", "bicolor_h", "cross", "nordic_cross", "solid"]).default("tricolor_h"),
  colors: z.array(z.string().min(1)).min(1).max(4),
  crest_text: z.string().min(1).max(6).optional(),
  flag_image_src: z.string().min(1).optional(),
  expression: z.enum(["neutral", "smug", "angry", "shocked", "deadpan", "sad"]).default("neutral"),
});
export type FlagFaceSpec = z.infer<typeof FlagFaceSpecSchema>;

export const SoldierCloneFormationSchema = z.strictObject({
  rows: z.number().int().min(1).max(6).default(2),
  cols: z.number().int().min(1).max(12).default(6),
  x_pct: z.number().min(0).max(1).default(0.5),
  y_pct: z.number().min(0.2).max(1).default(0.76),
  spread_x_pct: z.number().min(0.1).max(0.95).default(0.68),
  row_depth_step_px: z.number().min(10).max(120).default(44),
  chibi_scale: z.number().min(0.25).max(1.5).default(0.65),
  facing: z.enum(["left", "right"]).default("right"),
  sprite_src: z.string().min(1).optional(),
  flag_face: FlagFaceSpecSchema.optional(),
  uniform_color: z.string().min(1).default("#355070"),
  hat_color: z.string().min(1).default("#1C2522"),
  marching: z.boolean().default(true),
});
export type SoldierCloneFormationSpec = z.infer<typeof SoldierCloneFormationSchema>;

export const MapChibiTokenSchema = z.strictObject({
  id: z.string().min(1),
  lon: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
  label: z.string().min(1).optional(),
  facing: z.enum(["left", "right"]).default("right"),
  scale: z.number().min(0.3).max(2.0).default(0.8),
  sprite_src: z.string().min(1).optional(),
  flag_face: FlagFaceSpecSchema.optional(),
  uniform_color: z.string().min(1).default("#8B1E2D"),
});
export type MapChibiTokenSpec = z.infer<typeof MapChibiTokenSchema>;

export const ComicQuadPanelSchema = z.strictObject({
  caption: z.string().min(1),
  sublabel: z.string().min(1).optional(),
  image_src: z.string().min(1).optional(),
  bg_color: z.string().min(1).optional(),
  appear_at_ms: z.number().int().nonnegative().default(0),
});

export const ComicQuadMontageSchema = z.strictObject({
  title: z.string().min(1).optional(),
  panels: z.array(ComicQuadPanelSchema).length(4),
});
export type ComicQuadMontageSpec = z.infer<typeof ComicQuadMontageSchema>;

export const EraMiniMapHudSchema = z.strictObject({
  year_label: z.string().min(1),
  theater_label: z.string().min(1),
  region_name: z.string().min(1).optional(),
  pin_lon: z.number().min(-180).max(180).default(15),
  pin_lat: z.number().min(-90).max(90).default(48),
  accent_color: z.string().min(1).optional(),
});
export type EraMiniMapHudSpec = z.infer<typeof EraMiniMapHudSchema>;
