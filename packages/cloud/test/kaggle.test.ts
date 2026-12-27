import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
  assertSafeContainedPath,
  buildKaggleMcpJobSpec,
  buildKernelMetadata,
  ingestCloudTtsOutput,
  runKaggleJob,
  shardItemsAcrossGpus,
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
    assert.equal(mcpSpec.operations.length, 4);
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
            engine: "maya2_native",
            model: "Maya 2 Native (Maya3)",
            license: "Apache-2.0",
            voice_id: "maya_hinglish_default",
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

      // 4. Zip round-trip check
      const zipPath = join(dir, "partial_tts.zip");
      await execFileAsync("zip", ["-q", "-r", zipPath, "."], { cwd: outDir });
      const cacheZip = new AudioLineCache(join(dir, "cache_zip"));
      const zipIngest = await ingestCloudTtsOutput({ outputDirOrZip: zipPath, cache: cacheZip });
      assert.equal(zipIngest.ingestedCount, 2);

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
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
