import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import { createEpisodeLicenseManifest, loadStudioConfig } from "@animation-studio/core";
import {
  AudioLineCache,
  buildVoiceLicenseEntries,
  checkKaggleQuotaGuard,
  computeDialogueLineHash,
  computeHashForResolvedLine,
  createLocalTtsAdapter,
  defaultPythonWorkerPath,
  exportDialogueJob,
  normalizeDialogueText,
  resolveVoiceForLine,
} from "../src/index.js";

const execFileAsync = promisify(execFile);

function createTinyWavBuffer(
  durationSec: number = 0.25,
  sampleRate: number = 16000,
  freqHz: number = 440,
): Buffer {
  const numSamples = Math.max(1, Math.floor(durationSec * sampleRate));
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
      Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 4000),
      44 + i * 2,
    );
  }
  return buf;
}

describe("TTS router, normalizer, cache, Python worker, and job exporter", () => {
  const config = loadStudioConfig();

  it("routes all 5 approved models and logs exact commercial licenses", () => {
    const locks = {
      villain: {
        engine: "chatterbox_multilingual" as const,
        voice_id: "villain_clone_01",
        speed: 0.95,
      },
    };

    const enKaggle = resolveVoiceForLine(
      { line_id: "l1", character_id: "narrator", text: "[laughs] Wait what?" },
      { config, language: "en", computeTarget: "kaggle", characterVoiceLocks: locks },
    );
    assert.equal(enKaggle.engine, "orpheus_3b");
    assert.equal(enKaggle.repoId, "canopylabs/orpheus-3b-0.1-ft");
    assert.equal(enKaggle.repoUrl, "https://huggingface.co/canopylabs/orpheus-3b-0.1-ft");
    assert.equal(enKaggle.license, "Apache-2.0");

    const hiKaggle = resolveVoiceForLine(
      { line_id: "l2", character_id: "hero", text: "[sighs] Arre yaar!" },
      { config, language: "hinglish", computeTarget: "kaggle", characterVoiceLocks: locks },
    );
    assert.equal(hiKaggle.engine, "maya2_native");
    assert.equal(hiKaggle.repoId, "maya-research/maya2-native");
    assert.equal(hiKaggle.license, "Apache-2.0");

    const hiLocal = resolveVoiceForLine(
      { line_id: "l3", character_id: "hero", text: "[laughs] नमस्ते दोस्त!" },
      { config, language: "hi", computeTarget: "local", characterVoiceLocks: locks },
    );
    assert.equal(hiLocal.engine, "indic_f5");
    assert.equal(hiLocal.repoId, "ai4bharat/IndicF5");
    assert.equal(hiLocal.license, "MIT");

    const hinglishLocal = resolveVoiceForLine(
      { line_id: "l4", character_id: "hero", text: "Kya scene hai?" },
      { config, language: "hinglish", computeTarget: "local", characterVoiceLocks: locks },
    );
    assert.equal(hinglishLocal.engine, "indic_parler_tts");
    assert.equal(hinglishLocal.repoId, "ai4bharat/indic-parler-tts");
    assert.equal(hinglishLocal.license, "Apache-2.0");

    const locked = resolveVoiceForLine(
      { line_id: "l5", character_id: "villain", text: "You are too late." },
      { config, language: "en", computeTarget: "kaggle", characterVoiceLocks: locks },
    );
    assert.equal(locked.source, "character_bible_lock");
    assert.equal(locked.engine, "chatterbox_multilingual");
    assert.equal(locked.repoId, "ResembleAI/chatterbox");
    assert.equal(locked.license, "MIT");

    const licenseEntries = buildVoiceLicenseEntries([
      enKaggle,
      hiKaggle,
      hiLocal,
      hinglishLocal,
      locked,
    ]);
    assert.ok(licenseEntries.every((e) => typeof e.source_url === "string" && e.source_url.startsWith("https://")));
    const manifest = createEpisodeLicenseManifest({
      episode_id: "ep_all_5_voices",
      category: "comedy",
      entries: licenseEntries,
    });
    assert.equal(manifest.commercial_safe, true);
    assert.equal(manifest.entries.length, 5);
  });

  it("rejects banned models and Kokoro-82M inside character voice locks and blocks Maya locally", () => {
    const disallowed = [
      "coqui/XTTS-v2",
      "rany2/edge-tts",
      "Fish Audio S2-Pro",
      "facebook/mms-tts-hin",
      "microsoft/VibeVoice-1.5B",
      "nari-labs/Dia2-2B",
      "black-forest-labs/FLUX.2-klein-9B",
      "Kokoro-82M",
      "hexgrad/kokoro_82m",
    ];
    for (const model of disallowed) {
      assert.throws(
        () =>
          resolveVoiceForLine(
            { line_id: "bad", character_id: "hero", text: "Hello" },
            {
              config,
              language: "en",
              characterVoiceLocks: {
                hero: { engine: "orpheus_3b", model, voice_id: "x", speed: 1.0 },
              },
            },
          ),
        new RegExp("banned|removed|disallowed", "i"),
        `expected lock for "${model}" to be rejected`,
      );
    }
    assert.throws(() => createLocalTtsAdapter("maya2_native"), /cloud GPU primary/i);
  });

  it("enforces interactive 80% Kaggle GPU quota prompt policy", () => {
    const ok = checkKaggleQuotaGuard(config, 24);
    assert.equal(ok.exceeded, false);
    assert.equal(ok.action, "proceed_kaggle");

    const over = checkKaggleQuotaGuard(config, 24.5);
    assert.equal(over.exceeded, true);
    assert.equal(over.action, "prompt_user");
    assert.deepEqual(over.choices, ["colab_fallback", "local"]);
    assert.match(over.promptMessage ?? "", /Google Colab/i);
    assert.match(over.promptMessage ?? "", /Local/i);
  });

  it("normalizes mixed Devanagari, English, and inline emotion tags without breaking Unicode", () => {
    const raw = "[laughs] भाई, seriously?!   [sighs]";
    assert.equal(
      normalizeDialogueText(raw, { target: "tts", engine: "orpheus_3b", language: "hinglish" }),
      "[laughs] भाई, seriously?! [sighs]",
    );
    assert.equal(
      normalizeDialogueText(raw, { target: "tts", engine: "maya2_native", language: "hinglish" }),
      "[laughs] भाई, seriously?! [sighs]",
    );
    assert.equal(
      normalizeDialogueText(raw, { target: "tts", engine: "indic_f5", language: "hi" }),
      "भाई, seriously?!",
    );
    assert.equal(
      normalizeDialogueText(raw, { target: "subtitle", language: "hinglish" }),
      "भाई, seriously?!",
    );
    assert.equal(
      normalizeDialogueText(raw, { target: "rhubarb", language: "hinglish" }),
      "भाई, seriously?!",
    );
  });

  it("invalidates cache hash when ANY key field or custom_audio_path file bytes change", () => {
    const base: {
      character_id: string;
      model: string;
      voice_id: string;
      emotion_tag: string;
      language: "en" | "hi" | "hinglish";
      text: string;
      speed: number;
    } = {
      character_id: "hero",
      model: "Orpheus 3B",
      voice_id: "tara",
      emotion_tag: "laughs",
      language: "en",
      text: "Hello world.",
      speed: 1.0,
    };
    const baseHash = computeDialogueLineHash(base);

    const mutations: Array<Partial<typeof base>> = [
      { character_id: "sidekick" },
      { model: "Maya 2 Native (Maya3)" },
      { voice_id: "leo" },
      { emotion_tag: "sighs" },
      { language: "hinglish" },
      { text: "Hello world!" },
      { speed: 1.1 },
    ];
    for (const mut of mutations) {
      assert.notEqual(computeDialogueLineHash({ ...base, ...mut }), baseHash);
    }

    const dir = mkdtempSync(join(tmpdir(), "anim-studio-hash-"));
    try {
      const customPath = join(dir, "cameo.wav");
      writeFileSync(customPath, createTinyWavBuffer(0.25, 16000, 440));
      const line = resolveVoiceForLine(
        { line_id: "h1", character_id: "cameo", text: "Hi", custom_audio_path: customPath },
        { config, language: "en" },
      );
      const hashA = computeHashForResolvedLine(line);

      // Overwrite SAME path with different audio bytes -> hash must change!
      writeFileSync(customPath, createTinyWavBuffer(0.25, 16000, 880));
      const hashB = computeHashForResolvedLine(line);
      assert.notEqual(hashA, hashB);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("exports only dirty lines to dialogue_job.json and logs human drop-ins as Original-Work", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-cache-"));
    try {
      const cache = new AudioLineCache(join(dir, "cache"));
      const wavBuf = createTinyWavBuffer();

      const lines = [1, 2, 3, 4, 5].map((n) =>
        resolveVoiceForLine(
          { line_id: `l${n}`, character_id: "hero", text: `Dialogue line number ${n}.` },
          { config, language: "en", computeTarget: "kaggle" },
        ),
      );

      for (const line of lines) {
        const hash = computeHashForResolvedLine(line);
        cache.put(hash, wavBuf, {
          line_id: line.lineId,
          character_id: line.characterId,
          engine: line.engine,
          model: line.model,
          voice_id: line.voiceId,
          emotion_tag: line.emotionTag,
          language: line.language,
          text: line.ttsText,
          speed: line.speed,
          license: line.license,
          source: line.source,
        });
      }

      const humanWavPath = join(dir, "human_cameo.wav");
      writeFileSync(humanWavPath, wavBuf);

      const editedLines = lines.map((orig, idx) =>
        idx === 1 || idx === 3
          ? resolveVoiceForLine(
              { line_id: orig.lineId, character_id: orig.characterId, text: `Edited ${idx + 1}!` },
              { config, language: "en", computeTarget: "kaggle" },
            )
          : orig,
      );

      const humanLine = resolveVoiceForLine(
        {
          line_id: "l_human",
          character_id: "cameo",
          text: "Recorded live.",
          custom_audio_path: humanWavPath,
        },
        { config, language: "en", computeTarget: "kaggle" },
      );
      const ingested = cache.ingestHumanVoiceDropIn(humanLine);
      assert.equal(ingested.license, "Original-Work");

      const job = exportDialogueJob({
        jobId: "job_01",
        episodeId: "ep_01",
        category: "comedy",
        language: "en",
        computeTarget: "kaggle",
        resolvedLines: [...editedLines, humanLine],
        cache,
        outputPath: join(dir, "dialogue_job.json"),
      });

      assert.equal(job.total_lines, 6);
      assert.equal(job.cached_lines, 4);
      assert.equal(job.pending_lines, 2);
      assert.deepEqual(
        job.lines.map((l) => l.line_id),
        ["l2", "l4"],
      );
      assert.equal(job.lines[0]?.repo_id, "canopylabs/orpheus-3b-0.1-ft");
      assert.equal(job.lines[0]?.repo_url, "https://huggingface.co/canopylabs/orpheus-3b-0.1-ft");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("checks all 4 local engines via python tts_worker.py --check with actionable output and zero HF_TOKEN leak", async () => {
    const worker = defaultPythonWorkerPath();
    const dummySecret = "hf_test_secret_12345";
    for (const engine of [
      "orpheus_3b",
      "chatterbox_multilingual",
      "indic_f5",
      "indic_parler_tts",
    ]) {
      try {
        const { stdout } = await execFileAsync(
          "python3",
          [worker, "--engine", engine, "--check"],
          { env: { ...process.env, HF_TOKEN: dummySecret } },
        );
        assert.match(stdout, /\[OK\]/);
        assert.equal(stdout.includes(dummySecret), false);
      } catch (error) {
        const err = error as { code?: number; stderr?: string; stdout?: string };
        assert.equal(err.code, 1, `unexpected exit code for ${engine}: ${String(err.code)}`);
        assert.match(err.stderr ?? "", /Setup:/);
        assert.equal((err.stdout ?? "").includes(dummySecret), false);
        assert.equal((err.stderr ?? "").includes(dummySecret), false);
      }
    }
  });
});
