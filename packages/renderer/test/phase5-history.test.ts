import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ActionPairFlip,
  ArchivalFrameOverlay,
  BattleStatCallout,
  ChecklistStrikeGag,
  CinematicSeriesOutro,
  DEFAULT_VINTAGE_ATLAS_SPEC,
  DeadpanBeatOverlay,
  DoodleChibiCharacter,
  EraTimelineHeader,
  FakeChatGag,
  ForegroundOcclusionPlane,
  ForegroundSilhouetteFrame,
  HISTORY_PALETTE,
  HistoricalPortraitCard,
  HistoricalQuoteCard,
  HistoryEngineV2Preview,
  HistoryPuppetSvg,
  HistorySplitCompare,
  LIVING_VINTAGE_ATLAS_SPEC,
  ModularVehicleRig,
  PHASE5_HISTORY_PREVIEW_SCENE,
  ParchmentBackdrop,
  PropPopupGag,
  QuantizedFlf2vLayer,
  RunningGagCounter,
  TacticalInkMarkers,
  VersusClashGag,
  VintageAtlasMap,
  buildTaperedArrowPolygon,
  computeActionPairFrameIndex,
  computeHistoryBlinkState,
  computeMiniCycleIndex,
  computeMiniCycleKinematics,
  computePoseSwapSpring,
  computeRackFocusBlurs,
  computeSyllableHeadBob,
  computeUnitPopScale,
  computeWalkHopSlideKinematics,
  generateParchmentGrainSpec,
  getHistorySafeInsets,
  getMergedAllianceGeometry,
  getStylePack,
  isCharacterActivelySpeakingAtMs,
  quantizeFlf2vTimeSec,
  validateTacticalArrowPhysics,
} from "../src/index.js";
import { computeResponsiveLayout } from "../src/engine/layout.js";
import { buildVlmCritiquePayload } from "../src/render/vlm-critic.js";
import { computeContrastRatio, verifyScene } from "../src/scene/verify.js";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "..", "..", "..");
const VERIFY_SCENE_CLI = resolve(REPO_ROOT, "packages", "renderer", "src", "scripts", "verify-scene.ts");
const TSX_BIN = resolve(REPO_ROOT, "node_modules", ".bin", "tsx");
const FIXTURE_SCENE_PATH = resolve(THIS_DIR, "fixtures", "phase5-history-scene.json");

function assertUniqueIds(html: string, label: string): void {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!);
  assert.equal(new Set(ids).size, ids.length, `duplicate SVG/DOM IDs in ${label}: ${ids.join(", ")}`);
}

describe("Phase 5 — Buried Timeline (history) Visual & Motion Engine v2", () => {
  it("computes deterministic 4-layer 12fps motion helpers with zero randomness", () => {
    // Layer 1: pose-swap spring phases
    const pre = computePoseSwapSpring({ localFrame: 0, swapFrame: 10 });
    assert.equal(pre.phase, "idle");
    assert.equal(pre.isSwapped, false);
    assert.equal(computePoseSwapSpring({ localFrame: 10, swapFrame: 10 }).phase, "anticipation");
    const smear = computePoseSwapSpring({ localFrame: 12, swapFrame: 10, direction: "right" });
    assert.equal(smear.phase, "smear");
    assert.ok(smear.smearOpacity > 0.5);
    assert.equal(smear.isSwapped, true);
    assert.equal(computePoseSwapSpring({ localFrame: 14, swapFrame: 10 }).phase, "overshoot");
    assert.equal(computePoseSwapSpring({ localFrame: 16, swapFrame: 10 }).phase, "settle");
    assert.equal(computePoseSwapSpring({ localFrame: 18, swapFrame: 10 }).phase, "idle");

    // On twos quantization: frame 12 and 13 produce identical results
    assert.deepEqual(
      computePoseSwapSpring({ localFrame: 12, swapFrame: 10 }),
      computePoseSwapSpring({ localFrame: 13, swapFrame: 10 }),
    );

    // Layer 2: mini-cycle index & all 7 kinematics presets
    const c0 = computeMiniCycleIndex({ frame: 0, layout: "2x2", frameCount: 4 });
    const c1 = computeMiniCycleIndex({ frame: 2, layout: "2x2", frameCount: 4 });
    const c2 = computeMiniCycleIndex({ frame: 4, layout: "2x2", frameCount: 4 });
    const c3 = computeMiniCycleIndex({ frame: 6, layout: "2x2", frameCount: 4 });
    assert.deepEqual([c0.col, c0.row], [0, 0]);
    assert.deepEqual([c1.col, c1.row], [1, 0]);
    assert.deepEqual([c2.col, c2.row], [0, 1]);
    assert.deepEqual([c3.col, c3.row], [1, 1]);
    assert.deepEqual(
      computeMiniCycleIndex({ frame: 2, layout: "2x2" }),
      computeMiniCycleIndex({ frame: 3, layout: "2x2" }),
    );
    for (const kind of [
      "marching",
      "slamming_desk",
      "waving_flag",
      "shrugging",
      "laughing",
      "panic_shaking",
      "throwing_prop",
    ] as const) {
      const k = computeMiniCycleKinematics(kind, 2);
      assert.equal(Number.isFinite(k.bodyTiltDeg), true);
    }

    // Layer 3: blink & syllable head bob
    const blinkA = computeHistoryBlinkState(10, "rozhestvensky", 24, 12);
    const blinkB = computeHistoryBlinkState(11, "rozhestvensky", 24, 12);
    assert.deepEqual(blinkA, blinkB);
    assert.deepEqual(computeSyllableHeadBob("D", 4, false, "a"), { headBobY: 0, headTiltDeg: 0 });
    assert.ok(computeSyllableHeadBob("D", 4, true, "a").headBobY < 0);

    // Layer 4: FLF2V 12fps quantization
    assert.equal(quantizeFlf2vTimeSec(0, 24, 12), 0);
    assert.equal(quantizeFlf2vTimeSec(1, 24, 12), 0);
    assert.equal(quantizeFlf2vTimeSec(2, 24, 12), quantizeFlf2vTimeSec(3, 24, 12));

    // Deterministic parchment grain
    assert.deepEqual(generateParchmentGrainSpec("war_room", 24), generateParchmentGrainSpec("war_room", 24));
    assert.notDeepEqual(generateParchmentGrainSpec("war_room", 24), generateParchmentGrainSpec("tavern", 24));

    // Palette WCAG sanity checks
    assert.ok((computeContrastRatio(HISTORY_PALETTE.sepiaInk, HISTORY_PALETTE.parchmentIvory) ?? 0) >= 12);
    assert.ok((computeContrastRatio(HISTORY_PALETTE.agedParchment, HISTORY_PALETTE.maritimeSlate) ?? 0) >= 10);
    assert.ok((computeContrastRatio(HISTORY_PALETTE.brassGold, HISTORY_PALETTE.maritimeSlate) ?? 0) >= 7);

    // 9:16 safe insets clear top-left @handle watermark (y=150..196)
    const insets9 = getHistorySafeInsets(1080, 1920, true);
    assert.ok(insets9.top >= 220);
    assert.ok(insets9.right >= 160);
    assert.ok(insets9.bottom >= 380);
  });

  it("renders 3-plane staging, modular vehicles, Doodle-Chibi #F6EFE2/#1C1815, and raster mouth overlay", () => {
    for (const preset of [
      "parchment_stage",
      "war_room",
      "battleship_bridge",
      "parliament_hall",
      "tavern",
      "archival_desk",
    ] as const) {
      const html = renderToStaticMarkup(
        createElement(ParchmentBackdrop, {
          preset,
          width: 1920,
          height: 1080,
          frame: 12,
          fps: 24,
          seed: `seed_${preset}`,
          uid: `bg_${preset}`,
        }) as ReactElement,
      );
      assert.match(html, new RegExp(`data-backdrop-preset="${preset}"`));
      assertUniqueIds(html, preset);
    }

    const occHtml = renderToStaticMarkup(
      createElement(ForegroundOcclusionPlane, {
        prop: "map_table",
        waistOcclusionY: 0.74,
        width: 1920,
        height: 1080,
      }) as ReactElement,
    );
    assert.match(occHtml, /data-layer="foreground-occlusion"/);
    assert.match(occHtml, /data-occlusion-prop="map_table"/);

    for (const kind of ["battleship", "biplane", "cannon"] as const) {
      const vHtml = renderToStaticMarkup(
        createElement(ModularVehicleRig, {
          rig: { kind, x_pct: 0.5, y_pct: 0.5, scale: 1, facing: "right", turret_sweep: true, smoke_puffs: true, recoil_at_frame: 10 },
          width: 1920,
          height: 1080,
          frame: 12,
          fps: 24,
        }) as ReactElement,
      );
      assert.match(vHtml, new RegExp(`data-vehicle-kind="${kind}"`));
    }

    // Procedural Doodle-Chibi uses #F6EFE2 face, #1C1815 ink, cel shadow & comic_fx
    const puppetHtml = renderToStaticMarkup(
      createElement(HistoryPuppetSvg, {
        character: {
          character_id: "rozhestvensky",
          slot: "left",
          facing: "right",
          pose: "pointing_command",
          expression: "deadpan",
          comic_fx: "anger_vein",
          is_speaking: true,
          props: ["binoculars"],
        },
        frame: 6,
        fps: 24,
        mouthShape: "E",
        smearOpacity: 0.8,
        smearDirection: "right",
      }) as ReactElement,
    );
    assert.match(puppetHtml, /#F6EFE2/);
    assert.match(puppetHtml, /#1C1815/);
    assert.match(puppetHtml, /data-component="comic-micro-fx"/);
    assert.match(puppetHtml, /data-component="pose-smear-arcs"/);
    assert.match(puppetHtml, /fill="#7B2428"/);

    // Forged raster sprite with episode-absolute mouth_anchor overlay
    const scene = structuredClone(PHASE5_HISTORY_PREVIEW_SCENE);
    const rasterShot = {
      ...scene.timeline[0]!,
      characters: [
        {
          character_id: "admiral_togo",
          slot: "center" as const,
          facing: "right" as const,
          pose: "talk",
          expression: "neutral",
          image_src: "characters/togo/talk.png",
          source_width: 768,
          source_height: 1024,
          mouth_anchor: { x: 0.5, y: 0.45, scale: 1, rotation: 0 },
          is_speaking: true,
          props: [],
        },
      ],
    };
    const layout = computeResponsiveLayout({
      aspect: "16:9",
      characters: rasterShot.characters,
      camera: rasterShot.camera,
    });
    const rasterHtml = renderToStaticMarkup(
      getStylePack("parchment_doodle_atlas").renderShot({
        scene,
        shot: rasterShot,
        frame: 0,
        localFrame: 0,
        timeMs: 120_200,
        shotProgress: 0.2,
        layout,
        brand: {
          primary: HISTORY_PALETTE.brassGold,
          secondary: HISTORY_PALETTE.agedParchment,
          accent: HISTORY_PALETTE.brassGold,
          background: HISTORY_PALETTE.parchmentIvory,
          text: HISTORY_PALETTE.agedParchment,
          font_family: "Cinzel",
        },
        lipsyncByCharacter: {
          admiral_togo: [{ start: 120.0, end: 120.5, value: "D" }],
        },
      }) as ReactElement,
    );
    assert.match(rasterHtml, /data-overlay="history-inked-mouth"/);
    assert.match(rasterHtml, /data-mouth-shape="D"/);
    assert.match(rasterHtml, /data-layer="contact-shadow"/);
  });

  it("renders all 4 modern gag templates, storytelling overlays, FLF2V 12fps layer & previews across 16:9 and 9:16", () => {
    for (const dims of [
      { width: 1920, height: 1080, isVertical: false },
      { width: 1080, height: 1920, isVertical: true },
    ]) {
      const common = {
        ...dims,
        localMs: 1200,
        shotDurationMs: 3000,
        frame: 24,
        fps: 24,
        displayFont: "Cinzel, serif",
        bodyFont: "Oswald, sans-serif",
      };

      const g1 = renderToStaticMarkup(
        createElement(FakeChatGag, {
          ...common,
          spec: {
            kind: "fake_chat",
            channel_name: "ops",
            messages: [{ sender: "Tsar", text: "Go.", side: "right", appear_at_ms: 0 }],
            typing_sender: "Kamchatka",
          },
        }) as ReactElement,
      );
      assert.match(g1, /data-component="fake-chat-gag"/);

      const g2 = renderToStaticMarkup(
        createElement(VersusClashGag, {
          ...common,
          spec: {
            kind: "versus_clash",
            left: { name: "Fleet", hp_percent: 25 },
            right: { name: "Togo", hp_percent: 95 },
          },
        }) as ReactElement,
      );
      assert.match(g2, /data-component="versus-clash-gag"/);

      const g3 = renderToStaticMarkup(
        createElement(ChecklistStrikeGag, {
          ...common,
          spec: {
            kind: "checklist_strike",
            title: "Plan",
            items: [{ text: "Survive", status: "crossed", strike_at_ms: 0 }],
            stamp_text: "FAIL",
            stamp_at_ms: 0,
          },
        }) as ReactElement,
      );
      assert.match(g3, /data-component="checklist-strike-gag"/);

      const g4 = renderToStaticMarkup(
        createElement(PropPopupGag, {
          ...common,
          spec: {
            kind: "prop_popup",
            side: "bottom",
            prop_kind: "newspaper",
            headline: "EXTRA EXTRA",
          },
        }) as ReactElement,
      );
      assert.match(g4, /data-component="prop-popup-gag"/);

      const o1 = renderToStaticMarkup(
        createElement(EraTimelineHeader, {
          ...common,
          spec: { kind: "era_header", era_title: "1904", start_year: 1904, end_year: 1905 },
        }) as ReactElement,
      );
      assert.match(o1, /data-component="era-timeline-header"/);

      const o2 = renderToStaticMarkup(
        createElement(HistoricalPortraitCard, {
          ...common,
          spec: { kind: "portrait_card", character_id: "togo", name: "Adm. Togo", rank_badge: "ADMIRAL" },
        }) as ReactElement,
      );
      assert.match(o2, /data-component="historical-portrait-card"/);

      const o3 = renderToStaticMarkup(
        createElement(HistorySplitCompare, {
          ...common,
          spec: { kind: "split_compare", left_label: "Plan", left_value: "3m", right_label: "Real", right_value: "24h" },
        }) as ReactElement,
      );
      assert.match(o3, /data-component="history-split-compare"/);

      const o4 = renderToStaticMarkup(
        createElement(BattleStatCallout, {
          ...common,
          spec: { kind: "battle_stat", title: "Stats", rows: [{ label: "Shells", from_value: 0, to_value: 500 }] },
        }) as ReactElement,
      );
      assert.match(o4, /data-component="battle-stat-callout"/);

      const o5 = renderToStaticMarkup(
        createElement(TacticalInkMarkers, {
          ...common,
          spec: { kind: "tactical_markers", arrows: [{ from: [0.1, 0.2], to: [0.5, 0.5], label: "PUSH" }], x_markers: [{ x: 0.6, y: 0.6, label: "HIT" }] },
        }) as ReactElement,
      );
      assert.match(o5, /data-component="tactical-ink-markers"/);

      const elder = renderToStaticMarkup(
        createElement(HistoricalQuoteCard, {
          ...common,
          spec: { kind: "quote_card", quote: "Order.", attribution: "King", speaker_voice: "authority_elder" },
        }) as ReactElement,
      );
      assert.match(elder, /data-speaker-voice="authority_elder"/);

      const narr = renderToStaticMarkup(
        createElement(HistoricalQuoteCard, {
          ...common,
          spec: { kind: "quote_card", quote: "Oops.", attribution: "Narrator", speaker_voice: "narrator_prime" },
        }) as ReactElement,
      );
      assert.match(narr, /data-speaker-voice="narrator_prime"/);

      const dp = renderToStaticMarkup(
        createElement(DeadpanBeatOverlay, {
          ...common,
          spec: { kind: "deadpan_beat", headline: "NOPE." },
        }) as ReactElement,
      );
      assert.match(dp, /data-component="deadpan-beat-overlay"/);
    }

    const flf = renderToStaticMarkup(
      createElement(QuantizedFlf2vLayer, {
        clip: {
          start_frame_src: "a.png",
          end_frame_src: "b.png",
          quantized_fps: 12,
          model_id: "wan_2_2_flf2v",
          ink_match_opacity: 0.14,
        },
        localFrame: 5,
        shotDurationFrames: 24,
        fps: 24,
      }) as ReactElement,
    );
    assert.match(flf, /data-layer="flf2v-quantized"/);
    assert.match(flf, /data-flf2v-fps="12"/);

    // Preview composition schema & symbol check
    assert.equal(typeof HistoryEngineV2Preview, "function");
    assert.equal(verifyScene(PHASE5_HISTORY_PREVIEW_SCENE).valid, true);
  });

  it("validates Phase 5 fixture via verify:scene CLI and enforces FLF2V/deadpan/contrast/lint/hold gates", () => {
    // 1. Live CLI approval on phase5-history-scene.json
    const cliOut = execFileSync(TSX_BIN, [VERIFY_SCENE_CLI, FIXTURE_SCENE_PATH], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    assert.match(cliOut, /\[PASS\]/);

    const fixture = JSON.parse(readFileSync(FIXTURE_SCENE_PATH, "utf8")) as Record<string, unknown>;

    // 2. Reject flf2v_clip.quantized_fps !== 12 in history
    const badFlf = structuredClone(fixture) as typeof PHASE5_HISTORY_PREVIEW_SCENE;
    badFlf.timeline[0]!.flf2v_clip = {
      quantized_fps: 24,
      model_id: "wan_2_2_flf2v",
      ink_match_opacity: 0.14,
    };
    assert.ok(verifyScene(badFlf).errors.some((e) => /FLF2V cadence violation.*must be 12/i.test(e)));

    // 3. Reject deadpan_hold outside 1200–2500ms in history
    const badDeadpan = structuredClone(fixture) as typeof PHASE5_HISTORY_PREVIEW_SCENE;
    const dpShot = badDeadpan.timeline.find((s) => s.hold_mode === "deadpan_hold")!;
    const oldEnd = dpShot.end_ms;
    dpShot.end_ms = dpShot.start_ms + 3000;
    const nextIdx = badDeadpan.timeline.indexOf(dpShot) + 1;
    if (badDeadpan.timeline[nextIdx]) {
      badDeadpan.timeline[nextIdx]!.start_ms = dpShot.end_ms;
      badDeadpan.timeline[nextIdx]!.end_ms = Math.max(dpShot.end_ms + 1000, badDeadpan.timeline[nextIdx]!.end_ms + (dpShot.end_ms - oldEnd));
    }
    assert.ok(verifyScene(badDeadpan).errors.some((e) => /History deadpan_hold violation.*1200–2500ms/i.test(e)));

    // 4. Reject leaked TTS tag & low contrast inside history_gag / history_story_overlays
    const badGag = structuredClone(fixture) as typeof PHASE5_HISTORY_PREVIEW_SCENE;
    badGag.timeline[1]!.history_gag = {
      kind: "checklist_strike",
      title: "Bad <laugh> Title",
      items: [{ text: "crossingtheir line", status: "crossed" }],
      stamp_text: "NO",
      stamp_color: "#EAE0D0", // low contrast on #F6EFE2!
    };
    const badGagRes = verifyScene(badGag);
    assert.ok(badGagRes.errors.some((e) => /leaked TTS/i.test(e)));
    assert.ok(badGagRes.errors.some((e) => /crushed word/i.test(e)));
    assert.ok(badGagRes.errors.some((e) => /WCAG contrast violation.*history_gag\.stamp_color/i.test(e)));

    // 5. Reject deadpan_hold in dark_romance
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-p5-"));
    try {
      const drScene = {
        schema_version: "2.0.0",
        episode_id: "dr_bad_deadpan",
        category: "dark_romance",
        title: "No Deadpan",
        language: "en",
        style_pack: "noir_manhwa_cinema",
        lip_sync_mode: "expression_swaps",
        fps: 24,
        anim_fps: 12,
        timeline: [
          {
            shot_id: "s1",
            start_ms: 0,
            end_ms: 1800,
            camera: { shot_type: "closeup", zoom: 1.2, pan_x: 0, pan_y: 0, shake: 0, transition: "cut", transition_duration_ms: 0 },
            location_id: "room",
            location_variant: "night",
            hold_mode: "deadpan_hold",
            characters: [],
            props: [],
            sfx_cues: [],
            visual_intent: "Invalid deadpan hold inside dark romance.",
          },
          {
            shot_id: "s2",
            start_ms: 1800,
            end_ms: 3600,
            camera: { shot_type: "wide", zoom: 1.0, pan_x: 0, pan_y: 0, shake: 0, transition: "cut", transition_duration_ms: 0 },
            location_id: "room",
            location_variant: "night",
            characters: [],
            props: [],
            sfx_cues: [],
            visual_intent: "Wide shot.",
          },
        ],
        shorts_clips: [],
        chapters: [{ title: "A", start_ms: 0 }],
        srt_paths: [],
        character_bibles: {},
        location_bibles: {},
      };
      const drRes = verifyScene(drScene, { baseDir: dir });
      assert.ok(drRes.errors.some((e) => /only allowed in comedy or history/i.test(e)));
      writeFileSync(join(dir, "dummy.json"), "{}");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("renders Living VintageAtlasMap upgrades (patterns, merged alliances, sweeps, tapered arrows, tokens, bursts, crosshairs & 2.5D tilt)", () => {
    // 1. Merged alliance geometry succeeds via topojson.merge
    const entente = getMergedAllianceGeometry(["United Kingdom", "France"]);
    assert.ok(entente && entente.type === "MultiPolygon" && entente.coordinates.length >= 2);

    // 2. Tapered curved arrow polygon builder + physics validation
    const curved = buildTaperedArrowPolygon(
      [
        { x: 100, y: 200 },
        { x: 300, y: 200 },
        { x: 500, y: 260 },
      ],
      0.8,
      22,
      7,
      0.16,
    );
    assert.ok(curved.bodyPath.startsWith("M ") && curved.bodyPath.endsWith(" Z"));
    assert.ok(curved.headPoints.split(" ").length === 3);

    // Valid open-water curved fleet arrow passes; ship-over-land curved arrow fails
    assert.equal(validateTacticalArrowPhysics(LIVING_VINTAGE_ATLAS_SPEC.tactical_arrows![0]!).valid, true);
    const badCurvedArrow = {
      ...LIVING_VINTAGE_ATLAS_SPEC.tactical_arrows![0]!,
      id: "bad_land_arrow",
      waypoints: [
        [2.0, 51.0] as [number, number],
        [37.6, 55.75] as [number, number], // Moscow dry land
        [129.6, 34.4] as [number, number],
      ],
    };
    assert.equal(validateTacticalArrowPhysics(badCurvedArrow).valid, false);

    // 3. 12fps unit pop spring overshoot
    assert.equal(computeUnitPopScale(4, 10, 24, 12), 0);
    assert.equal(computeUnitPopScale(10, 10, 24, 12), 0.72);
    assert.equal(computeUnitPopScale(12, 10, 24, 12), 1.22);
    assert.equal(computeUnitPopScale(14, 10, 24, 12), 0.96);
    assert.equal(computeUnitPopScale(16, 10, 24, 12), 1.0);

    // 4. SSR Living VintageAtlasMap contains all living layers + un-tilted HUD
    const livingHtml = renderToStaticMarkup(
      createElement(VintageAtlasMap, {
        spec: LIVING_VINTAGE_ATLAS_SPEC,
        width: 1920,
        height: 1080,
        progress: 0.55,
        frame: 66,
        fps: 24,
        uid: "living_test_16x9",
      }) as ReactElement,
    );
    assert.match(livingHtml, /data-layer="atlas-stage-25d"/);
    assert.match(livingHtml, /data-tilt-deg="14"/);
    assert.match(livingHtml, /perspective\(1400px\) rotateX\(14deg\)/);
    assert.match(livingHtml, /data-layer="atlas-frontline-sweeps"/);
    assert.match(livingHtml, /data-layer="atlas-alliances"/);
    assert.match(livingHtml, /data-layer="atlas-tactical-arrows"/);
    assert.match(livingHtml, /data-layer="atlas-unit-tokens"/);
    assert.match(livingHtml, /data-layer="atlas-impact-bursts"/);
    assert.match(livingHtml, /data-layer="atlas-crosshairs"/);
    assert.match(livingHtml, /data-fill-pattern="flag_stripes"/);
    assert.match(livingHtml, /data-layer="atlas-hud"/);
    assertUniqueIds(livingHtml, "living_test_16x9");

    // Verify rising_sun pattern compiles with unique IDs
    const risingSunHtml = renderToStaticMarkup(
      createElement(VintageAtlasMap, {
        spec: {
          ...LIVING_VINTAGE_ATLAS_SPEC,
          territories: [
            {
              ...LIVING_VINTAGE_ATLAS_SPEC.territories[1]!,
              fill_pattern: "rising_sun",
            },
          ],
        },
        width: 1920,
        height: 1080,
        progress: 0.5,
        uid: "rising_sun_check",
      }) as ReactElement,
    );
    assert.match(risingSunHtml, /data-fill-pattern="rising_sun"/);

    // 5. Embedded wall-map mode omits HUD chrome cleanly
    const embeddedHtml = renderToStaticMarkup(
      createElement(VintageAtlasMap, {
        spec: DEFAULT_VINTAGE_ATLAS_SPEC,
        width: 960,
        height: 360,
        progress: 0.5,
        embedded: true,
        uid: "embedded_wall",
      }) as ReactElement,
    );
    assert.match(embeddedHtml, /data-embedded="true"/);
    assert.doesNotMatch(embeddedHtml, /data-layer="atlas-hud"/);
  });

  it("retires fake war-room SVG continent blobs, enforces production anti-SVG-placeholder guard, acting/lip-sync rule, cinematography & VLM craft gate", () => {
    // 1. War-room backdrop has ZERO fake coastline polygons and embeds real d3-geo atlas
    const wrHtml = renderToStaticMarkup(
      createElement(ParchmentBackdrop, {
        preset: "war_room",
        width: 1920,
        height: 1080,
        frame: 0,
        fps: 24,
        seed: "wr_test",
        uid: "wr_test",
        wallMapSpec: DEFAULT_VINTAGE_ATLAS_SPEC,
        shotProgress: 0.4,
      }) as ReactElement,
    );
    assert.match(wrHtml, /data-slot="war-room-wall-board"/);
    assert.match(wrHtml, /data-layer="war-room-embedded-atlas"/);
    assert.match(wrHtml, /data-embedded="true"/);
    assert.doesNotMatch(wrHtml, /fill="#E8DABF"[^>]*strokeWidth/);

    // 2. Production history scene WITHOUT allow_procedural_fallback MUST fail missing forged sprites/backdrops
    const prodHistory = structuredClone(PHASE5_HISTORY_PREVIEW_SCENE);
    delete prodHistory.allow_procedural_fallback;
    const prodRes = verifyScene(prodHistory);
    assert.equal(prodRes.valid, false);
    assert.ok(prodRes.errors.some((e) => /Procedural backdrop fallback forbidden/i.test(e)));
    assert.ok(prodRes.errors.some((e) => /Procedural SVG character fallback forbidden/i.test(e)));

    // 3. Acting / lip-sync rule: closed mouth outside lip_sync_segments, open inside
    const char = {
      character_id: "admiral",
      slot: "center" as const,
      facing: "right" as const,
      pose: "idle",
      expression: "neutral",
      is_speaking: true,
      acting_mode: "active_dialogue" as const,
      lip_sync_segments: [{ start_ms: 1000, end_ms: 2500 }],
      props: [],
    };
    assert.equal(isCharacterActivelySpeakingAtMs(char, 500), false);
    assert.equal(isCharacterActivelySpeakingAtMs(char, 1500), true);
    assert.equal(isCharacterActivelySpeakingAtMs(char, 3000), false);

    // 4. Rack focus, foreground silhouette, archival frame & running-gag counter
    const blursStart = computeRackFocusBlurs(
      {
        from_bg_blur_px: 0,
        to_bg_blur_px: 8,
        from_fg_blur_px: 6,
        to_fg_blur_px: 0,
        shift_start_progress: 0.2,
        shift_end_progress: 0.8,
        silhouette_frame: "council_chairs",
      },
      0.2,
    );
    const blursEnd = computeRackFocusBlurs(
      {
        from_bg_blur_px: 0,
        to_bg_blur_px: 8,
        from_fg_blur_px: 6,
        to_fg_blur_px: 0,
        shift_start_progress: 0.2,
        shift_end_progress: 0.8,
        silhouette_frame: "council_chairs",
      },
      0.8,
    );
    assert.equal(blursStart.bgBlurPx, 0);
    assert.equal(blursStart.fgBlurPx, 6);
    assert.equal(blursEnd.bgBlurPx, 8);
    assert.equal(blursEnd.fgBlurPx, 0);

    const silHtml = renderToStaticMarkup(
      createElement(ForegroundSilhouetteFrame, {
        kind: "council_chairs",
        width: 1920,
        height: 1080,
        blurPx: 4,
      }) as ReactElement,
    );
    assert.match(silHtml, /data-layer="rack-focus-silhouette"/);

    const archHtml = renderToStaticMarkup(
      createElement(ArchivalFrameOverlay, {
        spec: { kind: "archival_frame", frame_style: "vintage_crt", caption: "1904 Fleet Dispatch", date_tag: "OCT 1904" },
        width: 1920,
        height: 1080,
        isVertical: false,
        displayFont: "Cinzel, serif",
        bodyFont: "Oswald, sans-serif",
      }) as ReactElement,
    );
    assert.match(archHtml, /data-component="archival-frame-overlay"/);
    assert.match(archHtml, /data-frame-style="vintage_crt"/);

    const rgcHtml = renderToStaticMarkup(
      createElement(RunningGagCounter, {
        spec: { kind: "running_gag_counter", title: "FLEET MISHAP COUNTER", total_boxes: 3, filled_count: 2, stamp_glyph: "X" },
        width: 1920,
        height: 1080,
        localMs: 500,
        frame: 12,
        fps: 24,
        isVertical: false,
        displayFont: "Cinzel, serif",
        bodyFont: "Oswald, sans-serif",
      }) as ReactElement,
    );
    assert.match(rgcHtml, /data-component="running-gag-counter"/);
    assert.match(rgcHtml, /data-filled-count="2"/);

    // 5. VLM critic rubric enforces Art Craft, Anatomy & Anti-AI-Slop Gate
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-vlm-craft-"));
    try {
      const png = join(dir, "p.png");
      execFileSync(
        "ffmpeg",
        ["-y", "-f", "lavfi", "-i", "color=c=0xEFE4CC:s=32x32:d=1", "-frames:v", "1", "-update", "1", png],
        { stdio: ["ignore", "ignore", "pipe"] },
      );
      const payload = buildVlmCritiquePayload({
        imagePaths: [png],
        category: "history",
        aspect: "16:9",
      }) as { messages: Array<{ content: unknown }> };
      const userContent = payload.messages[1]!.content as Array<{ type: string; text?: string }>;
      const promptText = userContent.find((p) => p.type === "text")?.text ?? "";
      assert.match(promptText, /MANDATORY ART CRAFT, ANATOMY & ANTI-AI-SLOP GATE/);
      assert.match(promptText, /Missing legs\/limbs/);
      assert.match(promptText, /fake 2-polygon wall maps/);
      assert.match(promptText, /Pixar\/airbrushed/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("supports single side-stride 12fps walk hop/slide, planted 2-frame action pairs, and 3-plane parallax waist occlusion", () => {
    // 1. Single side-stride procedural 12 fps walk hop/slide
    const w0 = computeWalkHopSlideKinematics({ localFrame: 0, fps: 24, animFps: 12, hopHeightPx: 14, slideDistancePx: 120, facing: "right" });
    const w1 = computeWalkHopSlideKinematics({ localFrame: 1, fps: 24, animFps: 12, hopHeightPx: 14, slideDistancePx: 120, facing: "right" });
    const w2 = computeWalkHopSlideKinematics({ localFrame: 2, fps: 24, animFps: 12, hopHeightPx: 14, slideDistancePx: 120, facing: "right" });
    assert.deepEqual(w0, w1, "walk hop/slide must quantize on 12 fps twos");
    assert.equal(w0.translateY, 0);
    assert.ok(w2.translateY < -10, "step 1 must hop upward");
    assert.ok(w2.translateX > w0.translateX, "walk must slide forward horizontally");

    // 2. Planted 2-frame action pair stepping (4 fps = 6f/beat at 24 fps)
    assert.equal(computeActionPairFrameIndex({ frame: 0, fps: 24, cycleFps: 4, frameCount: 2 }), 0);
    assert.equal(computeActionPairFrameIndex({ frame: 5, fps: 24, cycleFps: 4, frameCount: 2 }), 0);
    assert.equal(computeActionPairFrameIndex({ frame: 6, fps: 24, cycleFps: 4, frameCount: 2 }), 1);
    assert.equal(computeActionPairFrameIndex({ frame: 12, fps: 24, cycleFps: 4, frameCount: 2 }), 0);

    const apHtml = renderToStaticMarkup(
      createElement(ActionPairFlip, {
        frameSrcs: ["f1_wave_left.png", "f2_wave_right.png"],
        alt: "admiral_wave",
        frame: 6,
        fps: 24,
        cycleFps: 4,
      }) as ReactElement,
    );
    assert.match(apHtml, /data-component="action-pair-flip"/);
    assert.match(apHtml, /data-action-frame-index="1"/);
    assert.match(apHtml, /object-position:center bottom/);

    // 3. DoodleChibiCharacter with single_stride_hop_slide & action_pair modes (zero 2x2 sheets)
    const walkCharHtml = renderToStaticMarkup(
      createElement(DoodleChibiCharacter, {
        character: {
          character_id: "stride_sailor",
          slot: "center",
          facing: "right",
          pose: "side_stride_walk",
          expression: "neutral",
          is_speaking: false,
          props: [],
          image_src: "side_stride_walk.png",
          mini_cycle: {
            kind: "walk_hop_slide",
            mode: "single_stride_hop_slide",
            layout: "2x1",
            frame_count: 2,
            hold_steps: 1,
            hop_height_px: 12,
            slide_distance_px: 80,
          },
        },
        frame: 2,
        localFrame: 2,
        fps: 24,
        animFps: 12,
        mouthShape: "X",
        boxWidth: 320,
        boxHeight: 420,
        displayFont: "Cinzel, serif",
        allowProceduralFallback: false,
        renderProceduralPuppet: () => null,
      }) as ReactElement,
    );
    assert.match(walkCharHtml, /data-walk-hop-slide="true"/);
    assert.match(walkCharHtml, /data-procedural-fallback="false"/);

    // 4. 3-plane raster parallax depth & waist_occlusion_y alignment
    const pack = getStylePack("parchment_doodle_atlas");
    const layout = computeResponsiveLayout({
      aspect: "16:9",
      characters: [
        {
          character_id: "rozhestvensky",
          slot: "center",
          facing: "right",
          pose: "idle",
          expression: "neutral",
          is_speaking: false,
          props: [],
        },
      ],
      camera: PHASE5_HISTORY_PREVIEW_SCENE.timeline[0]!.camera,
      shotProgress: 0.5,
    });
    const sceneHtml = renderToStaticMarkup(
      pack.renderShot({
        scene: PHASE5_HISTORY_PREVIEW_SCENE,
        shot: {
          ...PHASE5_HISTORY_PREVIEW_SCENE.timeline[0]!,
          history_backdrop: undefined,
          wall_map_atlas: undefined,
          history_occlusion_prop: "none",
          waist_occlusion_y: 0.68,
          location_layers: {
            background: "bg_far.png",
            midground: "bg_mid.png",
            foreground: "fg_occlusion.png",
          },
        },
        frame: 12,
        localFrame: 12,
        timeMs: 500,
        shotProgress: 0.5,
        layout,
        brand: {
          primary: HISTORY_PALETTE.brassGold,
          secondary: HISTORY_PALETTE.agedParchment,
          accent: HISTORY_PALETTE.brassGold,
          background: HISTORY_PALETTE.parchmentIvory,
          muted: HISTORY_PALETTE.slateMuted,
          text: HISTORY_PALETTE.agedParchment,
          font_family: "Cinzel",
        },
        lipsyncByCharacter: {},
      }) as ReactElement,
    );
    assert.match(sceneHtml, /data-parallax-layer="background"/);
    assert.match(sceneHtml, /data-parallax-layer="midground"/);
    assert.match(sceneHtml, /data-parallax-layer="foreground"/);
    assert.match(sceneHtml, /data-waist-occlusion-y="0.68"/);
    assert.match(sceneHtml, /data-occlusion-surface-y="0.22"/);
    assert.match(sceneHtml, /data-layer="occlusion-contact-blend"/);
    assert.match(sceneHtml, /object-position:50% bottom/);
    const heroHMatch = sceneHtml.match(/data-character-hero-height="(\d+)"/);
    assert.ok(heroHMatch && Number(heroHMatch[1]) >= 580, "Behind-desk hero must render at ~50-56% of 1080p frame height");

    // 5. 9:16 Shorts waist-occlusion grounding & desk-mounted nameplate (zero floating gap)
    const verticalLayout = computeResponsiveLayout({
      aspect: "9:16",
      characters: [
        {
          character_id: "rozhestvensky",
          slot: "left",
          facing: "right",
          pose: "pointing_command",
          expression: "furious",
          is_speaking: true,
          props: [],
          nameplate: { name: "Adm. Rozhestvensky", rank_badge: "COMMANDER" },
        },
      ],
      camera: PHASE5_HISTORY_PREVIEW_SCENE.timeline[0]!.camera,
      shotProgress: 0,
    });
    const vHtml = renderToStaticMarkup(
      pack.renderShot({
        scene: PHASE5_HISTORY_PREVIEW_SCENE,
        shot: {
          ...PHASE5_HISTORY_PREVIEW_SCENE.timeline[0]!,
          waist_occlusion_y: 0.74,
          history_occlusion_prop: "map_table",
        },
        frame: 0,
        localFrame: 0,
        timeMs: 0,
        shotProgress: 0,
        layout: verticalLayout,
        brand: {
          primary: HISTORY_PALETTE.brassGold,
          secondary: HISTORY_PALETTE.agedParchment,
          accent: HISTORY_PALETTE.brassGold,
          background: HISTORY_PALETTE.parchmentIvory,
          muted: HISTORY_PALETTE.slateMuted,
          text: HISTORY_PALETTE.agedParchment,
          font_family: "Cinzel",
        },
        lipsyncByCharacter: {},
      }) as ReactElement,
    );
    const shiftMatch = vHtml.match(/data-character-occlusion-shift="(\d+)"/);
    assert.ok(shiftMatch, "9:16 character wrapper must emit data-character-occlusion-shift");
    const shiftPx = Number(shiftMatch![1]);
    assert.ok(shiftPx > 250, `Expected positive 9:16 grounding shift > 250px to reach desk at y=1421, got ${shiftPx}px`);
    assert.match(vHtml, /data-nameplate-anchored-to="foreground-occlusion"/);
    assert.match(vHtml, /data-nameplate-top-y="1459"/);

    // 6. FakeChatGag focused desktop card & upscaled typography
    const chatHtml = renderToStaticMarkup(
      createElement(FakeChatGag, {
        width: 1920,
        height: 1080,
        localMs: 1000,
        frame: 24,
        fps: 24,
        isVertical: false,
        displayFont: "Cinzel, serif",
        bodyFont: "Oswald, sans-serif",
        spec: {
          kind: "fake_chat",
          channel_name: "north-sea-ops",
          messages: [
            { sender: "Kamchatka", text: "Sir, do you see torpedo boats?", side: "left", appear_at_ms: 0 },
          ],
          typing_sender: "British Trawler",
        },
      }) as ReactElement,
    );
    assert.match(chatHtml, /data-card-layout="desktop_focused"/);
    assert.match(chatHtml, /font-size:34px/);
    assert.match(chatHtml, /font-size:38px/);
  });

  it("supports whole-scene flat-stage beat stepping, 9:16 focal_x safety, and bottom occlusion clip mask", () => {
    const pack = getStylePack("parchment_doodle_atlas");
    const verticalLayout = computeResponsiveLayout({
      aspect: "9:16",
      characters: [],
      camera: PHASE5_HISTORY_PREVIEW_SCENE.timeline[0]!.camera,
      shotProgress: 0.5,
    });
    const baseBeatShot = {
      ...PHASE5_HISTORY_PREVIEW_SCENE.timeline[0]!,
      characters: [],
      history_backdrop: undefined,
      wall_map_atlas: undefined,
      history_occlusion_prop: "none" as const,
      location_layers: undefined,
      whole_scene_plate: true,
      scene_focal_x: 0.35,
      beat_frames: [
        { at_ms: 0, image_src: "scenes/sc01/base_reference.png", focal_x: 0.3 },
        { at_ms: 1000, image_src: "scenes/sc01/beats/beat_shock.png", focal_x: 0.72, zoom_boost: 0.06, shake_px: 10 },
      ],
    };
    const brand = {
      primary: HISTORY_PALETTE.brassGold,
      secondary: HISTORY_PALETTE.agedParchment,
      accent: HISTORY_PALETTE.brassGold,
      background: HISTORY_PALETTE.parchmentIvory,
      muted: HISTORY_PALETTE.slateMuted,
      text: HISTORY_PALETTE.agedParchment,
      font_family: "Cinzel",
    };

    const htmlBase = renderToStaticMarkup(
      pack.renderShot({
        scene: PHASE5_HISTORY_PREVIEW_SCENE,
        shot: baseBeatShot,
        frame: 6,
        localFrame: 6,
        timeMs: 250,
        shotProgress: 0.1,
        layout: verticalLayout,
        brand,
        lipsyncByCharacter: {},
      }) as ReactElement,
    );
    assert.match(htmlBase, /data-whole-scene-plate="true"/);
    assert.match(htmlBase, /data-active-beat-src="scenes\/sc01\/base_reference\.png"/);
    assert.match(htmlBase, /data-scene-focal-x="0\.30"/);
    assert.match(htmlBase, /object-position:30% 48%/);
    assert.doesNotMatch(htmlBase, /data-layer="backdrop-vignette"/);

    const htmlShock = renderToStaticMarkup(
      pack.renderShot({
        scene: PHASE5_HISTORY_PREVIEW_SCENE,
        shot: baseBeatShot,
        frame: 26,
        localFrame: 26,
        timeMs: 1083,
        shotProgress: 0.5,
        layout: verticalLayout,
        brand,
        lipsyncByCharacter: {},
      }) as ReactElement,
    );
    assert.match(htmlShock, /data-active-beat-src="scenes\/sc01\/beats\/beat_shock\.png"/);
    assert.match(htmlShock, /data-scene-focal-x="0\.72"/);
    assert.match(htmlShock, /object-position:72% 48%/);

    // Solid bottom-edge foreground barrier clipPath mask prevents dangling boots underneath
    const barrierLayout = computeResponsiveLayout({
      aspect: "16:9",
      characters: [
        {
          character_id: "rozhestvensky",
          slot: "center",
          facing: "right",
          pose: "idle",
          expression: "neutral",
          is_speaking: false,
          props: [],
        },
      ],
      camera: PHASE5_HISTORY_PREVIEW_SCENE.timeline[0]!.camera,
      shotProgress: 0.5,
    });
    const htmlBarrier = renderToStaticMarkup(
      pack.renderShot({
        scene: PHASE5_HISTORY_PREVIEW_SCENE,
        shot: {
          ...PHASE5_HISTORY_PREVIEW_SCENE.timeline[0]!,
          history_backdrop: undefined,
          wall_map_atlas: undefined,
          history_occlusion_prop: "none",
          waist_occlusion_y: 0.68,
          occlusion_surface_y: 0.18,
          clip_below_occlusion: true,
          location_layers: {
            background: "bg_far.png",
            foreground: "fg_counter.png",
          },
        },
        frame: 12,
        localFrame: 12,
        timeMs: 500,
        shotProgress: 0.5,
        layout: barrierLayout,
        brand,
        lipsyncByCharacter: {},
      }) as ReactElement,
    );
    assert.match(htmlBarrier, /data-occlusion-bottom-clip="346"/);
    assert.match(htmlBarrier, /clip-path:inset\(0 0 346px 0\)/);
  });

  it("renders CinematicSeriesOutro in 16:9 and 9:16 with zero end-card boxes and passes verifyScene", () => {
    const outroSpec = {
      eyebrow: "TO BE CONTINUED · PART II",
      next_episode_title: "EPISODE 2: EUROPE GOES TO WAR",
      teaser_line: "Next: How a blank check and a railway timetable lit the continent on fire.",
      continue_cta: "Continue the World War I Series",
      plate_image_src: "scenes/s05_outro_horizon/base_reference.png",
      zoom_from: 1.0,
      zoom_to: 1.05,
      letterbox: true,
      fade_out_ms: 900,
    };
    const beatFrames = [
      { at_ms: 0, image_src: "scenes/s05_outro_horizon/base_reference.png" },
      { at_ms: 3500, image_src: "scenes/s05_outro_horizon/beats/sky_flare_glow.png" },
    ];

    // Direct 16:9 render (mid-point after beat swap, with letterbox mattes and zoom between 1.0 and 1.05)
    const html16 = renderToStaticMarkup(
      createElement(CinematicSeriesOutro, {
        spec: outroSpec,
        width: 1920,
        height: 1080,
        localMs: 4000,
        shotDurationMs: 8000,
        frame: 96,
        fps: 24,
        isVertical: false,
        displayFont: "Cinzel, serif",
        bodyFont: "Oswald, sans-serif",
        beatFrames,
      }),
    );
    assert.match(html16, /data-component="cinematic-series-outro"/);
    assert.match(html16, /data-aspect="16:9"/);
    assert.match(html16, /data-endcard-boxes="none"/);
    assert.match(html16, /data-active-plate-src="scenes\/s05_outro_horizon\/beats\/sky_flare_glow\.png"/);
    assert.match(html16, /data-layer="series-outro-letterbox-top"/);
    assert.match(html16, /data-layer="series-outro-letterbox-bottom"/);
    assert.match(html16, /data-zoom-scale="1\.0250"/);
    assert.match(html16, /EPISODE 2: EUROPE GOES TO WAR/);
    assert.match(html16, /TO BE CONTINUED/);
    // Zero fake YouTube end-card boxes or subscribe buttons
    assert.doesNotMatch(html16, /youtube-next-video-box|youtube-subscribe-circle|outro-end-screen/i);
    assert.doesNotMatch(html16, /\bsubscribe\b/i);

    // Direct 9:16 render (full-bleed theatrical gradient veil, ZERO letterbox bars)
    const html9 = renderToStaticMarkup(
      createElement(CinematicSeriesOutro, {
        spec: outroSpec,
        width: 1080,
        height: 1920,
        localMs: 2000,
        shotDurationMs: 8000,
        frame: 48,
        fps: 24,
        isVertical: true,
        displayFont: "Cinzel, serif",
        bodyFont: "Oswald, sans-serif",
        beatFrames,
      }),
    );
    assert.match(html9, /data-aspect="9:16"/);
    assert.match(html9, /data-letterbox-bar-px="0"/);
    assert.doesNotMatch(html9, /data-layer="series-outro-letterbox-top"/);
    assert.match(html9, /data-layer="series-outro-veil"/);
    assert.doesNotMatch(html9, /youtube-next-video-box|youtube-subscribe-circle|outro-end-screen/i);

    // Wired cleanly through parchment_doodle_atlas style pack
    const pack = getStylePack("parchment_doodle_atlas");
    const layout16 = computeResponsiveLayout({
      aspect: "16:9",
      characters: [],
      camera: { shot_type: "wide", zoom: 1.0, pan_x: 0, pan_y: 0, shake: 0, transition: "fade_black", transition_duration_ms: 400 },
      shotProgress: 0.5,
    });
    const packedHtml = renderToStaticMarkup(
      pack.renderShot({
        scene: PHASE5_HISTORY_PREVIEW_SCENE,
        shot: {
          shot_id: "outro_test_shot",
          start_ms: 0,
          end_ms: 8000,
          camera: { shot_type: "wide", zoom: 1.0, pan_x: 0, pan_y: 0, shake: 0, transition: "fade_black", transition_duration_ms: 400 },
          location_id: "s05_outro_horizon",
          location_variant: "default",
          whole_scene_plate: true,
          beat_frames: beatFrames,
          characters: [],
          props: [],
          sfx_cues: [],
          visual_intent: "Close Episode 1 with a serialized teaser for Episode 2",
          series_outro: outroSpec,
        },
        frame: 96,
        localFrame: 96,
        timeMs: 4000,
        shotProgress: 0.5,
        layout: layout16,
        brand: {
          primary: HISTORY_PALETTE.brassGold,
          secondary: HISTORY_PALETTE.agedParchment,
          accent: HISTORY_PALETTE.brassGold,
          background: HISTORY_PALETTE.parchmentIvory,
          muted: HISTORY_PALETTE.slateMuted,
          text: HISTORY_PALETTE.agedParchment,
          font_family: "Cinzel",
        },
        lipsyncByCharacter: {},
      }) as ReactElement,
    );
    assert.match(packedHtml, /data-component="cinematic-series-outro"/);
    assert.doesNotMatch(packedHtml, /data-layer="backdrop-vignette"/);

    // verifyScene passes cleanly on a valid series_outro shot, and fails on low contrast or leaked TTS tags
    const miniValidScene = {
      schema_version: "2.0.0" as const,
      episode_id: "outro_verify_test",
      category: "history",
      world_tag: "ww1_1914",
      era_year: 1914,
      allow_procedural_fallback: true,
      title: "Outro Test",
      language: "en" as const,
      style_pack: "parchment_doodle_atlas",
      lip_sync_mode: "rhubarb_mouth_flaps" as const,
      fps: 24,
      anim_fps: 12,
      timeline: [
        {
          shot_id: "s1",
          start_ms: 0,
          end_ms: 4000,
          camera: { shot_type: "medium" as const, zoom: 1.0, pan_x: 0, pan_y: 0, shake: 0, transition: "cut" as const, transition_duration_ms: 0 },
          location_id: "s05_outro_horizon",
          location_variant: "default",
          history_backdrop: "parchment_stage" as const,
          characters: [],
          props: [],
          sfx_cues: [],
          visual_intent: "Establish horizon dusk before outro",
        },
        {
          shot_id: "s2_outro",
          start_ms: 4000,
          end_ms: 12000,
          camera: { shot_type: "wide" as const, zoom: 1.0, pan_x: 0, pan_y: 0, shake: 0, transition: "crossfade" as const, transition_duration_ms: 400 },
          location_id: "s05_outro_horizon",
          location_variant: "default",
          whole_scene_plate: true,
          beat_frames: beatFrames,
          characters: [],
          props: [],
          sfx_cues: [],
          visual_intent: "Serialized documentary teaser outro for Episode 2",
          series_outro: outroSpec,
        },
      ],
    };
    const okRes = verifyScene(miniValidScene, { baseDir: REPO_ROOT });
    assert.equal(okRes.valid, true, `Expected valid outro scene, got: ${okRes.errors.join("; ")}`);

    const badRes = verifyScene(
      {
        ...miniValidScene,
        timeline: [
          miniValidScene.timeline[0]!,
          {
            ...miniValidScene.timeline[1]!,
            series_outro: {
              ...outroSpec,
              accent_color: "#2A2420",
              teaser_line: "[WHISPER] Next episode drops soon.",
            },
          },
        ],
      },
      { baseDir: REPO_ROOT },
    );
    assert.equal(badRes.valid, false);
    assert.ok(badRes.errors.some((e) => /WCAG contrast violation.*series_outro\.accent_color/.test(e)));
    assert.ok(badRes.errors.some((e) => /series_outro\.teaser_line: leaked TTS\/direction tag/.test(e)));
  });
});
