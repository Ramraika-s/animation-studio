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
  buildRound2AuditionJob,
  computeWordErrorRate,
  detectSpokenTagGlitch,
  evaluateAuditionTake,
  writeAuditionJobBundle,
} from "../src/index.js";

const execFileAsync = promisify(execFile);
const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const AUDITION_WORKER_PY = resolve(THIS_DIR, "..", "python", "kaggle_voice_audition.py");

describe("Round 2 Kaggle Voice Audition Harness (Apache-2.0 + MIT SNAC, Torch-ABI-Pinned)", () => {
  it("orders Round 2 models with dia_1_6b LAST, allows maya1, enforces HF_HOME=/tmp/hf_cache, and rejects banned/skipped models", () => {
    const job = buildRound2AuditionJob();
    assert.equal(job.hf_home, KAGGLE_AUDITION_HF_HOME);
    assert.equal(job.isolate_subprocesses, true);
    assert.equal(job.scrub_exported_audio, true);
    assert.equal(job.models.length, APPROVED_AUDITION_MODELS.length);
    assert.equal(job.models.every((m) => m.license === "Apache-2.0"), true);
    assert.deepEqual(
      job.models.map((m) => m.model_id),
      ["maya1", "orpheus_3b", "svara_tts_v1", "indic_parler_tts", "dia_1_6b"],
    );
    assert.equal(job.reels.length, 6);
    assert.equal(job.reels.filter((r) => r.two_speaker).length, 2);

    // maya1 MUST be allowed
    assert.doesNotThrow(() => assertAuditionModelAllowed("maya1"));
    assert.doesNotThrow(() => assertAuditionModelAllowed("maya-research/maya1"));

    for (const bad of [
      "chatterbox",
      "Chatterbox-Turbo",
      "maya_2_native",
      "maya2",
      "maya3",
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
              model_id: "maya1",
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

  it("evaluates English WER, Hinglish sanity gate, spoken-tag glitches, WPM, and pitch variance", () => {
    assert.equal(computeWordErrorRate("Hello brave new world", "hello brave new world"), 0);
    assert.ok(computeWordErrorRate("one two three four", "one two") >= 0.5);

    assert.deepEqual(
      detectSpokenTagGlitch("[S1] (laughs) Oh no! (sighs) Okay.", "Oh no! Okay.", "laughs oh no sighs okay"),
      ["laughs", "sighs"],
    );
    assert.deepEqual(detectSpokenTagGlitch("[S1] (laughs) Oh no!", "Oh no!", "oh no"), []);

    const enPass = evaluateAuditionTake({
      ttsText: "[S1] (sighs) We missed the train.",
      subtitleText: "We missed the train.",
      transcript: "we missed the train",
      durationSec: 1.6,
      pitchStdHz: 26,
      language: "en",
    });
    assert.equal(enPass.pass, true);
    assert.equal(enPass.wer_mode, "exact_en");

    // Hinglish MUST use sanity gate (ignore mismatched script WER)
    const hinglishPass = evaluateAuditionTake({
      ttsText: "Bhai, maine bola tha plan simple hai—bus train pakad ke Goa pahunch jayenge! <happy>",
      subtitleText: "Bhai, maine bola tha plan simple hai—bus train pakad ke Goa pahunch jayenge!",
      transcript: "भाई मैंने बोला था",
      durationSec: 5.5,
      pitchStdHz: 29,
      language: "hinglish",
      rms: 0.12,
    });
    assert.equal(hinglishPass.pass, true);
    assert.equal(hinglishPass.wer, null);
    assert.equal(hinglishPass.wer_mode, "hinglish_sanity");

    const enFail = evaluateAuditionTake({
      ttsText: "[S1] (sighs) We missed the train.",
      subtitleText: "We missed the train.",
      transcript: "sighs we missed",
      durationSec: 6.0,
      pitchStdHz: 4,
      language: "en",
    });
    assert.equal(enFail.pass, false);
    assert.ok(enFail.failure_reasons.some((r) => /WER/i.test(r)));
    assert.ok(enFail.failure_reasons.some((r) => /Spoken-tag/i.test(r)));
    assert.ok(enFail.failure_reasons.some((r) => /WPM/i.test(r)));
    assert.ok(enFail.failure_reasons.some((r) => /pitch/i.test(r)));
  });

  it("verifies python kaggle_voice_audition.py torch ABI pinning, ordering, auto-reroll, and clean WAV exports", async () => {
    const pySrc = readFileSync(AUDITION_WORKER_PY, "utf8");
    assert.match(pySrc, /\/tmp\/torch_constraints\.txt/);
    assert.match(pySrc, /write_torch_constraints/);
    assert.match(pySrc, /no_deps=True/);
    assert.match(pySrc, /USE_TF.*=.*"0"/);
    assert.match(pySrc, /attn_implementation="sdpa"/);
    assert.match(pySrc, /CODE_START_TOKEN_ID\s*=\s*128257/);

    const dir = mkdtempSync(join(tmpdir(), "studio-audition-r2-"));
    try {
      const { jobPath } = writeAuditionJobBundle(dir, {
        models: ["maya1", "svara_tts_v1", "dia_1_6b"],
      });
      const outDir = join(dir, "audition_out");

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
        torch_constraints_path: string;
        isolate_subprocesses: boolean;
        multiprocessing_context: string;
        models: string[];
      };
      assert.equal(dry.hf_home, "/tmp/hf_cache");
      assert.equal(dry.torch_constraints_path, "/tmp/torch_constraints.txt");
      assert.equal(dry.isolate_subprocesses, true);
      assert.equal(dry.multiprocessing_context, "spawn");
      assert.deepEqual(dry.models, ["maya1", "svara_tts_v1", "dia_1_6b"]);

      // Tampered banned model MUST fail hard inside Python worker
      const badJobPath = join(dir, "bad_audition.json");
      const raw = JSON.parse(readFileSync(jobPath, "utf8")) as {
        models: Array<{ model_id: string; display_name: string }>;
      };
      raw.models[0]!.display_name = "Chatterbox";
      writeFileSync(badJobPath, JSON.stringify(raw));
      await assert.rejects(() =>
        execFileAsync("python3", [AUDITION_WORKER_PY, "--job", badJobPath, "--output-dir", outDir, "--dry-run"]),
      );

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
        models: Array<{
          model_id: string;
          reels: Array<{
            reel_id: string;
            skipped: boolean;
            passed_quality_gate: boolean;
            attempt_count: number;
            audio_relative_path?: string;
            attempts?: Array<{ wer_mode?: string; spoken_tag_glitches?: string[] }>;
          }>;
        }>;
      };

      const svaraReport = scorecard.models.find((m) => m.model_id === "svara_tts_v1");
      assert.ok(svaraReport);
      const comedyReel = svaraReport.reels.find((r) => r.reel_id === "comedy_zero_survival");
      assert.ok(comedyReel);
      assert.equal(comedyReel.passed_quality_gate, true);
      assert.equal(comedyReel.attempt_count, 1);
      assert.equal(comedyReel.attempts?.[0]?.wer_mode, "hinglish_sanity");

      const diaReport = scorecard.models.find((m) => m.model_id === "dia_1_6b");
      assert.ok(diaReport);
      const skitReel = diaReport.reels.find((r) => r.reel_id === "two_speaker_skit_dia");
      assert.ok(skitReel);
      assert.equal(skitReel.passed_quality_gate, true);
      assert.equal(skitReel.attempt_count, 2);
      assert.deepEqual(skitReel.attempts?.[0]?.spoken_tag_glitches, ["laughs", "sighs"]);

      const wavAbs = join(outDir, skitReel.audio_relative_path!);
      const verify = await verifyExports(wavAbs);
      assert.equal(verify.passed, true, `Leaked WAV metadata: ${JSON.stringify(verify.findings)}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
