import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createCharacterBible, createLocationBible } from "@animation-studio/cloud";
import { createEpisodeLicenseManifest } from "@animation-studio/core";
import { verifyScene } from "../src/scene/verify.js";

function makeValidDarkRomanceScene(dir: string) {
  const charDir = join(dir, "char_aria");
  const locDir = join(dir, "loc_penthouse");
  mkdirSync(join(charDir, "expressions"), { recursive: true });
  mkdirSync(join(locDir, "variants"), { recursive: true });

  writeFileSync(join(charDir, "expressions", "neutral.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFileSync(join(locDir, "variants", "rain.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  const charBible = createCharacterBible({
    characterId: "aria",
    seriesId: "crimson",
    name: "Aria",
    stylePrompt: "2.5D webtoon portrait",
    masterSeed: 1,
  });
  charBible.expressions.neutral!.image_path = "expressions/neutral.png";
  charBible.expressions.neutral!.status = "approved";
  writeFileSync(join(charDir, "character.json"), JSON.stringify(charBible));

  const locBible = createLocationBible({
    locationId: "penthouse",
    seriesId: "crimson",
    name: "Penthouse",
    stylePrompt: "Moody penthouse",
    masterSeed: 2,
  });
  locBible.variants.rain!.image_path = "variants/rain.png";
  locBible.variants.rain!.status = "approved";
  writeFileSync(join(locDir, "location.json"), JSON.stringify(locBible));

  const audioLibPath = join(dir, "audio_library.json");
  writeFileSync(
    audioLibPath,
    JSON.stringify({
      schema_version: "1.0.0",
      updated_at: "2026-12-27T00:00:00.000Z",
      tracks: [
        {
          id: "bgm_tense_1",
          relative_path: "bgm/tense/noir.wav",
          kind: "bgm",
          bucket: "tense",
          sha256: "a".repeat(64),
          status: "active",
          duration_sec: 30,
          sample_rate_hz: 48000,
          channels: 2,
          integrated_lufs: -16,
          license: "CC0-1.0",
          tags: ["bgm", "tense"],
          first_seen_at: "2026-12-27T00:00:00.000Z",
          last_synced_at: "2026-12-27T00:00:00.000Z",
        },
        {
          id: "sfx_thunder",
          relative_path: "sfx/weather/thunder.wav",
          kind: "sfx",
          bucket: "weather",
          sha256: "b".repeat(64),
          status: "active",
          duration_sec: 2,
          sample_rate_hz: 48000,
          channels: 2,
          integrated_lufs: -18,
          license: "CC0-1.0",
          tags: ["sfx", "thunder"],
          first_seen_at: "2026-12-27T00:00:00.000Z",
          last_synced_at: "2026-12-27T00:00:00.000Z",
        },
      ],
    }),
  );

  const captionsPath = join(dir, "captions.pages.json");
  writeFileSync(
    captionsPath,
    JSON.stringify({
      schema_version: "1.0.0",
      burn_16x9: false,
      burn_9x16: false,
      export_srt: true,
      combine_tokens_within_ms: 1200,
      break_on_silence_after_ms: 500,
      pages: [],
    }),
  );

  const licensesPath = join(dir, "licenses.json");
  writeFileSync(
    licensesPath,
    JSON.stringify(
      createEpisodeLicenseManifest({
        episode_id: "ep_01",
        category: "dark_romance",
        entries: [
          {
            asset_id: "flux4b",
            kind: "image_model",
            name: "FLUX.2 Klein 4B",
            provider_or_author: "Black Forest Labs",
            license: "Apache-2.0",
            verified_at: "2026-12-27T00:00:00.000Z",
          },
        ],
      }),
    ),
  );

  const scene = {
    schema_version: "1.0.0",
    episode_id: "ep_01",
    category: "dark_romance",
    series_id: "crimson",
    season: 1,
    episode_number: 1,
    title: "Rain on Glass",
    language: "en",
    style_pack: "noir_manhwa_cinema",
    lip_sync_mode: "expression_swaps",
    fps: 24,
    anim_fps: 12,
    timeline: [
      {
        shot_id: "s1",
        start_ms: 0,
        end_ms: 15000,
        camera: { shot_type: "wide", zoom: 1.0, pan_x: 0, pan_y: 0, shake: 0, transition: "cut", transition_duration_ms: 0 },
        location_id: "penthouse",
        location_variant: "rain",
        atmosphere: { rain: true, dust: false, vignette: 0.45 },
        characters: [{ character_id: "aria", slot: "center", facing: "right", pose: "idle", expression: "neutral", is_speaking: true, props: [] }],
        props: [],
        bgm_mood: "tense",
        sfx_cues: [{ sfx_tag: "thunder", offset_ms: 500, gain_db: -4 }],
        visual_intent: "Establish rainy penthouse mood as thunder rolls in.",
      },
      {
        shot_id: "s2",
        start_ms: 15000,
        end_ms: 30000,
        camera: { shot_type: "medium", zoom: 1.15, pan_x: 0, pan_y: 0, shake: 0, transition: "crossfade", transition_duration_ms: 300 },
        location_id: "penthouse",
        location_variant: "rain",
        atmosphere: { rain: true, dust: false, vignette: 0.45 },
        characters: [{ character_id: "aria", slot: "center", facing: "right", pose: "idle", expression: "neutral", is_speaking: true, props: [] }],
        props: [],
        bgm_mood: "tense",
        sfx_cues: [],
        visual_intent: "Tighten to medium shot as Aria delivers her warning.",
      },
      {
        shot_id: "s3",
        start_ms: 30000,
        end_ms: 45000,
        camera: { shot_type: "closeup", zoom: 1.35, pan_x: 0, pan_y: -0.1, shake: 0, transition: "cut", transition_duration_ms: 0 },
        location_id: "penthouse",
        location_variant: "rain",
        atmosphere: { rain: true, dust: false, vignette: 0.45 },
        characters: [{ character_id: "aria", slot: "center", facing: "right", pose: "idle", expression: "neutral", is_speaking: true, props: [] }],
        props: [],
        sfx_cues: [],
        visual_intent: "Hold close-up on Aria realizing the betrayal.",
      },
      {
        shot_id: "s4",
        start_ms: 45000,
        end_ms: 60000,
        camera: { shot_type: "extreme_closeup", zoom: 1.5, pan_x: 0, pan_y: -0.2, shake: 0, transition: "cut", transition_duration_ms: 0 },
        location_id: "penthouse",
        location_variant: "rain",
        atmosphere: { rain: true, dust: false, vignette: 0.45 },
        characters: [{ character_id: "aria", slot: "center", facing: "right", pose: "idle", expression: "neutral", is_speaking: true, props: [] }],
        props: [],
        sfx_cues: [],
        visual_intent: "Extreme close-up on Aria's eyes before cutting to black.",
      },
    ],
    shorts_clips: [
      {
        short_id: "short_01",
        title: "The Glare",
        hook_line: "She knew.",
        start_ms: 15000,
        end_ms: 50000,
        reframe_strategy: "active_speaker",
      },
    ],
    chapters: [{ title: "Cold Open", start_ms: 0 }, { title: "The Reveal", start_ms: 30000 }],
    captions_pages_path: "captions.pages.json",
    srt_paths: [],
    licenses_path: "licenses.json",
    character_bibles: { aria: "char_aria/character.json" },
    location_bibles: { penthouse: "loc_penthouse/location.json" },
  };

  return { scene, audioLibPath, captionsPath, licensesPath, charDir, locDir };
}

describe("EpisodeSceneSchema & verify:scene anti-template + Checkpoint 2 gate", () => {
  it("approves a valid scene with approved assets, >= 3 framing shifts/min, valid Shorts, captions, and licenses", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-scene-ok-"));
    try {
      const { scene, audioLibPath } = makeValidDarkRomanceScene(dir);
      const res = verifyScene(scene, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(res.valid, true, res.errors.join("\n"));
      assert.equal(res.framingShifts, 3);
      assert.equal(res.framingShiftsPerMinute, 3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("enforces Checkpoint 2 approved status and mouth_anchor when lip_sync_mode is mouth_flaps", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-scene-cp2-"));
    try {
      const { scene, audioLibPath, charDir, locDir } = makeValidDarkRomanceScene(dir);

      // 1. mouth_flaps without mouth_anchor must fail
      const noAnchor = { ...scene, lip_sync_mode: "mouth_flaps" as const };
      const noAnchorRes = verifyScene(noAnchor, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(noAnchorRes.valid, false);
      assert.ok(noAnchorRes.errors.some((e) => /mouth_anchor/.test(e)));

      // Adding mouth_anchor to Character Bible satisfies the check
      const charBible = JSON.parse(readFileSync(join(charDir, "character.json"), "utf8")) as Record<string, unknown>;
      charBible.mouth_anchor = { x: 200, y: 300, scale: 1, rotation: 0 };
      writeFileSync(join(charDir, "character.json"), JSON.stringify(charBible));
      const withAnchorRes = verifyScene(noAnchor, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(withAnchorRes.valid, true, withAnchorRes.errors.join("\n"));

      // 2. Unapproved expression ("pending") & location variant ("needs_regen") must fail Checkpoint 2
      const pendingChar = JSON.parse(readFileSync(join(charDir, "character.json"), "utf8")) as {
        expressions: { neutral: { status: string } };
      };
      pendingChar.expressions.neutral.status = "pending";
      writeFileSync(join(charDir, "character.json"), JSON.stringify(pendingChar));

      const regenLoc = JSON.parse(readFileSync(join(locDir, "location.json"), "utf8")) as {
        variants: { rain: { status: string } };
      };
      regenLoc.variants.rain.status = "needs_regen";
      writeFileSync(join(locDir, "location.json"), JSON.stringify(regenLoc));

      const cp2Res = verifyScene(scene, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(cp2Res.valid, false);
      assert.ok(cp2Res.errors.some((e) => /Checkpoint 2.*character.*pending/i.test(e)));
      assert.ok(cp2Res.errors.some((e) => /Checkpoint 2.*location.*needs_regen/i.test(e)));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects overlaps, gaps, missing audio/captions/lipsync, low variety, bad Shorts, caption drift & banned licenses", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-scene-bad-"));
    try {
      const { scene, audioLibPath, captionsPath, licensesPath } = makeValidDarkRomanceScene(dir);

      // Overlapping shots + gap
      const overlapScene = structuredClone(scene);
      overlapScene.timeline[1]!.start_ms = 14000;
      assert.equal(
        verifyScene(overlapScene, { baseDir: dir, audioLibraryPath: audioLibPath }).errors.some((e) => /overlaps/i.test(e)),
        true,
      );
      const gapScene = structuredClone(scene);
      gapScene.timeline[1]!.start_ms = 16000;
      assert.equal(
        verifyScene(gapScene, { baseDir: dir, audioLibraryPath: audioLibPath }).errors.some((e) => /gap/i.test(e)),
        true,
      );

      // Missing audio_master_path, captions_pages_path, lipsync_path
      const missingFiles = structuredClone(scene);
      (missingFiles as Record<string, unknown>).audio_master_path = "missing_master.wav";
      missingFiles.captions_pages_path = "missing_captions.json";
      (missingFiles.timeline[0]!.characters[0] as Record<string, unknown>).lipsync_path = "missing_lip.json";
      const missingRes = verifyScene(missingFiles, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.ok(missingRes.errors.some((e) => /audio_master_path/.test(e)));
      assert.ok(missingRes.errors.some((e) => /captions_pages_path/.test(e)));
      assert.ok(missingRes.errors.some((e) => /lipsync_path/.test(e)));

      // Low camera variety (0 shifts/min)
      const staticScene = {
        ...scene,
        timeline: scene.timeline.map((s) => ({ ...s, camera: { ...s.camera, shot_type: "wide", zoom: 1.0, pan_x: 0, pan_y: 0 } })),
      };
      assert.ok(verifyScene(staticScene, { baseDir: dir, audioLibraryPath: audioLibPath }).errors.some((e) => /Anti-template/i.test(e)));

      // Short < 60s proportional check: 30s with 1 shift = 2/min (fail); 2 shifts = 4/min (pass)
      const short30Fail = {
        ...scene,
        shorts_clips: [],
        timeline: [
          { ...scene.timeline[0]!, start_ms: 0, end_ms: 15000 },
          { ...scene.timeline[1]!, start_ms: 15000, end_ms: 30000 },
        ],
      };
      assert.equal(verifyScene(short30Fail, { baseDir: dir, audioLibraryPath: audioLibPath }).valid, false);
      const short30Pass = {
        ...scene,
        shorts_clips: [],
        timeline: [
          { ...scene.timeline[0]!, start_ms: 0, end_ms: 10000 },
          { ...scene.timeline[1]!, start_ms: 10000, end_ms: 20000 },
          { ...scene.timeline[2]!, start_ms: 20000, end_ms: 30000 },
        ],
      };
      assert.equal(verifyScene(short30Pass, { baseDir: dir, audioLibraryPath: audioLibPath }).valid, true);

      // Hallucinated expression, SFX tag, and BGM mood
      const hallucinated = structuredClone(scene);
      hallucinated.timeline[0]!.characters[0]!.expression = "nonexistent_smirk";
      hallucinated.timeline[0]!.bgm_mood = "missing_mood";
      hallucinated.timeline[0]!.sfx_cues = [{ sfx_tag: "missing_sfx", offset_ms: 0, gain_db: -3 }];
      const hallRes = verifyScene(hallucinated, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.ok(hallRes.errors.some((e) => /nonexistent_smirk/.test(e)));
      assert.ok(hallRes.errors.some((e) => /missing_mood/.test(e)));
      assert.ok(hallRes.errors.some((e) => /missing_sfx/.test(e)));

      // Invalid Short durations
      const badShort = {
        ...scene,
        shorts_clips: [
          { short_id: "too_short", title: "Too Short", hook_line: "Nope", start_ms: 0, end_ms: 10000, reframe_strategy: "active_speaker" },
          { short_id: "past_end", title: "Past End", hook_line: "Nope", start_ms: 40000, end_ms: 75000, reframe_strategy: "active_speaker" },
        ],
      };
      const shortRes = verifyScene(badShort, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.ok(shortRes.errors.some((e) => /too_short/.test(e)));
      assert.ok(shortRes.errors.some((e) => /past_end/.test(e)));

      // Caption burn-flag mismatch (true vs v2 false default)
      writeFileSync(
        captionsPath,
        JSON.stringify({
          schema_version: "1.0.0",
          burn_16x9: true,
          burn_9x16: true,
          export_srt: true,
          combine_tokens_within_ms: 1200,
          break_on_silence_after_ms: 500,
          pages: [],
        }),
      );
      assert.ok(verifyScene(scene, { baseDir: dir, audioLibraryPath: audioLibPath }).errors.some((e) => /burn_16x9/.test(e)));

      // Banned license inside licenses.json
      writeFileSync(
        licensesPath,
        JSON.stringify({
          schema_version: "1.0.0",
          episode_id: "ep_01",
          category: "dark_romance",
          commercial_safe: true,
          generated_at: "2026-12-27T00:00:00.000Z",
          entries: [
            {
              asset_id: "bad",
              kind: "voice_model",
              name: "coqui/XTTS-v2",
              provider_or_author: "Coqui",
              license: "MIT",
              verified_at: "2026-12-27T00:00:00.000Z",
            },
          ],
        }),
      );
      assert.ok(verifyScene(scene, { baseDir: dir, audioLibraryPath: audioLibPath }).errors.some((e) => /licenses\.json/.test(e)));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("supports 15-minute (900s / 27,000 frames @ 30fps) episodes with 225 shots and up to 120s Shorts while rejecting >120s Shorts", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-scene-15m-"));
    try {
      const { scene, audioLibPath } = makeValidDarkRomanceScene(dir);
      const shotTypes = ["wide", "medium", "closeup", "extreme_closeup"] as const;
      const timeline = Array.from({ length: 225 }, (_, i) => ({
        shot_id: `s${i + 1}`,
        start_ms: i * 4000,
        end_ms: (i + 1) * 4000,
        camera: {
          shot_type: shotTypes[i % shotTypes.length]!,
          zoom: 1.0 + (i % 4) * 0.15,
          pan_x: 0,
          pan_y: 0,
          shake: 0,
          transition: "cut" as const,
          transition_duration_ms: 0,
        },
        location_id: "penthouse",
        location_variant: "rain",
        motion_preset: "ken_burns_in" as const,
        characters: [
          {
            character_id: "aria",
            slot: "center" as const,
            facing: "right" as const,
            pose: "idle",
            expression: "neutral",
            is_speaking: true,
            props: [],
          },
        ],
        props: [],
        sfx_cues: [],
        visual_intent: `Shot ${i + 1} pacing beat framing Aria.`,
      }));

      const longScene = {
        ...scene,
        fps: 30,
        anim_fps: 15,
        timeline,
        shorts_clips: [
          { short_id: "short_01", title: "Hook 1", hook_line: "One.", start_ms: 0, end_ms: 45_000, reframe_strategy: "active_speaker" as const },
          { short_id: "short_02", title: "Hook 2", hook_line: "Two.", start_ms: 180_000, end_ms: 230_000, reframe_strategy: "active_speaker" as const },
          { short_id: "short_03", title: "Hook 3", hook_line: "Three.", start_ms: 420_000, end_ms: 540_000, reframe_strategy: "dramatic_pan" as const },
          { short_id: "short_04", title: "Hook 4", hook_line: "Four.", start_ms: 840_000, end_ms: 900_000, reframe_strategy: "active_speaker" as const },
        ],
      };

      const passRes = verifyScene(longScene, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(passRes.valid, true, passRes.errors.join("\n"));
      assert.equal(passRes.durationMs, 900_000);
      assert.equal(Math.ceil((passRes.durationMs / 1000) * longScene.fps), 27_000);
      assert.equal(longScene.timeline.length, 225);

      const overShortScene = {
        ...longScene,
        shorts_clips: [
          { short_id: "too_long", title: "Over Cap", hook_line: "Too long.", start_ms: 0, end_ms: 121_000, reframe_strategy: "active_speaker" as const },
        ],
      };
      const failRes = verifyScene(overShortScene, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(failRes.valid, false);
      assert.ok(failRes.errors.some((e) => /too_long.*121\.0s/i.test(e)));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects >5.0s static 16:9 holds, >3.5s static 9:16 Short holds, blank/empty Short stretches, and flags Short boundary bleeds", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-scene-static-"));
    try {
      const { scene, audioLibPath } = makeValidDarkRomanceScene(dir);

      // 1. Static 16:9 hold (> 5.0s with no motion, overlay, atmosphere, or visual_beats) MUST fail
      const static16x9 = structuredClone(scene);
      static16x9.shorts_clips = [];
      delete (static16x9.timeline[0] as Record<string, unknown>).atmosphere;
      const res16 = verifyScene(static16x9, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(res16.valid, false);
      assert.ok(res16.errors.some((e) => /Static hold violation \(16:9\)/i.test(e)));

      // Adding spaced visual_beats <= 5.0s apart makes that 15s shot pass!
      const beat16x9 = structuredClone(static16x9);
      (beat16x9.timeline[0] as Record<string, unknown>).visual_beats = [
        { kind: "stamp", at_ms: 4500, text: "CONFIRMED" },
        { kind: "counter", at_ms: 9500, from_value: 0, to_value: 42, unit: "SHIPS" },
        { kind: "punch_zoom", at_ms: 13500, zoom_boost: 0.1 },
      ];
      const beat16Res = verifyScene(beat16x9, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(beat16Res.valid, true, beat16Res.errors.join("\n"));

      // 2. Static 9:16 hold (> 3.5s History/Comedy, > 4.0s Dark Romance) MUST fail
      const shortShots = Array.from({ length: 15 }, (_, i) => ({
        shot_id: `sh_${i + 1}`,
        start_ms: i * 4000,
        end_ms: (i + 1) * 4000,
        camera: {
          shot_type: (["wide", "medium", "closeup"] as const)[i % 3]!,
          zoom: 1.0 + (i % 3) * 0.15,
          pan_x: 0,
          pan_y: 0,
          shake: 0,
          transition: "cut" as const,
          transition_duration_ms: 0,
        },
        location_id: "penthouse",
        location_variant: "rain",
        characters: [{ character_id: "aria", slot: "center" as const, facing: "right" as const, pose: "idle", expression: "neutral", is_speaking: true, props: [] }],
        props: [],
        sfx_cues: [],
        visual_intent: `Short pacing beat ${i + 1}.`,
      }));
      const static9x16 = {
        ...structuredClone(scene),
        timeline: shortShots,
        shorts_clips: [
          { short_id: "s9", title: "Static 4s", hook_line: "Too static", start_ms: 0, end_ms: 36000, reframe_strategy: "active_speaker" as const },
        ],
      };
      // Dark Romance allows up to 4000ms on 9:16 Shorts; 4000ms History MUST fail (> 3500ms)
      assert.equal(verifyScene(static9x16, { baseDir: dir, audioLibraryPath: audioLibPath }).valid, true);
      const static9x16Hist = {
        ...structuredClone(static9x16),
        category: "history",
        style_pack: "parchment_doodle_atlas",
        lip_sync_mode: "rhubarb_mouth_flaps" as const,
        character_bibles: {},
        location_bibles: {},
      };
      const res9 = verifyScene(static9x16Hist, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(res9.valid, false);
      assert.ok(res9.errors.some((e) => /Static hold violation \(9:16\)/i.test(e)));

      // 3. Empty-background Short stretch (> 3.5s with characters: [] and no map/cutaway/beats) MUST fail
      const emptyShort = {
        ...structuredClone(static9x16Hist),
        timeline: static9x16Hist.timeline.map((s) => ({
          ...s,
          motion_preset: "ken_burns_in" as const,
          characters: [],
        })),
      };
      const emptyRes = verifyScene(emptyShort, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(emptyRes.valid, false);
      assert.ok(emptyRes.errors.some((e) => /Blank\/empty visual stretch in Short/i.test(e)));

      // 4. Short boundary micro-bleed (160ms trailing overlap into next shot) produces a clear warning
      const bleedScene = structuredClone(scene);
      bleedScene.shorts_clips = [
        { short_id: "bleed_short", title: "Bleed", hook_line: "Wait", start_ms: 15000, end_ms: 45160, reframe_strategy: "active_speaker" },
      ];
      const bleedRes = verifyScene(bleedScene, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(bleedRes.valid, true, bleedRes.errors.join("\n"));
      assert.ok(bleedRes.warnings.some((w) => /160ms boundary bleed/i.test(w)));

      // 5. Completely blank shot (no bg/bible/map/char/cutaway/beats) MUST fail
      const blankShotScene = {
        ...scene,
        category: "history",
        style_pack: "parchment_doodle_atlas",
        lip_sync_mode: "rhubarb_mouth_flaps" as const,
        character_bibles: {},
        location_bibles: {},
        shorts_clips: [],
        timeline: [
          {
            shot_id: "blank_1",
            start_ms: 0,
            end_ms: 3000,
            camera: { shot_type: "wide" as const, zoom: 1, pan_x: 0, pan_y: 0, shake: 0, transition: "cut" as const, transition_duration_ms: 0 },
            location_id: "void",
            location_variant: "day",
            characters: [],
            props: [],
            sfx_cues: [],
            visual_intent: "Blank frame test shot 1.",
          },
          {
            shot_id: "blank_2",
            start_ms: 3000,
            end_ms: 6000,
            camera: { shot_type: "closeup" as const, zoom: 1.2, pan_x: 0, pan_y: 0, shake: 0, transition: "cut" as const, transition_duration_ms: 0 },
            location_id: "void",
            location_variant: "day",
            characters: [],
            props: [],
            sfx_cues: [],
            visual_intent: "Blank frame test shot 2.",
          },
        ],
      };
      const blankRes = verifyScene(blankShotScene, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(blankRes.valid, false);
      assert.ok(blankRes.errors.some((e) => /Blank frame violation/i.test(e)));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("validates Dark Romance multi-pose/CG plates and multi-plane location_layers while rejecting missing plates", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-scene-dr-plates-"));
    try {
      const { scene, audioLibPath, charDir, locDir } = makeValidDarkRomanceScene(dir);
      mkdirSync(join(charDir, "poses"), { recursive: true });
      mkdirSync(join(locDir, "layers"), { recursive: true });
      writeFileSync(join(charDir, "poses", "bust_closeup.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      writeFileSync(join(locDir, "layers", "bg.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      writeFileSync(join(locDir, "layers", "fg.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));

      const charBible = JSON.parse(readFileSync(join(charDir, "character.json"), "utf8")) as Record<string, unknown>;
      charBible.poses = {
        bust_closeup: {
          slot_number: 9,
          status: "approved",
          slot_kind: "bust_closeup",
          prompt_hint: "intense bust closeup",
          quality_tier: "high",
          image_path: "poses/bust_closeup.png",
          seed: 42,
          revision: 1,
        },
      };
      writeFileSync(join(charDir, "character.json"), JSON.stringify(charBible));

      const locBible = JSON.parse(readFileSync(join(locDir, "location.json"), "utf8")) as {
        variants: { rain: Record<string, unknown> };
      };
      locBible.variants.rain.layer_paths = {
        background: "layers/bg.png",
        foreground: "layers/fg.png",
      };
      writeFileSync(join(locDir, "location.json"), JSON.stringify(locBible));

      const poseScene = structuredClone(scene);
      (poseScene.timeline[0]!.characters[0] as Record<string, unknown>).plate_slot = "bust_closeup";
      const okRes = verifyScene(poseScene, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(okRes.valid, true, okRes.errors.join("\n"));

      // Missing foreground parallax file MUST fail
      locBible.variants.rain.layer_paths = {
        background: "layers/bg.png",
        foreground: "layers/missing_fg.png",
      };
      writeFileSync(join(locDir, "location.json"), JSON.stringify(locBible));
      const badLayerRes = verifyScene(poseScene, { baseDir: dir, audioLibraryPath: audioLibPath });
      assert.equal(badLayerRes.valid, false);
      assert.ok(badLayerRes.errors.some((e) => /parallax layer "foreground"/i.test(e)));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
