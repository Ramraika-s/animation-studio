import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import {
  MAYA2_MIMI_ATTRIBUTION,
  createEpisodeLicenseManifest,
  loadStudioConfig,
} from "@animation-studio/core";
import {
  AudioLineCache,
  DEFAULT_DARK_ROMANCE_VOICE_DIRECTION,
  DEFAULT_HISTORY_NARRATOR_DIRECTION,
  VoiceProfileSchema,
  buildVoiceLicenseEntries,
  checkKaggleQuotaGuard,
  computeDialogueLineHash,
  computeHashForResolvedLine,
  createLocalTtsAdapter,
  defaultPythonWorkerPath,
  ensureLocalTtsRuntime,
  exportDialogueJob,
  normalizeDialogueText,
  normalizeTextForMaya2Native,
  planLocalTtsBootstrap,
  resolveDefaultVoxCpmCfg,
  resolveVoiceForLine,
  validateStyleOnlyVoiceDirection,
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

describe("TTS router, normalizer, cache, lazy bootstrap, real tts_worker.py, and job exporter", () => {
  const config = loadStudioConfig();

  it("routes final locked voice stack (VoxCPM2 EN, Maya 2 Native HI/Hinglish w/ Mimi credit, Dia 1.6B, Indic-Speak) and logs licenses", () => {
    const locks = {
      villain: {
        engine: "voxcpm2" as const,
        voice_id: "villain_clone_01",
        speed: 0.95,
        reference_audio_path: "/tmp/ref_villain.wav",
        reference_transcript: "You are too late.",
        voxcpm_mode: "hifi_continuation" as const,
        cfg_value: 1.7,
        lora_adapter_path: "/tmp/lora_villain",
      },
    };

    const enKaggle = resolveVoiceForLine(
      { line_id: "l1", character_id: "narrator", text: "[laughs] Wait what?", voice_direction: "low dangerous whisper" },
      { config, language: "en", computeTarget: "kaggle", characterVoiceLocks: locks },
    );
    assert.equal(enKaggle.engine, "voxcpm2");
    assert.equal(enKaggle.repoId, "openbmb/VoxCPM2");
    assert.equal(enKaggle.license, "Apache-2.0");
    assert.equal(enKaggle.voxcpmMode, "controllable_clone");
    assert.equal(enKaggle.cfgValue, 1.75);
    assert.equal(enKaggle.inferenceTimesteps, 15);
    assert.equal(enKaggle.denoise, false);
    assert.equal(enKaggle.retryBadcase, true);
    assert.equal(enKaggle.voiceDirection, "low dangerous whisper");

    // Category-aware VoxCPM2 defaults: Dark Romance 1.9, History 1.75, strictly 3-5 style-only words
    assert.equal(resolveDefaultVoxCpmCfg("dark_romance"), 1.9);
    assert.equal(resolveDefaultVoxCpmCfg("history"), 1.75);
    assert.equal(DEFAULT_DARK_ROMANCE_VOICE_DIRECTION, "slow, warm, intimate");
    assert.equal(DEFAULT_HISTORY_NARRATOR_DIRECTION, "lively, witty, conversational");
    assert.equal(validateStyleOnlyVoiceDirection(DEFAULT_DARK_ROMANCE_VOICE_DIRECTION).valid, true);
    assert.equal(validateStyleOnlyVoiceDirection(DEFAULT_HISTORY_NARRATOR_DIRECTION).valid, true);
    assert.equal(validateStyleOnlyVoiceDirection("low deep baritone alto mezzo").valid, false);
    assert.equal(validateStyleOnlyVoiceDirection("slow warm intimate guarded composed dramatic").valid, false);
    const drDefault = resolveVoiceForLine(
      { line_id: "dr_1", character_id: "lead", text: "Stay." },
      { config, language: "en", category: "dark_romance", computeTarget: "kaggle" },
    );
    assert.equal(drDefault.cfgValue, 1.9);

    const hiKaggle = resolveVoiceForLine(
      { line_id: "l2", character_id: "hero", text: "[sighs] Arre yaar ₹500 gaye!" },
      { config, language: "hinglish", computeTarget: "kaggle", characterVoiceLocks: locks },
    );
    assert.equal(hiKaggle.engine, "maya2_native");
    assert.equal(hiKaggle.repoId, "maya-research/maya2-native");
    assert.equal(hiKaggle.license, "Apache-2.0");
    assert.match(hiKaggle.ttsText, /paanch sau rupaye/i);

    const hiLocal = resolveVoiceForLine(
      { line_id: "l3", character_id: "hero", text: "[laughs] नमस्ते दोस्त!" },
      { config, language: "hi", computeTarget: "local", characterVoiceLocks: locks },
    );
    assert.equal(hiLocal.engine, "indic_parler_tts");
    assert.equal(hiLocal.repoId, "ai4bharat/indic-parler-tts");
    assert.equal(hiLocal.license, "Apache-2.0");
    assert.equal(hiLocal.ttsText, "नमस्ते दोस्त!");

    const skitDia = resolveVoiceForLine(
      { line_id: "l3b", character_id: "duo", text: "[S1] Wait. [S2] [laughs] No.", two_speaker: true },
      { config, language: "en", computeTarget: "kaggle" },
    );
    assert.equal(skitDia.engine, "dia_1_6b");
    assert.equal(skitDia.ttsText, "[S1] Wait. [S2] (laughs) No.");

    const indicLocked = resolveVoiceForLine(
      { line_id: "l4", character_id: "sidekick", text: "[sighs] Kya scene hai?" },
      {
        config,
        language: "hinglish",
        computeTarget: "local",
        characterVoiceLocks: {
          sidekick: { engine: "indic_speak", voice_id: "Amit", speed: 1.0 },
        },
      },
    );
    assert.equal(indicLocked.engine, "indic_speak");
    assert.equal(indicLocked.repoId, "bodhan-ai/indic-speak");
    assert.equal(indicLocked.license, "Indic-Open-Model-1.0");
    assert.equal(indicLocked.ttsText, "Kya scene hai?");

    const locked = resolveVoiceForLine(
      { line_id: "l5", character_id: "villain", text: "You are too late." },
      { config, language: "en", computeTarget: "kaggle", characterVoiceLocks: locks },
    );
    assert.equal(locked.source, "character_bible_lock");
    assert.equal(locked.engine, "voxcpm2");
    assert.equal(locked.repoId, "openbmb/VoxCPM2");
    assert.equal(locked.license, "Apache-2.0");
    assert.equal(locked.voxcpmMode, "hifi_continuation");
    assert.equal(locked.cfgValue, 1.7);
    assert.equal(locked.loraAdapterPath, "/tmp/lora_villain");

    const licenseEntries = buildVoiceLicenseEntries([
      enKaggle,
      hiKaggle,
      hiLocal,
      skitDia,
      indicLocked,
      locked,
    ]);
    assert.ok(licenseEntries.every((e) => typeof e.source_url === "string" && e.source_url.startsWith("https://")));
    const mayaEntry = licenseEntries.find((e) => e.name === "Maya 2 Native");
    assert.equal(mayaEntry?.attribution_required, true);
    assert.equal(mayaEntry?.attribution_text, MAYA2_MIMI_ATTRIBUTION);

    const indicEntry = licenseEntries.find((e) => e.name === "Indic-Speak");
    assert.equal(indicEntry?.attribution_required, true);
    assert.equal(
      indicEntry?.attribution_text,
      "Built with Indic-Speak from Bodhan AI / AI4Bharat.",
    );

    const manifest = createEpisodeLicenseManifest({
      episode_id: "ep_all_v2_voices",
      category: "comedy",
      entries: licenseEntries,
    });
    assert.equal(manifest.commercial_safe, true);
    // enKaggle and locked share voxcpm2/en, so buildVoiceLicenseEntries deduplicates to 5 unique entries.
    assert.equal(manifest.entries.length, 5);
  });

  it("hard-bans Chatterbox, rejects banned models + Kokoro-82M, and blocks cloud-primary engines locally", () => {
    const disallowed = [
      "coqui/XTTS-v2",
      "rany2/edge-tts",
      "Fish Audio S2-Pro",
      "facebook/mms-tts-hin",
      "microsoft/VibeVoice-1.5B",
      "nari-labs/Dia2-2B",
      "black-forest-labs/FLUX.2-klein-9B",
      "ResembleAI/chatterbox",
      "chatterbox_multilingual",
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
    assert.throws(() => createLocalTtsAdapter("voxcpm2"), /cloud GPU primary/i);
    assert.throws(() => createLocalTtsAdapter("maya2_native"), /cloud GPU primary/i);
    assert.throws(() => createLocalTtsAdapter("qwen3_tts"), /cloud GPU primary/i);
    assert.throws(() => createLocalTtsAdapter("dia_1_6b"), /cloud GPU primary/i);
  });

  it("normalizes numbers, dates, currencies, symbols, and URLs for Maya 2 Native while keeping inline emotion tags", () => {
    assert.equal(
      normalizeTextForMaya2Native("[laughs] Chai ₹500 ki hai & 10% tax!", "hinglish"),
      "[laughs] Chai paanch sau rupaye ki hai aur das pratishat tax!",
    );
    assert.equal(
      normalizeTextForMaya2Native("Paid ₹500 and $20 on 2026-05-12 at https://example.com/a", "en"),
      "Paid five hundred rupees and twenty dollars on twelve May two thousand twenty six at example dot com slash a",
    );
  });

  it("validates style-only cloning tags and gender across all 11 dark_romance and history voice profiles", async () => {
    const { existsSync, readdirSync } = await import("node:fs");
    const repoRoot = join(import.meta.dirname, "..", "..", "..");
    let count = 0;
    for (const category of ["dark_romance", "history"] as const) {
      const voicesRoot = join(repoRoot, "assets", "library", category, "voices");
      for (const entry of readdirSync(voicesRoot, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const profilePath = join(voicesRoot, entry.name, "voice_profile.json");
        if (!existsSync(profilePath)) continue;
        const raw = JSON.parse(readFileSync(profilePath, "utf8")) as Record<string, unknown>;
        const profile = VoiceProfileSchema.parse(raw);
        assert.ok(
          profile.gender === "female" || profile.gender === "male",
          `${profilePath} must declare gender`,
        );
        assert.ok(profile.voice_direction, `${profilePath} must declare voice_direction`);
        const check = validateStyleOnlyVoiceDirection(profile.voice_direction);
        assert.equal(
          check.valid,
          true,
          `${profilePath} failed style-only direction check: ${check.errors.join("; ")}`,
        );
        count += 1;
      }
    }
    assert.equal(count, 11);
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
      normalizeDialogueText(raw, { target: "tts", engine: "voxcpm2", language: "hinglish" }),
      "[laughs] भाई, seriously?! [sighs]",
    );
    assert.equal(
      normalizeDialogueText(raw, { target: "tts", engine: "indic_speak", language: "hi" }),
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

  it("plans and runs lazy on-demand uv Python 3.12 bootstrap via mocked exec without creating .venv or downloading weights", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-boot-"));
    try {
      const plan = planLocalTtsBootstrap({ engine: "orpheus_3b", workspaceRoot: dir, uvPath: "/usr/bin/uv" });
      assert.equal(plan.needsVenv, true);
      assert.equal(plan.needsGgufDownload, true);
      assert.equal(plan.commands.length, 3);
      assert.deepEqual(plan.commands[0]?.args.slice(0, 3), ["venv", "--python", "3.12"]);
      assert.ok(plan.packagesToInstall.includes("snac"));
      assert.match(plan.ggufPath ?? "", /orpheus-3b-0\.1-ft-Q8_0\.gguf$/);

      const calls: Array<{ bin: string; args: string[] }> = [];
      const res = await ensureLocalTtsRuntime({
        engine: "orpheus_3b",
        workspaceRoot: dir,
        uvPath: "/usr/bin/uv",
        execFileFn: async (bin, args) => {
          calls.push({ bin, args });
          return { stdout: "ok", stderr: "" };
        },
      });
      assert.equal(res.executedCommands, 3);
      assert.equal(calls.length, 3);
      assert.equal(calls[0]?.bin, "/usr/bin/uv");

      const indicPlan = planLocalTtsBootstrap({ engine: "indic_speak", workspaceRoot: dir, uvPath: "/usr/bin/uv" });
      assert.equal(indicPlan.needsGgufDownload, false);
      assert.ok(indicPlan.packagesToInstall.includes("transformers"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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
      assert.equal(job.lines[0]?.repo_id, "openbmb/VoxCPM2");
      assert.equal(job.lines[0]?.voxcpm_mode, "controllable_clone");
      assert.equal(job.lines[0]?.cfg_value, 1.75);
      assert.equal(job.lines[0]?.inference_timesteps, 15);
      assert.equal(job.lines[0]?.denoise, false);
      assert.equal(job.lines[0]?.retry_badcase, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("verifies tts_worker.py has zero exit-code-3 stubs, strips Indic-Speak tags, and decodes mocked llama-server + SNAC 7-token frames to 24 kHz WAV", async () => {
    const worker = defaultPythonWorkerPath();
    const workerSrc = readFileSync(worker, "utf8");
    assert.doesNotMatch(workerSrc, /return\s+3\b/, "tts_worker.py must not contain exit-code-3 stub");

    const dummySecret = "hf_test_secret_12345";
    for (const engine of ["orpheus_3b", "indic_parler_tts", "indic_speak"]) {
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

    const dir = mkdtempSync(join(tmpdir(), "anim-studio-local-tts-"));
    try {
      // 1. Indic-Speak mock-backend strips emotion tags cleanly & assigns default speaker
      const indicWav = join(dir, "indic.wav");
      const { stdout: indicOut } = await execFileAsync("python3", [
        worker,
        "--engine",
        "indic_speak",
        "--language",
        "hinglish",
        "--text",
        "[laughs] Arre bhai, [sighs] suno!",
        "--output",
        indicWav,
        "--mock-backend",
      ]);
      const indicMeta = JSON.parse(indicOut) as { normalized_text: string; speaker: string; sample_rate: number };
      assert.equal(indicMeta.normalized_text, "Arre bhai, suno!");
      assert.equal(indicMeta.speaker, "Amit");
      assert.equal(indicMeta.sample_rate, 24000);
      assert.equal(readFileSync(indicWav).subarray(0, 4).toString("ascii"), "RIFF");

      // 2. End-to-end Orpheus 3B against a mock local HTTP llama-server + mock snac module
      const mockSnacDir = join(dir, "mock_snac");
      mkdirSync(mockSnacDir, { recursive: true });
      writeFileSync(
        join(mockSnacDir, "snac.py"),
        [
          "import math",
          "class SNAC:",
          "    @classmethod",
          "    def from_pretrained(cls, repo_id):",
          "        assert repo_id == 'hubertsiuzdak/snac_24khz'",
          "        return cls()",
          "    def eval(self): return self",
          "    def decode(self, codes):",
          "        assert len(codes) == 3 and len(codes[0]) == 2 and len(codes[1]) == 4 and len(codes[2]) == 8",
          "        return [math.sin(2.0 * math.pi * 440.0 * i / 24000.0) * 0.2 for i in range(4800)]",
        ].join("\n"),
        "utf8",
      );

      // 2 valid 7-token SNAC frames encoded as <custom_token_N>
      const frame = (v: number) =>
        [
          v + 10,
          v + 10 + 4096,
          v + 10 + 2 * 4096,
          v + 10 + 3 * 4096,
          v + 10 + 4 * 4096,
          v + 10 + 5 * 4096,
          v + 10 + 6 * 4096,
        ]
          .map((id) => `<custom_token_${id}>`)
          .join("");
      const mockCompletion = `${frame(42)}${frame(99)}`;

      let receivedPrompt = "";
      const server = createServer((req, res) => {
        if (req.url === "/health") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ status: "ok" }));
          return;
        }
        if (req.url === "/completion" && req.method === "POST") {
          const chunks: Buffer[] = [];
          req.on("data", (c) => chunks.push(c as Buffer));
          req.on("end", () => {
            const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { prompt: string };
            receivedPrompt = body.prompt;
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({ content: mockCompletion }));
          });
          return;
        }
        res.writeHead(404);
        res.end();
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const addr = server.address();
      assert.ok(addr && typeof addr === "object");
      const serverUrl = `http://127.0.0.1:${addr.port}`;

      try {
        const orpheusWav = join(dir, "orpheus.wav");
        const { stdout: orphOut } = await execFileAsync(
          "python3",
          [
            worker,
            "--engine",
            "orpheus_3b",
            "--voice-id",
            "tara",
            "--language",
            "en",
            "--text",
            "[laughs] Wait for it!",
            "--server-url",
            serverUrl,
            "--output",
            orpheusWav,
          ],
          { env: { ...process.env, PYTHONPATH: mockSnacDir } },
        );
        const orphMeta = JSON.parse(orphOut) as { frames: number; samples: number; sample_rate: number };
        assert.match(receivedPrompt, /<\|audio\|>tara: \[laughs\] Wait for it!<\|eot_id\|>/);
        assert.equal(orphMeta.frames, 2);
        assert.equal(orphMeta.samples, 4800);
        assert.equal(orphMeta.sample_rate, 24000);
        const wavBuf = readFileSync(orpheusWav);
        assert.equal(wavBuf.subarray(0, 4).toString("ascii"), "RIFF");
        assert.equal(wavBuf.readUInt32LE(24), 24000);
      } finally {
        server.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
