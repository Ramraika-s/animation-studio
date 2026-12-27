import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { syncAudioLibrary } from "@animation-studio/audio";
import { loadStudioConfig } from "@animation-studio/core";
import {
  AudioForgeJobSchema,
  KaggleQuotaGatekeeper,
  createAudioForgeJob,
  ingestAudioForgeOutput,
} from "../src/index.js";

const execFileAsync = promisify(execFile);
const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const AUDIO_FORGE_WORKER_PY = resolve(THIS_DIR, "..", "python", "kaggle_audio_forge_worker.py");

describe("On-Demand Cloud Audio Forge (MOSS-SoundEffect-v2.0 + ACE-Step 1.5)", () => {
  const config = loadStudioConfig();

  it("enforces 80% Kaggle quota guard and rejects >30s SFX, banned tokens & unsafe filenames", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-af-gate-"));
    try {
      const gatekeeper = new KaggleQuotaGatekeeper({ statePath: join(dir, "quota.json") });
      gatekeeper.recordUsage({ job_id: "prior", kind: "forge", gpu_seconds: 24.5 * 3600 });

      const blocked = createAudioForgeJob({
        jobId: "af_blocked",
        config,
        computeTarget: "kaggle",
        gatekeeper,
        tasks: [
          {
            taskId: "t1",
            kind: "sfx",
            bucket: "foley",
            filename: "footstep.wav",
            prompt: "Soft wood floor footstep",
            durationSec: 2,
          },
        ],
      });
      assert.equal(blocked.allowed, false);
      assert.equal(blocked.job, null);
      assert.equal(blocked.quotaGate.status, "QUOTA_EXCEEDED_USER_CHOICE_REQUIRED");

      // >30s SFX must fail
      assert.throws(() =>
        createAudioForgeJob({
          jobId: "af_too_long",
          config,
          computeTarget: "colab_fallback",
          tasks: [
            {
              taskId: "t1",
              kind: "sfx",
              bucket: "ambience",
              filename: "too_long.wav",
              prompt: "City rain",
              durationSec: 31,
            },
          ],
        }),
      );

      // Unsafe traversal filename must fail
      assert.throws(() =>
        createAudioForgeJob({
          jobId: "af_bad_file",
          config,
          computeTarget: "colab_fallback",
          tasks: [
            {
              taskId: "t1",
              kind: "sfx",
              bucket: "foley",
              filename: "../escape.wav",
              prompt: "Click",
              durationSec: 1,
            },
          ],
        }),
      );

      // Banned token inside prompt rejected
      assert.equal(
        AudioForgeJobSchema.safeParse({
          schema_version: "1.0.0",
          job_id: "af_banned",
          compute_target: "local",
          created_at: "2026-12-27T00:00:00.000Z",
          tasks: [
            {
              task_id: "t1",
              kind: "sfx",
              engine: "moss_soundeffect_v2",
              repo_id: "OpenMOSS-Team/MOSS-SoundEffect-v2.0",
              repo_url: "https://huggingface.co/OpenMOSS-Team/MOSS-SoundEffect-v2.0",
              license: "Apache-2.0",
              bucket: "foley",
              filename: "bad.wav",
              prompt: "Generated with bria-rmbg",
              duration_sec: 2,
              sample_rate: 48000,
            },
          ],
        }).success,
        false,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs kaggle_audio_forge_worker.py (spawn shard, 4 Kaggle mount layouts, cutoff exit 4, zero leak) and ingests into assets/audio/", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-af-e2e-"));
    const dummySecret = "hf_test_secret_12345";
    try {
      const jobPath = join(dir, "audio_forge_job.json");
      const outDir = join(dir, "af_out");
      const audioRoot = join(dir, "assets", "audio");
      const gatekeeper = new KaggleQuotaGatekeeper({ statePath: join(dir, "quota.json") });

      const created = createAudioForgeJob({
        jobId: "af_job_01",
        config,
        computeTarget: "kaggle",
        gatekeeper,
        outputPath: jobPath,
        tasks: [
          {
            taskId: "sfx_1",
            kind: "sfx",
            bucket: "impacts",
            filename: "door_slam.wav",
            prompt: "Heavy wooden door slam in echoing hall",
            durationSec: 2.5,
            tags: ["door", "impact"],
          },
          {
            taskId: "sfx_2",
            kind: "sfx",
            bucket: "comedy",
            filename: "chai_slurp.wav",
            prompt: "Comedic loud hot tea slurp",
            durationSec: 1.5,
            tags: ["tea"],
          },
          {
            taskId: "bgm_1",
            kind: "bgm",
            bucket: "dark_romance",
            filename: "series_theme.wav",
            prompt: "Gothic dramatic cello and piano motif",
            durationSec: 20,
            moodTags: ["noir", "tension"],
          },
          {
            taskId: "bgm_2",
            kind: "bgm",
            bucket: "stings",
            filename: "cliffhanger_sting.wav",
            prompt: "Short suspenseful orchestral hit",
            durationSec: 6,
            moodTags: ["cliffhanger"],
          },
        ],
      });
      assert.equal(created.allowed, true);

      const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
      delete cleanEnv.HF_TOKEN;
      delete cleanEnv.HUGGING_FACE_HUB_TOKEN;

      // Test all 4 Kaggle mount layouts on audio forge worker
      const mountCases = [
        ["datasets/shivamramraika/animation-studio-secrets/hf_token.txt", "kaggle_dataset_2026_pinned"],
        ["datasets/other/animation-studio-secrets/hf_token.txt", "kaggle_dataset_2026_glob"],
        ["animation-studio-secrets/hf_token.txt", "kaggle_dataset_legacy"],
        ["deep/sub/animation-studio-secrets/hf_token.txt", "kaggle_dataset_recursive"],
      ] as const;

      for (const [rel, expectedSource] of mountCases) {
        const inputRoot = join(dir, `in_${expectedSource}`);
        const sPath = join(inputRoot, rel);
        mkdirSync(dirname(sPath), { recursive: true });
        writeFileSync(sPath, `  ${dummySecret}\n`);
        const dry = await execFileAsync(
          "python3",
          [
            AUDIO_FORGE_WORKER_PY,
            "--job",
            jobPath,
            "--output-dir",
            outDir,
            "--devices",
            "2",
            "--kaggle-input-root",
            inputRoot,
            "--dry-run",
          ],
          { env: cleanEnv },
        );
        assert.equal(dry.stdout.includes(dummySecret), false);
        assert.equal(dry.stderr.includes(dummySecret), false);
        const dryJson = JSON.parse(dry.stdout) as {
          multiprocessing_context: string;
          shard_sizes: number[];
          torchdynamo_disable: string;
          hf_token_source: string;
        };
        assert.equal(dryJson.multiprocessing_context, "spawn");
        assert.deepEqual(dryJson.shard_sizes, [2, 2]);
        assert.equal(dryJson.torchdynamo_disable, "1");
        assert.equal(dryJson.hf_token_source, expectedSource);
      }

      // Soft cutoff after 2 of 4 tasks -> exit code 4, Z timestamp, zero leak
      const pinnedRoot = join(dir, "in_kaggle_dataset_2026_pinned");
      let cutoffCode = 0;
      try {
        await execFileAsync(
          "python3",
          [
            AUDIO_FORGE_WORKER_PY,
            "--job",
            jobPath,
            "--output-dir",
            outDir,
            "--devices",
            "2",
            "--kaggle-input-root",
            pinnedRoot,
            "--mock-backend",
            "--simulate-cutoff-after",
            "2",
          ],
          { env: cleanEnv },
        );
      } catch (err) {
        const e = err as { code?: number; stdout?: string; stderr?: string };
        cutoffCode = e.code ?? -1;
        assert.equal((e.stdout ?? "").includes(dummySecret), false);
        assert.equal((e.stderr ?? "").includes(dummySecret), false);
      }
      assert.equal(cutoffCode, 4);

      const rawManifest = readFileSync(join(outDir, "audio_forge_manifest.json"), "utf8");
      assert.equal(rawManifest.includes(dummySecret), false);
      const manifestJson = JSON.parse(rawManifest) as { completed_at: string };
      assert.match(manifestJson.completed_at, /Z$/);

      // Zip-Slip check on ingestAudioForgeOutput
      const evilZip = join(dir, "evil.zip");
      await execFileAsync("python3", [
        "-c",
        `import sys, zipfile\nwith zipfile.ZipFile(sys.argv[1], "w") as zf: zf.writestr("../escape.wav", b"EVIL")`,
        evilZip,
      ]);
      await assert.rejects(
        () => ingestAudioForgeOutput({ outputDirOrZip: evilZip, audioRoot }),
        /Unsafe zip entry/i,
      );

      // Clean ingest + real syncAudioLibrary integration
      const ingested = await ingestAudioForgeOutput({
        outputDirOrZip: outDir,
        audioRoot,
        gatekeeper,
      });
      assert.equal(ingested.abortedTimeout, true);
      assert.equal(ingested.ingested.length, 2);
      assert.equal(ingested.remainingTaskIds.length, 2);
      for (const item of ingested.ingested) {
        assert.equal(existsSync(item.wavPath), true);
        assert.equal(existsSync(item.sidecarPath), true);
      }
      assert.equal(gatekeeper.loadState().history.some((h) => h.kind === "audio_forge"), true);

      const synced = await syncAudioLibrary({
        audioRoot,
        libraryPath: join(audioRoot, "audio_library.json"),
      });
      assert.equal(synced.added, 2);
      assert.ok(synced.library.tracks.every((t) => t.license === "Apache-2.0" || t.license === "MIT"));

      // Tampered job with >30s SFX rejected by Python worker
      const badJobPath = join(dir, "bad_sfx.json");
      const rawJob = JSON.parse(readFileSync(jobPath, "utf8")) as {
        tasks: Array<{ duration_sec: number }>;
      };
      rawJob.tasks[0]!.duration_sec = 45;
      writeFileSync(badJobPath, JSON.stringify(rawJob));
      await assert.rejects(() =>
        execFileAsync("python3", [AUDIO_FORGE_WORKER_PY, "--job", badJobPath, "--output-dir", outDir, "--dry-run"]),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
