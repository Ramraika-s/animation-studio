import type { ReactNode } from "react";
import { Composition, Still } from "remotion";
import { EpisodeComposition, type EpisodeCompositionProps } from "./compositions/EpisodeComposition.js";
import { CANVAS_16X9, CANVAS_9X16 } from "./engine/layout.js";
import { DEFAULT_VINTAGE_ATLAS_SPEC, VintageAtlasPreview, type VintageAtlasPreviewProps } from "./maps/VintageAtlasPreview.js";
import { THUMBNAIL_HEIGHT, THUMBNAIL_WIDTH, ThumbnailComposition, type ThumbnailProps } from "./overlays/ThumbnailComposition.js";
import { getEpisodeDurationMs, type EpisodeScene } from "./scene/schema.js";

const DEFAULT_BRAND = {
  channel_name: "Buried Timeline",
  handle: "@buriedtimeline_zero",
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
  primary: "#E8B86D",
  secondary: "#F5EAD4",
  accent: "#E8B86D",
  background: "#1C2522",
  muted: "#5E7574",
  text: "#F5EAD4",
  font_family: "Cinzel",
};

const DEFAULT_SCENE: EpisodeScene = {
  schema_version: "3.0.0",
  episode_id: "studio_preview",
  category: "history",
  title: "Buried Timeline Preview",
  language: "en",
  style_pack: "parchment_doodle_atlas",
  lip_sync_mode: "pose_expression_swaps",
  fps: 24,
  anim_fps: 12,
  timeline: [
    {
      shot_id: "shot_01",
      start_ms: 0,
      end_ms: 4000,
      camera: { shot_type: "wide", zoom: 1, pan_x: 0, pan_y: 0, shake: 0, transition: "cut", transition_duration_ms: 0 },
      location_id: "stage",
      location_variant: "default",
      characters: [{ character_id: "host", slot: "center", facing: "right", pose: "idle", expression: "neutral", is_speaking: true, props: [] }],
      props: [],
      sfx_cues: [],
      visual_intent: "Preview wide shot.",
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
  title: "Buried Timeline",
  hookText: "WAIT FOR IT",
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
          const ms = p.scene ? getEpisodeDurationMs(p.scene) : 4000;
          return { fps, durationInFrames: Math.max(1, Math.ceil((ms / 1000) * fps)), width: CANVAS_16X9.width, height: CANVAS_16X9.height };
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
          const clip = p.shortId ? p.scene?.shorts_clips.find((c) => c.short_id === p.shortId) : p.scene?.shorts_clips[0];
          const durMs = clip ? Math.min(120_000, clip.end_ms - clip.start_ms) : Math.min(120_000, getEpisodeDurationMs(p.scene));
          return { fps, durationInFrames: Math.max(1, Math.ceil((durMs / 1000) * fps)), width: CANVAS_9X16.width, height: CANVAS_9X16.height };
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
        defaultProps={{ spec: DEFAULT_VINTAGE_ATLAS_SPEC } as unknown as Record<string, unknown> & VintageAtlasPreviewProps}
      />
    </>
  );
}
