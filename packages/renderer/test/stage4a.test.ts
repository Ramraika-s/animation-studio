import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEFAULT_VINTAGE_ATLAS_SPEC,
  VintageAtlasMap,
  createAtlasProjection,
  interpolateAtlasView,
  isPointOnLand,
  validateAtlasRoutePhysics,
} from "../src/index.js";
import {
  computeContrastRatio,
  lintDiegeticText,
  verifyScene as verifySceneNode,
} from "../src/scene/verify.js";
import {
  composeThreeFrameContactStrip,
  computeThreeFrameStripIndices,
} from "../src/render/motion-strip.js";
import {
  VlmCritiqueParseError,
  parseVlmCritiqueResponse,
  runLocalVlmCritique,
  type SpawnedProcessLike,
} from "../src/render/vlm-critic.js";

function makeColorPng(outPath: string, width: number, height: number, hexColor: string): void {
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-f",
      "lavfi",
      "-i",
      `color=c=${hexColor}:s=${width}x${height}:d=1`,
      "-frames:v",
      "1",
      "-update",
      "1",
      outPath,
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
}

function makeHistoryAtlasScene(override?: Partial<Record<string, unknown>>) {
  return {
    schema_version: "2.0.0",
    episode_id: "hist_stage4a_test",
    category: "history",
    title: "Baltic Fleet Map Test",
    language: "en",
    style_pack: "parchment_doodle_atlas",
    lip_sync_mode: "rhubarb_mouth_flaps",
    world_tag: "imperial_1904",
    era_year: 1904,
    fps: 24,
    anim_fps: 12,
    timeline: [
      {
        shot_id: "atlas_01",
        start_ms: 0,
        end_ms: 6000,
        camera: { shot_type: "map_view", zoom: 1, pan_x: 0, pan_y: 0, shake: 0, transition: "cut", transition_duration_ms: 0 },
        location_id: "world_atlas",
        location_variant: "default",
        vintage_atlas: DEFAULT_VINTAGE_ATLAS_SPEC,
        characters: [],
        props: [] as string[],
        sfx_cues: [],
        visual_intent: "Show the Baltic Fleet sea route from the North Sea around Africa to Tsushima.",
      },
      {
        shot_id: "atlas_02",
        start_ms: 6000,
        end_ms: 12000,
        camera: { shot_type: "closeup", zoom: 1.4, pan_x: 0.2, pan_y: 0, shake: 0, transition: "whip_pan", transition_duration_ms: 250 },
        location_id: "world_atlas",
        location_variant: "default",
        vintage_atlas: {
          ...DEFAULT_VINTAGE_ATLAS_SPEC,
          projection: "mercator",
        },
        characters: [],
        props: [] as string[],
        sfx_cues: [],
        visual_intent: "Zoom toward the Tsushima Strait for the decisive battle reveal.",
      },
    ],
    shorts_clips: [],
    chapters: [{ title: "Departure", start_ms: 0 }],
    srt_paths: [],
    character_bibles: {},
    location_bibles: {},
    ...override,
  };
}

describe("Phase 4 Stage 4A: d3-geo Vintage Atlas, verify:scene v2, 3-frame strips & local VLM critic", () => {
  it("validates offline d3-geo land detection, route physics, projections, interpolation & SSR SVG", () => {
    // 1. Offline d3.geoContains landmass checks
    assert.equal(isPointOnLand([-0.12, 51.5]), true, "London must be on land");
    assert.equal(isPointOnLand([37.6, 55.75]), true, "Moscow must be on land");
    assert.equal(isPointOnLand([3.0, 56.0]), false, "North Sea must be water");
    assert.equal(isPointOnLand([-30.0, 20.0]), false, "Mid-Atlantic must be water");
    assert.equal(isPointOnLand([129.6, 34.4]), false, "Tsushima Strait must be water");

    // 2. Default Baltic Fleet naval route passes physics with zero land hits
    const validSea = validateAtlasRoutePhysics(DEFAULT_VINTAGE_ATLAS_SPEC.routes[0]!);
    assert.equal(validSea.valid, true, validSea.violations.map((v) => v.message).join("\n"));
    assert.ok(validSea.checkedSamples > 100);

    // 3. Deliberate ship-over-land route MUST fail unless tagged portage/canal/landing
    const shipOverLand = validateAtlasRoutePhysics({
      id: "bad_land_ship",
      mode: "naval",
      tags: [],
      waypoints: [
        [2.0, 51.0],
        [37.6, 55.75], // Moscow!
        [129.6, 34.4],
      ],
      color: "#B83B3B",
      stroke_width: 4,
      dash_pattern: "12 8",
      start_progress: 0,
      end_progress: 1,
    });
    assert.equal(shipOverLand.valid, false);
    assert.ok(shipOverLand.violations.some((v) => /crosses dry land/i.test(v.message)));

    const canalExempt = validateAtlasRoutePhysics({
      id: "suez_canal",
      mode: "naval",
      tags: ["canal"],
      waypoints: [
        [32.3, 31.2],
        [32.5, 29.9],
      ],
      color: "#E8B86D",
      stroke_width: 4,
      dash_pattern: "12 8",
      start_progress: 0,
      end_progress: 1,
    });
    assert.equal(canalExempt.valid, true);

    // 4. Land army crossing Atlantic Ocean fails unless tagged amphibious/crossing
    const armyInOcean = validateAtlasRoutePhysics({
      id: "army_swim",
      mode: "land",
      tags: [],
      waypoints: [
        [-9.0, 38.7],
        [-74.0, 40.7],
      ],
      color: "#B83B3B",
      stroke_width: 4,
      dash_pattern: "12 8",
      start_progress: 0,
      end_progress: 1,
    });
    assert.equal(armyInOcean.valid, false);
    assert.ok(armyInOcean.violations.some((v) => /crosses open water/i.test(v.message)));

    // 5. All 3 projections project view center cleanly to [w/2, h/2] with zero NaNs
    for (const projection of ["natural_earth", "mercator", "orthographic"] as const) {
      for (const dims of [
        { width: 1920, height: 1080, isVertical: false },
        { width: 1080, height: 1920, isVertical: true },
      ]) {
        const view = { center: [20, 15] as [number, number], zoom: 1.4 };
        const proj = createAtlasProjection({ projection, width: dims.width, height: dims.height, view, isVertical: dims.isVertical });
        const pt = proj(view.center);
        assert.ok(pt && Number.isFinite(pt[0]) && Number.isFinite(pt[1]));
        assert.ok(Math.abs(pt[0] - dims.width / 2) < 1.5, `${projection} center X drifted: ${pt[0]}`);
        assert.ok(Math.abs(pt[1] - dims.height / 2) < 1.5, `${projection} center Y drifted: ${pt[1]}`);
      }
    }

    // 6. Smooth view interpolation endpoints match from/to cleanly
    const vStart = interpolateAtlasView({ center: [0, 20], zoom: 1 }, { center: [60, 0], zoom: 2 }, 0);
    const vMid = interpolateAtlasView({ center: [0, 20], zoom: 1 }, { center: [60, 0], zoom: 2 }, 0.5);
    const vEnd = interpolateAtlasView({ center: [0, 20], zoom: 1 }, { center: [60, 0], zoom: 2 }, 1);
    assert.equal(vStart.zoom, 1);
    assert.ok(vMid.zoom > 1.3 && vMid.zoom < 1.5);
    assert.equal(vEnd.zoom, 2);

    // 7. SSR render produces valid SVG with graticule, stroke-dashoffset, pins, compass & unique IDs
    const html = renderToStaticMarkup(
      createElement(VintageAtlasMap, {
        spec: DEFAULT_VINTAGE_ATLAS_SPEC,
        width: 1920,
        height: 1080,
        progress: 0.65,
        uid: "ssr_atlas_test",
      }) as ReactElement,
    );
    assert.match(html, /data-component="vintage-atlas-map"/);
    assert.match(html, /stroke-dashoffset/);
    assert.match(html, /data-layer="atlas-compass"/);
    assert.match(html, /data-pin-id="tsushima"/);
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!);
    assert.equal(new Set(ids).size, ids.length, `duplicate SVG IDs: ${ids.join(", ")}`);
  });

  it("enforces all verify:scene v2 QA gates (physics, contrast, text lint, holds, continuity, world_tag & PNG scrub)", () => {
    const okScene = makeHistoryAtlasScene();
    const okRes = verifySceneNode(okScene);
    assert.equal(okRes.valid, true, okRes.errors.join("\n"));

    // Contrast & diegetic text helpers
    assert.ok((computeContrastRatio("#F5EAD4", "#1C2522") ?? 0) > 10);
    assert.ok((computeContrastRatio("#2A2A2A", "#1C1C1C") ?? 99) < 4.5);
    assert.ok(lintDiegeticText("Fleet <laugh> crossingtheir sea.").length >= 2);
    assert.ok(lintDiegeticText("[BEAT 0.4s] Wait!Here").length >= 2);

    // 1. Ship-over-land in vintage_atlas
    const badAtlas = structuredClone(okScene);
    badAtlas.timeline[0]!.vintage_atlas!.routes[0]!.waypoints = [
      [2.0, 51.0],
      [37.6, 55.75],
      [129.6, 34.4],
    ];
    assert.ok(verifySceneNode(badAtlas).errors.some((e) => /crosses dry land/i.test(e)));

    // 2. Dark-on-dark WCAG contrast + watermark collision + TTS tag + crushed word
    const badUi = structuredClone(okScene);
    (badUi.timeline[0] as Record<string, unknown>).ui_overlays = [
      {
        id: "dark_badge",
        text: "Fleet <laugh> crossingtheir path",
        fg_color: "#2E2E2E",
        bg_color: "#1C1C1C",
        aspect: "9:16",
        box: { x: 70, y: 185, width: 200, height: 60 },
      },
    ];
    const uiRes = verifySceneNode(badUi);
    assert.ok(uiRes.errors.some((e) => /WCAG contrast violation/i.test(e)));
    assert.ok(uiRes.errors.some((e) => /Watermark collision/i.test(e)));
    assert.ok(uiRes.errors.some((e) => /leaked TTS/i.test(e)));
    assert.ok(uiRes.errors.some((e) => /crushed word/i.test(e)));

    // 3. Missing visual_intent & dialogue overflow
    const badTiming = structuredClone(okScene);
    delete (badTiming.timeline[0] as Record<string, unknown>).visual_intent;
    (badTiming.timeline[1] as Record<string, unknown>).dialogue_duration_ms = 9000;
    const timingRes = verifySceneNode(badTiming);
    assert.ok(timingRes.errors.some((e) => /Missing visual_intent/i.test(e)));
    assert.ok(timingRes.errors.some((e) => /Dialogue sync violation/i.test(e)));

    // 4. World-tag anachronism (smartphone inside 1904 battle, vs allowed in cutaway)
    const anach = structuredClone(okScene);
    anach.timeline[0]!.props = ["smartphone"];
    assert.ok(verifySceneNode(anach).errors.some((e) => /World-tag anachronism/i.test(e)));
    anach.timeline[0]!.camera.shot_type = "cutaway";
    assert.equal(verifySceneNode(anach).errors.some((e) => /anachronism/i.test(e)), false);

    // 5. Dark Romance tension_hold (<=7500ms animated PASS vs >7500ms FAIL vs frozen FAIL)
    const drBase = {
      schema_version: "2.0.0",
      episode_id: "dr_hold",
      category: "dark_romance",
      title: "Hold Test",
      language: "en",
      style_pack: "noir_manhwa_cinema",
      lip_sync_mode: "expression_swaps",
      fps: 24,
      anim_fps: 12,
      timeline: [
        {
          shot_id: "dr1",
          start_ms: 0,
          end_ms: 7200,
          camera: { shot_type: "closeup", zoom: 1.2, pan_x: 0, pan_y: 0, shake: 0, transition: "cut", transition_duration_ms: 0 },
          location_id: "hall",
          location_variant: "night",
          hold_mode: "tension_hold",
          atmosphere: { rain: true, dust: false, vignette: 0.4 },
          continuity_state: { wardrobe: "black_suit", outerwear: "coat_on" },
          characters: [],
          props: [],
          sfx_cues: [],
          visual_intent: "Slow tension hold in rainy hall.",
        },
        {
          shot_id: "dr2",
          start_ms: 7200,
          end_ms: 14000,
          camera: { shot_type: "medium", zoom: 1.0, pan_x: 0, pan_y: 0, shake: 0, transition: "crossfade", transition_duration_ms: 300 },
          location_id: "hall",
          location_variant: "night",
          hold_mode: "tension_hold",
          atmosphere: { rain: true, dust: false, vignette: 0.4 },
          continuity_state: { wardrobe: "red_dress", outerwear: "coat_on" },
          characters: [],
          props: [],
          sfx_cues: [],
          visual_intent: "Reverse medium shot continuing confrontation.",
        },
      ],
      shorts_clips: [],
      chapters: [{ title: "Act I", start_ms: 0 }],
      srt_paths: [],
      character_bibles: {},
      location_bibles: {},
    };
    const drContRes = verifySceneNode(drBase);
    assert.ok(drContRes.errors.some((e) => /Continuity violation.*wardrobe/i.test(e)));
    assert.equal(drContRes.errors.some((e) => /tension_hold/i.test(e)), false);

    // scene_break resolves continuity error
    drBase.timeline[1]!.continuity_state = {
      wardrobe: "red_dress",
      outerwear: "coat_on",
      scene_break: true,
    } as never;
    assert.equal(verifySceneNode(drBase).errors.some((e) => /Continuity violation/i.test(e)), false);

    // >7500ms tension_hold fails
    drBase.timeline[0]!.end_ms = 8000;
    drBase.timeline[1]!.start_ms = 8000;
    assert.ok(verifySceneNode(drBase).errors.some((e) => /exceeds 7500ms/i.test(e)));

    // 6. Comedy deadpan_hold & emotion_stage rules
    const comBase = {
      schema_version: "2.0.0",
      episode_id: "com_hold",
      category: "comedy",
      title: "Deadpan",
      language: "hinglish",
      style_pack: "snappy_flat_toon",
      lip_sync_mode: "rhubarb_mouth_flaps",
      fps: 24,
      anim_fps: 12,
      timeline: [
        {
          shot_id: "c1",
          start_ms: 0,
          end_ms: 1800,
          camera: { shot_type: "closeup", zoom: 1.3, pan_x: 0, pan_y: 0, shake: 0, transition: "cut", transition_duration_ms: 0 },
          location_id: "void",
          location_variant: "default",
          backdrop_mode: "emotion_stage",
          hold_mode: "deadpan_hold",
          characters: [],
          props: [],
          sfx_cues: [],
          visual_intent: "Deadpan reaction stare over emotion stage.",
        },
        {
          shot_id: "c2",
          start_ms: 1800,
          end_ms: 5000,
          camera: { shot_type: "wide", zoom: 1.0, pan_x: 0, pan_y: 0, shake: 0, transition: "cut", transition_duration_ms: 0 },
          location_id: "void",
          location_variant: "default",
          backdrop_mode: "emotion_stage",
          hold_mode: "deadpan_hold",
          characters: [],
          props: [],
          sfx_cues: [],
          visual_intent: "Too-long deadpan hold exceeding 2500ms.",
        },
      ],
      shorts_clips: [],
      chapters: [{ title: "Gag", start_ms: 0 }],
      srt_paths: [],
      character_bibles: {},
      location_bibles: {},
    };
    const comRes = verifySceneNode(comBase);
    assert.equal(comRes.errors.some((e) => /c1.*deadpan_hold/i.test(e)), false);
    assert.ok(comRes.errors.some((e) => /c2.*1200–2500ms/i.test(e)));
    assert.equal(comRes.errors.some((e) => /emotion_stage/i.test(e)), false);

    // emotion_stage rejected outside comedy
    const histEmotion = structuredClone(okScene);
    (histEmotion.timeline[0] as Record<string, unknown>).backdrop_mode = "emotion_stage";
    assert.ok(verifySceneNode(histEmotion).errors.some((e) => /emotion_stage is whitelisted ONLY for comedy/i.test(e)));

    // 7. Un-scrubbed PNG metadata chunk detection
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-v2-png-"));
    try {
      const dirtyPng = join(dir, "dirty.png");
      execFileSync(
        "python3",
        [
          "-c",
          [
            "import sys",
            "from PIL import Image, PngImagePlugin",
            "img = Image.new('RGBA', (16, 16), (100, 120, 140, 255))",
            "meta = PngImagePlugin.PngInfo()",
            "meta.add_text('parameters', 'prompt secret')",
            "img.save(sys.argv[1], pnginfo=meta)",
          ].join("\n"),
          dirtyPng,
        ],
      );
      const dirtyScene = structuredClone(okScene);
      (dirtyScene.timeline[0] as Record<string, unknown>).location_image_src = dirtyPng;
      assert.ok(verifySceneNode(dirtyScene, { baseDir: dir }).errors.some((e) => /Un-scrubbed PNG metadata chunks.*tEXt/i.test(e)));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("computes and stitches a labeled, scrubbed 3-frame contact strip PNG", async () => {
    const startMidEnd = computeThreeFrameStripIndices({ totalFrames: 120, fps: 24, mode: "start_mid_end" });
    assert.deepEqual(
      startMidEnd.map((s) => s.frame),
      [0, 59, 119],
    );
    const trio = computeThreeFrameStripIndices({ totalFrames: 120, fps: 24, mode: "transition_trio", centerFrame: 0 });
    assert.deepEqual(
      trio.map((s) => s.frame),
      [0, 0, 1],
    );

    const dir = mkdtempSync(join(tmpdir(), "anim-studio-strip-"));
    try {
      const p1 = join(dir, "f0.png");
      const p2 = join(dir, "f1.png");
      const p3 = join(dir, "f2.png");
      makeColorPng(p1, 640, 360, "0x355563");
      makeColorPng(p2, 640, 360, "0xEFE4CC");
      makeColorPng(p3, 640, 360, "0xB83B3B");

      const stripPath = join(dir, "strip.png");
      const res = await composeThreeFrameContactStrip({
        title: "TEST 3-FRAME STRIP",
        frames: [
          { label: "START", frame: 0, timeSec: 0, imagePath: p1 },
          { label: "MID", frame: 59, timeSec: 2.46, imagePath: p2 },
          { label: "END", frame: 119, timeSec: 4.96, imagePath: p3 },
        ],
        outputPath: stripPath,
        tileWidth: 320,
      });
      assert.equal(existsSync(stripPath), true);
      assert.equal(res.width, 960);
      assert.equal(res.height, 266); // 52 header + 34 label + 180 tile
      assert.ok(res.fileSizeBytes > 500);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("parses VLM JSON critiques strictly and manages mocked llama-server lifecycle cleanly", async () => {
    // 1. Valid fenced JSON response
    const parsed = parseVlmCritiqueResponse(
      '```json\n{"pass": true, "score": 8.5, "defects": [{"severity": "minor", "area": "compass", "description": "slightly small", "fix_hint": "bump radius 4px"}]}\n```',
    );
    assert.equal(parsed.pass, true);
    assert.equal(parsed.score, 8.5);
    assert.equal(parsed.defects.length, 1);

    // 2. Malformed & out-of-range JSON throw diagnostic errors
    assert.throws(() => parseVlmCritiqueResponse("not json at all"), VlmCritiqueParseError);
    assert.throws(
      () => parseVlmCritiqueResponse('{"pass": true, "score": 15, "defects": []}'),
      VlmCritiqueParseError,
    );

    const dir = mkdtempSync(join(tmpdir(), "anim-studio-vlm-"));
    try {
      const samplePng = join(dir, "sample.png");
      makeColorPng(samplePng, 64, 64, "0xEFE4CC");

      // 3. Reuses already-healthy server without spawning
      let calls = 0;
      const server = createServer((req, res) => {
        if (req.url === "/health") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ status: "ok" }));
          return;
        }
        if (req.url === "/v1/chat/completions" && req.method === "POST") {
          calls += 1;
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      pass: true,
                      score: 9,
                      defects: [],
                    }),
                  },
                },
              ],
            }),
          );
          return;
        }
        res.writeHead(404);
        res.end();
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      const addr = server.address();
      assert.ok(addr && typeof addr === "object");
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      try {
        let spawnCalled = false;
        const reused = await runLocalVlmCritique({
          imagePaths: [samplePng],
          baseUrl,
          category: "history",
          spawnFn: () => {
            spawnCalled = true;
            throw new Error("should not spawn");
          },
        });
        assert.equal(spawnCalled, false);
        assert.equal(reused.serverWasReused, true);
        assert.equal(reused.critique.score, 9);
        assert.equal(calls, 1);
      } finally {
        server.close();
      }

      // 4. Spawns server when /health is down and cleans up child in finally even on HTTP 500
      mkdirSync(join(dir, "llama.cpp", "build", "bin"), { recursive: true });
      mkdirSync(join(dir, "models"), { recursive: true });
      const fakeBin = join(dir, "llama.cpp", "build", "bin", "llama-server");
      const fakeModel = join(dir, "models", "m.gguf");
      const fakeMmproj = join(dir, "models", "mm.gguf");
      writeFileSync(fakeBin, "");
      writeFileSync(fakeModel, "");
      writeFileSync(fakeMmproj, "");

      let killedSignal: string | number | undefined;
      let spawnedArgs: string[] = [];
      let spawnedLd = "";
      let healthCount = 0;

      const exitListeners: Array<(...args: unknown[]) => void> = [];
      const fakeChild: SpawnedProcessLike = {
        pid: 4242,
        exitCode: null,
        killed: false,
        once(event, listener) {
          if (event === "exit") exitListeners.push(listener);
        },
        kill(signal) {
          killedSignal = signal;
          fakeChild.killed = true;
          fakeChild.exitCode = 0;
          for (const l of exitListeners) l(0);
          return true;
        },
      };

      await assert.rejects(
        () =>
          runLocalVlmCritique({
            imagePaths: [samplePng],
            workspaceRoot: dir,
            vlmConfig: {
              server_binary: "llama.cpp/build/bin/llama-server",
              model_path: "models/m.gguf",
              mmproj_path: "models/mm.gguf",
              reasoning_budget: 0,
            },
            pollIntervalMs: 5,
            startupTimeoutMs: 500,
            spawnFn: (_cmd, args, opts) => {
              spawnedArgs = args;
              spawnedLd = opts.env.LD_LIBRARY_PATH ?? "";
              return fakeChild;
            },
            fetchFn: async (url) => {
              if (url.endsWith("/health")) {
                healthCount += 1;
                return {
                  ok: healthCount >= 2,
                  status: healthCount >= 2 ? 200 : 503,
                  text: async () => "",
                  json: async () => ({ status: healthCount >= 2 ? "ok" : "loading" }),
                };
              }
              return {
                ok: false,
                status: 500,
                text: async () => "simulated failure",
                json: async () => ({}),
              };
            },
          }),
        /HTTP 500/,
      );

      assert.equal(killedSignal, "SIGTERM", "spawned llama-server must be terminated in finally");
      assert.ok(spawnedArgs.includes("--mmproj"));
      assert.ok(spawnedArgs.includes("--reasoning-budget") && spawnedArgs.includes("0"));
      assert.ok(spawnedLd.includes(join(dir, "llama.cpp", "build", "bin")));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
