import { execFile } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { type AudioLineCache } from "@animation-studio/audio";
import {
  CategoryIdSchema,
  LanguageCodeSchema,
  LicenseEntrySchema,
  createEpisodeLicenseManifest,
  type EpisodeLicenseManifest,
} from "@animation-studio/core";
import { z } from "zod";
import type { KaggleQuotaGatekeeper } from "../quota/guard.js";

const execFileAsync = promisify(execFile);

const SAFE_UNZIP_PY = `
import pathlib, stat, sys, zipfile

zip_path = pathlib.Path(sys.argv[1])
dest_root = pathlib.Path(sys.argv[2]).resolve()

with zipfile.ZipFile(zip_path, "r") as zf:
    # Pass 1: validate EVERY archive entry before extracting a single byte.
    for info in zf.infolist():
        name = info.filename
        if "\\x00" in name:
            raise SystemExit(f"Unsafe zip entry (null byte): {name}")
        if name.startswith("/") or name.startswith("\\\\"):
            raise SystemExit(f"Unsafe zip entry (absolute path): {name}")
        if len(name) >= 2 and name[1] == ":" and name[0].isalpha():
            raise SystemExit(f"Unsafe zip entry (drive path): {name}")
        parts = name.replace("\\\\", "/").split("/")
        if ".." in parts:
            raise SystemExit(f"Unsafe zip entry (path traversal): {name}")
        mode = (info.external_attr >> 16) & 0o170000
        if mode == stat.S_IFLNK:
            raise SystemExit(f"Unsafe zip entry (symlink rejected): {name}")
        target = (dest_root / name).resolve()
        if target != dest_root and dest_root not in target.parents:
            raise SystemExit(f"Unsafe zip entry (escapes target dir): {name}")

    # Pass 2: safely write regular directories and files only.
    for info in zf.infolist():
        target = (dest_root / info.filename).resolve()
        if info.is_dir():
            target.mkdir(parents=True, exist_ok=True)
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info, "r") as src, open(target, "wb") as dst:
                dst.write(src.read())
`;

export function assertSafeContainedPath(rootDir: string, relativePath: string): string {
  if (!relativePath || relativePath.includes("\0")) {
    throw new Error(`Unsafe relative path (empty or null byte): "${relativePath}"`);
  }
  if (
    isAbsolute(relativePath) ||
    relativePath.startsWith("/") ||
    relativePath.startsWith("\\") ||
    /^[a-zA-Z]:/.test(relativePath)
  ) {
    throw new Error(`Unsafe relative path (absolute path rejected): "${relativePath}"`);
  }
  const normalizedSegments = relativePath.replace(/\\/g, "/").split("/");
  if (normalizedSegments.includes("..")) {
    throw new Error(`Unsafe relative path (path traversal rejected): "${relativePath}"`);
  }

  const realRoot = realpathSync(rootDir);
  const candidate = resolve(rootDir, relativePath);
  const relFromRoot = relative(rootDir, candidate);
  if (relFromRoot.startsWith("..") || isAbsolute(relFromRoot)) {
    throw new Error(`Unsafe relative path (escapes output root): "${relativePath}"`);
  }

  // Walk every segment on disk with lstatSync to reject symlinks anywhere in the chain.
  let cursor = resolve(rootDir);
  for (const segment of normalizedSegments) {
    if (!segment || segment === ".") continue;
    cursor = join(cursor, segment);
    if (existsSync(cursor)) {
      const lst = lstatSync(cursor);
      if (lst.isSymbolicLink()) {
        throw new Error(`Unsafe path (symlink rejected): "${relativePath}"`);
      }
    }
  }

  if (existsSync(candidate)) {
    const realCandidate = realpathSync(candidate);
    if (realCandidate !== realRoot && !realCandidate.startsWith(`${realRoot}${sep}`)) {
      throw new Error(`Unsafe path (resolved symlink escapes output root): "${relativePath}"`);
    }
  }

  return candidate;
}

export const TtsOutputItemSchema = z.strictObject({
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  line_id: z.string().min(1),
  character_id: z.string().min(1),
  engine: z.string().min(1),
  model: z.string().min(1),
  voice_id: z.string().min(1),
  emotion_tag: z.string().nullable().default(null),
  language: LanguageCodeSchema,
  text: z.string(),
  speed: z.number().positive(),
  license: z.enum(["Apache-2.0", "MIT", "Original-Work", "Indic-Open-Model-1.0"]),
  wav_relative_path: z.string().min(1),
  alignment_relative_path: z.string().min(1).optional(),
  gpu_device: z.string().min(1).optional(),
});
export type TtsOutputItem = z.infer<typeof TtsOutputItemSchema>;

export const TtsOutputManifestSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  job_id: z.string().min(1),
  episode_id: z.string().min(1),
  category: CategoryIdSchema,
  language: LanguageCodeSchema,
  compute_backend: z.enum(["kaggle", "colab_fallback", "local"]),
  gpu_seconds_used: z.number().nonnegative(),
  wall_clock_sec: z.number().nonnegative(),
  completed_at: z.iso.datetime(),
  aborted_timeout: z.boolean().default(false),
  remaining_hashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).default([]),
  items: z.array(TtsOutputItemSchema),
  licenses: z.array(LicenseEntrySchema).min(1),
});
export type TtsOutputManifest = z.infer<typeof TtsOutputManifestSchema>;

export async function prepareOutputRoot(
  outputDirOrZip: string,
): Promise<{ rootDir: string; cleanup: () => void }> {
  const fullPath = resolve(outputDirOrZip);
  if (!existsSync(fullPath)) {
    throw new Error(`Cloud output path does not exist: ${fullPath}`);
  }
  const st = statSync(fullPath);
  if (st.isDirectory()) {
    return { rootDir: fullPath, cleanup: () => {} };
  }
  if (fullPath.toLowerCase().endsWith(".zip")) {
    const tempDir = mkdtempSync(join(tmpdir(), "anim-studio-unzip-"));
    try {
      await execFileAsync("python3", ["-c", SAFE_UNZIP_PY, fullPath, tempDir], {
        maxBuffer: 16 * 1024 * 1024,
      });
    } catch (error) {
      rmSync(tempDir, { recursive: true, force: true });
      throw new Error(
        `Failed to safely extract cloud output archive ${fullPath}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return {
      rootDir: tempDir,
      cleanup: () => rmSync(tempDir, { recursive: true, force: true }),
    };
  }
  throw new Error(`Unsupported cloud output path (expected directory or .zip): ${fullPath}`);
}

export interface IngestCloudTtsOptions {
  outputDirOrZip: string;
  cache: AudioLineCache;
  expectedHashes?: ReadonlyArray<string>;
  alignmentOutputDir?: string;
  gatekeeper?: KaggleQuotaGatekeeper;
}

export interface IngestCloudTtsResult {
  manifest: TtsOutputManifest;
  licenseManifest: EpisodeLicenseManifest;
  ingestedCount: number;
  ingestedHashes: string[];
  remainingHashes: string[];
  abortedTimeout: boolean;
  alignmentPaths: string[];
}

/**
 * Validates `output_manifest.json`, path confinement, and commercial licenses from a Kaggle
 * output folder or Colab `.zip` download BEFORE hydrating `@animation-studio/audio`'s cache.
 */
export async function ingestCloudTtsOutput(
  options: IngestCloudTtsOptions,
): Promise<IngestCloudTtsResult> {
  const { rootDir, cleanup } = await prepareOutputRoot(options.outputDirOrZip);
  try {
    const manifestPath = assertSafeContainedPath(rootDir, "output_manifest.json");
    if (!existsSync(manifestPath)) {
      throw new Error(`Missing output_manifest.json in cloud TTS output: ${rootDir}`);
    }
    const raw = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
    const manifest = TtsOutputManifestSchema.parse(raw);

    // Validate commercial licenses before hydrating any cached files.
    const licenseManifest = createEpisodeLicenseManifest({
      episode_id: manifest.episode_id,
      category: manifest.category,
      language: manifest.language,
      entries: manifest.licenses,
    });

    // Validate ALL paths before writing anything into the cache.
    const validatedItems = manifest.items.map((item) => {
      const wavFullPath = assertSafeContainedPath(rootDir, item.wav_relative_path);
      if (!existsSync(wavFullPath)) {
        throw new Error(
          `Synthesized WAV listed in output_manifest.json not found: ${item.wav_relative_path}`,
        );
      }
      const alignSrc = item.alignment_relative_path
        ? assertSafeContainedPath(rootDir, item.alignment_relative_path)
        : undefined;
      return { item, wavFullPath, alignSrc };
    });

    const alignmentPaths: string[] = [];
    const ingestedHashes: string[] = [];

    for (const { item, wavFullPath, alignSrc } of validatedItems) {
      const entryPaths = options.cache.put(item.hash, wavFullPath, {
        line_id: item.line_id,
        character_id: item.character_id,
        engine: item.engine,
        model: item.model,
        voice_id: item.voice_id,
        emotion_tag: item.emotion_tag,
        language: item.language,
        text: item.text,
        speed: item.speed,
        license: item.license,
        source: "studio_config_routing",
        original_path: item.wav_relative_path,
      });

      if (alignSrc && existsSync(alignSrc)) {
        const alignCachePath = join(entryPaths.dir, "alignment.json");
        copyFileSync(alignSrc, alignCachePath);
        alignmentPaths.push(alignCachePath);
        if (options.alignmentOutputDir) {
          mkdirSync(options.alignmentOutputDir, { recursive: true });
          copyFileSync(alignSrc, join(options.alignmentOutputDir, `${item.line_id}.json`));
        }
      }

      ingestedHashes.push(item.hash);
    }

    const remainingSet = new Set<string>(manifest.remaining_hashes);
    if (options.expectedHashes) {
      for (const h of options.expectedHashes) {
        if (!options.cache.has(h)) {
          remainingSet.add(h);
        }
      }
    }
    for (const done of ingestedHashes) {
      remainingSet.delete(done);
    }

    if (options.gatekeeper && manifest.compute_backend === "kaggle") {
      options.gatekeeper.recordUsage({
        job_id: manifest.job_id,
        kind: "tts",
        gpu_seconds: manifest.gpu_seconds_used,
      });
    }

    return {
      manifest,
      licenseManifest,
      ingestedCount: ingestedHashes.length,
      ingestedHashes,
      remainingHashes: Array.from(remainingSet),
      abortedTimeout: manifest.aborted_timeout,
      alignmentPaths,
    };
  } finally {
    cleanup();
  }
}
