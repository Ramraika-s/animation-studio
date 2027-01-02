import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EpisodeCompositionContent } from "../src/compositions/EpisodeComposition.js";
import { computeSpeakingCadenceTransform, isSpeakingAtMs } from "../src/engine/motion.js";
import { verifyScene } from "../src/scene/verify.js";
import { listStylePacks } from "../src/styles/index.js";

test("registers only parchment_doodle_atlas and verifies clean scene", () => {
  assert.deepEqual(listStylePacks(), ["parchment_doodle_atlas"]);
  const res = verifyScene({
    schema_version: "3.0.0",
    episode_id: "ep_clean",
    category: "history",
    title: "Clean Scene",
    language: "en",
    style_pack: "parchment_doodle_atlas",
    lip_sync_mode: "pose_expression_swaps",
    fps: 24,
    anim_fps: 12,
    timeline: [{
      shot_id: "s1",
      start_ms: 0,
      end_ms: 4000,
      camera: { shot_type: "wide", zoom: 1, pan_x: 0, pan_y: 0, shake: 0, transition: "cut", transition_duration_ms: 0 },
      location_id: "stage",
      location_variant: "default",
      characters: [{ character_id: "hero", slot: "center", facing: "right", pose: "idle", expression: "neutral", is_speaking: true, props: [] }],
      props: [],
      sfx_cues: [],
    }],
    shorts_clips: [],
    chapters: [{ title: "Start", start_ms: 0 }],
    srt_paths: [],
    character_bibles: {},
    location_bibles: {},
  });
  assert.equal(res.valid, true, res.errors.join("; "));
});

test("speaking cadence transforms follow faster-whisper speech intervals", () => {
  const iv = [{ startMs: 100, endMs: 900 }];
  assert.equal(isSpeakingAtMs(iv, 500), true);
  assert.equal(isSpeakingAtMs(iv, 1200), false);
  assert.equal(computeSpeakingCadenceTransform(4, 24, 12, false, "hero").active, false);
  assert.equal(computeSpeakingCadenceTransform(4, 24, 12, true, "hero").active, true);
});

test("history-studio renders all @HeyHistorically visual grammar primitives cleanly", () => {
  const html = renderToStaticMarkup(
    createElement(EpisodeCompositionContent, {
      frame: 2,
      fps: 24,
      aspect: "16:9",
      captionFlags: { burn_16x9: false, burn_9x16: false },
      brand: {
        channel_name: "Buried Timeline",
        handle: "@buriedtimeline_zero",
        watermark_position: "top_left",
        watermark_opacity: 0.3,
        primary: "#E8B86D",
        secondary: "#F5EAD4",
        accent: "#E8B86D",
        background: "#1C2522",
        text: "#F5EAD4",
        font_family: "Cinzel",
      },
      scene: {
        schema_version: "3.0.0",
        episode_id: "hh_test",
        category: "history",
        title: "HH Test",
        language: "en",
        style_pack: "parchment_doodle_atlas",
        lip_sync_mode: "pose_expression_swaps",
        fps: 24,
        anim_fps: 12,
        era_minimap_hud: { year_label: "1914", theater_label: "EUROPE", pin_lon: 14, pin_lat: 50 },
        timeline: [{
          shot_id: "s1",
          start_ms: 0,
          end_ms: 4000,
          camera: { shot_type: "wide", zoom: 1, pan_x: 0, pan_y: 0, shake: 0, transition: "cut", transition_duration_ms: 0 },
          location_id: "war_room",
          location_variant: "default",
          characters: [{
            character_id: "france",
            slot: "center",
            facing: "right",
            pose: "idle",
            expression: "smug",
            is_speaking: true,
            props: [],
            faction_flag: { pattern: "tricolor_v", colors: ["#0055A4", "#FFFFFF", "#EF4135"], expression: "smug" },
            pose_swap: { at_frame: 0, direction: "right", show_smear_accent: true },
          }],
          clone_formation: { rows: 2, cols: 4, x_pct: 0.5, y_pct: 0.8, spread_x_pct: 0.6, row_depth_step_px: 36, chibi_scale: 0.6, facing: "right", uniform_color: "#355070", hat_color: "#1C2522", marching: true },
          map_chibis: [{ id: "tok1", lon: 2, lat: 48, label: "PARIS", facing: "right", scale: 0.7, uniform_color: "#0055A4" }],
          quad_montage: { title: "MEANWHILE", panels: [
            { caption: "A", appear_at_ms: 0 },
            { caption: "B", appear_at_ms: 0 },
            { caption: "C", appear_at_ms: 0 },
            { caption: "D", appear_at_ms: 0 },
          ]},
          props: [],
          sfx_cues: [],
        }],
        shorts_clips: [],
        chapters: [{ title: "Start", start_ms: 0 }],
        srt_paths: [],
        character_bibles: {},
        location_bibles: {},
      },
    }),
  );
  assert.match(html, /data-component="flag-face-chibi"/);
  assert.match(html, /data-component="soldier-clone-formation"/);
  assert.match(html, /data-component="map-chibi-tokens"/);
  assert.match(html, /data-component="comic-quad-montage"/);
  assert.match(html, /data-component="era-minimap-hud"/);
  assert.match(html, /data-component="poof-cloud-swap"/);
});
