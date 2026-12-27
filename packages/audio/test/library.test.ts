import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  buildFreesoundSearchUrl,
  fetchFreesoundCc0,
  syncAudioLibrary,
} from "../src/index.js";

function writeToneWav(filePath: string, freqHz: number, durationSec: number = 0.5): void {
  const sampleRate = 48000;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i += 1) {
    buf.writeInt16LE(
      Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 12000),
      44 + i * 2,
    );
  }
  writeFileSync(filePath, buf);
}

describe("incremental audio library sync & Freesound CC0 helper", () => {
  it("runs full non-destructive lifecycle preserving mood_tags, tags, and notes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-lib-"));
    try {
      const bgmDir = join(dir, "bgm", "tense");
      const sfxDir = join(dir, "sfx", "comedy");
      mkdirSync(bgmDir, { recursive: true });
      mkdirSync(sfxDir, { recursive: true });

      const trackAPath = join(bgmDir, "track_a.wav");
      const trackBPath = join(sfxDir, "track_b.wav");
      const libPath = join(dir, "audio_library.json");

      // 1. Initial sync indexes Track A
      writeToneWav(trackAPath, 220, 0.5);
      const pass1 = await syncAudioLibrary({ audioRoot: dir, libraryPath: libPath });
      assert.equal(pass1.added, 1);
      const trackA = pass1.library.tracks[0]!;
      assert.equal(trackA.bucket, "tense");
      assert.equal(trackA.sample_rate_hz, 48000);
      assert.ok(trackA.duration_sec > 0.4 && trackA.duration_sec < 0.6);
      assert.ok(trackA.integrated_lufs !== null);

      // 2. Manually edit mood_tags, tags, and notes on Track A
      const editable = JSON.parse(readFileSync(libPath, "utf8")) as {
        tracks: Array<{ tags: string[]; mood_tags?: string[]; notes?: string }>;
      };
      editable.tracks[0]!.tags.push("rain_scene");
      editable.tracks[0]!.mood_tags = ["dark_romance_cliffhanger", "noir"];
      editable.tracks[0]!.notes = "Keep for Ep 3 reveal";
      writeFileSync(libPath, `${JSON.stringify(editable, null, 2)}\n`, "utf8");

      // 3. Add Track B while keeping Track A -> Track A preserved, Track B appended
      writeToneWav(trackBPath, 660, 0.3);
      const pass2 = await syncAudioLibrary({ audioRoot: dir, libraryPath: libPath });
      assert.equal(pass2.added, 1);
      assert.equal(pass2.skipped, 1);
      const preservedA = pass2.library.tracks.find((t) => t.relative_path === "bgm/tense/track_a.wav")!;
      assert.deepEqual(preservedA.mood_tags, ["dark_romance_cliffhanger", "noir"]);
      assert.ok(preservedA.tags.includes("rain_scene"));
      assert.equal(preservedA.notes, "Keep for Ep 3 reveal");

      // 4. Delete Track A -> non-destructively marked removed with metadata intact
      unlinkSync(trackAPath);
      const pass3 = await syncAudioLibrary({ audioRoot: dir, libraryPath: libPath });
      assert.equal(pass3.skipped, 1);
      assert.equal(pass3.removed, 1);
      const removedA = pass3.library.tracks.find((t) => t.relative_path === "bgm/tense/track_a.wav")!;
      assert.equal(removedA.status, "removed");
      assert.deepEqual(removedA.mood_tags, ["dark_romance_cliffhanger", "noir"]);
      assert.equal(removedA.notes, "Keep for Ep 3 reveal");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("enforces CC0-only filter on Freesound URLs, drops non-CC0 results, and handles missing API key", async () => {
    const url = buildFreesoundSearchUrl({ query: "comic boing", limit: 5, apiKey: "test-key" });
    assert.ok(url.includes("Creative+Commons+0") || url.includes("Creative%20Commons%200"));

    await assert.rejects(
      () => fetchFreesoundCc0({ query: "boing", env: {} }),
      /FREESOUND_API_KEY is not set/,
    );

    const out = await fetchFreesoundCc0({
      query: "boing",
      env: { FREESOUND_API_KEY: "dummy-key" },
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            count: 3,
            results: [
              {
                id: 1,
                name: "Good CC0 Boing",
                username: "alice",
                license: "http://creativecommons.org/publicdomain/zero/1.0/ Creative Commons 0",
                duration: 0.4,
                url: "https://freesound.org/s/1/",
              },
              {
                id: 2,
                name: "Disallowed CC-BY",
                username: "bob",
                license: "Creative Commons Attribution 4.0",
                duration: 0.5,
                url: "https://freesound.org/s/2/",
              },
              {
                id: 3,
                name: "Disallowed NC",
                username: "eve",
                license: "Creative Commons Attribution NonCommercial 4.0",
                duration: 0.5,
                url: "https://freesound.org/s/3/",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });

    assert.equal(out.results.length, 1);
    assert.equal(out.results[0]?.id, 1);
  });

  it("supports Royalty-Free-Commercial via _folder.meta.json and per-file .meta.json plus Apache-2.0/MIT audio forge sidecars", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-rfc-"));
    try {
      const sonnissDir = join(dir, "sfx", "sonniss");
      const bgmDir = join(dir, "bgm", "themes");
      mkdirSync(sonnissDir, { recursive: true });
      mkdirSync(bgmDir, { recursive: true });

      writeFileSync(
        join(sonnissDir, "_folder.meta.json"),
        JSON.stringify({
          license: "Royalty-Free-Commercial",
          source: "Sonniss #GameAudioGDC",
          tags: ["sonniss", "gdc"],
        }),
      );
      const rainWav = join(sonnissDir, "heavy_rain.wav");
      writeToneWav(rainWav, 300, 0.25);

      const overrideWav = join(sonnissDir, "custom_sting.wav");
      writeToneWav(overrideWav, 440, 0.25);
      writeFileSync(
        `${overrideWav}.meta.json`,
        JSON.stringify({
          license: "Apache-2.0",
          source: "MOSS-SoundEffect-v2.0",
          tags: ["forged"],
        }),
      );

      const themeWav = join(bgmDir, "series_theme.wav");
      writeToneWav(themeWav, 220, 0.3);
      writeFileSync(
        `${themeWav}.meta.json`,
        JSON.stringify({
          license: "MIT",
          source: "ACE-Step 1.5",
          mood_tags: ["dark_romance"],
        }),
      );

      const res = await syncAudioLibrary({ audioRoot: dir, libraryPath: join(dir, "audio_library.json") });
      assert.equal(res.added, 3);

      const rainTrack = res.library.tracks.find((t) => t.relative_path === "sfx/sonniss/heavy_rain.wav")!;
      assert.equal(rainTrack.license, "Royalty-Free-Commercial");
      assert.equal(rainTrack.source, "Sonniss #GameAudioGDC");
      assert.ok(rainTrack.tags.includes("sonniss"));

      const stingTrack = res.library.tracks.find((t) => t.relative_path === "sfx/sonniss/custom_sting.wav")!;
      assert.equal(stingTrack.license, "Apache-2.0");
      assert.equal(stingTrack.source, "MOSS-SoundEffect-v2.0");
      assert.ok(stingTrack.tags.includes("forged"));
      assert.ok(stingTrack.tags.includes("gdc"));

      const themeTrack = res.library.tracks.find((t) => t.relative_path === "bgm/themes/series_theme.wav")!;
      assert.equal(themeTrack.license, "MIT");
      assert.equal(themeTrack.source, "ACE-Step 1.5");
      assert.deepEqual(themeTrack.mood_tags, ["dark_romance"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("supports sfx/general bucket, sidecar provenance/processing fields, and optional license fallback", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-general-"));
    try {
      const generalDir = join(dir, "sfx", "general");
      const bgmDir = join(dir, "bgm", "comedy_upbeat");
      mkdirSync(generalDir, { recursive: true });
      mkdirSync(bgmDir, { recursive: true });

      const kickWav = join(generalDir, "dark_engine_kick_01.wav");
      writeToneWav(kickWav, 110, 0.2);
      writeFileSync(
        `${kickWav}.meta.json`,
        JSON.stringify({
          source: "99Sounds Dark Engine",
          sfx_type: "one_shot",
          tags: ["kick", "percussion", "drum"],
          original_filename: "Kick_01.wav",
          original_rel_path: "#99S008 Dark Engine/01_Burnt Hits/01_Kicks/Kick_01.wav",
          processing: {
            sample_rate_hz: 48000,
            channels: 2,
            codec: "pcm_s16le",
            leading_silence_trimmed_ms: 0,
            peak_limited: false,
          },
        }),
      );

      const ytWav = join(bgmDir, "bg_ukulele_beach.wav");
      writeToneWav(ytWav, 330, 0.3);
      writeFileSync(
        `${ytWav}.meta.json`,
        JSON.stringify({
          source: "YouTube Audio Library",
          sfx_type: "bgm",
          tags: ["ukulele", "comedy_upbeat"],
          original_filename: "Doug Maxwell - Ukulele Beach.mp3",
          original_rel_path: "Doug Maxwell - Ukulele Beach.mp3",
        }),
      );

      const res = await syncAudioLibrary({ audioRoot: dir, libraryPath: join(dir, "audio_library.json") });
      assert.equal(res.added, 2);

      const kickTrack = res.library.tracks.find((t) => t.relative_path === "sfx/general/dark_engine_kick_01.wav")!;
      assert.equal(kickTrack.bucket, "general");
      assert.equal(kickTrack.license, "Royalty-Free-Commercial");
      assert.equal(kickTrack.sfx_type, "one_shot");
      assert.equal(kickTrack.original_filename, "Kick_01.wav");
      assert.equal(kickTrack.original_rel_path, "#99S008 Dark Engine/01_Burnt Hits/01_Kicks/Kick_01.wav");
      assert.ok(kickTrack.tags.includes("general"));
      assert.ok(kickTrack.tags.includes("kick"));

      const ytTrack = res.library.tracks.find((t) => t.relative_path === "bgm/comedy_upbeat/bg_ukulele_beach.wav")!;
      assert.equal(ytTrack.license, "YouTube-Audio-Library");
      assert.equal(ytTrack.sfx_type, "bgm");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
