import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, posix, relative, resolve, sep } from "node:path";
import { findWorkspaceRoot } from "@dark-romance-studio/core";
import { probeAudioFile } from "./probe.js";
import {
  AudioLibrarySchema,
  AudioTrackSidecarSchema,
  type AudioLibrary,
  type AudioLibraryLicense,
  type AudioLibraryTrack,
  type AudioTrackKind,
  type AudioTrackSidecar,
} from "./schema.js";

const SUPPORTED_AUDIO_EXTENSIONS = new Set([".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac"]);

function toPosixRelative(fromDir: string, fullPath: string): string {
  return relative(fromDir, fullPath).split(sep).join(posix.sep);
}

function sha256File(filePath: string): string {
  const bytes = readFileSync(filePath);
  return createHash("sha256").update(bytes).digest("hex");
}

function walkAudioFiles(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkAudioFiles(full));
    } else if (st.isFile() && SUPPORTED_AUDIO_EXTENSIONS.has(extname(entry).toLowerCase())) {
      results.push(full);
    }
  }
  return results.sort();
}

const FOLDER_SIDECAR_FILENAME = "_folder.meta.json";

function mergeSidecars(
  base: AudioTrackSidecar | null,
  override: AudioTrackSidecar | null,
): AudioTrackSidecar | null {
  if (!base) return override;
  if (!override) return base;
  const tags =
    base.tags || override.tags
      ? Array.from(new Set([...(base.tags ?? []), ...(override.tags ?? [])]))
      : undefined;
  const moodTags =
    base.mood_tags || override.mood_tags
      ? Array.from(new Set([...(base.mood_tags ?? []), ...(override.mood_tags ?? [])]))
      : undefined;
  const license = override.license ?? base.license;
  const source = override.source ?? base.source;
  const author = override.author ?? base.author;
  const sourceUrl = override.source_url ?? base.source_url;
  const notes = override.notes ?? base.notes;
  const sfxType = override.sfx_type ?? base.sfx_type;
  const originalFilename = override.original_filename ?? base.original_filename;
  const originalRelPath = override.original_rel_path ?? base.original_rel_path;
  const processing =
    base.processing || override.processing
      ? { ...(base.processing ?? {}), ...(override.processing ?? {}) }
      : undefined;
  return {
    ...(license ? { license } : {}),
    ...(source ? { source } : {}),
    ...(author ? { author } : {}),
    ...(sourceUrl ? { source_url: sourceUrl } : {}),
    ...(tags ? { tags } : {}),
    ...(moodTags ? { mood_tags: moodTags } : {}),
    ...(notes ? { notes } : {}),
    ...(sfxType ? { sfx_type: sfxType } : {}),
    ...(originalFilename ? { original_filename: originalFilename } : {}),
    ...(originalRelPath ? { original_rel_path: originalRelPath } : {}),
    ...(processing ? { processing } : {}),
  };
}

function inferFallbackLicense(
  sidecar: AudioTrackSidecar | null,
  defaultLicense: AudioLibraryLicense,
): AudioLibraryLicense {
  if (sidecar?.license) return sidecar.license;
  const src = (sidecar?.source ?? "").toLowerCase();
  if (src.includes("youtube audio library") || src.includes("youtube-audio-library")) {
    return "YouTube-Audio-Library";
  }
  return defaultLicense;
}

async function mapWithConcurrency<T, R>(
  items: ReadonlyArray<T>,
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  const limit = Math.max(1, Math.min(concurrency, items.length || 1));
  const runners = Array.from({ length: limit }, async () => {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx]!);
    }
  });
  await Promise.all(runners);
  return results;
}

function readFolderSidecars(audioPath: string, audioRoot: string): AudioTrackSidecar | null {
  const rootResolved = resolve(audioRoot);
  const dirs: string[] = [];
  let cursor = resolve(dirname(audioPath));
  while (true) {
    dirs.push(cursor);
    if (cursor === rootResolved) {
      break;
    }
    const parent = dirname(cursor);
    if (parent === cursor || (!parent.startsWith(rootResolved + sep) && parent !== rootResolved)) {
      break;
    }
    cursor = parent;
  }
  dirs.reverse(); // audioRoot -> deepest folder so closer folder overrides outer folder
  let merged: AudioTrackSidecar | null = null;
  for (const dir of dirs) {
    const candidate = join(dir, FOLDER_SIDECAR_FILENAME);
    if (existsSync(candidate)) {
      const raw = JSON.parse(readFileSync(candidate, "utf8")) as unknown;
      merged = mergeSidecars(merged, AudioTrackSidecarSchema.parse(raw));
    }
  }
  return merged;
}

function readSidecar(audioPath: string, audioRoot: string): AudioTrackSidecar | null {
  const folderSidecar = readFolderSidecars(audioPath, audioRoot);
  const sidecarPath = `${audioPath}.meta.json`;
  const fileSidecar = existsSync(sidecarPath)
    ? AudioTrackSidecarSchema.parse(JSON.parse(readFileSync(sidecarPath, "utf8")) as unknown)
    : null;
  return mergeSidecars(folderSidecar, fileSidecar);
}

function defaultIdFromPath(kind: AudioTrackKind, relFromAudioRoot: string): string {
  const stem = relFromAudioRoot
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `${kind}_${stem}`;
}

export interface SyncAudioLibraryOptions {
  audioRoot?: string;
  libraryPath?: string;
  defaultLicense?: AudioLibraryLicense;
  nowIso?: string;
  concurrency?: number;
}

export interface SyncAudioLibraryResult {
  libraryPath: string;
  library: AudioLibrary;
  added: number;
  updated: number;
  skipped: number;
  removed: number;
}

export async function syncAudioLibrary(
  options?: SyncAudioLibraryOptions,
): Promise<SyncAudioLibraryResult> {
  const audioRoot = options?.audioRoot ?? join(findWorkspaceRoot(), "assets", "audio");
  const libraryPath = options?.libraryPath ?? join(audioRoot, "audio_library.json");
  const defaultLicense: AudioLibraryLicense = options?.defaultLicense ?? "Royalty-Free-Commercial";
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const concurrency = options?.concurrency ?? 8;

  let existingTracks: AudioLibraryTrack[] = [];
  if (existsSync(libraryPath)) {
    const raw = JSON.parse(readFileSync(libraryPath, "utf8")) as unknown;
    existingTracks = AudioLibrarySchema.parse(raw).tracks;
  }

  const byRelPath = new Map<string, AudioLibraryTrack>();
  for (const track of existingTracks) {
    byRelPath.set(track.relative_path, track);
  }

  const discovered = new Set<string>();
  const nextTracks: AudioLibraryTrack[] = [];
  let added = 0;
  let updated = 0;
  let skipped = 0;
  let removed = 0;

  interface PendingFileWork {
    kind: AudioTrackKind;
    filePath: string;
    relPath: string;
    bucket: string;
    hash: string;
    existing: AudioLibraryTrack | undefined;
  }

  const workQueue: PendingFileWork[] = [];

  for (const kind of ["bgm", "sfx"] as const) {
    const kindDir = join(audioRoot, kind);
    const files = walkAudioFiles(kindDir);

    for (const filePath of files) {
      const relPath = toPosixRelative(audioRoot, filePath);
      discovered.add(relPath);

      const segments = relPath.split("/");
      const bucket = segments.length >= 3 ? segments[1]! : "uncategorized";
      const hash = sha256File(filePath);
      const existing = byRelPath.get(relPath);

      if (existing && existing.sha256 === hash) {
        // Unchanged file: skip probing and preserve all user-edited metadata/notes/tags.
        nextTracks.push({
          ...existing,
          status: "active",
          last_synced_at: existing.last_synced_at,
        });
        skipped += 1;
        continue;
      }

      workQueue.push({ kind, filePath, relPath, bucket, hash, existing });
    }
  }

  const probedTracks = await mapWithConcurrency(workQueue, concurrency, async (item) => {
    const { kind, filePath, relPath, bucket, hash, existing } = item;
    const probe = await probeAudioFile(filePath);
    const sidecar = readSidecar(filePath, audioRoot);
    const defaultTags = [kind, bucket, basename(filePath, extname(filePath)).toLowerCase()];
    const resolvedLicense = inferFallbackLicense(sidecar, defaultLicense);

    if (existing) {
      // File changed at the same path: update probe + hash while preserving custom edits.
      const mergedTags = Array.from(new Set([...existing.tags, ...(sidecar?.tags ?? [])]));
      const mergedMoodTags =
        existing.mood_tags || sidecar?.mood_tags
          ? Array.from(new Set([...(existing.mood_tags ?? []), ...(sidecar?.mood_tags ?? [])]))
          : undefined;
      const track: AudioLibraryTrack = {
        ...existing,
        kind,
        bucket,
        sha256: hash,
        status: "active",
        duration_sec: probe.duration_sec,
        sample_rate_hz: probe.sample_rate_hz,
        channels: probe.channels,
        integrated_lufs: probe.integrated_lufs,
        license: existing.license ?? resolvedLicense,
        ...(existing.source ?? sidecar?.source ? { source: existing.source ?? sidecar?.source } : {}),
        ...(existing.author ?? sidecar?.author ? { author: existing.author ?? sidecar?.author } : {}),
        ...(existing.source_url ?? sidecar?.source_url
          ? { source_url: existing.source_url ?? sidecar?.source_url }
          : {}),
        tags: mergedTags,
        ...(mergedMoodTags ? { mood_tags: mergedMoodTags } : {}),
        ...(existing.notes ?? sidecar?.notes ? { notes: existing.notes ?? sidecar?.notes } : {}),
        ...(existing.sfx_type ?? sidecar?.sfx_type
          ? { sfx_type: existing.sfx_type ?? sidecar?.sfx_type }
          : {}),
        ...(existing.original_filename ?? sidecar?.original_filename
          ? { original_filename: existing.original_filename ?? sidecar?.original_filename }
          : {}),
        ...(existing.original_rel_path ?? sidecar?.original_rel_path
          ? { original_rel_path: existing.original_rel_path ?? sidecar?.original_rel_path }
          : {}),
        last_synced_at: nowIso,
      };
      return { kind: "updated" as const, track };
    }

    const mergedTags = Array.from(new Set([...defaultTags, ...(sidecar?.tags ?? [])]));
    const track: AudioLibraryTrack = {
      id: defaultIdFromPath(kind, relPath),
      relative_path: relPath,
      kind,
      bucket,
      sha256: hash,
      status: "active",
      duration_sec: probe.duration_sec,
      sample_rate_hz: probe.sample_rate_hz,
      channels: probe.channels,
      integrated_lufs: probe.integrated_lufs,
      license: resolvedLicense,
      ...(sidecar?.source ? { source: sidecar.source } : {}),
      ...(sidecar?.author ? { author: sidecar.author } : {}),
      ...(sidecar?.source_url ? { source_url: sidecar.source_url } : {}),
      tags: mergedTags,
      ...(sidecar?.mood_tags ? { mood_tags: sidecar.mood_tags } : {}),
      ...(sidecar?.notes ? { notes: sidecar.notes } : {}),
      ...(sidecar?.sfx_type ? { sfx_type: sidecar.sfx_type } : {}),
      ...(sidecar?.original_filename ? { original_filename: sidecar.original_filename } : {}),
      ...(sidecar?.original_rel_path ? { original_rel_path: sidecar.original_rel_path } : {}),
      first_seen_at: nowIso,
      last_synced_at: nowIso,
    };
    return { kind: "added" as const, track };
  });

  for (const res of probedTracks) {
    nextTracks.push(res.track);
    if (res.kind === "updated") {
      updated += 1;
    } else {
      added += 1;
    }
  }

  // Non-destructively retain removed files with status: "removed".
  for (const existing of existingTracks) {
    if (!discovered.has(existing.relative_path)) {
      if (existing.status !== "removed") {
        removed += 1;
      }
      nextTracks.push({
        ...existing,
        status: "removed",
        last_synced_at: existing.status === "removed" ? existing.last_synced_at : nowIso,
      });
    }
  }

  nextTracks.sort((a, b) => a.relative_path.localeCompare(b.relative_path));

  const library = AudioLibrarySchema.parse({
    schema_version: "1.0.0",
    updated_at: nowIso,
    tracks: nextTracks,
  });

  mkdirSync(audioRoot, { recursive: true });
  writeFileSync(libraryPath, `${JSON.stringify(library, null, 2)}\n`, "utf8");

  return { libraryPath, library, added, updated, skipped, removed };
}
