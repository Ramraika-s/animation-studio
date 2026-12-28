import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { AudioLineCache } from "@animation-studio/audio";
import { loadStudioConfig } from "@animation-studio/core";
import {
  KAGGLE_MCP_ENDPOINT,
  KAGGLE_T4_X2_MACHINE_SHAPE,
  KaggleQuotaGatekeeper,
  assertNoPublicDatasetFlags,
  assertSafeContainedPath,
  buildKaggleMcpJobSpec,
  buildKernelMetadata,
  buildSecretsDatasetMcpSpec,
  ingestCloudTtsOutput,
  resolveSecretsDatasetRef,
  runKaggleJob,
  shardItemsAcrossGpus,
  syncHfTokenToPrivateKaggleDataset,
  toKaggleSlug,
} from "../src/index.js";

const execFileAsync = promisify(execFile);
const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const TTS_WORKER_PY = resolve(THIS_DIR, "..", "python", "kaggle_tts_worker.py");

function createTinyWavBuffer(): Buffer {
  const sampleRate = 16000;
  const numSamples = 1600;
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
  return buf;
}

describe("Kaggle T4 x 2 metadata, runner, Zip-Slip security, partial recovery, and Python worker", () => {
  const config = loadStudioConfig();

  it("enforces strict Kaggle slugs, enable_tpu: false, NvidiaTeslaT4, MCP spec, and sharding", () => {
    assert.equal(toKaggleSlug("EP 01: Split_GPU TTS!"), "ep-01-split-gpu-tts");

    const meta = buildKernelMetadata({
      kernelSlug: "studio/ep01-tts",
      title: "EP01 Split-GPU TTS",
      codeFile: "kaggle_tts_worker.py",
      datasetSources: ["studio/ep01-dialogue-job"],
    });
    assert.equal(meta.is_private, true);
    assert.equal(meta.enable_gpu, true);
    assert.equal(meta.enable_tpu, false);
    assert.equal(meta.machine_shape, KAGGLE_T4_X2_MACHINE_SHAPE);
    assert.equal(meta.enable_internet, true);
    assert.deepEqual(meta.dataset_sources, [
      "studio/ep01-dialogue-job",
      "studio/animation-studio-secrets",
    ]);

    for (const badSlug of [
      "Studio/ep01-tts",
      "studio/EP01-tts",
      "studio/ep01_tts",
      "studio/ep01 tts",
      "no-slash-slug",
      "studio/bad$slug",
    ]) {
      assert.throws(
        () =>
          buildKernelMetadata({
            kernelSlug: badSlug,
            title: "Bad",
            codeFile: "worker.py",
          }),
        /lowercase-hyphenated-slug/i,
        `expected bad slug "${badSlug}" to be rejected`,
      );
    }

    const mcpSpec = buildKaggleMcpJobSpec({
      jobId: "job_01",
      kind: "tts",
      datasetSlug: "studio/ep01-dialogue-job",
      datasetDir: "/tmp/ds",
      kernelMetadata: meta,
      maxWallClockSec: 900,
    });
    assert.equal(mcpSpec.mcp_server_url, KAGGLE_MCP_ENDPOINT);
    assert.equal(mcpSpec.secrets_dataset_slug, "studio/animation-studio-secrets");
    assert.deepEqual(mcpSpec.kernel_metadata.dataset_sources, [
      "studio/ep01-dialogue-job",
      "studio/animation-studio-secrets",
    ]);
    assert.equal(mcpSpec.operations.length, 4);
    assert.deepEqual(mcpSpec.operations[1]?.parameters.dataset_sources, [
      "studio/ep01-dialogue-job",
      "studio/animation-studio-secrets",
    ]);

    const secretMcp = buildSecretsDatasetMcpSpec({ config });
    assert.equal(secretMcp.dataset_slug, "shivamramraika/animation-studio-secrets");
    assert.equal(secretMcp.is_private, true);
    assert.equal(secretMcp.expected_filename, "hf_token.txt");
    assert.equal(
      resolveSecretsDatasetRef({ config, env: {} }),
      "shivamramraika/animation-studio-secrets",
    );
    assert.equal(
      resolveSecretsDatasetRef({ config, env: { KAGGLE_USERNAME: "other_user" } }),
      "other_user/animation-studio-secrets",
    );

    assert.throws(() => assertNoPublicDatasetFlags(["datasets", "create", "--public"]), /private/i);
    assert.throws(() => assertNoPublicDatasetFlags(["datasets", "create", "-u"]), /private/i);

    assert.deepEqual(shardItemsAcrossGpus(["a", "b", "c", "d", "e"], 2), [
      ["a", "c", "e"],
      ["b", "d"],
    ]);
  });

  it("refuses to invoke Kaggle CLI when quota guard triggers >= 80%", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-kaggle-gate-"));
    try {
      const gatekeeper = new KaggleQuotaGatekeeper({ statePath: join(dir, "quota.json") });
      gatekeeper.recordUsage({ job_id: "prior", kind: "tts", gpu_seconds: 25 * 3600 });

      let cliCalled = false;
      const res = await runKaggleJob({
        config,
        gatekeeper,
        projectedGpuSeconds: 600,
        kernelDir: dir,
        kernelSlug: "studio/test-kernel",
        outputDir: join(dir, "out"),
        execFileFn: async () => {
          cliCalled = true;
          return { stdout: "", stderr: "" };
        },
      });

      assert.equal(cliCalled, false);
      assert.equal(res.pushed, false);
      if (!res.pushed) {
        assert.equal(res.quotaGate.status, "QUOTA_EXCEEDED_USER_CHOICE_REQUIRED");
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("blocks Zip-Slip, absolute paths, and symlinks during archive and directory ingest", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-zipslip-"));
    try {
      const cache = new AudioLineCache(join(dir, "cache"));
      const outsideTarget = join(dir, "outside.wav");
      writeFileSync(outsideTarget, createTinyWavBuffer());

      // Helper to build malicious zip files via Python zipfile
      const makeBadZip = async (zipPath: string, mode: "traversal" | "abs" | "symlink") => {
        const py = `
import stat, sys, zipfile
zp, mode = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(zp, "w") as zf:
    if mode == "traversal":
        zf.writestr("../escape.wav", b"EVIL")
    elif mode == "abs":
        zf.writestr("/etc/passwd", b"EVIL")
    elif mode == "symlink":
        zi = zipfile.ZipInfo("link.wav")
        zi.create_system = 3
        zi.external_attr = (stat.S_IFLNK | 0o777) << 16
        zf.writestr(zi, "/etc/passwd")
`;
        await execFileAsync("python3", ["-c", py, zipPath, mode]);
      };

      for (const mode of ["traversal", "abs", "symlink"] as const) {
        const zipPath = join(dir, `bad_${mode}.zip`);
        await makeBadZip(zipPath, mode);
        await assert.rejects(
          () => ingestCloudTtsOutput({ outputDirOrZip: zipPath, cache }),
          /Unsafe zip entry/i,
          `malicious zip (${mode}) must be rejected`,
        );
      }

      // Directory traversal & symlink attacks
      const outDir = join(dir, "dir_attack");
      mkdirSync(outDir, { recursive: true });
      const hash = "d".repeat(64);
      assert.throws(() => assertSafeContainedPath(outDir, "../escape.wav"), /traversal/i);
      assert.throws(() => assertSafeContainedPath(outDir, "/etc/passwd"), /absolute/i);

      symlinkSync(outsideTarget, join(outDir, "evil_link.wav"));
      assert.throws(() => assertSafeContainedPath(outDir, "evil_link.wav"), /symlink/i);

      writeFileSync(
        join(outDir, "output_manifest.json"),
        JSON.stringify({
          schema_version: "1.0.0",
          job_id: "evil_job",
          episode_id: "ep_01",
          category: "comedy",
          language: "en",
          compute_backend: "kaggle",
          gpu_seconds_used: 10,
          wall_clock_sec: 10,
          completed_at: "2026-12-27T00:00:00.000Z",
          items: [
            {
              hash,
              line_id: "l1",
              character_id: "hero",
              engine: "orpheus_3b",
              model: "Orpheus 3B",
              voice_id: "tara",
              emotion_tag: null,
              language: "en",
              text: "Hi",
              speed: 1.0,
              license: "Apache-2.0",
              wav_relative_path: "evil_link.wav",
            },
          ],
          licenses: [
            {
              asset_id: "orpheus_en",
              kind: "voice_model",
              name: "Orpheus 3B",
              provider_or_author: "Canopy Labs",
              license: "Apache-2.0",
              language: "en",
              usage_stage: "final",
              attribution_required: false,
              verified_at: "2026-12-27T00:00:00.000Z",
            },
          ],
        }),
      );
      await assert.rejects(
        () => ingestCloudTtsOutput({ outputDirOrZip: outDir, cache }),
        /symlink/i,
      );
      assert.equal(cache.has(hash), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs real python kaggle_tts_worker.py with 2-GPU spawn sharding, soft cutoff recovery, and banned-model defense", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-py-tts-"));
    try {
      const hashes = ["1", "2", "3", "4"].map((c) => c.repeat(64));
      const jobPath = join(dir, "dialogue_job.json");
      const outDir = join(dir, "tts_out");

      writeFileSync(
        jobPath,
        JSON.stringify({
          schema_version: "1.0.0",
          job_id: "py_tts_01",
          episode_id: "ep_01",
          category: "comedy",
          language: "hinglish",
          compute_target: "kaggle",
          created_at: "2026-12-27T00:00:00.000Z",
          total_lines: 4,
          cached_lines: 0,
          pending_lines: 4,
          lines: hashes.map((hash, idx) => ({
            hash,
            line_id: `l${idx + 1}`,
            character_id: "hero",
            engine: "voxcpm2",
            model: "VoxCPM2 2B",
            license: "Apache-2.0",
            voice_id: "voxcpm2_hinglish_default",
            language: "hinglish",
            emotion_tag: null,
            speed: 1.0,
            pause_after_ms: 250,
            text: `Line ${idx + 1} namaste`,
            subtitle_text: `Line ${idx + 1} namaste`,
            rhubarb_text: `Line ${idx + 1} namaste`,
            output_relative_path: `${hash}/audio.wav`,
          })),
        }),
      );

      // 1. Dry-run confirms spawn context + 2-GPU round-robin sharding
      const { stdout: dryOut } = await execFileAsync("python3", [
        TTS_WORKER_PY,
        "--job",
        jobPath,
        "--output-dir",
        outDir,
        "--devices",
        "2",
        "--dry-run",
      ]);
      const dryJson = JSON.parse(dryOut) as {
        multiprocessing_context: string;
        shard_sizes: number[];
      };
      assert.equal(dryJson.multiprocessing_context, "spawn");
      assert.deepEqual(dryJson.shard_sizes, [2, 2]);

      // 2. Simulate soft cutoff after 2 of 4 lines across 2 spawned workers (exit code 4)
      let cutoffExitCode = 0;
      try {
        await execFileAsync("python3", [
          TTS_WORKER_PY,
          "--job",
          jobPath,
          "--output-dir",
          outDir,
          "--devices",
          "2",
          "--mock-backend",
          "--align",
          "--simulate-cutoff-after",
          "2",
        ]);
      } catch (err) {
        cutoffExitCode = (err as { code?: number }).code ?? -1;
      }
      assert.equal(cutoffExitCode, 4);

      // 3. Ingest partial output -> 2 completed lines cached, 2 exact remaining hashes reported
      const cache = new AudioLineCache(join(dir, "cache"));
      const gatekeeper = new KaggleQuotaGatekeeper({ statePath: join(dir, "quota.json") });
      const ingested = await ingestCloudTtsOutput({
        outputDirOrZip: outDir,
        cache,
        expectedHashes: hashes,
        alignmentOutputDir: join(dir, "align"),
        gatekeeper,
      });
      assert.equal(ingested.abortedTimeout, true);
      assert.equal(ingested.ingestedCount, 2);
      assert.equal(ingested.remainingHashes.length, 2);
      for (const h of ingested.ingestedHashes) {
        assert.equal(cache.has(h), true);
      }
      for (const h of ingested.remainingHashes) {
        assert.equal(cache.has(h), false);
      }
      assert.equal(existsSync(join(dir, "align")), true);
      assert.ok(gatekeeper.loadState().history.length === 1);

      // 4. Zip round-trip check (before auto-resume fills the remaining 2 lines)
      const zipPath = join(dir, "partial_tts.zip");
      await execFileAsync("zip", ["-q", "-r", zipPath, "."], { cwd: outDir });
      const cacheZip = new AudioLineCache(join(dir, "cache_zip"));
      const zipIngest = await ingestCloudTtsOutput({ outputDirOrZip: zipPath, cache: cacheZip });
      assert.equal(zipIngest.ingestedCount, 2);

      // 4b. Auto-resume skips the 2 pre-existing WAV + alignment entries on disk and completes the remaining 2
      const resumeRes = await execFileAsync("python3", [
        TTS_WORKER_PY,
        "--job",
        jobPath,
        "--output-dir",
        outDir,
        "--devices",
        "2",
        "--mock-backend",
        "--align",
      ]);
      assert.match(resumeRes.stdout, /cached on disk — skipping/);
      const resumedManifest = JSON.parse(readFileSync(join(outDir, "output_manifest.json"), "utf8")) as {
        items: unknown[];
        aborted_timeout: boolean;
      };
      assert.equal(resumedManifest.items.length, 4);
      assert.equal(resumedManifest.aborted_timeout, false);

      // 5. Defense-in-depth: tampered JSON with XTTS-v2 or Kokoro-82M rejected by Python worker itself
      for (const badModel of ["coqui/XTTS-v2", "Kokoro-82M"]) {
        const badJobPath = join(dir, `bad_${badModel.replace(/\W+/g, "_")}.json`);
        const rawJob = JSON.parse(readFileSync(jobPath, "utf8")) as {
          lines: Array<{ model: string }>;
        };
        rawJob.lines[0]!.model = badModel;
        writeFileSync(badJobPath, JSON.stringify(rawJob));
        await assert.rejects(() =>
          execFileAsync("python3", [
            TTS_WORKER_PY,
            "--job",
            badJobPath,
            "--output-dir",
            outDir,
            "--dry-run",
          ]),
        );
      }

      // 6. Tampered repo_id rejected by Python worker
      const badRepoPath = join(dir, "bad_repo.json");
      const badRepoJob = JSON.parse(readFileSync(jobPath, "utf8")) as {
        lines: Array<{ repo_id?: string }>;
      };
      badRepoJob.lines[0]!.repo_id = "evil/fake-maya";
      writeFileSync(badRepoPath, JSON.stringify(badRepoJob));
      await assert.rejects(() =>
        execFileAsync("python3", [TTS_WORKER_PY, "--job", badRepoPath, "--output-dir", outDir, "--dry-run"]),
      );

      // 7. Zero-stub static audit on kaggle_tts_worker.py & kaggle_audio_forge_worker.py
      const ttsSrc = readFileSync(TTS_WORKER_PY, "utf8");
      assert.doesNotMatch(ttsSrc, /import maya_tts|import orpheus_tts|import maya_transcribe/);
      assert.match(ttsSrc, /from voxcpm import VoxCPM/);
      assert.match(ttsSrc, /from maya3 import Maya3TTS/);
      assert.match(ttsSrc, /filter_maya3_pyproject_dependencies/);
      assert.match(ttsSrc, /install_maya2_native_kaggle/);
      assert.match(ttsSrc, /MayaResearch\/maya2-native\.git/);
      assert.match(ttsSrc, /\/tmp\/maya2-native/);
      assert.match(ttsSrc, /no_deps=True/);
      assert.match(ttsSrc, /build_voxcpm_from_pretrained_kwargs/);
      assert.match(ttsSrc, /load_denoiser/);
      assert.match(ttsSrc, /kwargs\["optimize"\]\s*=\s*False/);
      assert.match(ttsSrc, /synthesize_voxcpm2_with_gender_guard/);
      assert.match(ttsSrc, /from dia\.model import Dia/);
      assert.match(ttsSrc, /reference_wav_path/);
      assert.match(ttsSrc, /cfg_value/);
      assert.match(ttsSrc, /inference_timesteps/);
      assert.match(ttsSrc, /"denoise":\s*denoise/);
      assert.match(ttsSrc, /"retry_badcase":\s*retry_badcase/);
      assert.match(ttsSrc, /attn_implementation="eager"/);
      assert.match(ttsSrc, /\/tmp\/torch_constraints\.txt/);
      assert.match(ttsSrc, /USE_TF.*=.*"0"/);
      assert.match(ttsSrc, /hinglish_sanity/);
      assert.match(ttsSrc, /"chatterbox"/);
      assert.match(ttsSrc, /HF_HOME.*\/tmp\/hf_cache/);
      assert.match(ttsSrc, /select_torch_dtype/);
      assert.match(ttsSrc, /WhisperModel/);
      assert.match(ttsSrc, /libcublas\.so\.12/);
      assert.match(ttsSrc, /_load_wav_16k_mono_f32/);
      assert.doesNotMatch(ttsSrc, /torch_dtype=/);
      assert.match(ttsSrc, /unsloth\/orpheus-3b-0\.1-ft/);
      assert.match(ttsSrc, /canopylabs\/orpheus-3b-0\.1-ft/);
      assert.match(ttsSrc, /default=5400/);

      // 7b. Unit-test filter_maya3_pyproject_dependencies stripping torch/torchaudio/torchvision pins
      const filterRes = await execFileAsync("python3", [
        "-c",
        [
          "import importlib.util, json, sys",
          "spec = importlib.util.spec_from_file_location('ktw', sys.argv[1])",
          "mod = importlib.util.module_from_spec(spec)",
          "spec.loader.exec_module(mod)",
          "toml = '[project]\\nname = \"maya3\"\\ndependencies = [\"torch==2.8.0\", \"torchaudio==2.8.0\", \"torchvision>=0.20\", \"transformers>=4.48\", \"soundfile\", \"einops>=0.7\"]\\n'",
          "print(json.dumps(mod.filter_maya3_pyproject_dependencies(toml)))",
        ].join("\n"),
        TTS_WORKER_PY,
      ]);
      assert.deepEqual(JSON.parse(filterRes.stdout), [
        "transformers>=4.48",
        "soundfile",
        "einops>=0.7",
      ]);

      // 7c. Unit-test F0 gender-lock guard, Hi-Fi fallback with sibling .txt, and T4 optimize=False
      const guardPy = [
        "import importlib.util, json, math, os, sys, tempfile",
        "import numpy as np",
        "spec = importlib.util.spec_from_file_location('ktw', sys.argv[1])",
        "mod = importlib.util.module_from_spec(spec)",
        "spec.loader.exec_module(mod)",
        "sr = 48000",
        "t = np.arange(int(sr * 0.6), dtype=np.float32) / sr",
        "f_wave = 0.35 * np.sin(2.0 * math.pi * 210.0 * t)",
        "m_wave = 0.35 * np.sin(2.0 * math.pi * 110.0 * t)",
        "f0_f = mod.estimate_median_f0_hz(f_wave, sr)",
        "f0_m = mod.estimate_median_f0_hz(m_wave, sr)",
        "assert f0_f is not None and 200 <= f0_f <= 220, f'bad female f0: {f0_f}'",
        "assert f0_m is not None and 100 <= f0_m <= 120, f'bad male f0: {f0_m}'",
        "assert mod.check_f0_gender_lock(f0_f, 'female')['passed'] is True",
        "assert mod.check_f0_gender_lock(130.0, 'female')['passed'] is False",
        "assert mod.check_f0_gender_lock(f0_m, 'male')['passed'] is True",
        "assert mod.check_f0_gender_lock(175.0, 'male')['passed'] is False",
        "def fn_with_opt(repo_id, load_denoiser=False, optimize=True): pass",
        "def fn_no_opt(repo_id, load_denoiser=False): pass",
        "assert mod.build_voxcpm_from_pretrained_kwargs(fn_with_opt, False, 'cuda:0', (7, 5)) == {'load_denoiser': False, 'optimize': False}",
        "assert mod.build_voxcpm_from_pretrained_kwargs(fn_with_opt, True, 'cuda:0', (8, 6)) == {'load_denoiser': True}",
        "assert mod.build_voxcpm_from_pretrained_kwargs(fn_no_opt, False, 'cuda:0', (7, 5)) == {'load_denoiser': False}",
        "with tempfile.TemporaryDirectory() as td:",
        "    ref_wav = os.path.join(td, 'reference.wav')",
        "    ref_txt = os.path.join(td, 'reference.txt')",
        "    open(ref_wav, 'wb').close()",
        "    open(ref_txt, 'w', encoding='utf-8').write('Reference transcript line.')",
        "    calls = []",
        "    seeds = []",
        "    class FakeMdl:",
        "        def generate(self, **kw):",
        "            calls.append(kw)",
        "            return m_wave if len(calls) < 3 else f_wave",
        "    audio, meta = mod.synthesize_voxcpm2_with_gender_guard(",
        "        FakeMdl(),",
        "        {'text': 'Stay right there.', 'voice_direction': 'slow, warm, intimate', 'expected_gender': 'female', 'reference_audio_path': ref_wav},",
        "        max_rerolls=2,",
        "        seed_base=100,",
        "        set_seed_fn=lambda s: seeds.append(s),",
        "    )",
        "    assert len(calls) == 3, calls",
        "    assert seeds == [100, 101, 102], seeds",
        "    assert calls[0]['text'].startswith('(slow, warm, intimate) ')",
        "    assert calls[2]['text'] == 'Stay right there.'",
        "    assert calls[2]['prompt_wav_path'] == ref_wav",
        "    assert calls[2]['prompt_text'] == 'Reference transcript line.'",
        "    assert calls[2]['reference_wav_path'] == ref_wav",
        "    assert meta['mode_used'] == 'hifi_fallback'",
        "    assert meta['fallback_triggered'] is True",
        "    assert meta['passed'] is True",
        "print(json.dumps({'ok': True, 'f0_f': f0_f, 'f0_m': f0_m, 'attempts': meta['attempts']}))",
      ].join("\n");
      const guardRes = await execFileAsync("python3", ["-c", guardPy, TTS_WORKER_PY]);
      const guardParsed = JSON.parse(guardRes.stdout) as { ok: boolean; attempts: number };
      assert.equal(guardParsed.ok, true);
      assert.equal(guardParsed.attempts, 3);

      const afSrc = readFileSync(resolve(THIS_DIR, "..", "python", "kaggle_audio_forge_worker.py"), "utf8");
      assert.doesNotMatch(afSrc, /import moss_soundeffect|import acestep/);
      assert.match(afSrc, /AceStepPipeline/);
      assert.match(afSrc, /ACE-Step\/acestep-v15-xl-turbo-diffusers/);
      assert.match(afSrc, /DiffusionPipeline/);
      assert.match(afSrc, /select_torch_dtype/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("syncs HF_TOKEN to a strictly private Kaggle dataset (0o600 staged & cleaned) with zero secret leaks", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-hf-sync-"));
    const dummySecret = "hf_test_secret_12345";
    try {
      // Fail closed when HF_TOKEN missing or invalid prefix
      await assert.rejects(
        () =>
          syncHfTokenToPrivateKaggleDataset({
            repoRoot: dir,
            env: { KAGGLE_USERNAME: "demo_user" },
            execFileFn: async () => ({ stdout: "", stderr: "" }),
          }),
        /HF_TOKEN is not set/i,
      );
      await assert.rejects(
        () =>
          syncHfTokenToPrivateKaggleDataset({
            repoRoot: dir,
            env: { KAGGLE_USERNAME: "demo_user", HF_TOKEN: "bad_prefix_token" },
            execFileFn: async () => ({ stdout: "", stderr: "" }),
          }),
        /hf_/i,
      );

      // Version fails 404 -> falls back to strictly private create, verifies 0o600 + cleanup + redaction
      const calls: string[][] = [];
      let stagedPath = "";
      const res = await syncHfTokenToPrivateKaggleDataset({
        repoRoot: dir,
        env: { KAGGLE_USERNAME: "demo_user", HF_TOKEN: dummySecret },
        config,
        onStagedDir: (stagingDir) => {
          stagedPath = stagingDir;
          const tokenFile = join(stagingDir, "hf_token.txt");
          const metaFile = join(stagingDir, "dataset-metadata.json");
          assert.equal(statSync(tokenFile).mode & 0o777, 0o600);
          assert.equal(statSync(metaFile).mode & 0o777, 0o600);
          const meta = JSON.parse(readFileSync(metaFile, "utf8")) as { id: string };
          assert.equal(meta.id, "demo_user/animation-studio-secrets");
        },
        execFileFn: async (_bin, args) => {
          calls.push(args);
          assert.equal(args.includes("--public"), false);
          assert.equal(args.includes("-u"), false);
          if (args[1] === "version") {
            throw new Error(`404 Not Found while echoing ${dummySecret}`);
          }
          return { stdout: `Created private dataset echoing ${dummySecret}`, stderr: "" };
        },
      });

      assert.equal(res.action, "created");
      assert.equal(res.isPrivate, true);
      assert.equal(res.datasetSlug, "demo_user/animation-studio-secrets");
      assert.equal(res.stdout.includes(dummySecret), false);
      assert.match(res.stdout, /hf_\*\*\*/);
      assert.equal(calls.length, 2);
      assert.equal(existsSync(stagedPath), false, "temp staging dir must be wiped after sync");

      // Cleanup also runs on hard CLI failure and redacts raw secret from error
      let failedStagedPath = "";
      await assert.rejects(
        () =>
          syncHfTokenToPrivateKaggleDataset({
            repoRoot: dir,
            env: { KAGGLE_USERNAME: "demo_user", HF_TOKEN: dummySecret },
            createNew: true,
            onStagedDir: (s) => {
              failedStagedPath = s;
            },
            execFileFn: async () => {
              throw new Error(`Boom leaked ${dummySecret}`);
            },
          }),
        (err: Error) => {
          assert.equal(err.message.includes(dummySecret), false);
          assert.match(err.message, /hf_\*\*\*/);
          return true;
        },
      );
      assert.equal(existsSync(failedStagedPath), false, "temp staging dir must be wiped on failure");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("verifies all 3 tiers of resolve_hf_token() in kaggle_tts_worker.py without leaking dummy secret", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-tts-hftoken-"));
    const dummySecret = "hf_test_secret_12345";
    try {
      const hash = "a".repeat(64);
      const jobPath = join(dir, "job.json");
      const outDir = join(dir, "out");
      writeFileSync(
        jobPath,
        JSON.stringify({
          schema_version: "1.0.0",
          job_id: "hf_tier_job",
          episode_id: "ep_hf",
          category: "comedy",
          language: "en",
          compute_target: "kaggle",
          created_at: "2026-12-27T00:00:00.000Z",
          total_lines: 1,
          cached_lines: 0,
          pending_lines: 1,
          lines: [
            {
              hash,
              line_id: "l1",
              character_id: "hero",
              engine: "orpheus_3b",
              model: "Orpheus 3B",
              repo_id: "canopylabs/orpheus-3b-0.1-ft",
              repo_url: "https://huggingface.co/canopylabs/orpheus-3b-0.1-ft",
              license: "Apache-2.0",
              voice_id: "tara",
              language: "en",
              emotion_tag: null,
              speed: 1.0,
              pause_after_ms: 100,
              text: "Hello",
              subtitle_text: "Hello",
              rhubarb_text: "Hello",
              output_relative_path: `${hash}/audio.wav`,
            },
          ],
        }),
      );

      // Clean env without HF_TOKEN or HUGGING_FACE_HUB_TOKEN
      const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
      delete cleanEnv.HF_TOKEN;
      delete cleanEnv.HUGGING_FACE_HUB_TOKEN;

      // Tier 1: environment variable
      const tier1 = await execFileAsync(
        "python3",
        [TTS_WORKER_PY, "--job", jobPath, "--output-dir", outDir, "--dry-run"],
        { env: { ...cleanEnv, HF_TOKEN: dummySecret } },
      );
      assert.equal(tier1.stdout.includes(dummySecret), false);
      assert.equal(tier1.stderr.includes(dummySecret), false);
      const t1Json = JSON.parse(tier1.stdout) as { hf_token_configured: boolean; hf_token_source: string };
      assert.equal(t1Json.hf_token_configured, true);
      assert.equal(t1Json.hf_token_source, "env:HF_TOKEN");

      // Tier 2: mocked kaggle_secrets.UserSecretsClient via temp PYTHONPATH
      const mockPyDir = join(dir, "mock_kaggle_secrets");
      mkdirSync(mockPyDir, { recursive: true });
      writeFileSync(
        join(mockPyDir, "kaggle_secrets.py"),
        `class UserSecretsClient:\n    def get_secret(self, key):\n        return "${dummySecret}" if key == "HF_TOKEN" else ""\n`,
      );
      const tier2 = await execFileAsync(
        "python3",
        [TTS_WORKER_PY, "--job", jobPath, "--output-dir", outDir, "--dry-run"],
        { env: { ...cleanEnv, PYTHONPATH: mockPyDir } },
      );
      assert.equal(tier2.stdout.includes(dummySecret), false);
      assert.equal(tier2.stderr.includes(dummySecret), false);
      const t2Json = JSON.parse(tier2.stdout) as { hf_token_configured: boolean; hf_token_source: string };
      assert.equal(t2Json.hf_token_configured, true);
      assert.equal(t2Json.hf_token_source, "kaggle_secrets");

      // Tier 3: --secrets-file private dataset file (with whitespace) + mock execution manifest leak check
      const secretsFile = join(dir, "hf_token.txt");
      writeFileSync(secretsFile, `  ${dummySecret}\n`);
      const tier3 = await execFileAsync(
        "python3",
        [
          TTS_WORKER_PY,
          "--job",
          jobPath,
          "--output-dir",
          outDir,
          "--secrets-file",
          secretsFile,
          "--mock-backend",
        ],
        { env: cleanEnv },
      );
      assert.equal(tier3.stdout.includes(dummySecret), false);
      assert.equal(tier3.stderr.includes(dummySecret), false);
      const manifestRaw = readFileSync(join(outDir, "output_manifest.json"), "utf8");
      assert.equal(manifestRaw.includes(dummySecret), false);
      assert.match(manifestRaw, /canopylabs\/orpheus-3b-0\.1-ft/);

      // Direct check of tier-3 dry-run metadata (also verifies HF_TOKEN= prefix + quotes stripping & default 5400s cutoff)
      const prefixedSecretsFile = join(dir, "hf_token_prefixed.txt");
      writeFileSync(prefixedSecretsFile, `export HF_TOKEN="${dummySecret}"\n`);
      const tier3Dry = await execFileAsync(
        "python3",
        [TTS_WORKER_PY, "--job", jobPath, "--output-dir", outDir, "--secrets-file", prefixedSecretsFile, "--dry-run"],
        { env: cleanEnv },
      );
      assert.equal(tier3Dry.stdout.includes(dummySecret), false);
      const t3Json = JSON.parse(tier3Dry.stdout) as {
        hf_token_configured: boolean;
        hf_token_source: string;
        max_wall_clock_sec: number;
      };
      assert.equal(t3Json.hf_token_configured, true);
      assert.equal(t3Json.hf_token_source, "secrets_file");
      assert.equal(t3Json.max_wall_clock_sec, 5400);

      // Verify omitted repo_id defaults to ungated unsloth/orpheus-3b-0.1-ft
      const unslothJobPath = join(dir, "unsloth_job.json");
      const unslothOutDir = join(dir, "unsloth_out");
      writeFileSync(
        unslothJobPath,
        JSON.stringify({
          schema_version: "1.0.0",
          job_id: "unsloth_default_job",
          episode_id: "ep_unsloth",
          category: "history",
          language: "en",
          compute_target: "kaggle",
          created_at: "2026-12-27T00:00:00.000Z",
          total_lines: 1,
          cached_lines: 0,
          pending_lines: 1,
          lines: [
            {
              hash,
              line_id: "l1",
              character_id: "narrator",
              engine: "orpheus_3b",
              model: "Orpheus 3B",
              license: "Apache-2.0",
              voice_id: "dan",
              language: "en",
              emotion_tag: null,
              speed: 1.0,
              pause_after_ms: 100,
              text: "Hello",
              subtitle_text: "Hello",
              rhubarb_text: "Hello",
              output_relative_path: `${hash}/audio.wav`,
            },
          ],
        }),
      );
      await execFileAsync(
        "python3",
        [TTS_WORKER_PY, "--job", unslothJobPath, "--output-dir", unslothOutDir, "--mock-backend"],
        { env: cleanEnv },
      );
      const unslothManifest = readFileSync(join(unslothOutDir, "output_manifest.json"), "utf8");
      assert.match(unslothManifest, /unsloth\/orpheus-3b-0\.1-ft/);

      // Tier 3 Kaggle 2026 & legacy mount path resolution matrix
      const mountCases: Array<{
        label: string;
        relPath: string;
        expectedSource: string;
      }> = [
        {
          label: "pinned_2026",
          relPath: "datasets/shivamramraika/animation-studio-secrets/hf_token.txt",
          expectedSource: "kaggle_dataset_2026_pinned",
        },
        {
          label: "glob_2026",
          relPath: "datasets/anotheruser/animation-studio-secrets/hf_token.txt",
          expectedSource: "kaggle_dataset_2026_glob",
        },
        {
          label: "legacy",
          relPath: "animation-studio-secrets/hf_token.txt",
          expectedSource: "kaggle_dataset_legacy",
        },
        {
          label: "recursive",
          relPath: "nested/mount/animation-studio-secrets/hf_token.txt",
          expectedSource: "kaggle_dataset_recursive",
        },
      ];
      for (const mc of mountCases) {
        const inputRoot = join(dir, `kaggle_input_${mc.label}`);
        const secretPath = join(inputRoot, mc.relPath);
        mkdirSync(dirname(secretPath), { recursive: true });
        writeFileSync(secretPath, `  ${dummySecret}\n`);
        const res = await execFileAsync(
          "python3",
          [
            TTS_WORKER_PY,
            "--job",
            jobPath,
            "--output-dir",
            outDir,
            "--kaggle-input-root",
            inputRoot,
            "--dry-run",
          ],
          { env: cleanEnv },
        );
        assert.equal(res.stdout.includes(dummySecret), false);
        assert.equal(res.stderr.includes(dummySecret), false);
        const parsed = JSON.parse(res.stdout) as { hf_token_configured: boolean; hf_token_source: string };
        assert.equal(parsed.hf_token_configured, true, `case ${mc.label}`);
        assert.equal(parsed.hf_token_source, mc.expectedSource, `case ${mc.label}`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
