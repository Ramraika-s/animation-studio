import { z } from "zod";
import {
  HistoryActingModeSchema,
  HistoryBackdropPresetSchema,
  HistoryCharacterNameplateSchema,
  HistoryComicFxKindSchema,
  HistoryFlf2vClipSchema,
  HistoryGagOverlaySchema,
  HistoryHeadAngleSchema,
  HistoryLipSyncSegmentSchema,
  HistoryMiniCycleSpecSchema,
  HistoryOcclusionPropSchema,
  HistoryPoseSwapSchema,
  HistoryRackFocusSchema,
  HistoryStoryOverlaySchema,
  HistoryVehicleRigSchema,
  SeriesOutroSpecSchema,
} from "../history/schema.js";
import { VintageAtlasMapSpecSchema } from "../maps/schema.js";

export * from "../history/schema.js";

export const AspectRatioSchema = z.enum(["16:9", "9:16"]);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const ShotTypeSchema = z.enum([
  "wide",
  "medium",
  "closeup",
  "extreme_closeup",
  "two_shot",
  "map_view",
  "cutaway",
]);
export type ShotType = z.infer<typeof ShotTypeSchema>;

export const TransitionTypeSchema = z.enum(["cut", "whip_pan", "crossfade", "fade_black"]);
export type TransitionType = z.infer<typeof TransitionTypeSchema>;

export const CharacterSlotSchema = z.enum([
  "left",
  "center",
  "right",
  "foreground",
  "background",
]);
export type CharacterSlot = z.infer<typeof CharacterSlotSchema>;

export const ReframeStrategySchema = z.enum([
  "active_speaker",
  "vertical_split_screen",
  "dramatic_pan",
]);
export type ReframeStrategy = z.infer<typeof ReframeStrategySchema>;

export const ThumbnailVariantSchema = z.enum([
  "dramatic_closeup",
  "versus_split",
  "hook_reaction",
]);
export type ThumbnailVariant = z.infer<typeof ThumbnailVariantSchema>;

export const EpisodeLipSyncModeSchema = z.enum([
  "rhubarb_mouth_flaps",
  "mouth_flaps",
  "expression_swaps",
  "motion_comic_cuts",
]);
export type EpisodeLipSyncMode = z.infer<typeof EpisodeLipSyncModeSchema>;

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
  lipsync_path: z.string().min(1).optional(),
  image_src: z.string().min(1).optional(),
  source_width: z.number().int().positive().optional(),
  source_height: z.number().int().positive().optional(),
  focal_point: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional(),
  mouth_anchor: z
    .strictObject({
      x: z.number(),
      y: z.number(),
      scale: z.number().positive().default(1),
      rotation: z.number().default(0),
    })
    .optional(),
  props: z.array(z.string().min(1)).default([]),
  rig_overrides: CharacterRigOverridesSchema.optional(),
  head_angle: HistoryHeadAngleSchema.optional(),
  comic_fx: HistoryComicFxKindSchema.optional(),
  mini_cycle: HistoryMiniCycleSpecSchema.optional(),
  pose_swap: HistoryPoseSwapSchema.optional(),
  ground_anchor_y: z.number().min(0).max(1).optional(),
  waist_occlusion_y: z.number().min(0).max(1).optional(),
  voice_archetype: z.enum(["narrator_prime", "authority_elder", "character"]).optional(),
  nameplate: HistoryCharacterNameplateSchema.optional(),
  acting_mode: HistoryActingModeSchema.optional(),
  lip_sync_segments: z.array(HistoryLipSyncSegmentSchema).optional(),
});
export type ShotCharacter = z.infer<typeof ShotCharacterSchema>;

export const MapTerritorySchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1),
  color: z.string().min(1),
  path: z.string().min(1),
  highlight_at_progress: z.number().min(0).max(1).default(0),
  label_pos: z.tuple([z.number(), z.number()]).optional(),
});

export const MapArrowSchema = z.strictObject({
  from: z.tuple([z.number(), z.number()]),
  to: z.tuple([z.number(), z.number()]),
  color: z.string().min(1).default("#E76F51"),
  label: z.string().optional(),
});

export const MapPinSchema = z.strictObject({
  x: z.number(),
  y: z.number(),
  label: z.string().min(1),
  color: z.string().min(1).default("#E9C46A"),
});

export const MapOverlaySchema = z.strictObject({
  era_label: z.string().min(1).optional(),
  year_label: z.string().min(1).optional(),
  stat_callout: z.string().min(1).optional(),
  focus_box: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  territories: z.array(MapTerritorySchema).default([]),
  arrows: z.array(MapArrowSchema).default([]),
  pins: z.array(MapPinSchema).default([]),
});
export type MapOverlay = z.infer<typeof MapOverlaySchema>;

export const AtmosphereSchema = z.strictObject({
  rain: z.boolean().default(false),
  dust: z.boolean().default(false),
  vignette: z.number().min(0).max(1).default(0),
  rim_light: z.string().optional(),
});
export type Atmosphere = z.infer<typeof AtmosphereSchema>;

export const MotionPresetSchema = z.enum([
  "none",
  "ken_burns_in",
  "ken_burns_out",
  "pan_left",
  "pan_right",
  "punch_zoom",
]);
export type MotionPreset = z.infer<typeof MotionPresetSchema>;

export const VisualBeatKindSchema = z.enum([
  "stamp",
  "counter",
  "headline",
  "callout",
  "punch_zoom",
]);
export type VisualBeatKind = z.infer<typeof VisualBeatKindSchema>;

export const VisualBeatOverlaySchema = z.strictObject({
  kind: VisualBeatKindSchema,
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
export type ShotSfxCue = z.infer<typeof ShotSfxCueSchema>;

export const LocationParallaxLayersSchema = z.strictObject({
  background: z.string().min(1).optional(),
  midground: z.string().min(1).optional(),
  foreground: z.string().min(1).optional(),
});
export type LocationParallaxLayers = z.infer<typeof LocationParallaxLayersSchema>;

export const HoldModeSchema = z.enum(["standard", "tension_hold", "deadpan_hold"]);
export type HoldMode = z.infer<typeof HoldModeSchema>;

export const BackdropModeSchema = z.enum(["location", "emotion_stage", "atlas", "cutaway"]);
export type BackdropMode = z.infer<typeof BackdropModeSchema>;

export const ContinuityStateSchema = z.strictObject({
  wardrobe: z.string().min(1).optional(),
  outerwear: z.string().min(1).optional(),
  hair: z.string().min(1).optional(),
  injuries: z.array(z.string().min(1)).optional(),
  scene_break: z.boolean().optional(),
});
export type ContinuityState = z.infer<typeof ContinuityStateSchema>;

export const UiOverlayBoxSchema = z.strictObject({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});

export const UiOverlaySchema = z.strictObject({
  id: z.string().min(1),
  text: z.string().min(1),
  fg_color: z.string().min(1),
  bg_color: z.string().min(1),
  box: UiOverlayBoxSchema.optional(),
  aspect: AspectRatioSchema.optional(),
});
export type UiOverlay = z.infer<typeof UiOverlaySchema>;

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
    whole_scene_plate: z.boolean().optional(),
    scene_focal_x: z.number().min(0).max(1).optional(),
    beat_frames: z
      .array(
        z.strictObject({
          at_ms: z.number().int().nonnegative(),
          image_src: z.string().min(1),
          focal_x: z.number().min(0).max(1).optional(),
          zoom_boost: z.number().min(0).max(0.25).optional(),
          shake_px: z.number().min(0).max(24).optional(),
        }),
      )
      .optional(),
    characters: z.array(ShotCharacterSchema).default([]),
    props: z.array(z.string().min(1)).default([]),
    map_overlay: MapOverlaySchema.optional(),
    vintage_atlas: VintageAtlasMapSpecSchema.optional(),
    atmosphere: AtmosphereSchema.optional(),
    bgm_mood: z.string().min(1).optional(),
    sfx_cues: z.array(ShotSfxCueSchema).default([]),
    cutaway_text: z.string().optional(),
    motion_preset: MotionPresetSchema.optional(),
    visual_beats: z.array(VisualBeatOverlaySchema).optional(),
    visual_intent: z.string().min(1).optional(),
    hold_mode: HoldModeSchema.optional(),
    backdrop_mode: BackdropModeSchema.optional(),
    world_tag: z.string().min(1).optional(),
    dialogue_duration_ms: z.number().int().nonnegative().optional(),
    continuity_state: ContinuityStateSchema.optional(),
    ui_overlays: z.array(UiOverlaySchema).optional(),
    history_backdrop: HistoryBackdropPresetSchema.optional(),
    wall_map_atlas: VintageAtlasMapSpecSchema.optional(),
    rack_focus: HistoryRackFocusSchema.optional(),
    history_occlusion_prop: HistoryOcclusionPropSchema.optional(),
    waist_occlusion_y: z.number().min(0).max(1).optional(),
    occlusion_surface_y: z.number().min(0).max(1).optional(),
    clip_below_occlusion: z.boolean().optional(),
    ambient_tint: z
      .strictObject({
        brightness: z.number().min(0.6).max(1.2).default(0.93),
        contrast: z.number().min(0.8).max(1.3).default(1.03),
        warm_overlay_opacity: z.number().min(0).max(0.4).default(0.08),
      })
      .optional(),
    history_vehicles: z.array(HistoryVehicleRigSchema).optional(),
    flf2v_clip: HistoryFlf2vClipSchema.optional(),
    history_gag: HistoryGagOverlaySchema.optional(),
    history_story_overlays: z.array(HistoryStoryOverlaySchema).optional(),
    series_outro: SeriesOutroSpecSchema.optional(),
  })
  .superRefine((val, ctx) => {
    if (val.end_ms <= val.start_ms) {
      ctx.addIssue({
        code: "custom",
        path: ["end_ms"],
        message: "Shot end_ms must be strictly greater than start_ms",
      });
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
      ctx.addIssue({
        code: "custom",
        path: ["end_ms"],
        message: "Short clip end_ms must be strictly greater than start_ms",
      });
    }
  });
export type ShortsClip = z.infer<typeof ShortsClipSchema>;

export const ChapterMarkerSchema = z.strictObject({
  title: z.string().min(1),
  start_ms: z.number().int().nonnegative(),
});
export type ChapterMarker = z.infer<typeof ChapterMarkerSchema>;

export const PreviouslyOnSchema = z.strictObject({
  heading: z.string().min(1).default("Previously on..."),
  summary: z.string().min(1),
  duration_ms: z.number().int().positive().default(6000),
});
export type PreviouslyOn = z.infer<typeof PreviouslyOnSchema>;

export const EpisodeSceneSchema = z.strictObject({
  schema_version: z.enum(["1.0.0", "2.0.0"]).default("2.0.0"),
  episode_id: z.string().min(1),
  category: z.string().regex(/^[a-z][a-z0-9_]*$/),
  series_id: z.string().min(1).optional(),
  season: z.number().int().positive().optional(),
  episode_number: z.number().int().positive().optional(),
  world_tag: z.string().min(1).optional(),
  era_year: z.number().int().optional(),
  shorts_only: z.boolean().optional(),
  allow_procedural_fallback: z.boolean().optional(),
  title: z.string().min(1),
  language: z.enum(["en", "hi", "hinglish"]),
  style_pack: z.string().regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/),
  lip_sync_mode: EpisodeLipSyncModeSchema,
  fps: z.number().int().positive().default(24),
  anim_fps: z.number().int().positive().default(12),
  cold_open_end_ms: z.number().int().nonnegative().optional(),
  next_episode_tease: z.string().min(1).optional(),
  thumbnail_title: z.string().min(1).optional(),
  thumbnail_hooks: z.record(z.string().min(1), z.string().min(1)).optional(),
  previously_on: PreviouslyOnSchema.optional(),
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

/**
 * Counts purposeful camera/framing shifts between consecutive shots.
 * Counts as a shift when shot_type changes, zoom changes meaningfully (>= 0.12),
 * pan changes meaningfully (>= 0.15), or location/variant changes.
 */
export function computeFramingShifts(timeline: ReadonlyArray<SceneShot>): number {
  let shifts = 0;
  for (let i = 1; i < timeline.length; i += 1) {
    const prev = timeline[i - 1]!;
    const curr = timeline[i]!;
    const shotTypeChanged = curr.camera.shot_type !== prev.camera.shot_type;
    const zoomChanged = Math.abs(curr.camera.zoom - prev.camera.zoom) >= 0.12;
    const panChanged =
      Math.abs(curr.camera.pan_x - prev.camera.pan_x) >= 0.15 ||
      Math.abs(curr.camera.pan_y - prev.camera.pan_y) >= 0.15;
    const locationChanged =
      curr.location_id !== prev.location_id || curr.location_variant !== prev.location_variant;

    if (shotTypeChanged || zoomChanged || panChanged || locationChanged) {
      shifts += 1;
    }
  }
  return shifts;
}

export function getShotAtMs(
  timeline: ReadonlyArray<SceneShot>,
  timeMs: number,
): SceneShot | undefined {
  for (const shot of timeline) {
    if (timeMs >= shot.start_ms && timeMs < shot.end_ms) {
      return shot;
    }
  }
  return timeline[timeline.length - 1];
}
