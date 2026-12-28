import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEFAULT_VINTAGE_ATLAS_SPEC,
  VintageAtlasMap,
  computeAdaptiveWatermarkPalette,
  slicePolylineToFraction,
  validateAtlasRoutePhysics,
} from "../src/index.js";
import { BrandChrome } from "../src/overlays/BrandChrome.js";
import { buildVlmCritiquePayload } from "../src/render/vlm-critic.js";
import { extractMp4TailBleedFrames } from "../src/render/visual-qa.js";
import { computeContrastRatio } from "../src/scene/verify.js";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "..", "..", "..");
const VERIFY_SCENE_CLI = resolve(REPO_ROOT, "packages", "renderer", "src", "scripts", "verify-scene.ts");
const TSX_BIN = resolve(REPO_ROOT, "node_modules", ".bin", "tsx");

describe("Phase 4 Stage 4B: verification sign-off, HUD safe margins, adaptive watermark & tail-bleed QA", () => {
  it("proves verify:scene CLI catches deliberate ship-over-land route and dark-on-dark WCAG contrast badge", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-stage4b-cli-"));
    try {
      // 1. Deliberate ship-over-dry-land route (across continental Europe/Russia)
      const shipOverLandScene = {
        schema_version: "2.0.0",
        episode_id: "stage4b_bad_naval",
        category: "history",
        title: "Bad Naval Route",
        language: "en",
        style_pack: "parchment_doodle_atlas",
        lip_sync_mode: "rhubarb_mouth_flaps",
        world_tag: "imperial_1904",
        era_year: 1904,
        fps: 24,
        anim_fps: 12,
        timeline: [
          {
            shot_id: "bad_ship_shot",
            start_ms: 0,
            end_ms: 6000,
            camera: { shot_type: "map_view", zoom: 1, pan_x: 0, pan_y: 0, shake: 0, transition: "cut", transition_duration_ms: 0 },
            location_id: "world_atlas",
            location_variant: "default",
            vintage_atlas: {
              ...DEFAULT_VINTAGE_ATLAS_SPEC,
              routes: [
                {
                  id: "deliberate_ship_over_land",
                  label: "Bad Fleet",
                  mode: "naval" as const,
                  tags: [] as Array<"portage" | "canal" | "landing" | "amphibious" | "crossing">,
                  waypoints: [
                    [2.0, 51.0],
                    [37.6, 55.75], // Moscow dry land!
                    [129.6, 34.4],
                  ] as Array<[number, number]>,
                  color: "#B83B3B",
                  stroke_width: 4,
                  dash_pattern: "12 8",
                  start_progress: 0,
                  end_progress: 1,
                },
              ],
            },
            characters: [],
            props: [],
            sfx_cues: [],
            visual_intent: "Deliberately invalid naval route crossing Russia.",
          },
          {
            shot_id: "bad_contrast_shot",
            start_ms: 6000,
            end_ms: 12000,
            camera: { shot_type: "closeup", zoom: 1.3, pan_x: 0, pan_y: 0, shake: 0, transition: "cut", transition_duration_ms: 0 },
            location_id: "world_atlas",
            location_variant: "default",
            vintage_atlas: DEFAULT_VINTAGE_ATLAS_SPEC,
            ui_overlays: [
              {
                id: "dark_on_dark_badge",
                text: "UNREADABLE BADGE",
                fg_color: "#262626",
                bg_color: "#1A1A1A",
              },
            ],
            characters: [],
            props: [],
            sfx_cues: [],
            visual_intent: "Deliberately unreadable dark-on-dark badge text.",
          },
        ],
        shorts_clips: [],
        chapters: [{ title: "Test", start_ms: 0 }],
        srt_paths: [],
        character_bibles: {},
        location_bibles: {},
      };

      const badScenePath = join(dir, "bad_stage4b_scene.json");
      writeFileSync(badScenePath, JSON.stringify(shipOverLandScene, null, 2));

      // Direct helper proof
      assert.equal(validateAtlasRoutePhysics(shipOverLandScene.timeline[0]!.vintage_atlas!.routes[0]!).valid, false);
      assert.ok((computeContrastRatio("#262626", "#1A1A1A") ?? 99) < 4.5);

      // Real verify:scene CLI proof
      let exitCode = 0;
      let combined = "";
      try {
        execFileSync(TSX_BIN, [VERIFY_SCENE_CLI, badScenePath], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (err) {
        const e = err as { status?: number; stdout?: string; stderr?: string };
        exitCode = e.status ?? 1;
        combined = `${e.stdout ?? ""}\n${e.stderr ?? ""}`;
      }
      assert.notEqual(exitCode, 0, "verify:scene CLI must fail on ship-over-land + dark-on-dark badge");
      assert.match(combined, /crosses dry land/i);
      assert.match(combined, /WCAG contrast violation/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("pins VintageAtlasMap HUD layer inside safe margins and slices dashed routes cleanly", () => {
    // 1. slicePolylineToFraction returns exact prefix with zero overshoot
    const line = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    const half = slicePolylineToFraction(line, 0.5);
    assert.deepEqual(half, [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]);
    const quarter = slicePolylineToFraction(line, 0.25);
    assert.deepEqual(quarter, [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
    ]);
    assert.equal(slicePolylineToFraction(line, 1).length, 3);

    // 2. Fixed HUD layer stays pinned identically across START/MID/END on 16:9 (>= 5% insets)
    for (const progress of [0, 0.5, 1]) {
      const html = renderToStaticMarkup(
        createElement(VintageAtlasMap, {
          spec: DEFAULT_VINTAGE_ATLAS_SPEC,
          width: 1920,
          height: 1080,
          progress,
          uid: `hud_16x9_${progress}`,
        }) as ReactElement,
      );
      assert.match(html, /data-layer="atlas-hud"/);
      assert.match(html, /data-hud-inset-x="106"/); // 5.5% of 1920
      assert.match(html, /data-hud-inset-top="59"/); // round(5.5% of 1080) >= 5%
      assert.match(html, /data-hud-inset-bottom="59"/);
      assert.match(html, /data-hud-widget="year-badge"/);
      assert.match(html, /data-hud-widget="stat-callout"/);
      assert.match(html, /data-hud-widget="compass"/);
      // Confirm no broken clipPath dash hack remains
      assert.doesNotMatch(html, /route-clip-/);
      const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!);
      assert.equal(new Set(ids).size, ids.length);
    }

    // 3. 9:16 HUD stays inside YouTube Shorts safe zone
    const html9 = renderToStaticMarkup(
      createElement(VintageAtlasMap, {
        spec: DEFAULT_VINTAGE_ATLAS_SPEC,
        width: 1080,
        height: 1920,
        progress: 0.75,
        isVertical: true,
        uid: "hud_9x16",
      }) as ReactElement,
    );
    assert.match(html9, /data-hud-inset-x="76"/);
    assert.match(html9, /data-hud-inset-top="228"/);
    assert.match(html9, /data-hud-inset-bottom="412"/);
  });

  it("switches BrandChrome watermark backing adaptively for light parchment vs dark noir backdrops", () => {
    const light = computeAdaptiveWatermarkPalette("#EFE4CC");
    assert.equal(light.theme, "dark_pill_for_light_bg");
    assert.equal(light.textColor, "#F5EAD4");

    const dark = computeAdaptiveWatermarkPalette("#070709");
    assert.equal(dark.theme, "glass_pill_for_dark_bg");

    const wmHtml = renderToStaticMarkup(
      createElement(BrandChrome, {
        aspect: "9:16",
        stylePack: "parchment_doodle_atlas",
        language: "en",
        channelName: "Buried Timeline",
        handle: "@buriedtimeline_zero",
        burnWatermark9x16: true,
        watermarkOpacity: 0.3,
        position: "top_left",
        opacity: 0.3,
        fontFamily: "Cinzel, Georgia, serif",
        accentColor: "#E8B86D",
        backgroundColor: "#EFE4CC",
        textColor: "#F5EAD4",
      }) as ReactElement,
    );
    assert.match(wmHtml, /data-watermark-theme="dark_pill_for_light_bg"/);
    assert.match(wmHtml, /@buriedtimeline_zero/);
  });

  it("extracts MP4 tail boundary-bleed frames and flags a black-flash tail", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-tail-"));
    try {
      const cleanMp4 = join(dir, "clean.mp4");
      execFileSync(
        "ffmpeg",
        [
          "-y",
          "-f",
          "lavfi",
          "-i",
          "testsrc=size=320x180:rate=24:duration=1",
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          cleanMp4,
        ],
        { stdio: ["ignore", "ignore", "pipe"] },
      );
      const cleanReport = await extractMp4TailBleedFrames(cleanMp4, join(dir, "clean_out"));
      assert.equal(cleanReport.samples.length, 3);
      assert.equal(cleanReport.hasBlankTailBleed, false);

      // Synthetic MP4 with solid black final 0.25s tail flash
      const blackTailMp4 = join(dir, "black_tail.mp4");
      execFileSync(
        "ffmpeg",
        [
          "-y",
          "-f",
          "lavfi",
          "-i",
          "testsrc=size=320x180:rate=24:duration=0.75",
          "-f",
          "lavfi",
          "-i",
          "color=c=black:size=320x180:rate=24:duration=0.25",
          "-filter_complex",
          "[0:v][1:v]concat=n=2:v=1:a=0[v]",
          "-map",
          "[v]",
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          blackTailMp4,
        ],
        { stdio: ["ignore", "ignore", "pipe"] },
      );
      const badReport = await extractMp4TailBleedFrames(blackTailMp4, join(dir, "bad_out"));
      assert.equal(badReport.hasBlankTailBleed, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("includes regional map pan/zoom cinematography guidance in VLM critic rubric", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-rubric-"));
    try {
      const png = join(dir, "t.png");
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
      assert.match(promptText, /NORMAL cinematography, NOT a framing defect/i);
      assert.match(promptText, /compass rose/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
