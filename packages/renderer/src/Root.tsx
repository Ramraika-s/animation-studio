import type { ReactNode } from "react";
import { Composition, Still } from "remotion";
import {
  EpisodeComposition,
  type EpisodeCompositionProps,
} from "./compositions/EpisodeComposition.js";
import { CANVAS_16X9, CANVAS_9X16 } from "./engine/layout.js";
import {
  HistoryEngineV2Preview,
  PHASE5_HISTORY_PREVIEW_SCENE,
  type HistoryEngineV2PreviewProps,
} from "./history/HistoryEngineV2Preview.js";
import {
  DEFAULT_VINTAGE_ATLAS_SPEC,
  LIVING_VINTAGE_ATLAS_SPEC,
  LivingVintageAtlasPreview,
  Stage4bShortsAtlasPreview,
  VintageAtlasPreview,
  type VintageAtlasPreviewProps,
} from "./maps/VintageAtlasPreview.js";
import {
  THUMBNAIL_HEIGHT,
  THUMBNAIL_WIDTH,
  ThumbnailComposition,
  type ThumbnailProps,
} from "./overlays/ThumbnailComposition.js";
import { getEpisodeDurationMs, type EpisodeScene } from "./scene/schema.js";

const DEFAULT_BRAND = {
  channel_name: "Zero Survival Skills",
  handle: "@zero_survivalskills",
  watermark_position: "top_left" as const,
  watermark_opacity: 0.3,
  burn_watermark_16x9: false,
  burn_watermark_9x16: true,
  burn_captions_16x9: false,
  burn_captions_9x16: false,
  intro_style: "cold_open_then_sting" as const,
  intro_sting_duration_sec: 2,
  cold_open_default_sec: 8,
  mid_video_cta: "none" as const,
  outro_end_screen_sec: 10,
  primary: "#9E3E3F",
  secondary: "#EFE3E3",
  accent: "#9E3E3F",
  background: "#221D1D",
  muted: "#5C5151",
  text: "#EFE3E3",
  font_family: "Bangers",
};

const DEFAULT_SCENE: EpisodeScene = {
  schema_version: "2.0.0",
  episode_id: "studio_preview_placeholder",
  category: "comedy",
  title: "Studio Preview",
  language: "hinglish",
  style_pack: "snappy_flat_toon",
  lip_sync_mode: "rhubarb_mouth_flaps",
  fps: 24,
  anim_fps: 12,
  timeline: [
    {
      shot_id: "shot_01",
      start_ms: 0,
      end_ms: 4000,
      camera: {
        shot_type: "wide",
        zoom: 1,
        pan_x: 0,
        pan_y: 0,
        shake: 0,
        transition: "cut",
        transition_duration_ms: 0,
      },
      location_id: "stage",
      location_variant: "default",
      characters: [
        {
          character_id: "host",
          slot: "center",
          facing: "right",
          pose: "idle",
          expression: "neutral",
          is_speaking: true,
          props: [],
        },
      ],
      props: [],
      sfx_cues: [],
      visual_intent: "Default studio preview wide shot of host on stage.",
    },
  ],
  shorts_clips: [],
  chapters: [{ title: "Opening", start_ms: 0 }],
  srt_paths: [],
  character_bibles: {},
  location_bibles: {},
};

const DEFAULT_EPISODE_PROPS: EpisodeCompositionProps = {
  scene: DEFAULT_SCENE,
  aspect: "16:9",
  brand: DEFAULT_BRAND,
  captionFlags: { burn_16x9: false, burn_9x16: false },
  captionPages: [],
};

const DEFAULT_THUMBNAIL_PROPS: ThumbnailProps = {
  variant: "dramatic_closeup",
  title: "Studio Preview",
  hookText: "WAIT FOR IT...",
  brand: DEFAULT_BRAND,
};

export function RemotionRoot(): ReactNode {
  return (
    <>
      <Composition
        id="Episode16x9"
        component={EpisodeComposition as unknown as React.ComponentType<Record<string, unknown>>}
        durationInFrames={96}
        fps={24}
        width={CANVAS_16X9.width}
        height={CANVAS_16X9.height}
        defaultProps={DEFAULT_EPISODE_PROPS as unknown as Record<string, unknown>}
        calculateMetadata={({ props }) => {
          const p = props as unknown as EpisodeCompositionProps;
          const fps = p.scene?.fps ?? 24;
          const episodeMs = p.scene ? getEpisodeDurationMs(p.scene) : 4000;
          const outroMs = Math.max(0, Math.round((p.brand?.outro_end_screen_sec ?? 10) * 1000));
          return {
            fps,
            durationInFrames: Math.max(1, Math.ceil(((episodeMs + outroMs) / 1000) * fps)),
            width: CANVAS_16X9.width,
            height: CANVAS_16X9.height,
          };
        }}
      />

      <Composition
        id="Short9x16"
        component={EpisodeComposition as unknown as React.ComponentType<Record<string, unknown>>}
        durationInFrames={96}
        fps={24}
        width={CANVAS_9X16.width}
        height={CANVAS_9X16.height}
        defaultProps={{ ...DEFAULT_EPISODE_PROPS, aspect: "9:16" } as unknown as Record<string, unknown>}
        calculateMetadata={({ props }) => {
          const p = props as unknown as EpisodeCompositionProps;
          const fps = p.scene?.fps ?? 24;
          const clip = p.shortId
            ? p.scene?.shorts_clips.find((c) => c.short_id === p.shortId)
            : p.scene?.shorts_clips[0];
          const durMs = clip
            ? Math.min(120_000, clip.end_ms - clip.start_ms)
            : p.scene
              ? Math.min(120_000, getEpisodeDurationMs(p.scene))
              : 4000;
          return {
            fps,
            durationInFrames: Math.max(1, Math.ceil((durMs / 1000) * fps)),
            width: CANVAS_9X16.width,
            height: CANVAS_9X16.height,
          };
        }}
      />

      <Still
        id="ThumbnailStill"
        component={ThumbnailComposition as unknown as React.ComponentType<Record<string, unknown>>}
        width={THUMBNAIL_WIDTH}
        height={THUMBNAIL_HEIGHT}
        defaultProps={DEFAULT_THUMBNAIL_PROPS as unknown as Record<string, unknown>}
      />

      <Composition
        id="VintageAtlasPreview16x9"
        component={VintageAtlasPreview as unknown as React.ComponentType<Record<string, unknown>>}
        durationInFrames={120}
        fps={24}
        width={CANVAS_16X9.width}
        height={CANVAS_16X9.height}
        defaultProps={
          { spec: DEFAULT_VINTAGE_ATLAS_SPEC } as unknown as Record<string, unknown> &
            VintageAtlasPreviewProps
        }
      />

      <Composition
        id="VintageAtlasPreview9x16"
        component={VintageAtlasPreview as unknown as React.ComponentType<Record<string, unknown>>}
        durationInFrames={120}
        fps={24}
        width={CANVAS_9X16.width}
        height={CANVAS_9X16.height}
        defaultProps={
          { spec: DEFAULT_VINTAGE_ATLAS_SPEC } as unknown as Record<string, unknown> &
            VintageAtlasPreviewProps
        }
      />

      <Composition
        id="Stage4bShortsAtlasPreview9x16"
        component={Stage4bShortsAtlasPreview as unknown as React.ComponentType<Record<string, unknown>>}
        durationInFrames={120}
        fps={24}
        width={CANVAS_9X16.width}
        height={CANVAS_9X16.height}
        defaultProps={
          {
            spec: {
              ...DEFAULT_VINTAGE_ATLAS_SPEC,
              from_view: { center: [22, 12], zoom: 1.1 },
              to_view: { center: [82, 10], zoom: 1.45 },
            },
          } as unknown as Record<string, unknown> & VintageAtlasPreviewProps
        }
      />

      <Composition
        id="HistoryEngineV2Preview16x9"
        component={HistoryEngineV2Preview as unknown as React.ComponentType<Record<string, unknown>>}
        durationInFrames={144}
        fps={24}
        width={CANVAS_16X9.width}
        height={CANVAS_16X9.height}
        defaultProps={
          { aspect: "16:9", scene: PHASE5_HISTORY_PREVIEW_SCENE } as unknown as Record<
            string,
            unknown
          > &
            HistoryEngineV2PreviewProps
        }
      />

      <Composition
        id="HistoryEngineV2Preview9x16"
        component={HistoryEngineV2Preview as unknown as React.ComponentType<Record<string, unknown>>}
        durationInFrames={144}
        fps={24}
        width={CANVAS_9X16.width}
        height={CANVAS_9X16.height}
        defaultProps={
          { aspect: "9:16", scene: PHASE5_HISTORY_PREVIEW_SCENE } as unknown as Record<
            string,
            unknown
          > &
            HistoryEngineV2PreviewProps
        }
      />

      <Composition
        id="LivingVintageAtlasPreview16x9"
        component={LivingVintageAtlasPreview as unknown as React.ComponentType<Record<string, unknown>>}
        durationInFrames={120}
        fps={24}
        width={CANVAS_16X9.width}
        height={CANVAS_16X9.height}
        defaultProps={
          { spec: LIVING_VINTAGE_ATLAS_SPEC } as unknown as Record<string, unknown> &
            VintageAtlasPreviewProps
        }
      />

      <Composition
        id="LivingVintageAtlasPreview9x16"
        component={LivingVintageAtlasPreview as unknown as React.ComponentType<Record<string, unknown>>}
        durationInFrames={120}
        fps={24}
        width={CANVAS_9X16.width}
        height={CANVAS_9X16.height}
        defaultProps={
          { spec: LIVING_VINTAGE_ATLAS_SPEC } as unknown as Record<string, unknown> &
            VintageAtlasPreviewProps
        }
      />
    </>
  );
}
