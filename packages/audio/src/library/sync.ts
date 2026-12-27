import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, posix, relative, resolve, sep } from "node:path";
import { findWorkspaceRoot } from "@animation-studio/core";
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
  return {
    ...(license ? { license } : {}),
    ...(source ? { source } : {}),
    ...(author ? { author } : {}),
    ...(sourceUrl ? { source_url: sourceUrl } : {}),
    ...(tags ? { tags } : {}),
    ...(moodTags ? { mood_tags: moodTags } : {}),
    ...(notes ? { notes } : {}),
  };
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
  const defaultLicense: AudioLibraryLicense = options?.defaultLicense ?? "CC0-1.0";
  const nowIso = options?.nowIso ?? new Date().toISOString();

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

      const probe = await probeAudioFile(filePath);
      const sidecar = readSidecar(filePath, audioRoot);
      const defaultTags = [kind, bucket, basename(filePath, extname(filePath)).toLowerCase()];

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
          license: existing.license ?? sidecar?.license ?? defaultLicense,
          ...(existing.source ?? sidecar?.source ? { source: existing.source ?? sidecar?.source } : {}),
          ...(existing.author ?? sidecar?.author ? { author: existing.author ?? sidecar?.author } : {}),
          ...(existing.source_url ?? sidecar?.source_url
            ? { source_url: existing.source_url ?? sidecar?.source_url }
            : {}),
          tags: mergedTags,
          ...(mergedMoodTags ? { mood_tags: mergedMoodTags } : {}),
          ...(existing.notes ?? sidecar?.notes ? { notes: existing.notes ?? sidecar?.notes } : {}),
          last_synced_at: nowIso,
        };
        nextTracks.push(track);
        updated += 1;
      } else {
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
          license: sidecar?.license ?? defaultLicense,
          ...(sidecar?.source ? { source: sidecar.source } : {}),
          ...(sidecar?.author ? { author: sidecar.author } : {}),
          ...(sidecar?.source_url ? { source_url: sidecar.source_url } : {}),
          tags: mergedTags,
          ...(sidecar?.mood_tags ? { mood_tags: sidecar.mood_tags } : {}),
          ...(sidecar?.notes ? { notes: sidecar.notes } : {}),
          first_seen_at: nowIso,
          last_synced_at: nowIso,
        };
        nextTracks.push(track);
        added += 1;
      }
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
