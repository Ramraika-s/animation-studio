import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { verifyExports } from "@animation-studio/core";
import {
  APPROVED_AUDITION_MODELS,
  AuditionJobConfigSchema,
  KAGGLE_AUDITION_HF_HOME,
  assertAuditionModelAllowed,
  buildDefaultAuditionJob,
  computeWordErrorRate,
  detectSpokenTagGlitch,
  evaluateAuditionTake,
  writeAuditionJobBundle,
} from "../src/index.js";

const execFileAsync = promisify(execFile);
const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const AUDITION_WORKER_PY = resolve(THIS_DIR, "..", "python", "kaggle_voice_audition.py");

describe("5-Minute Kaggle Voice Audition Harness (Apache-2.0 ONLY)", () => {
  it("builds all 5 approved models & 4 reels, enforces HF_HOME=/tmp/hf_cache, and rejects banned/skipped models", () => {
    const job = buildDefaultAuditionJob();
    assert.equal(job.hf_home, KAGGLE_AUDITION_HF_HOME);
    assert.equal(job.isolate_subprocesses, true);
    assert.equal(job.scrub_exported_audio, true);
    assert.equal(job.models.length, APPROVED_AUDITION_MODELS.length);
    assert.equal(job.models.every((m) => m.license === "Apache-2.0"), true);
    assert.equal(job.reels.length, 4);
    assert.equal(job.reels.some((r) => r.two_speaker), true);

    for (const bad of [
      "chatterbox",
      "Chatterbox-Turbo",
      "maya_2_native",
      "maya2",
      "XTTS-v2",
      "Voxtral",
      "Dia2",
      "Fish Audio S2-Pro",
      "VibeVoice",
      "Higgs TTS 3",
      "MMS-TTS",
      "edge-tts",
      "Kokoro-82M",
    ]) {
      assert.throws(() => assertAuditionModelAllowed(bad), /rejected/i);
      assert.equal(
        AuditionJobConfigSchema.safeParse({
          ...job,
          models: [
            {
              model_id: "voxcpm2_2b",
              display_name: bad,
              repo_id: `evil/${bad}`,
              license: "Apache-2.0",
              role: "bad",
              supports_languages: ["en"],
              supports_two_speaker: false,
            },
          ],
        }).success,
        false,
      );
    }
  });

  it("evaluates WER, spoken-tag glitches, WPM, and pitch variance cleanly", () => {
    assert.equal(computeWordErrorRate("Hello brave new world", "hello brave new world"), 0);
    assert.ok(computeWordErrorRate("one two three four", "one two") >= 0.5);

    assert.deepEqual(
      detectSpokenTagGlitch(
        "[S1] (laughs) Oh no! (sighs) Okay.",
        "Oh no! Okay.",
        "laughs oh no sighs okay",
      ),
      ["laughs", "sighs"],
    );
    assert.deepEqual(
      detectSpokenTagGlitch(
        "[S1] (laughs) Oh no!",
        "Oh no!",
        "oh no",
      ),
      [],
    );

    const pass = evaluateAuditionTake({
      ttsText: "[S1] (sighs) We missed the train.",
      subtitleText: "We missed the train.",
      transcript: "we missed the train",
      durationSec: 1.6,
      pitchStdHz: 26,
    });
    assert.equal(pass.pass, true);
    assert.equal(pass.failure_reasons.length, 0);

    const fail = evaluateAuditionTake({
      ttsText: "[S1] (sighs) We missed the train.",
      subtitleText: "We missed the train.",
      transcript: "sighs we missed",
      durationSec: 6.0,
      pitchStdHz: 4,
    });
    assert.equal(fail.pass, false);
    assert.ok(fail.failure_reasons.some((r) => /WER/i.test(r)));
    assert.ok(fail.failure_reasons.some((r) => /Spoken-tag/i.test(r)));
    assert.ok(fail.failure_reasons.some((r) => /WPM/i.test(r)));
    assert.ok(fail.failure_reasons.some((r) => /pitch/i.test(r)));
  });

  it("runs python kaggle_voice_audition.py (--dry-run, spawn isolation, auto-reroll, clean PCM WAV export)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "studio-audition-py-"));
    try {
      const { jobPath } = writeAuditionJobBundle(dir, {
        models: ["qwen3_tts_1_7b", "voxcpm2_2b", "dia_1_6b"],
      });
      const outDir = join(dir, "audition_out");

      // 1. Dry-run confirms HF_HOME=/tmp/hf_cache & spawn subprocess isolation
      const { stdout: dryStdout } = await execFileAsync("python3", [
        AUDITION_WORKER_PY,
        "--job",
        jobPath,
        "--output-dir",
        outDir,
        "--dry-run",
      ]);
      const dry = JSON.parse(dryStdout) as {
        hf_home: string;
        isolate_subprocesses: boolean;
        multiprocessing_context: string;
        models: string[];
      };
      assert.equal(dry.hf_home, "/tmp/hf_cache");
      assert.equal(dry.isolate_subprocesses, true);
      assert.equal(dry.multiprocessing_context, "spawn");
      assert.deepEqual(dry.models, ["qwen3_tts_1_7b", "voxcpm2_2b", "dia_1_6b"]);

      // 2. Tampered banned model MUST fail hard inside Python worker
      const badJobPath = join(dir, "bad_audition.json");
      const raw = JSON.parse(readFileSync(jobPath, "utf8")) as {
        models: Array<{ model_id: string; display_name: string }>;
      };
      raw.models[0]!.display_name = "Chatterbox";
      writeFileSync(badJobPath, JSON.stringify(raw));
      await assert.rejects(() =>
        execFileAsync("python3", [AUDITION_WORKER_PY, "--job", badJobPath, "--output-dir", outDir, "--dry-run"]),
      );

      // 3. Mock-backend with simulated first-attempt glitches verifies auto-reroll loop & clean WAVs
      await execFileAsync("python3", [
        AUDITION_WORKER_PY,
        "--job",
        jobPath,
        "--output-dir",
        outDir,
        "--mock-backend",
        "--simulate-first-attempt-glitch",
      ]);

      const scorecardPath = join(outDir, "audition_scorecard.json");
      assert.equal(existsSync(scorecardPath), true);
      const scorecard = JSON.parse(readFileSync(scorecardPath, "utf8")) as {
        hf_home: string;
        isolate_subprocesses: boolean;
        models: Array<{
          model_id: string;
          reels: Array<{
            reel_id: string;
            skipped: boolean;
            passed_quality_gate: boolean;
            attempt_count: number;
            audio_relative_path?: string;
            attempts?: Array<{ pass: boolean; spoken_tag_glitches?: string[] }>;
          }>;
        }>;
      };

      assert.equal(scorecard.hf_home, "/tmp/hf_cache");
      assert.equal(scorecard.isolate_subprocesses, true);

      const diaReport = scorecard.models.find((m) => m.model_id === "dia_1_6b");
      assert.ok(diaReport);
      const skitReel = diaReport.reels.find((r) => r.reel_id === "two_speaker_skit_dia");
      assert.ok(skitReel);
      assert.equal(skitReel.skipped, false);
      assert.equal(skitReel.passed_quality_gate, true);
      assert.equal(skitReel.attempt_count, 2, "attempt 1 glitch must trigger reroll -> pass on attempt 2");
      assert.deepEqual(skitReel.attempts?.[0]?.spoken_tag_glitches, ["laughs", "sighs"]);

      // Scrubbed WAV MUST pass verifyExports cleanly with 0 leaks
      const wavAbs = join(outDir, skitReel.audio_relative_path!);
      const verify = await verifyExports(wavAbs);
      assert.equal(verify.passed, true, `Leaked WAV metadata: ${JSON.stringify(verify.findings)}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
