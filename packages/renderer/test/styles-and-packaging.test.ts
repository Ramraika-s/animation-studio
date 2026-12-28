import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bundle } from "@remotion/bundler";
import { createCharacterBible, createLocationBible } from "@animation-studio/cloud";
import { createEpisodeLicenseManifest, loadStudioConfig } from "@animation-studio/core";
import {
  AnimatedCaptions,
  BrandChrome,
  EpisodeCompositionContent,
  ThumbnailComposition,
  buildFontLicenseEntries,
  clampThumbnailHeadline,
  computeBrandChromeTiming,
  computeResponsiveLayout,
  computeScaledMouthAnchor,
  getGenreFontSpecs,
  getStylePack,
  hasStylePack,
  registerStylePack,
  sanitizeBrandLabel,
  stylizeCaptionProfanity,
  type EpisodeScene,
} from "../src/index.js";
import {
  INDIC_SPEAK_ATTRIBUTION,
  MAYA2_MIMI_ATTRIBUTION,
  formatYouTubeTimestamp,
  generateYouTubeMetadata,
} from "../src/packaging/metadata.js";
import { buildVaapiFfmpegArgs, reencodeWithVaapi, renderEpisodePipeline } from "../src/render/pipeline.js";
import { stageEpisodePublicAssets, stageGenreFontsIntoPublic } from "../src/render/staging.js";
import {
  SHORT_QA_SAMPLE_POINTS,
  analyzeFrameVariance,
  buildVisualQaSamplePlan,
  composeVisualQaContactSheet,
  computeFileSha256,
  verifyVisualQaReport,
} from "../src/render/visual-qa.js";

const BRAND = {
  primary: "#1A1025",
  secondary: "#7B2D5F",
  accent: "#D4AF37",
  background: "#0E0814",
  text: "#F2E9E4",
  font_family: "Cinzel",
};

function makeTwoShotScene(stylePack: string, lipSyncMode: EpisodeScene["lip_sync_mode"]): EpisodeScene {
  return {
    schema_version: "1.0.0",
    episode_id: "test_ep_01",
    category: stylePack === "noir_manhwa_cinema" ? "dark_romance" : stylePack === "parchment_doodle_atlas" ? "history" : "comedy",
    series_id: "crimson_vows",
    season: 1,
    episode_number: 1,
    title: "The Midnight Contract",
    language: "en",
    style_pack: stylePack,
    lip_sync_mode: lipSyncMode,
    fps: 24,
    anim_fps: 12,
    previously_on: { heading: "Previously on...", summary: "A vow was broken.", duration_ms: 5000 },
    timeline: [
      {
        shot_id: "two_shot_01",
        start_ms: 0,
        end_ms: 102000,
        camera: { shot_type: "two_shot", zoom: 1.0, pan_x: 0, pan_y: 0, shake: 0, transition: "whip_pan", transition_duration_ms: 200 },
        location_id: "penthouse",
        location_variant: "rain",
        characters: [
          {
            character_id: "aria",
            slot: "left",
            facing: "right",
            pose: "talk",
            expression: "shocked",
            is_speaking: true,
            mouth_anchor: { x: 240, y: 310, scale: 1, rotation: 0 },
            props: [],
          },
          {
            character_id: "kael",
            slot: "right",
            facing: "left",
            pose: "idle",
            expression: "deadpan",
            is_speaking: false,
            mouth_anchor: { x: 220, y: 300, scale: 1, rotation: 0 },
            props: [],
          },
        ],
        map_overlay:
          stylePack === "parchment_doodle_atlas"
            ? {
              year_label: "1789",
              stat_callout: "2x Taxes",
              territories: [{ id: "t1", label: "Empire", color: "#E9C46A", path: "M 100 100 L 400 100 L 400 300 Z", highlight_at_progress: 0 }],
              arrows: [{ from: [150, 150], to: [350, 220], color: "#E76F51", label: "March" }],
              pins: [{ x: 350, y: 220, label: "Capital", color: "#E9C46A" }],
            }
            : undefined,
        atmosphere: { rain: true, dust: true, vignette: 0.6 },
        props: [],
        sfx_cues: [],
        cutaway_text: stylePack === "snappy_flat_toon" ? "WAIT A SECOND!" : undefined,
      },
    ],
    shorts_clips: [
      { short_id: "sh1", title: "The Contract", hook_line: "READ IT.", start_ms: 0, end_ms: 40000, reframe_strategy: "vertical_split_screen" },
    ],
    chapters: [
      { title: "Cold Open", start_ms: 0 },
      { title: "The Signature", start_ms: 102000 },
    ],
    srt_paths: ["subtitles/en.srt"],
    licenses_path: "licenses.json",
    character_bibles: {},
    location_bibles: {},
  };
}

describe("style packs, SVG ID uniqueness, asset staging, VA-API safety & packaging", () => {
  it("renders all 3 style packs across 16:9 and 9:16 with unique SVG IDs (zero collisions)", () => {
    assert.equal(hasStylePack("snappy_flat_toon"), true);
    assert.equal(hasStylePack("parchment_doodle_atlas"), true);
    assert.equal(hasStylePack("noir_manhwa_cinema"), true);

    registerStylePack({ id: "test_custom_noir", displayName: "Custom Noir", renderShot: () => null });
    assert.equal(getStylePack("test_custom_noir").displayName, "Custom Noir");

    for (const styleId of ["snappy_flat_toon", "parchment_doodle_atlas", "noir_manhwa_cinema"] as const) {
      const mode = styleId === "noir_manhwa_cinema" ? "motion_comic_cuts" : "rhubarb_mouth_flaps";
      const scene = makeTwoShotScene(styleId, mode);
      const pack = getStylePack(styleId);

      for (const aspect of ["16:9", "9:16"] as const) {
        const strategies =
          aspect === "16:9"
            ? (["active_speaker"] as const)
            : (["active_speaker", "vertical_split_screen", "dramatic_pan"] as const);

        for (const reframeStrategy of strategies) {
          const layout = computeResponsiveLayout({
            aspect,
            characters: scene.timeline[0]!.characters,
            reframeStrategy,
            camera: scene.timeline[0]!.camera,
            shotProgress: 0.4,
          });
          const html = renderToStaticMarkup(
            pack.renderShot({
              scene,
              shot: scene.timeline[0]!,
              frame: 12,
              localFrame: 12,
              timeMs: 500,
              shotProgress: 0.4,
              layout,
              brand: BRAND,
              lipsyncByCharacter: { aria: [{ start: 0, end: 1, value: "D" }] },
            }) as ReactElement,
          );

          // Assert ZERO duplicate SVG/DOM IDs when 2 characters render in the same frame!
          const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!);
          assert.equal(
            new Set(ids).size,
            ids.length,
            `duplicate SVG/DOM IDs in ${styleId} (${aspect}/${reframeStrategy}): ${ids.join(", ")}`,
          );

          if (styleId === "noir_manhwa_cinema") {
            assert.doesNotMatch(html, /data-overlay="anime-mouth-flap"/);
          }
          if (styleId === "parchment_doodle_atlas") {
            assert.match(html, /data-component="animated-svg-map"/);
          }
        }
      }
    }

    // Verify Dark Romance mouth_flaps renders anchored 3-state mouth overlay
    const mfScene = makeTwoShotScene("noir_manhwa_cinema", "mouth_flaps");
    const mfLayout = computeResponsiveLayout({
      aspect: "16:9",
      characters: mfScene.timeline[0]!.characters,
      camera: mfScene.timeline[0]!.camera,
    });
    const mfHtml = renderToStaticMarkup(
      getStylePack("noir_manhwa_cinema").renderShot({
        scene: mfScene,
        shot: mfScene.timeline[0]!,
        frame: 12,
        localFrame: 12,
        timeMs: 500,
        shotProgress: 0.2,
        layout: mfLayout,
        brand: BRAND,
        lipsyncByCharacter: { aria: [{ start: 0, end: 1, value: "D" }] },
      }) as ReactElement,
    );
    assert.match(mfHtml, /data-overlay="anime-mouth-flap"/);
    assert.match(mfHtml, /data-mouth-state="open"/);
  });

  it("stages local assets into publicDir without leaking absolute paths", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-stage-"));
    try {
      const charDir = join(dir, "char_aria");
      const locDir = join(dir, "loc_penthouse");
      const pubDir = join(dir, "public");
      mkdirSync(join(charDir, "expressions"), { recursive: true });
      mkdirSync(join(locDir, "variants"), { recursive: true });
      writeFileSync(join(charDir, "expressions", "shocked.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      writeFileSync(join(locDir, "variants", "rain.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      writeFileSync(join(dir, "master.wav"), Buffer.from("RIFF0000WAVE"));
      writeFileSync(join(dir, "aria_lip.json"), JSON.stringify({ mouth_cues: [{ start: 0, end: 0.5, value: "D" }] }));

      const cb = createCharacterBible({
        characterId: "aria",
        seriesId: "s1",
        name: "Aria",
        stylePrompt: "Webtoon",
        masterSeed: 1,
        mouthAnchor: { x: 250, y: 310, scale: 1, rotation: 0 },
      });
      cb.expressions.shocked!.image_path = "expressions/shocked.png";
      cb.expressions.shocked!.status = "approved";
      writeFileSync(join(charDir, "character.json"), JSON.stringify(cb));

      const lb = createLocationBible({ locationId: "penthouse", seriesId: "s1", name: "Penthouse", stylePrompt: "Penthouse", masterSeed: 2 });
      lb.variants.rain!.image_path = "variants/rain.png";
      lb.variants.rain!.status = "approved";
      writeFileSync(join(locDir, "location.json"), JSON.stringify(lb));

      const scene = makeTwoShotScene("noir_manhwa_cinema", "mouth_flaps");
      scene.audio_master_path = "master.wav";
      scene.character_bibles = { aria: "char_aria/character.json" };
      scene.location_bibles = { penthouse: "loc_penthouse/location.json" };
      scene.timeline[0]!.characters[0]!.lipsync_path = "aria_lip.json";
      delete scene.timeline[0]!.characters[0]!.mouth_anchor;

      const config = loadStudioConfig();
      const staged = stageEpisodePublicAssets({
        scene,
        sceneDir: dir,
        brandProfile: config.categories.dark_romance!.brand_profile,
        publicDir: pubDir,
      });

      assert.equal(staged.audioSrc, "audio/master.wav");
      assert.equal(staged.scene.timeline[0]!.location_image_src, "locations/penthouse/rain.png");
      assert.equal(staged.scene.timeline[0]!.characters[0]!.image_src, "characters/aria/shocked.png");
      assert.deepEqual(staged.scene.timeline[0]!.characters[0]!.mouth_anchor, { x: 250, y: 310, scale: 1, rotation: 0 });
      assert.equal(staged.lipsyncByCharacter.aria?.length, 1);
      assert.equal(existsSync(join(pubDir, "audio/master.wav")), true);
      assert.equal(existsSync(join(pubDir, "characters/aria/shocked.png")), true);
      assert.doesNotMatch(JSON.stringify(staged.scene.timeline[0]!.location_image_src), /^\/tmp|^\/home/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("enforces captions, thumbnails, YouTube chapter rules, render gate & VA-API safety", async () => {
    // Captions: en true, hi/hinglish false
    const pages = [{ text: "Hi", startMs: 0, durationMs: 1000, tokens: [{ text: "Hi", fromMs: 0, toMs: 500 }] }];
    const region = { x: 100, y: 800, width: 800, height: 150 };
    assert.match(
      renderToStaticMarkup(AnimatedCaptions({ aspect: "16:9", flags: { burn_16x9: true, burn_9x16: true }, pages, timeMs: 100, region, fontFamily: "Montserrat", accentColor: "#FFD166" }) as ReactElement),
      /data-overlay="animated-captions"/,
    );
    assert.equal(
      AnimatedCaptions({ aspect: "16:9", flags: { burn_16x9: false, burn_9x16: false }, pages, timeMs: 100, region, fontFamily: "Montserrat", accentColor: "#FFD166" }),
      null,
    );

    // Display-only caption profanity stylizer: case/punctuation/token preservation & zero false positives
    const profanityCases: ReadonlyArray<[string, string]> = [
      ["fuck", "f*ck"],
      ["Fucking", "F*cking"],
      ["FUCKED", "F*CKED"],
      ["bullshit", "bullsh*t"],
      ["Shit", "Sh*t"],
      ["bitch", "b*tch"],
      ["bastard", "b*stard"],
      ["cunt", "c*nt"],
      ["asshole", "a*shole"],
      ["Assholes", "A*sholes"],
      ["motherfucker", "motherf*cker"],
      ["MotherFucker", "MotherF*cker"],
      [" Fucking bullshit, asshole!", " F*cking bullsh*t, a*shole!"],
      // Innocent substrings must NOT be masked
      ["classic assassin scunthorpe shutter mishit account country", "classic assassin scunthorpe shutter mishit account country"],
      // Standard dark/historical/mild vocabulary must remain untouched
      ["kill blood murder war hell damn dead sin", "kill blood murder war hell damn dead sin"],
    ];
    for (const [input, expected] of profanityCases) {
      assert.equal(stylizeCaptionProfanity(input), expected, `stylizeCaptionProfanity(${JSON.stringify(input)})`);
    }

    // SSR burned-in 16:9 & 9:16 captions stylize at display time without mutating pages or token count
    const rawPages = [
      {
        text: "Fucking kill that bastard!",
        startMs: 0,
        durationMs: 2000,
        tokens: [
          { text: "Fucking", fromMs: 0, toMs: 500 },
          { text: " kill", fromMs: 500, toMs: 1000 },
          { text: " that", fromMs: 1000, toMs: 1500 },
          { text: " bastard!", fromMs: 1500, toMs: 2000 },
        ],
      },
    ];
    const snapshotPages = structuredClone(rawPages);
    for (const aspect of ["16:9", "9:16"] as const) {
      const capHtml = renderToStaticMarkup(
        AnimatedCaptions({
          aspect,
          flags: { burn_16x9: true, burn_9x16: true },
          pages: rawPages,
          timeMs: 100,
          region,
          fontFamily: "Montserrat",
          accentColor: "#FFD166",
        }) as ReactElement,
      );
      assert.match(capHtml, /F\*cking/);
      assert.match(capHtml, /b\*stard!/);
      assert.match(capHtml, / kill/);
      assert.doesNotMatch(capHtml, /Fucking|bastard/);
      assert.equal((capHtml.match(/<span\b/g) ?? []).length, rawPages[0]!.tokens.length);
    }
    assert.deepEqual(rawPages, snapshotPages);

    // All 3 Thumbnail variants render real hero SVG/image artwork (zero empty boxes) & clamp headlines
    assert.equal(
      clampThumbnailHeadline("The Most Cursed Naval Voyage in History (Russia's Baltic Fleet, 1904–1905)", 4),
      "The Most Cursed Naval",
    );
    for (const variant of ["dramatic_closeup", "versus_split", "hook_reaction"] as const) {
      const thumbHtml = renderToStaticMarkup(
        createElement(ThumbnailComposition, {
          variant,
          title: "18,000-Mile Disaster",
          hookText: "Lost To Fishermen",
          brand: BRAND,
        }) as ReactElement,
      );
      assert.match(thumbHtml, new RegExp(`data-variant="${variant}"`));
      assert.match(thumbHtml, /data-style-pack="parchment_doodle_atlas"/, `${variant} must render real hero artwork`);
    }

    // Chapter formatting (< 1h MM:SS, >= 1h HH:MM:SS) & strict validation
    assert.equal(formatYouTubeTimestamp(0), "00:00");
    assert.equal(formatYouTubeTimestamp(102_000), "01:42");
    assert.equal(formatYouTubeTimestamp(3_725_000), "01:02:05");

    const config = loadStudioConfig();
    const drBrand = config.categories.dark_romance!.brand_profile;
    const validScene = makeTwoShotScene("noir_manhwa_cinema", "motion_comic_cuts");
    const meta = generateYouTubeMetadata({ scene: validScene, brandProfile: drBrand });
    assert.equal(meta.chapters[0]?.timestamp, "00:00");
    assert.equal(meta.chapters[1]?.timestamp, "01:42");

    // Reject missing 00:00 start chapter & non-monotonic chapters
    assert.throws(
      () => generateYouTubeMetadata({ scene: { ...validScene, chapters: [{ title: "Late", start_ms: 5000 }] }, brandProfile: drBrand }),
      /00:00/,
    );
    assert.throws(
      () =>
        generateYouTubeMetadata({
          scene: {
            ...validScene,
            chapters: [
              { title: "Start", start_ms: 0 },
              { title: "B", start_ms: 30000 },
              { title: "A", start_ms: 20000 },
            ],
          },
          brandProfile: drBrand,
        }),
      /monotonic/i,
    );

    // VA-API args preserve audio losslessly (-c:a copy) and fail cleanly on missing device
    const vaapiArgs = buildVaapiFfmpegArgs("/in.mp4", "/out.mp4");
    assert.ok(vaapiArgs.includes("-c:a") && vaapiArgs.includes("copy"));
    await assert.rejects(
      () => reencodeWithVaapi("/in.mp4", "/out.mp4", "/dev/dri/nonexistent_vaapi_device"),
      /without --vaapi/i,
    );

    // Render pipeline aborts BEFORE bundling on invalid scene
    await assert.rejects(
      () => renderEpisodePipeline({ scenePath: "/nonexistent/scene.json", outputDir: "/tmp/out" }),
      /verify:scene failed/i,
    );
  });

  it("injects Indic-Speak YouTube description attribution ONLY when present in licenses.json", () => {
    const config = loadStudioConfig();
    const comedyBrand = config.categories.comedy!.brand_profile;
    const scene = makeTwoShotScene("snappy_flat_toon", "rhubarb_mouth_flaps");

    // Without Indic-Speak -> attribution MUST be omitted
    const orpheusLic = createEpisodeLicenseManifest({
      episode_id: "ep_no_indic",
      category: "comedy",
      entries: [
        {
          asset_id: "orpheus",
          kind: "voice_model",
          name: "Orpheus 3B",
          provider_or_author: "Canopy Labs",
          license: "Apache-2.0",
          verified_at: "2026-12-27T00:00:00.000Z",
        },
      ],
    });
    const metaWithout = generateYouTubeMetadata({ scene, brandProfile: comedyBrand, licenses: orpheusLic });
    assert.equal(metaWithout.description.includes(INDIC_SPEAK_ATTRIBUTION), false);
    assert.equal(metaWithout.channel_name, "Zero Survival Skills");

    // Empty channel_name still produces clean metadata with zero placeholders
    const emptyMeta = generateYouTubeMetadata({
      scene,
      brandProfile: { ...comedyBrand, channel_name: "" },
      licenses: orpheusLic,
    });
    assert.equal(emptyMeta.channel_name, "");

    // With Indic-Speak -> attribution MUST be appended automatically
    const indicLic = createEpisodeLicenseManifest({
      episode_id: "ep_with_indic",
      category: "comedy",
      entries: [
        {
          asset_id: "indic_speak",
          kind: "voice_model",
          name: "Indic-Speak",
          provider_or_author: "Bodhan AI / AI4Bharat",
          license: "Indic-Open-Model-1.0",
          attribution_required: true,
          attribution_text: INDIC_SPEAK_ATTRIBUTION,
          verified_at: "2026-12-27T00:00:00.000Z",
        },
      ],
    });
    const metaWith = generateYouTubeMetadata({ scene, brandProfile: comedyBrand, licenses: indicLic });
    assert.equal(metaWith.description.includes(INDIC_SPEAK_ATTRIBUTION), true);
    assert.equal(metaWith.description.includes(MAYA2_MIMI_ATTRIBUTION), false);

    // With Maya 2 Native -> CC-BY-4.0 Kyutai Mimi codec credit MUST be appended automatically
    const mayaLic = createEpisodeLicenseManifest({
      episode_id: "ep_with_maya2",
      category: "comedy",
      entries: [
        {
          asset_id: "maya2_native",
          kind: "voice_model",
          name: "Maya 2 Native",
          provider_or_author: "Maya Research",
          license: "Apache-2.0",
          source_url: "https://huggingface.co/maya-research/maya2-native",
          attribution_required: true,
          attribution_text: MAYA2_MIMI_ATTRIBUTION,
          verified_at: "2026-12-27T00:00:00.000Z",
        },
      ],
    });
    const metaWithMaya = generateYouTubeMetadata({ scene, brandProfile: comedyBrand, licenses: mayaLic });
    assert.equal(metaWithMaya.description.includes(MAYA2_MIMI_ATTRIBUTION), true);
    assert.equal(metaWithMaya.description.includes(INDIC_SPEAK_ATTRIBUTION), false);
    assert.equal(metaWithout.description.includes(MAYA2_MIMI_ATTRIBUTION), false);
  });

  it("renders BrandChrome IntroSting + OutroEndScreen cleanly on 16:9 with empty channel_name and omits on 9:16 Shorts", () => {
    assert.equal(sanitizeBrandLabel("", "Episode Title"), "Episode Title");
    assert.equal(sanitizeBrandLabel("PLACEHOLDER_COMEDY_CHANNEL", "Episode Title"), "Episode Title");
    assert.equal(sanitizeBrandLabel("My Channel", "Episode Title"), "Episode Title");
    assert.equal(sanitizeBrandLabel("TBD", "Episode Title"), "Episode Title");

    // 16:9 timing: intro NEVER at 0ms, outro = 10s
    const wideTiming = computeBrandChromeTiming({
      aspect: "16:9",
      totalDurationMs: 120_000,
      introStyle: "cold_open_then_sting",
      introStingDurationSec: 2,
      coldOpenDefaultSec: 8,
      midVideoCta: "subtle_lower_third",
      outroEndScreenSec: 10,
    });
    assert.equal(wideTiming.showIntroSting, true);
    assert.ok(wideTiming.introStartMs >= 5_000);
    assert.equal(wideTiming.showMidVideoCta, true);
    assert.equal(wideTiming.outroDurationMs, 10_000);
    assert.equal(wideTiming.totalCompositionDurationMs, 130_000);

    // 9:16 Shorts timing: ALWAYS 0s intro/CTA/outro
    const shortTiming = computeBrandChromeTiming({
      aspect: "9:16",
      totalDurationMs: 45_000,
      introStyle: "cold_open_then_sting",
      midVideoCta: "subtle_lower_third",
      outroEndScreenSec: 10,
    });
    assert.equal(shortTiming.showIntroSting, false);
    assert.equal(shortTiming.showMidVideoCta, false);
    assert.equal(shortTiming.outroDurationMs, 0);
    assert.equal(shortTiming.totalCompositionDurationMs, 45_000);

    // 16:9 SSR with empty channel_name -> zero placeholder strings, zero burned-in watermark when false
    const introHtml = renderToStaticMarkup(
      createElement(BrandChrome, {
        aspect: "16:9",
        stylePack: "noir_manhwa_cinema",
        channelName: "",
        handle: "@midnight_alibi",
        logoSrc: "brand/logo.png",
        burnWatermark16x9: false,
        title: "The Midnight Contract",
        position: "top_left",
        opacity: 0.3,
        watermarkOpacity: 0.3,
        fontFamily: "Playfair Display",
        primaryColor: "#8B1E2D",
        secondaryColor: "#C8CCD2",
        accentColor: "#8B1E2D",
        backgroundColor: "#070709",
        surfaceColor: "#1C1E22",
        textColor: "#F2F4F7",
        isIntro: true,
        introProgress: 0.5,
        isOutro: true,
        nextEpisodeTease: "The Final Vow",
      }) as ReactElement,
    );
    assert.match(introHtml, /data-overlay="intro-sting"/);
    assert.match(introHtml, /data-overlay="outro-end-screen"/);
    assert.match(introHtml, /data-slot="youtube-next-video-box"/);
    assert.match(introHtml, /data-slot="youtube-subscribe-circle"/);
    assert.match(introHtml, /data-slot="channel-pfp"/);
    assert.match(introHtml, /border-radius:50%/);
    assert.match(introHtml, /object-fit:cover/);
    assert.match(introHtml, /object-position:center/);
    assert.doesNotMatch(introHtml, /data-overlay="brand-watermark"/);
    assert.doesNotMatch(introHtml, /My Channel|PLACEHOLDER_|TBD/i);

    // 9:16 SSR -> strictly omits intro sting, mid-video CTA, and outro end screen;
    // renders subtle ~0.30 opacity top-left circular PFP + @handle watermark when enabled
    const shortWatermarkedHtml = renderToStaticMarkup(
      createElement(BrandChrome, {
        aspect: "9:16",
        stylePack: "noir_manhwa_cinema",
        channelName: "Midnight Alibi",
        handle: "@midnight_alibi",
        logoSrc: "brand/logo.png",
        title: "Short Hook",
        burnWatermark9x16: true,
        watermarkOpacity: 0.3,
        position: "top_left",
        opacity: 0.3,
        fontFamily: "Playfair Display",
        primaryColor: "#8B1E2D",
        secondaryColor: "#C8CCD2",
        accentColor: "#8B1E2D",
        backgroundColor: "#070709",
        textColor: "#F2F4F7",
        isIntro: true,
        isMidVideoCta: true,
        isOutro: true,
      }) as ReactElement,
    );
    assert.match(shortWatermarkedHtml, /data-overlay="brand-watermark"/);
    assert.match(shortWatermarkedHtml, /@midnight_alibi/);
    assert.match(shortWatermarkedHtml, /opacity:0\.3/);
    assert.match(shortWatermarkedHtml, /top:150px;left:60px/);
    assert.match(shortWatermarkedHtml, /border-radius:50%/);
    assert.match(shortWatermarkedHtml, /object-fit:cover/);
    assert.match(shortWatermarkedHtml, /object-position:center/);
    assert.doesNotMatch(shortWatermarkedHtml, /data-overlay="intro-sting"|data-overlay="mid-video-cta"|data-overlay="outro-end-screen"/);

    // 9:16 SSR with burnWatermark9x16: false -> empty markup
    const shortHtml = renderToStaticMarkup(
      createElement(BrandChrome, {
        aspect: "9:16",
        stylePack: "snappy_flat_toon",
        channelName: "",
        title: "Short Hook",
        burnWatermark9x16: false,
        position: "top_left",
        opacity: 0.3,
        fontFamily: "Bangers",
        accentColor: "#9E3E3F",
        isIntro: true,
        isMidVideoCta: true,
        isOutro: true,
      }) as ReactElement,
    );
    assert.equal(shortHtml, "");
  });

  it("gates EpisodeCompositionContent captions OFF by default across all 3 categories (ON with opt-in burn_captions) and stages real branding logos", () => {
    const config = loadStudioConfig();
    const pages = [
      {
        text: "WAIT!",
        startMs: 0,
        durationMs: 2000,
        tokens: [{ text: "WAIT!", fromMs: 0, toMs: 1000 }],
      },
    ];

    const checkCases = [
      { id: "comedy", style: "snappy_flat_toon", mode: "rhubarb_mouth_flaps" as const, expectCaptions: false },
      { id: "history", style: "parchment_doodle_atlas", mode: "rhubarb_mouth_flaps" as const, expectCaptions: false },
      { id: "dark_romance", style: "noir_manhwa_cinema", mode: "expression_swaps" as const, expectCaptions: false },
    ] as const;

    for (const tc of checkCases) {
      const cat = config.categories[tc.id]!;
      const bp = cat.brand_profile;
      const scene = makeTwoShotScene(tc.style, tc.mode);
      for (const aspect of ["16:9", "9:16"] as const) {
        const html = renderToStaticMarkup(
          createElement(EpisodeCompositionContent, {
            frame: 12,
            fps: 24,
            scene,
            aspect,
            brand: {
              channel_name: bp.channel_name,
              handle: bp.handle,
              logo_src: "brand/logo.png",
              watermark_position: bp.watermark.position,
              watermark_opacity: bp.watermark_opacity,
              burn_watermark_16x9: bp.burn_watermark_16x9,
              burn_watermark_9x16: bp.burn_watermark_9x16,
              burn_captions_16x9: bp.burn_captions_16x9,
              burn_captions_9x16: bp.burn_captions_9x16,
              primary: bp.color_palette.primary,
              secondary: bp.color_palette.secondary,
              accent: bp.color_palette.accent,
              background: bp.color_palette.background,
              muted: bp.color_palette.muted,
              surface: bp.color_palette.surface,
              text: bp.color_palette.text,
              font_family: bp.font_family,
            },
            captionFlags: {
              burn_16x9: true,
              burn_9x16: true,
            },
            captionPages: pages,
          }),
        );
        if (tc.expectCaptions) {
          assert.match(html, /data-overlay="animated-captions"/, `${tc.id} ${aspect} must render captions`);
        } else {
          assert.doesNotMatch(html, /data-overlay="animated-captions"/, `${tc.id} ${aspect} must NOT render captions`);
        }
        if (aspect === "9:16") {
          assert.match(html, /data-overlay="brand-watermark"/);
          assert.ok(html.includes(bp.handle));
        } else {
          assert.doesNotMatch(html, /data-overlay="brand-watermark"/);
        }
      }
    }

    // Opt-in --burn-captions override enables captions cleanly without mutating studio_config.json
    const optInScene = makeTwoShotScene("parchment_doodle_atlas", "rhubarb_mouth_flaps");
    const optInBp = config.categories.history!.brand_profile;
    const optInHtml = renderToStaticMarkup(
      createElement(EpisodeCompositionContent, {
        frame: 12,
        fps: 24,
        scene: optInScene,
        aspect: "9:16",
        brand: {
          channel_name: optInBp.channel_name,
          handle: optInBp.handle,
          logo_src: "brand/logo.png",
          watermark_position: optInBp.watermark.position,
          watermark_opacity: optInBp.watermark_opacity,
          burn_watermark_16x9: optInBp.burn_watermark_16x9,
          burn_watermark_9x16: optInBp.burn_watermark_9x16,
          burn_captions_16x9: true,
          burn_captions_9x16: true,
          primary: optInBp.color_palette.primary,
          secondary: optInBp.color_palette.secondary,
          accent: optInBp.color_palette.accent,
          background: optInBp.color_palette.background,
          muted: optInBp.color_palette.muted,
          text: optInBp.color_palette.text,
          font_family: optInBp.font_family,
        },
        captionFlags: { burn_16x9: true, burn_9x16: true },
        captionPages: pages,
      }),
    );
    assert.match(optInHtml, /data-overlay="animated-captions"/);

    // Staging real assets/shared/branding/*.png logos + graceful fallback when missing
    const repoRoot = join(import.meta.dirname, "..", "..", "..");
    const tmp = mkdtempSync(join(tmpdir(), "anim-studio-branding-stage-"));
    try {
      for (const id of ["comedy", "history", "dark_romance"] as const) {
        const bp = config.categories[id]!.brand_profile;
        const pub = join(tmp, id);
        const scene = makeTwoShotScene(
          config.categories[id]!.style_pack,
          id === "dark_romance" ? "motion_comic_cuts" : "rhubarb_mouth_flaps",
        );
        const staged = stageEpisodePublicAssets({
          scene,
          sceneDir: tmp,
          brandProfile: bp,
          publicDir: pub,
          workspaceRoot: repoRoot,
        });
        assert.equal(staged.logoSrc, "brand/logo.png", `${id} should stage real branding PNG`);
        assert.equal(existsSync(join(pub, "brand/logo.png")), true);
      }

      // Missing custom logo_path degrades gracefully without throwing
      const missingPub = join(tmp, "missing");
      const missingStaged = stageEpisodePublicAssets({
        scene: makeTwoShotScene("snappy_flat_toon", "rhubarb_mouth_flaps"),
        sceneDir: tmp,
        brandProfile: {
          ...config.categories.comedy!.brand_profile,
          logo_path: "assets/shared/branding/does-not-exist.png",
          watermark: { path: "assets/shared/branding/does-not-exist.png", position: "top_left", opacity: 0.3 },
        },
        publicDir: missingPub,
        workspaceRoot: repoRoot,
      });
      assert.equal(missingStaged.logoSrc, undefined);
      assert.equal(missingStaged.watermarkSrc, undefined);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("stages offline @fontsource .woff2 fonts, logs SIL-OFL-1.1, and passes @remotion/bundler smoke build", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-fonts-"));
    let serveUrl: string | null = null;
    try {
      for (const pack of ["snappy_flat_toon", "parchment_doodle_atlas", "noir_manhwa_cinema"] as const) {
        const pub = join(dir, pack);
        const staged = stageGenreFontsIntoPublic(pack, pub);
        assert.equal(staged.length, getGenreFontSpecs(pack).length);
        for (const rel of staged) {
          assert.equal(rel.startsWith("fonts/") && rel.endsWith(".woff2"), true);
          assert.equal(existsSync(join(pub, rel)), true);
        }
        const fontLicenses = buildFontLicenseEntries(pack);
        assert.ok(fontLicenses.length > 0);
        assert.ok(fontLicenses.every((e) => e.license === "SIL-OFL-1.1"));
      }

      const entryPoint = join(import.meta.dirname, "..", "src", "index.ts");
      serveUrl = await bundle({
        entryPoint,
        webpackOverride: (currentConfig) => ({
          ...currentConfig,
          resolve: {
            ...currentConfig.resolve,
            extensionAlias: {
              ...(currentConfig.resolve?.extensionAlias ?? {}),
              ".js": [".ts", ".tsx", ".js"],
              ".jsx": [".tsx", ".jsx"],
            },
          },
        }),
      });
      assert.equal(existsSync(serveUrl), true);
    } finally {
      if (serveUrl && existsSync(serveUrl)) {
        rmSync(serveUrl, { recursive: true, force: true });
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("uses episode-absolute timeMs for parchment_doodle_atlas lip-sync when frame is 0 (Short9x16)", () => {
    const baseScene = makeTwoShotScene("parchment_doodle_atlas", "rhubarb_mouth_flaps");
    const speakingShot = {
      ...baseScene.timeline[0]!,
      characters: [
        {
          character_id: "british_skipper",
          slot: "center" as const,
          facing: "right" as const,
          pose: "idle",
          expression: "shocked",
          is_speaking: true,
          props: ["codfish"],
          rig_overrides: { hat: "top_hat" as const, outfit_color: "#8D6E48", ink_color: "#1C2522" },
        },
      ],
    };
    const silentShot = {
      ...speakingShot,
      characters: [{ ...speakingShot.characters[0]!, is_speaking: false }],
    };
    const layout = computeResponsiveLayout({
      aspect: "9:16",
      characters: speakingShot.characters,
      reframeStrategy: "active_speaker",
      camera: speakingShot.camera,
      shotProgress: 0.5,
    });
    const lipsyncByCharacter = {
      british_skipper: [
        { start: 0, end: 259.0, value: "X" as const },
        { start: 259.131, end: 259.271, value: "E" as const },
      ],
    };

    const speakingHtml = renderToStaticMarkup(
      getStylePack("parchment_doodle_atlas").renderShot({
        scene: baseScene,
        shot: speakingShot,
        frame: 0,
        localFrame: 0,
        timeMs: 259_200,
        shotProgress: 0.5,
        layout,
        brand: BRAND,
        lipsyncByCharacter,
      }) as ReactElement,
    );
    assert.match(speakingHtml, /fill="#7B2428"/, "speaking Short9x16 frame=0 at timeMs=259200 must render open 'E' mouth");

    const silentHtml = renderToStaticMarkup(
      getStylePack("parchment_doodle_atlas").renderShot({
        scene: baseScene,
        shot: silentShot,
        frame: 0,
        localFrame: 0,
        timeMs: 259_200,
        shotProgress: 0.5,
        layout,
        brand: BRAND,
        lipsyncByCharacter,
      }) as ReactElement,
    );
    assert.doesNotMatch(silentHtml, /fill="#7B2428"/, "non-speaking puppet must stay closed neutral");
  });

  it("renders continuous Ken Burns drift, visual beat stamps/counters/punch-zooms, and 9:16 subject re-centering in parchment_doodle_atlas", () => {
    const baseScene = makeTwoShotScene("parchment_doodle_atlas", "rhubarb_mouth_flaps");
    const dynamicShot = {
      ...baseScene.timeline[0]!,
      start_ms: 0,
      end_ms: 6000,
      location_image_src: "locations/north_sea.png",
      motion_preset: "ken_burns_in" as const,
      visual_beats: [
        { kind: "stamp" as const, at_ms: 500, duration_ms: 2500, text: "DIRECT HIT", subtext: "OWN CRUISER" },
        { kind: "counter" as const, at_ms: 1500, duration_ms: 3500, text: "SHELLS FIRED", from_value: 0, to_value: 500, unit: "ROUNDS" },
        { kind: "punch_zoom" as const, at_ms: 2000, duration_ms: 400, zoom_boost: 0.14 },
      ],
    };

    const layout = computeResponsiveLayout({
      aspect: "9:16",
      characters: dynamicShot.characters,
      reframeStrategy: "active_speaker",
      camera: dynamicShot.camera,
      shotProgress: 0.1,
    });
    const earlyHtml = renderToStaticMarkup(
      getStylePack("parchment_doodle_atlas").renderShot({
        scene: baseScene,
        shot: dynamicShot,
        frame: 6,
        localFrame: 6,
        timeMs: 600,
        shotProgress: 0.1,
        layout,
        brand: BRAND,
      }) as ReactElement,
    );
    const midHtml = renderToStaticMarkup(
      getStylePack("parchment_doodle_atlas").renderShot({
        scene: baseScene,
        shot: dynamicShot,
        frame: 50,
        localFrame: 50,
        timeMs: 2100,
        shotProgress: 0.85,
        layout,
        brand: BRAND,
      }) as ReactElement,
    );

    assert.match(earlyHtml, /data-layer="ken-burns-bg"/);
    assert.match(earlyHtml, /data-beat-kind="stamp"/);
    assert.match(earlyHtml, /DIRECT HIT/);
    assert.match(midHtml, /data-beat-kind="counter"/);
    assert.match(midHtml, /ROUNDS/);
    assert.match(midHtml, /data-layer="character-stage"/);
    // Background transform changes across shotProgress (continuous Ken Burns drift)
    const earlyBg = earlyHtml.match(/data-layer="ken-burns-bg"[^>]*style="[^"]*transform:([^;"]+)/)?.[1];
    const midBg = midHtml.match(/data-layer="ken-burns-bg"[^>]*style="[^"]*transform:([^;"]+)/)?.[1];
    assert.ok(earlyBg && midBg && earlyBg !== midBg, "Ken Burns background transform must animate over shotProgress");
  });

  it("plans 5-point Visual QA across all 4 Shorts, detects blank vs varied PNGs, composes contact sheet & gates rendering", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "anim-studio-vqa-"));
    try {
      const scene = makeTwoShotScene("parchment_doodle_atlas", "rhubarb_mouth_flaps");
      scene.shorts_clips = [
        { short_id: "short_01", title: "S1", hook_line: "H1", start_ms: 0, end_ms: 35000, reframe_strategy: "active_speaker" },
        { short_id: "short_02", title: "S2", hook_line: "H2", start_ms: 20000, end_ms: 55000, reframe_strategy: "dramatic_pan" },
        { short_id: "short_03", title: "S3", hook_line: "H3", start_ms: 40000, end_ms: 80000, reframe_strategy: "vertical_split_screen" },
        { short_id: "short_04", title: "S4", hook_line: "H4", start_ms: 60000, end_ms: 100000, reframe_strategy: "active_speaker" },
      ];

      const plan = buildVisualQaSamplePlan(scene);
      assert.equal(plan.shortSampleRows.length, 4);
      for (const row of plan.shortSampleRows) {
        assert.equal(row.samples.length, SHORT_QA_SAMPLE_POINTS.length);
        assert.deepEqual(
          row.samples.map((s) => s.fraction),
          [0.02, 0.25, 0.5, 0.75, 0.98],
        );
      }

      // Generate a pure flat black PNG (must fail as blank/low-variance) and a rich testsrc PNG (must pass)
      const blankPng = join(tmp, "blank.png");
      const richPng = join(tmp, "rich.png");
      execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "color=c=0x101414:s=320x180:d=1", "-frames:v", "1", blankPng], { stdio: "ignore" });
      execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc2=s=320x180:d=1", "-frames:v", "1", richPng], { stdio: "ignore" });

      const blankMetrics = await analyzeFrameVariance(blankPng);
      assert.equal(blankMetrics.isBlank, true);
      assert.equal(blankMetrics.isLowVariance, true);

      const richMetrics = await analyzeFrameVariance(richPng);
      assert.equal(richMetrics.isBlank, false);
      assert.equal(richMetrics.isLowVariance, false);

      const sheetOut = join(tmp, "qa_sheet.png");
      await composeVisualQaContactSheet({
        title: "TEST VISUAL QA",
        wideSamples: [{ kind: "16x9", id: "w1", label: "16:9 0%", imagePath: richPng, metrics: richMetrics }],
        thumbnailSamples: [{ kind: "thumbnail", id: "t1", label: "THUMB 1", imagePath: richPng, metrics: richMetrics }],
        shortRows: [
          SHORT_QA_SAMPLE_POINTS.map((pt, i) => ({
            kind: "short_9x16" as const,
            id: `s1_${i}`,
            label: `short_01 ${pt.label}`,
            shortId: "short_01",
            imagePath: richPng,
            metrics: richMetrics,
          })),
        ],
        outputPath: sheetOut,
      });
      assert.equal(existsSync(sheetOut), true);

      // Verify QA report gate: missing -> fail; incomplete Shorts -> fail; complete & matching hash -> pass
      const scenePath = join(tmp, "scene.json");
      const reportPath = join(tmp, "qa_report.json");
      writeFileSync(scenePath, JSON.stringify(scene, null, 2), "utf8");
      assert.equal(verifyVisualQaReport(scenePath, reportPath).valid, false);

      const allShortSamples = scene.shorts_clips.flatMap((clip) =>
        SHORT_QA_SAMPLE_POINTS.map((pt, i) => ({
          kind: "short_9x16" as const,
          id: `${clip.short_id}_${i}`,
          label: `${clip.short_id} ${pt.label}`,
          shortId: clip.short_id,
          imagePath: richPng,
          metrics: richMetrics,
        })),
      );
      writeFileSync(
        reportPath,
        JSON.stringify({
          schema_version: "1.0.0",
          episode_id: scene.episode_id,
          scene_sha256: computeFileSha256(scenePath),
          generated_at: new Date().toISOString(),
          passed: true,
          contact_sheet_path: sheetOut,
          shorts_inspected: scene.shorts_clips.map((c) => c.short_id),
          blank_frames: [],
          low_variance_frames: [],
          duplicate_short_samples: [],
          failure_reasons: [],
          samples: allShortSamples,
        }),
        "utf8",
      );
      const ok = verifyVisualQaReport(scenePath, reportPath);
      assert.equal(ok.valid, true, ok.errors.join("\n"));

      // Mutating scene.json invalidates the QA report hash
      writeFileSync(scenePath, JSON.stringify({ ...scene, title: "Changed Title" }, null, 2), "utf8");
      assert.equal(verifyVisualQaReport(scenePath, reportPath).valid, false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("hardens Dark Romance thumbnails (zero HistoryPuppetSvg fallback), proportional mouth_anchor math, 9:16 cover framing, mirroring, spotlight, visual_beats, fade_black & multi-plane parallax", () => {
    const drBrand = {
      primary: "#8B1E2D",
      secondary: "#C8CCD2",
      accent: "#8B1E2D",
      background: "#070709",
      surface: "#1C1E22",
      text: "#F2F4F7",
      font_family: "Playfair Display",
    };

    // 1. Dark Romance thumbnails MUST throw on missing hero art (never fall back to HistoryPuppetSvg!)
    assert.throws(
      () =>
        renderToStaticMarkup(
          createElement(ThumbnailComposition, {
            variant: "dramatic_closeup",
            title: "Midnight Alibi",
            hookText: "HE NEVER LEFT",
            brand: drBrand,
            stylePack: "noir_manhwa_cinema",
          }) as ReactElement,
        ),
      /primaryCharacterSrc/i,
    );
    assert.throws(
      () =>
        renderToStaticMarkup(
          createElement(ThumbnailComposition, {
            variant: "versus_split",
            title: "Midnight Alibi",
            hookText: "WHO LIES FIRST",
            brand: drBrand,
            stylePack: "noir_manhwa_cinema",
            primaryCharacterSrc: "characters/aria/neutral.png",
          }) as ReactElement,
        ),
      /secondaryCharacterSrc/i,
    );

    // All 3 Dark Romance thumbnail variants render cinematic dark_romance theme with ZERO HistoryPuppetSvg
    for (const variant of ["dramatic_closeup", "versus_split", "hook_reaction"] as const) {
      const html = renderToStaticMarkup(
        createElement(ThumbnailComposition, {
          variant,
          title: "The Velvet Contract (Season 1 Episode 1)",
          hookText: "SIGN IN BLOOD",
          brand: drBrand,
          stylePack: "noir_manhwa_cinema",
          language: "en",
          primaryCharacterSrc: "characters/aria/intense_glare.png",
          secondaryCharacterSrc: "characters/kael/cold_smirk.png",
          backgroundSrc: "locations/penthouse/rain.png",
        }) as ReactElement,
      );
      assert.match(html, /data-thumbnail-theme="dark_romance"/);
      assert.doesNotMatch(html, /parchment_doodle_atlas|rozhestvensky/i);
      assert.match(html, /SIGN IN BLOOD/);
    }

    // 2. Proportional mouth_anchor scaling across 16:9 contain, 9:16 cover, mirroring, and normalized coords
    const contain16x9 = computeScaledMouthAnchor({
      anchor: { x: 384, y: 512, scale: 1, rotation: 4 },
      sourceWidth: 768,
      sourceHeight: 1024,
      boxWidth: 420,
      boxHeight: 640,
      objectFit: "contain",
    });
    assert.equal(contain16x9.x, 210);
    assert.equal(contain16x9.y, 320);
    assert.equal(contain16x9.visible, true);

    const normalizedEquiv = computeScaledMouthAnchor({
      anchor: { x: 0.5, y: 0.5, scale: 1, rotation: 4 },
      sourceWidth: 768,
      sourceHeight: 1024,
      boxWidth: 420,
      boxHeight: 640,
      objectFit: "contain",
    });
    assert.deepEqual(normalizedEquiv, contain16x9);

    const coverSplit9x16 = computeScaledMouthAnchor({
      anchor: { x: 384, y: 384, scale: 1, rotation: 0 },
      sourceWidth: 768,
      sourceHeight: 1024,
      boxWidth: 860,
      boxHeight: 570,
      objectFit: "cover",
      focalX: 0.5,
      focalY: 0.18,
    });
    // scale = 860/768 = 1.1197916..., drawnH = 1146.666..., offsetY = (570 - 1146.666...)*0.18 = -103.8
    // y = -103.8 + 0.375 * 1146.666... = 326.2
    assert.equal(coverSplit9x16.x, 430);
    assert.ok(Math.abs(coverSplit9x16.y - 326.2) < 0.25, `got y=${coverSplit9x16.y}`);

    const mirroredLeft = computeScaledMouthAnchor({
      anchor: { x: 300, y: 512, scale: 1, rotation: 6 },
      sourceWidth: 768,
      sourceHeight: 1024,
      boxWidth: 768,
      boxHeight: 1024,
      objectFit: "contain",
      mirrored: true,
    });
    assert.equal(mirroredLeft.x, 468);
    assert.equal(mirroredLeft.rotation, -6);

    // 3. Renderer: mirroring, spotlighting, 9:16 vertical_split_screen cover, visual_beats, fade_black, multi-plane parallax & zero placeholder boxes
    const drScene = makeTwoShotScene("noir_manhwa_cinema", "mouth_flaps");
    drScene.timeline[0]!.camera.transition = "fade_black";
    drScene.timeline[0]!.camera.transition_duration_ms = 500;
    drScene.timeline[0]!.location_layers = {
      background: "locations/penthouse/rain_bg.png",
      midground: "locations/penthouse/rain_mg.png",
      foreground: "locations/penthouse/rain_fg.png",
    };
    drScene.timeline[0]!.cutaway_text = "THREE HOURS EARLIER";
    drScene.timeline[0]!.visual_beats = [
      { kind: "stamp", at_ms: 0, duration_ms: 3000, text: "ALIBI BROKEN", subtext: "PENTHOUSE 11:42 PM" },
      { kind: "punch_zoom", at_ms: 100, duration_ms: 400, zoom_boost: 0.08 },
    ];
    drScene.timeline[0]!.characters[0]!.image_src = "characters/aria/shocked.png";
    drScene.timeline[0]!.characters[1]!.image_src = "characters/kael/deadpan.png";

    const wideLayout = computeResponsiveLayout({
      aspect: "16:9",
      characters: drScene.timeline[0]!.characters,
      camera: drScene.timeline[0]!.camera,
      shotProgress: 0.3,
    });
    const wideHtml = renderToStaticMarkup(
      getStylePack("noir_manhwa_cinema").renderShot({
        scene: drScene,
        shot: drScene.timeline[0]!,
        frame: 6,
        localFrame: 6,
        timeMs: 250,
        shotProgress: 0.3,
        layout: wideLayout,
        brand: drBrand,
        lipsyncByCharacter: {
          aria: [{ start: 0, end: 1, value: "D" }],
          kael: [{ start: 0, end: 1, value: "D" }],
        },
      }) as ReactElement,
    );
    assert.match(wideHtml, /data-parallax-layer="background"/);
    assert.match(wideHtml, /data-parallax-layer="midground"/);
    assert.match(wideHtml, /data-parallax-layer="foreground"/);
    assert.match(wideHtml, /data-facing="left"/);
    assert.match(wideHtml, /scaleX\(-1\)/);
    assert.match(wideHtml, /data-spotlight="active"/);
    assert.match(wideHtml, /data-spotlight="dimmed"/);
    assert.match(wideHtml, /data-overlay="fade-black"/);
    assert.match(wideHtml, /data-component="cutaway-card"/);
    assert.match(wideHtml, /ALIBI BROKEN/);
    // Speaking character opens mouth, silent character stays closed even if cues exist
    assert.match(wideHtml, /data-mouth-state="open"/);
    assert.match(wideHtml, /data-mouth-state="closed"/);

    // 9:16 vertical_split_screen uses objectFit: "cover" upper-body framing
    const splitLayout = computeResponsiveLayout({
      aspect: "9:16",
      characters: drScene.timeline[0]!.characters,
      reframeStrategy: "vertical_split_screen",
      camera: drScene.timeline[0]!.camera,
      shotProgress: 0.5,
    });
    const splitHtml = renderToStaticMarkup(
      getStylePack("noir_manhwa_cinema").renderShot({
        scene: drScene,
        shot: drScene.timeline[0]!,
        frame: 12,
        localFrame: 12,
        timeMs: 500,
        shotProgress: 0.5,
        layout: splitLayout,
        brand: drBrand,
        lipsyncByCharacter: { aria: [{ start: 0, end: 1, value: "D" }] },
      }) as ReactElement,
    );
    assert.match(splitHtml, /data-object-fit="cover"/);
    assert.match(splitHtml, /object-position:50% 18%/);
  });

  it("offsets parchment_doodle_atlas visual_beats to avoid map banner and split-screen face collisions in 9:16", () => {
    const mapScene = makeTwoShotScene("parchment_doodle_atlas", "rhubarb_mouth_flaps");
    mapScene.timeline[0]!.visual_beats = [
      { kind: "headline", at_ms: 0, duration_ms: 4000, text: "MIDNIGHT IN THE FOG" },
    ];
    const mapLayout = computeResponsiveLayout({
      aspect: "9:16",
      characters: [],
      reframeStrategy: "dramatic_pan",
      camera: mapScene.timeline[0]!.camera,
      shotProgress: 0.25,
    });
    const mapHtml = renderToStaticMarkup(
      getStylePack("parchment_doodle_atlas").renderShot({
        scene: mapScene,
        shot: { ...mapScene.timeline[0]!, characters: [] },
        frame: 6,
        localFrame: 6,
        timeMs: 250,
        shotProgress: 0.25,
        layout: mapLayout,
        brand: BRAND,
      }) as ReactElement,
    );
    const mapBeatTop = mapHtml.match(/data-component="visual-beat-overlay"[^>]*style="[^"]*top:(\d+)px/);
    assert.ok(mapBeatTop, "expected visual-beat-overlay with numeric top style");
    assert.ok(
      Number(mapBeatTop[1]) >= 360,
      `expected 9:16 map visual beat top >= 360px to clear year/stat banners, got ${mapBeatTop[1]}px`,
    );

    const splitScene = makeTwoShotScene("parchment_doodle_atlas", "rhubarb_mouth_flaps");
    splitScene.timeline[0]!.map_overlay = undefined;
    splitScene.timeline[0]!.visual_beats = [
      { kind: "stamp", at_ms: 0, duration_ms: 4000, text: "AND A CROCODILE" },
    ];
    const splitLayout = computeResponsiveLayout({
      aspect: "9:16",
      characters: splitScene.timeline[0]!.characters,
      reframeStrategy: "vertical_split_screen",
      camera: splitScene.timeline[0]!.camera,
      shotProgress: 0.5,
    });
    assert.notEqual(splitLayout.dividerY, null);
    const splitHtml = renderToStaticMarkup(
      getStylePack("parchment_doodle_atlas").renderShot({
        scene: splitScene,
        shot: splitScene.timeline[0]!,
        frame: 12,
        localFrame: 12,
        timeMs: 500,
        shotProgress: 0.5,
        layout: splitLayout,
        brand: BRAND,
      }) as ReactElement,
    );
    const splitBeatTop = splitHtml.match(/data-component="visual-beat-overlay"[^>]*style="[^"]*top:(\d+)px/);
    assert.ok(splitBeatTop, "expected visual-beat-overlay with numeric top style on split screen");
    assert.equal(Number(splitBeatTop[1]), splitLayout.dividerY! - 58);
  });
});
