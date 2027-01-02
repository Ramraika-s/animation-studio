import { z } from "zod";
import {
  ComicQuadMontageSchema,
  EraMiniMapHudSchema,
  FlagFaceSpecSchema,
  HistoryActingModeSchema,
  HistoryBackdropPresetSchema,
  HistoryCharacterNameplateSchema,
  HistoryComicFxKindSchema,
  HistoryFlf2vClipSchema,
  HistoryGagOverlaySchema,
  HistoryHeadAngleSchema,
  HistoryMiniCycleSpecSchema,
  HistoryOcclusionPropSchema,
  HistoryPoseSwapSchema,
  HistoryRackFocusSchema,
  HistorySpeechSegmentSchema,
  HistoryStoryOverlaySchema,
  HistoryVehicleRigSchema,
  MapChibiTokenSchema,
  SeriesOutroSpecSchema,
  SoldierCloneFormationSchema,
} from "../history/schema.js";
import { VintageAtlasMapSpecSchema } from "../maps/schema.js";

export * from "../history/schema.js";

export const AspectRatioSchema = z.enum(["16:9", "9:16"]);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const ShotTypeSchema = z.enum(["wide", "medium", "closeup", "extreme_closeup", "two_shot", "map_view", "cutaway"]);
export type ShotType = z.infer<typeof ShotTypeSchema>;

export const TransitionTypeSchema = z.enum(["cut", "whip_pan", "crossfade", "fade_black"]);
export type TransitionType = z.infer<typeof TransitionTypeSchema>;

export const CharacterSlotSchema = z.enum(["left", "center", "right", "foreground", "background"]);
export type CharacterSlot = z.infer<typeof CharacterSlotSchema>;

export const ReframeStrategySchema = z.enum(["active_speaker", "vertical_split_screen", "dramatic_pan"]);
export type ReframeStrategy = z.infer<typeof ReframeStrategySchema>;

export const ThumbnailVariantSchema = z.enum(["dramatic_closeup", "versus_split", "hook_reaction"]);
export type ThumbnailVariant = z.infer<typeof ThumbnailVariantSchema>;

export const EpisodeLipSyncModeSchema = z.enum(["pose_expression_swaps", "motion_comic_cuts"]);
export type EpisodeLipSyncMode = z.infer<typeof EpisodeLipSyncModeSchema>;

export const SpeechIntervalSpecSchema = z.strictObject({
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
  intensity: z.number().min(0).max(1).optional(),
});

export const CameraSpecSchema = z.strictObject({
  shot_type: ShotTypeSchema,
  zoom: z.number().min(0.5).max(3.0).default(1.0),
  pan_x: z.number().min(-1).max(1).default(0),
  pan_y: z.number().min(-1).max(1).default(0),
  shake: z.number().min(0).max(1).default(0),
  transition: TransitionTypeSchema.default("cut"),
  transition_duration_ms: z.number().int().nonnegative().default(0),
});
export type CameraSpec = z.infer<typeof CameraSpecSchema>;

export const CharacterRigOverridesSchema = z.strictObject({
  head_shape: z.enum(["round", "square", "oval"]).optional(),
  hair_style: z.enum(["spiky", "bob", "swoop", "bald", "long"]).optional(),
  hat: z.enum(["none", "bicorne", "crown", "helmet", "top_hat", "turban"]).optional(),
  skin_color: z.string().optional(),
  outfit_color: z.string().optional(),
  ink_color: z.string().optional(),
});
export type CharacterRigOverrides = z.infer<typeof CharacterRigOverridesSchema>;

export const ShotCharacterSchema = z.strictObject({
  character_id: z.string().min(1),
  slot: CharacterSlotSchema.default("center"),
  facing: z.enum(["left", "right"]).default("right"),
  pose: z.string().min(1).default("idle"),
  expression: z.string().min(1).default("neutral"),
  plate_slot: z.string().min(1).optional(),
  is_speaking: z.boolean().default(false),
  speech_intervals_path: z.string().min(1).optional(),
  speech_intervals: z.array(SpeechIntervalSpecSchema).optional(),
  image_src: z.string().min(1).optional(),
  source_width: z.number().int().positive().optional(),
  source_height: z.number().int().positive().optional(),
  focal_point: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional(),
  props: z.array(z.string().min(1)).default([]),
  rig_overrides: CharacterRigOverridesSchema.optional(),
  head_angle: HistoryHeadAngleSchema.optional(),
  comic_fx: HistoryComicFxKindSchema.optional(),
  mini_cycle: HistoryMiniCycleSpecSchema.optional(),
  pose_swap: HistoryPoseSwapSchema.optional(),
  faction_flag: FlagFaceSpecSchema.optional(),
  ground_anchor_y: z.number().min(0).max(1).optional(),
  waist_occlusion_y: z.number().min(0).max(1).optional(),
  voice_archetype: z.enum(["narrator_prime", "authority_elder", "character"]).optional(),
  nameplate: HistoryCharacterNameplateSchema.optional(),
  acting_mode: HistoryActingModeSchema.optional(),
  speech_segments: z.array(HistorySpeechSegmentSchema).optional(),
});
export type ShotCharacter = z.infer<typeof ShotCharacterSchema>;

export const AtmosphereSchema = z.strictObject({
  rain: z.boolean().default(false),
  dust: z.boolean().default(false),
  vignette: z.number().min(0).max(1).default(0),
  rim_light: z.string().optional(),
});

export const MotionPresetSchema = z.enum(["none", "ken_burns_in", "ken_burns_out", "pan_left", "pan_right", "punch_zoom"]);
export const VisualBeatOverlaySchema = z.strictObject({
  kind: z.enum(["stamp", "counter", "headline", "callout", "punch_zoom"]),
  at_ms: z.number().int().nonnegative(),
  duration_ms: z.number().int().positive().optional(),
  text: z.string().min(1).optional(),
  subtext: z.string().min(1).optional(),
  from_value: z.number().optional(),
  to_value: z.number().optional(),
  unit: z.string().optional(),
  accent_color: z.string().optional(),
  zoom_boost: z.number().min(0.02).max(0.5).optional(),
});
export type VisualBeatOverlay = z.infer<typeof VisualBeatOverlaySchema>;

export const ShotSfxCueSchema = z.strictObject({
  sfx_tag: z.string().min(1),
  offset_ms: z.number().int().nonnegative().default(0),
  gain_db: z.number().min(-36).max(12).default(-3),
});

export const LocationParallaxLayersSchema = z.strictObject({
  background: z.string().min(1).optional(),
  midground: z.string().min(1).optional(),
  foreground: z.string().min(1).optional(),
});

export const ContinuityStateSchema = z.strictObject({
  wardrobe: z.string().min(1).optional(),
  outerwear: z.string().min(1).optional(),
  hair: z.string().min(1).optional(),
  injuries: z.array(z.string().min(1)).optional(),
  scene_break: z.boolean().optional(),
});

export const UiOverlaySchema = z.strictObject({
  id: z.string().min(1),
  text: z.string().min(1),
  fg_color: z.string().min(1),
  bg_color: z.string().min(1),
  box: z.strictObject({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() }).optional(),
  aspect: AspectRatioSchema.optional(),
});

export const SceneShotSchema = z
  .strictObject({
    shot_id: z.string().min(1),
    start_ms: z.number().int().nonnegative(),
    end_ms: z.number().int().positive(),
    camera: CameraSpecSchema,
    location_id: z.string().min(1),
    location_variant: z.string().min(1).default("default"),
    location_image_src: z.string().min(1).optional(),
    location_layers: LocationParallaxLayersSchema.optional(),
    cg_plate_src: z.string().min(1).optional(),
    characters: z.array(ShotCharacterSchema).default([]),
    props: z.array(z.string().min(1)).default([]),
    atmosphere: AtmosphereSchema.optional(),
    bgm_mood: z.string().min(1).optional(),
    sfx_cues: z.array(ShotSfxCueSchema).default([]),
    cutaway_text: z.string().optional(),
    motion_preset: MotionPresetSchema.optional(),
    visual_beats: z.array(VisualBeatOverlaySchema).optional(),
    visual_intent: z.string().min(1).optional(),
    hold_mode: z.enum(["standard", "tension_hold", "deadpan_hold"]).optional(),
    backdrop_mode: z.enum(["location", "emotion_stage", "atlas", "cutaway"]).optional(),
    world_tag: z.string().min(1).optional(),
    dialogue_duration_ms: z.number().int().nonnegative().optional(),
    continuity_state: ContinuityStateSchema.optional(),
    ui_overlays: z.array(UiOverlaySchema).optional(),
  vintage_atlas: VintageAtlasMapSpecSchema.optional(),
  history_backdrop: HistoryBackdropPresetSchema.optional(),
  wall_map_atlas: VintageAtlasMapSpecSchema.optional(),
  rack_focus: HistoryRackFocusSchema.optional(),
  history_occlusion_prop: HistoryOcclusionPropSchema.optional(),
  history_vehicles: z.array(HistoryVehicleRigSchema).optional(),
  flf2v_clip: HistoryFlf2vClipSchema.optional(),
  history_gag: HistoryGagOverlaySchema.optional(),
  history_story_overlays: z.array(HistoryStoryOverlaySchema).optional(),
  clone_formation: SoldierCloneFormationSchema.optional(),
  map_chibis: z.array(MapChibiTokenSchema).optional(),
  quad_montage: ComicQuadMontageSchema.optional(),
  era_minimap_hud: EraMiniMapHudSchema.optional(),
  series_outro: SeriesOutroSpecSchema.optional(),
  })
  .superRefine((val, ctx) => {
    if (val.end_ms <= val.start_ms) {
      ctx.addIssue({ code: "custom", path: ["end_ms"], message: "Shot end_ms must be > start_ms" });
    }
  });
export type SceneShot = z.infer<typeof SceneShotSchema>;

export const ShortsClipSchema = z
  .strictObject({
    short_id: z.string().min(1),
    title: z.string().min(1),
    hook_line: z.string().min(1),
    start_ms: z.number().int().nonnegative(),
    end_ms: z.number().int().positive(),
    reframe_strategy: ReframeStrategySchema.default("active_speaker"),
  })
  .superRefine((val, ctx) => {
    if (val.end_ms <= val.start_ms) {
      ctx.addIssue({ code: "custom", path: ["end_ms"], message: "Short end_ms must be > start_ms" });
    }
  });
export type ShortsClip = z.infer<typeof ShortsClipSchema>;

export const ChapterMarkerSchema = z.strictObject({
  title: z.string().min(1),
  start_ms: z.number().int().nonnegative(),
});

export const PreviouslyOnSchema = z.strictObject({
  heading: z.string().min(1).default("Previously on..."),
  summary: z.string().min(1),
  duration_ms: z.number().int().positive().default(6000),
});

export const EpisodeSceneSchema = z.strictObject({
  schema_version: z.enum(["2.0.0", "3.0.0"]).default("3.0.0"),
  episode_id: z.string().min(1),
  category: z.literal("history"),
  series_id: z.string().min(1).optional(),
  season: z.number().int().positive().optional(),
  episode_number: z.number().int().positive().optional(),
  world_tag: z.string().min(1).optional(),
  era_year: z.number().int().optional(),
  shorts_only: z.boolean().optional(),
  title: z.string().min(1),
  language: z.enum(["en", "hi", "hinglish"]),
  style_pack: z.literal("parchment_doodle_atlas"),
  lip_sync_mode: EpisodeLipSyncModeSchema.default("pose_expression_swaps"),
  fps: z.number().int().positive().default(24),
  anim_fps: z.number().int().positive().default(12),
  cold_open_end_ms: z.number().int().nonnegative().optional(),
  next_episode_tease: z.string().min(1).optional(),
  thumbnail_title: z.string().min(1).optional(),
  thumbnail_hooks: z.record(z.string().min(1), z.string().min(1)).optional(),
  previously_on: PreviouslyOnSchema.optional(),
  era_minimap_hud: EraMiniMapHudSchema.optional(),
  timeline: z.array(SceneShotSchema).min(1),
  shorts_clips: z.array(ShortsClipSchema).default([]),
  chapters: z.array(ChapterMarkerSchema).default([]),
  audio_master_path: z.string().min(1).optional(),
  captions_pages_path: z.string().min(1).optional(),
  srt_paths: z.array(z.string().min(1)).default([]),
  licenses_path: z.string().min(1).optional(),
  character_bibles: z.record(z.string().min(1), z.string().min(1)).default({}),
  location_bibles: z.record(z.string().min(1), z.string().min(1)).default({}),
});
export type EpisodeScene = z.infer<typeof EpisodeSceneSchema>;
export type EpisodeSceneInput = z.input<typeof EpisodeSceneSchema>;

export function getEpisodeDurationMs(scene: Pick<EpisodeScene, "timeline">): number {
  const last = scene.timeline[scene.timeline.length - 1];
  return last ? last.end_ms : 0;
}

export function computeFramingShifts(timeline: ReadonlyArray<SceneShot>): number {
  let shifts = 0;
  for (let i = 1; i < timeline.length; i += 1) {
    const prev = timeline[i - 1]!;
    const curr = timeline[i]!;
    if (
      curr.camera.shot_type !== prev.camera.shot_type ||
      Math.abs(curr.camera.zoom - prev.camera.zoom) >= 0.12 ||
      Math.abs(curr.camera.pan_x - prev.camera.pan_x) >= 0.15 ||
      Math.abs(curr.camera.pan_y - prev.camera.pan_y) >= 0.15 ||
      curr.location_id !== prev.location_id ||
      curr.location_variant !== prev.location_variant
    ) {
      shifts += 1;
    }
  }
  return shifts;
}

export function getShotAtMs(timeline: ReadonlyArray<SceneShot>, timeMs: number): SceneShot | undefined {
  for (const shot of timeline) {
    if (timeMs >= shot.start_ms && timeMs < shot.end_ms) return shot;
  }
  return timeline[timeline.length - 1];
}
