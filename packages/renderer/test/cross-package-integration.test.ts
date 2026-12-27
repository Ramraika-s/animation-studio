import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { syncAudioLibrary } from "@animation-studio/audio";
import {
  KaggleQuotaGatekeeper,
  createCharacterBible,
  createLocationBible,
  saveForgeBible,
} from "@animation-studio/cloud";
import {
  runStudioDoctor,
  scaffoldNewCategory,
  syncAssetsIndex,
} from "@animation-studio/core";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

function generateToneWav(outPath: string, freqHz: number, durationSec: number): void {
  mkdirSync(resolve(outPath, ".."), { recursive: true });
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=${freqHz}:duration=${durationSec}`,
      "-ar",
      "48000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      outPath,
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
}

describe("cross-package integration contracts", () => {
  it("sync:assets consumes real @animation-studio/audio and @animation-studio/cloud outputs cleanly", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "studio-xref-"));
    try {
      const audioRoot = join(tmp, "assets", "audio");
      const bgmKeep = join(audioRoot, "bgm", "tense", "noir_pulse.wav");
      const bgmDrop = join(audioRoot, "bgm", "removed_mood", "temp_cue.wav");
      const sfxKeep = join(audioRoot, "sfx", "impacts", "door_slam.wav");
      generateToneWav(bgmKeep, 220, 0.4);
      generateToneWav(bgmDrop, 330, 0.4);
      generateToneWav(sfxKeep, 440, 0.2);

      // Initial real sync
      const first = await syncAudioLibrary({ audioRoot, defaultLicense: "CC0-1.0" });
      assert.equal(first.added, 3);

      // Delete one track and re-sync so @animation-studio/audio writes status: "removed"
      rmSync(bgmDrop);
      const second = await syncAudioLibrary({ audioRoot, defaultLicense: "CC0-1.0" });
      assert.equal(second.removed, 1);

      // Create real Character & Location Bibles via @animation-studio/cloud
      const charPath = join(tmp, "shows", "dark_romance", "series", "s1", "cast", "aria", "character.json");
      const aria = createCharacterBible({
        characterId: "aria",
        seriesId: "s1",
        name: "Aria",
        stylePrompt: "moody 2.5D webtoon portrait",
        masterSeed: 42,
        mouthAnchor: { x: 384, y: 512, scale: 1, rotation: 0 },
      });
      aria.expressions.neutral!.status = "approved";
      aria.expressions.cold_smirk!.status = "approved";
      aria.expressions.furious!.status = "needs_regen";
      saveForgeBible(charPath, aria);

      const unapprovedCharPath = join(
        tmp,
        "shows",
        "dark_romance",
        "series",
        "s1",
        "cast",
        "draft_extra",
        "character.json",
      );
      const draftExtra = createCharacterBible({
        characterId: "draft_extra",
        seriesId: "s1",
        name: "Draft Extra",
        stylePrompt: "draft portrait",
        masterSeed: 99,
      });
      saveForgeBible(unapprovedCharPath, draftExtra);

      const locPath = join(
        tmp,
        "shows",
        "dark_romance",
        "series",
        "s1",
        "locations",
        "penthouse",
        "location.json",
      );
      const penthouse = createLocationBible({
        locationId: "penthouse",
        seriesId: "s1",
        name: "Penthouse",
        stylePrompt: "rainy high-rise interior",
        masterSeed: 77,
      });
      penthouse.variants.rain!.status = "approved";
      saveForgeBible(locPath, penthouse);

      const { index } = syncAssetsIndex({ workspaceRoot: tmp });
      assert.equal(index.audio_summary.bgm_count, 1);
      assert.equal(index.audio_summary.sfx_count, 1);
      assert.equal(index.audio_summary.total_active_tracks, 2);
      assert.ok(index.audio_summary.bgm_moods.includes("tense"));
      assert.equal(index.audio_summary.bgm_moods.includes("removed_mood"), false);
      assert.ok(index.audio_summary.sfx_tags.includes("impacts"));

      assert.equal(index.approved_characters.length, 1);
      assert.equal(index.approved_characters[0]?.character_id, "aria");
      assert.deepEqual(index.approved_characters[0]?.approved_expressions, ["cold_smirk", "neutral"]);
      assert.equal(index.approved_characters[0]?.pending_expression_count, 6);

      assert.equal(index.approved_locations.length, 1);
      assert.equal(index.approved_locations[0]?.location_id, "penthouse");
      assert.deepEqual(index.approved_locations[0]?.approved_variants, ["rain"]);
      assert.equal(index.approved_locations[0]?.pending_variant_count, 2);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("doctor reads real KaggleQuotaGatekeeper state and WARNs at >= 80%", () => {
    const tmp = mkdtempSync(join(tmpdir(), "studio-doctor-quota-"));
    try {
      cpSync(join(REPO_ROOT, "studio_config.json"), join(tmp, "studio_config.json"));
      cpSync(join(REPO_ROOT, "studio_config.schema.json"), join(tmp, "studio_config.schema.json"));
      cpSync(join(REPO_ROOT, "GEMINI.md"), join(tmp, "GEMINI.md"));
      cpSync(join(REPO_ROOT, ".agents"), join(tmp, ".agents"), { recursive: true });
      cpSync(join(REPO_ROOT, "package.json"), join(tmp, "package.json"));

      const quotaPath = join(tmp, ".cache", "cloud", "kaggle_quota.json");
      const gate = new KaggleQuotaGatekeeper({ statePath: quotaPath });
      gate.recordUsage({ job_id: "job_01", kind: "tts", gpu_seconds: 24.6 * 3600 });

      const report = runStudioDoctor({ workspaceRoot: tmp });
      const check = report.checks.find((c) => c.id === "cloud.kaggle_quota");
      assert.equal(check?.status, "WARN");
      assert.match(check?.summary ?? "", /82\.0%/);
      assert.match(check?.hint ?? "", /colab_fallback/);
      assert.match(check?.hint ?? "", /local/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("add:category generates a TypeScript-valid Remotion Style Pack stub matching StylePackDefinition", () => {
    const tmp = mkdtempSync(join(tmpdir(), "studio-stub-tsc-"));
    try {
      cpSync(join(REPO_ROOT, "studio_config.json"), join(tmp, "studio_config.json"));
      const scaffold = scaffoldNewCategory({
        categoryId: "sci_fi",
        stylePack: "neon_vector_2d",
        workspaceRoot: tmp,
        dryRun: true,
      });

      const tmpStylesDir = join(tmp, "styles");
      mkdirSync(tmpStylesDir, { recursive: true });
      writeFileSync(join(tmp, "package.json"), JSON.stringify({ type: "module" }), "utf8");
      symlinkSync(join(REPO_ROOT, "node_modules"), join(tmp, "node_modules"));
      const stubFile = join(tmpStylesDir, "neonVector2d.tsx");
      writeFileSync(stubFile, scaffold.stylePackContent, "utf8");

      const tmpTsconfig = join(tmp, "tsconfig.json");
      writeFileSync(
        tmpTsconfig,
        JSON.stringify({
          compilerOptions: {
            target: "ES2022",
            module: "NodeNext",
            moduleResolution: "NodeNext",
            strict: true,
            jsx: "react-jsx",
            skipLibCheck: true,
            noEmit: true,
            esModuleInterop: true,
            rootDirs: [
              tmpStylesDir,
              join(REPO_ROOT, "packages", "renderer", "src", "styles"),
            ],
            typeRoots: [join(REPO_ROOT, "node_modules", "@types")],
          },
          include: [stubFile],
        }),
        "utf8",
      );

      execFileSync(
        join(REPO_ROOT, "node_modules", ".bin", "tsc"),
        ["-p", tmpTsconfig, "--noEmit"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
