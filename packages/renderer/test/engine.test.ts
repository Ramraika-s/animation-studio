import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CANVAS_16X9,
  CANVAS_9X16,
  SHORTS_SAFE_ZONE,
  computeBlinkState,
  computeBreathingOffset,
  computeLineBoilSeed,
  computeResponsiveLayout,
  computeShortAudioWindow,
  computeSquashStretch,
  getMouthShapeAtMs,
  mapMouthToAnimeState,
  quantizeAnimFrame,
  resolveAssetUrl,
  seededRandom,
} from "../src/engine/index.js";
import { AnimatedCaptions } from "../src/overlays/AnimatedCaptions.js";
import { getShotAtMs } from "../src/scene/schema.js";

describe("anti-AI motion core, mid-episode Short slicing & responsive layout", () => {
  it("quantizes 24 fps timeline onto crisp 12 fps character cadence", () => {
    assert.equal(quantizeAnimFrame(0, 24, 12), 0);
    assert.equal(quantizeAnimFrame(1, 24, 12), 0);
    assert.equal(quantizeAnimFrame(2, 24, 12), 2);
    assert.equal(quantizeAnimFrame(3, 24, 12), 2);
    assert.equal(quantizeAnimFrame(4, 24, 12), 4);
  });

  it("is 100% deterministic across repeated calls (zero Math.random())", () => {
    assert.equal(seededRandom("aria:42"), seededRandom("aria:42"));
    assert.notEqual(seededRandom("aria:42"), seededRandom("aria:43"));

    assert.deepEqual(computeBlinkState(18, "hero", 24), computeBlinkState(18, "hero", 24));
    assert.deepEqual(computeBreathingOffset(30, "hero", 24), computeBreathingOffset(30, "hero", 24));
    assert.deepEqual(computeSquashStretch(4, 24), computeSquashStretch(4, 24));
    assert.equal(computeLineBoilSeed(0, 24, 12), computeLineBoilSeed(1, 24, 12));
    assert.notEqual(computeLineBoilSeed(0, 24, 12), computeLineBoilSeed(2, 24, 12));

    const cues = [
      { start: 0, end: 0.4, value: "A" as const },
      { start: 0.4, end: 0.9, value: "D" as const },
    ];
    assert.equal(getMouthShapeAtMs(cues, 150), "A");
    assert.equal(getMouthShapeAtMs(cues, 500), "D");
    assert.equal(getMouthShapeAtMs(cues, 1200), "X");
    assert.equal(mapMouthToAnimeState("D"), "open");
    assert.equal(mapMouthToAnimeState("E"), "mid");
    assert.equal(mapMouthToAnimeState("X"), "closed");
  });

  it("slices mid-episode 9:16 Shorts accurately for audio, timeline shots, lip-sync & captions", () => {
    const shortClip = { start_ms: 185_000, end_ms: 230_000 }; // 3:05 - 3:50 (45s)
    const audioWindow = computeShortAudioWindow(shortClip, 24);
    assert.equal(audioWindow.clipStartMs, 185_000);
    assert.equal(audioWindow.startFrom, 4440); // 185 * 24
    assert.equal(audioWindow.endAt, 5520); // 230 * 24

    // Local Short frame 0 -> absolute episode time 185000ms
    const localFrame = 0;
    const absTimeMs = audioWindow.clipStartMs + (localFrame / 24) * 1000;
    const timeline = [
      { shot_id: "early", start_ms: 0, end_ms: 185_000 },
      { shot_id: "mid_highlight", start_ms: 185_000, end_ms: 230_000 },
    ] as unknown as Parameters<typeof getShotAtMs>[0];
    assert.equal(getShotAtMs(timeline, absTimeMs)?.shot_id, "mid_highlight");

    // Lip-sync cue at 185.2s
    assert.equal(getMouthShapeAtMs([{ start: 185, end: 186, value: "C" }], absTimeMs + 200), "C");

    // Captions rendered at mid-episode absolute time show the 3:05 highlight word, NOT 0:00
    const capHtml = renderToStaticMarkup(
      AnimatedCaptions({
        aspect: "9:16",
        flags: { burn_16x9: true, burn_9x16: true },
        pages: [
          { text: "Intro line", startMs: 0, durationMs: 2000, tokens: [{ text: "Intro", fromMs: 0, toMs: 1000 }] },
          { text: "PLOT TWIST!", startMs: 185_000, durationMs: 2000, tokens: [{ text: "PLOT", fromMs: 185_000, toMs: 185_500 }, { text: " TWIST!", fromMs: 185_500, toMs: 186_500 }] },
        ],
        timeMs: absTimeMs + 250,
        region: { x: 80, y: 1300, width: 820, height: 200 },
        fontFamily: "Montserrat",
        accentColor: "#FFD166",
      }) as ReactElement,
    );
    assert.match(capHtml, /PLOT/);
    assert.doesNotMatch(capHtml, /Intro/);

    // resolveAssetUrl wraps local publicDir paths and leaves remote/data URLs untouched
    assert.equal(resolveAssetUrl("https://example.com/a.png"), "https://example.com/a.png");
    assert.equal(resolveAssetUrl("data:image/png;base64,abc"), "data:image/png;base64,abc");
    assert.match(resolveAssetUrl("/characters/aria/neutral.png"), /characters\/aria\/neutral\.png/);
  });

  it("re-composes 9:16 Shorts natively inside YouTube Shorts safe zones", () => {
    const cam = { shot_type: "two_shot" as const, zoom: 1.0, pan_x: 0, pan_y: 0, shake: 0, transition: "cut" as const, transition_duration_ms: 0 };
    const chars = [
      { character_id: "alice", slot: "left" as const, facing: "right" as const, pose: "talk", expression: "neutral", is_speaking: true, props: [] },
      { character_id: "bob", slot: "right" as const, facing: "left" as const, pose: "idle", expression: "deadpan", is_speaking: false, props: [] },
    ];

    const wide = computeResponsiveLayout({ aspect: "16:9", characters: chars, camera: cam });
    assert.equal(wide.canvasWidth, CANVAS_16X9.width);
    assert.equal(wide.canvasHeight, CANVAS_16X9.height);

    const safeMaxX = CANVAS_9X16.width - SHORTS_SAFE_ZONE.right;
    const safeMaxY = CANVAS_9X16.height - SHORTS_SAFE_ZONE.bottom;

    for (const strategy of ["active_speaker", "vertical_split_screen", "dramatic_pan"] as const) {
      const vert = computeResponsiveLayout({
        aspect: "9:16",
        characters: chars,
        reframeStrategy: strategy,
        camera: cam,
        shotProgress: 0.75,
      });
      for (const p of vert.placements) {
        assert.ok(p.x >= SHORTS_SAFE_ZONE.left);
        assert.ok(p.x + p.width <= safeMaxX);
        assert.ok(p.y >= SHORTS_SAFE_ZONE.top);
        assert.ok(p.y + p.height <= safeMaxY);
      }
      assert.ok(vert.captionRegion.x >= SHORTS_SAFE_ZONE.left);
      assert.ok(vert.captionRegion.x + vert.captionRegion.width <= safeMaxX);
      assert.ok(vert.captionRegion.y + vert.captionRegion.height <= safeMaxY);
    }
  });
});
