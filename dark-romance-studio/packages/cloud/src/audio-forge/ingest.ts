import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createEpisodeLicenseManifest, findWorkspaceRoot } from "@dark-romance-studio/core";
import { assertSafeContainedPath, prepareOutputRoot } from "../kaggle/ingest.js";
import type { KaggleQuotaGatekeeper } from "../quota/guard.js";
import {
  APPROVED_BGM_REPO_URL,
  APPROVED_SFX_REPO_URL,
  AudioForgeOutputManifestSchema,
  type AudioForgeOutputManifest,
} from "./schema.js";

export interface IngestAudioForgeOutputOptions {
  outputDirOrZip: string;
  audioRoot?: string;
  gatekeeper?: KaggleQuotaGatekeeper;
}

export interface IngestAudioForgeItemResult {
  taskId: string;
  kind: "sfx" | "bgm";
  wavPath: string;
  sidecarPath: string;
  relativePath: string;
  license: "Apache-2.0" | "MIT";
}

export interface IngestAudioForgeOutputResult {
  manifest: AudioForgeOutputManifest;
  ingested: IngestAudioForgeItemResult[];
  remainingTaskIds: string[];
  abortedTimeout: boolean;
}

/**
 * Safely unpacks generated SFX/BGM WAVs from a Kaggle output folder or Kaggle `.zip`
 * into `<audioRoot>/<kind>/<bucket>/<filename>`, validates commercial licenses first,
 * rejects Zip-Slip/symlink escapes, and emits `<filename>.meta.json` sidecars ready
 * for `syncAudioLibrary()` and `syncAssetsIndex()`.
 */
export async function ingestAudioForgeOutput(
  options: IngestAudioForgeOutputOptions,
): Promise<IngestAudioForgeOutputResult> {
  const audioRoot = resolve(options.audioRoot ?? join(findWorkspaceRoot(), "assets", "audio"));
  const { rootDir, cleanup } = await prepareOutputRoot(options.outputDirOrZip);

  try {
    const manifestPath = assertSafeContainedPath(rootDir, "audio_forge_manifest.json");
    if (!existsSync(manifestPath)) {
      throw new Error(`Missing audio_forge_manifest.json in audio forge output: ${rootDir}`);
    }
    const raw = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
    const manifest = AudioForgeOutputManifestSchema.parse(raw);

    createEpisodeLicenseManifest({
      episode_id: manifest.job_id,
      category: "dark_romance",
      entries: manifest.licenses,
    });

    // Validate all source paths before writing any file into assets/audio/.
    const validated = manifest.items.map((item) => {
      const srcWav = assertSafeContainedPath(rootDir, item.wav_relative_path);
      if (!existsSync(srcWav)) {
        throw new Error(`Missing generated audio WAV: ${item.wav_relative_path}`);
      }
      const relativeDest = `${item.kind}/${item.bucket}/${item.filename}`;
      const destWav = resolve(audioRoot, relativeDest);
      return { item, srcWav, relativeDest, destWav };
    });

    const ingested: IngestAudioForgeItemResult[] = [];
    for (const { item, srcWav, relativeDest, destWav } of validated) {
      mkdirSync(dirname(destWav), { recursive: true });
      copyFileSync(srcWav, destWav);

      const sidecarPath = `${destWav}.meta.json`;
      const sourceUrl = item.kind === "sfx" ? APPROVED_SFX_REPO_URL : APPROVED_BGM_REPO_URL;
      const sidecar = {
        license: item.license,
        source: item.model,
        author: item.kind === "sfx" ? "OpenMOSS Team" : "ACE Music",
        source_url: sourceUrl,
        ...(item.tags.length > 0 ? { tags: item.tags } : {}),
        ...(item.mood_tags.length > 0 ? { mood_tags: item.mood_tags } : {}),
        ...(item.notes ? { notes: item.notes } : {}),
      };
      writeFileSync(sidecarPath, `${JSON.stringify(sidecar, null, 2)}\n`, "utf8");

      ingested.push({
        taskId: item.task_id,
        kind: item.kind,
        wavPath: destWav,
        sidecarPath,
        relativePath: relativeDest,
        license: item.license,
      });
    }

    if (options.gatekeeper && manifest.compute_backend === "kaggle") {
      options.gatekeeper.recordUsage({
        job_id: manifest.job_id,
        kind: "audio_forge",
        gpu_seconds: manifest.gpu_seconds_used,
      });
    }

    return {
      manifest,
      ingested,
      remainingTaskIds: manifest.remaining_task_ids,
      abortedTimeout: manifest.aborted_timeout,
    };
  } finally {
    cleanup();
  }
}
