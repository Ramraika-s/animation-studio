import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EpisodeCompositionContent } from "../src/compositions/EpisodeComposition.js";
import { computeSpeakingCadenceTransform, isSpeakingAtMs } from "../src/engine/motion.js";
import { verifyScene } from "../src/scene/verify.js";
import { listStylePacks } from "../src/styles/index.js";

test("registers only noir_manhwa_cinema and verifies clean scene", () => {
  assert.deepEqual(listStylePacks(), ["noir_manhwa_cinema"]);
  const res = verifyScene({
    schema_version: "3.0.0",
    episode_id: "ep_clean",
    category: "dark_romance",
    title: "Clean Scene",
    language: "en",
    style_pack: "noir_manhwa_cinema",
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
