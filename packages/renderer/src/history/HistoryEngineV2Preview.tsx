import type { ReactNode } from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import {
  EpisodeCompositionContent,
  type EpisodeCompositionProps,
} from "../compositions/EpisodeComposition.js";
import { DEFAULT_VINTAGE_ATLAS_SPEC } from "../maps/VintageAtlasPreview.js";
import type { EpisodeScene } from "../scene/schema.js";
import { HISTORY_PALETTE } from "./theme.js";

/**
 * Multi-beat Phase 5 showcase scene (3 x 2000ms = 6000ms / 144f @ 24fps):
 * - START (f0):   3-Plane War Room + foreground map_table + #F6EFE2/#1C1815 Doodle-Chibi + EraTimelineHeader + authority_elder QuoteCard
 * - MID   (f71):  Offline d3-geo VintageAtlasMap (open-water Baltic Fleet route, pins, compass rose, year & distance HUD)
 * - END   (f143): ChecklistStrikeGag + DeadpanBeatOverlay + deadpan Doodle-Chibi punchline beat
 */
export const PHASE5_HISTORY_PREVIEW_SCENE: EpisodeScene = {
  schema_version: "2.0.0",
  episode_id: "phase5_history_preview",
  category: "history",
  title: "Baltic Fleet — Engine v2 Preview",
  language: "en",
  style_pack: "parchment_doodle_atlas",
  lip_sync_mode: "rhubarb_mouth_flaps",
  allow_procedural_fallback: true,
  world_tag: "imperial_1904",
  era_year: 1904,
  fps: 24,
  anim_fps: 12,
  timeline: [
    {
      shot_id: "p5_war_room_intro",
      start_ms: 0,
      end_ms: 2000,
      camera: {
        shot_type: "medium",
        zoom: 1.0,
        pan_x: 0,
        pan_y: 0,
        shake: 0,
        transition: "cut",
        transition_duration_ms: 0,
      },
      location_id: "war_room",
      location_variant: "default",
      history_backdrop: "war_room",
      wall_map_atlas: DEFAULT_VINTAGE_ATLAS_SPEC,
      history_occlusion_prop: "map_table",
      waist_occlusion_y: 0.74,
      characters: [
        {
          character_id: "rozhestvensky",
          slot: "left",
          facing: "right",
          pose: "pointing_command",
          expression: "furious",
          head_angle: "three_quarter_right",
          comic_fx: "anger_vein",
          is_speaking: true,
          props: ["binoculars"],
          rig_overrides: {
            hat: "bicorne",
            skin_color: HISTORY_PALETTE.parchmentIvory,
            ink_color: HISTORY_PALETTE.sepiaInk,
            outfit_color: "#1D3557",
          },
          nameplate: {
            name: "Adm. Rozhestvensky",
            rank_badge: "COMMANDER",
          },
        },
      ],
      history_story_overlays: [
        {
          kind: "era_header",
          era_title: "BALTIC FLEET CRISIS",
          start_year: 1904,
          end_year: 1905,
          milestone_labels: ["Oct 1904", "Cape Route", "May 1905"],
          position: "top",
        },
        {
          kind: "quote_card",
          quote: "Sail half the globe and sink nothing friendly.",
          attribution: "Admiralty Orders",
          role_badge: "ARCHIVAL DISPATCH",
          speaker_voice: "authority_elder",
          year_tag: "OCT 1904",
        },
      ],
      props: [],
      sfx_cues: [],
      visual_intent: "Establish the 3-plane inked war room, Doodle-Chibi admiral, era header, and archival dispatch quote.",
    },
    {
      shot_id: "p5_vintage_atlas_route",
      start_ms: 2000,
      end_ms: 4000,
      camera: {
        shot_type: "map_view",
        zoom: 1.0,
        pan_x: 0,
        pan_y: 0,
        shake: 0,
        transition: "whip_pan",
        transition_duration_ms: 200,
      },
      location_id: "world_atlas",
      location_variant: "default",
      vintage_atlas: DEFAULT_VINTAGE_ATLAS_SPEC,
      characters: [],
      props: [],
      sfx_cues: [],
      visual_intent: "Track the 18,000-mile open-water Baltic Fleet route on the d3-geo Vintage Atlas.",
    },
    {
      shot_id: "p5_gag_deadpan_payoff",
      start_ms: 4000,
      end_ms: 6000,
      camera: {
        shot_type: "cutaway",
        zoom: 1.0,
        pan_x: 0,
        pan_y: 0,
        shake: 0,
        transition: "cut",
        transition_duration_ms: 0,
      },
      location_id: "archival_desk",
      location_variant: "default",
      history_backdrop: "archival_desk",
      hold_mode: "deadpan_hold",
      characters: [
        {
          character_id: "british_skipper",
          slot: "left",
          facing: "right",
          pose: "facepalm_done",
          expression: "deadpan",
          head_angle: "tilt_left",
          comic_fx: "sweat_drop",
          is_speaking: false,
          props: ["codfish"],
          rig_overrides: {
            hat: "top_hat",
            skin_color: HISTORY_PALETTE.parchmentIvory,
            ink_color: HISTORY_PALETTE.sepiaInk,
            outfit_color: "#7A5B3A",
          },
        },
      ],
      history_gag: {
        kind: "checklist_strike",
        title: "FLEET CHECKLIST",
        items: [
          { text: "Spot Japanese boats", status: "crossed", strike_at_ms: 0 },
          { text: "Ignore fishing trawlers", status: "crossed", strike_at_ms: 0 },
          { text: "Do not adopt reptiles", status: "crossed", strike_at_ms: 0 },
        ],
        stamp_text: "CATASTROPHE",
        stamp_at_ms: 0,
      },
      history_story_overlays: [
        {
          kind: "deadpan_beat",
          headline: "AND THEY BROUGHT A CROCODILE.",
          punchline: "Source: Somehow, real history.",
          freeze_tint: true,
        },
      ],
      props: [],
      sfx_cues: [],
      visual_intent: "Deliver the checklist gag cutaway and deadpan punchline beat.",
    },
  ],
  shorts_clips: [],
  chapters: [{ title: "Engine v2 Preview", start_ms: 0 }],
  srt_paths: [],
  character_bibles: {},
  location_bibles: {},
};

const PREVIEW_BRAND: EpisodeCompositionProps["brand"] = {
  channel_name: "Buried Timeline",
  handle: "@buriedtimeline_zero",
  watermark_position: "top_left",
  watermark_opacity: 0.3,
  burn_watermark_16x9: false,
  burn_watermark_9x16: true,
  burn_captions_16x9: false,
  burn_captions_9x16: false,
  intro_style: "none",
  outro_end_screen_sec: 0,
  mid_video_cta: "none",
  primary: HISTORY_PALETTE.brassGold,
  secondary: HISTORY_PALETTE.agedParchment,
  accent: HISTORY_PALETTE.brassGold,
  background: HISTORY_PALETTE.parchmentIvory,
  muted: HISTORY_PALETTE.slateMuted,
  text: HISTORY_PALETTE.agedParchment,
  font_family: "Cinzel",
};

export interface HistoryEngineV2PreviewProps {
  aspect?: "16:9" | "9:16";
  scene?: EpisodeScene;
}

export function HistoryEngineV2Preview(props: HistoryEngineV2PreviewProps): ReactNode {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const aspect = props.aspect ?? (height > width ? "9:16" : "16:9");

  return (
    <AbsoluteFill>
      <EpisodeCompositionContent
        scene={props.scene ?? PHASE5_HISTORY_PREVIEW_SCENE}
        aspect={aspect}
        brand={PREVIEW_BRAND}
        captionFlags={{ burn_16x9: false, burn_9x16: false }}
        captionPages={[]}
        lipsyncByCharacter={{
          rozhestvensky: [
            { start: 0, end: 0.5, value: "D" },
            { start: 0.5, end: 1.0, value: "E" },
            { start: 1.0, end: 1.5, value: "C" },
            { start: 1.5, end: 2.0, value: "X" },
          ],
        }}
        frame={frame}
        fps={fps}
      />
    </AbsoluteFill>
  );
}
