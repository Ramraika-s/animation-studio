import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { z } from "zod";
import { findWorkspaceRoot } from "../config/loader.js";
import { CatalogRouterSchema } from "../library/schema.js";

export const SharedAssetEntrySchema = z.strictObject({
  path: z.string().min(1),
  kind: z.enum(["svg", "image", "audio", "font", "other"]),
  category_folder: z.string().min(1).optional(),
});

export const IndexedCharacterEntrySchema = z.strictObject({
  character_id: z.string().min(1),
  series_id: z.string().min(1),
  name: z.string().min(1),
  character_json_path: z.string().min(1),
  approved_expressions: z.array(z.string().min(1)),
  pending_expression_count: z.number().int().nonnegative(),
  has_mouth_anchor: z.boolean(),
});

export const IndexedLocationEntrySchema = z.strictObject({
  location_id: z.string().min(1),
  series_id: z.string().min(1),
  name: z.string().min(1),
  location_json_path: z.string().min(1),
  approved_variants: z.array(z.string().min(1)),
  pending_variant_count: z.number().int().nonnegative(),
});

export const AudioLibrarySummarySchema = z.strictObject({
  library_path: z.string().min(1),
  exists: z.boolean(),
  total_active_tracks: z.number().int().nonnegative(),
  bgm_count: z.number().int().nonnegative(),
  sfx_count: z.number().int().nonnegative(),
  bgm_moods: z.array(z.string().min(1)),
  sfx_tags: z.array(z.string().min(1)),
});

export const LibraryCategorySummarySchema = z.strictObject({
  category: z.string().min(1),
  router_path: z.string().min(1),
  exists: z.boolean(),
  total_assets: z.number().int().nonnegative(),
  approved_assets: z.number().int().nonnegative(),
  shard_count: z.number().int().nonnegative(),
  counts_by_type: z.record(z.string().min(1), z.number().int().nonnegative()),
});

export const AssetsIndexSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  updated_at: z.iso.datetime(),
  shared_assets: z.array(SharedAssetEntrySchema),
  audio_summary: AudioLibrarySummarySchema,
  library_summary: z.array(LibraryCategorySummarySchema).default([]),
  approved_characters: z.array(IndexedCharacterEntrySchema),
  approved_locations: z.array(IndexedLocationEntrySchema),
});
export type AssetsIndex = z.infer<typeof AssetsIndexSchema>;

function toPosixRelative(root: string, absPath: string): string {
  return relative(root, absPath).replace(/\\/g, "/");
}

function classifySharedAssetKind(filePath: string): z.infer<typeof SharedAssetEntrySchema>["kind"] {
  const ext = extname(filePath).toLowerCase();
  if (ext === ".svg") return "svg";
  if ([".png", ".jpg", ".jpeg", ".webp"].includes(ext)) return "image";
  if ([".wav", ".mp3", ".ogg", ".flac", ".m4a"].includes(ext)) return "audio";
  if ([".ttf", ".otf", ".woff", ".woff2"].includes(ext)) return "font";
  return "other";
}

function walkFiles(dir: string, results: string[] = []): string[] {
  if (!existsSync(dir)) return results;
  const entries = readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name === ".gitkeep" || entry.name === "node_modules" || entry.name === ".cache") {
      continue;
    }
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, results);
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

interface RawAudioTrack {
  kind?: string;
  status?: string;
  removed?: boolean;
  bucket?: string;
  mood_tags?: string[];
  tags?: string[];
  category?: string;
}

function readAudioSummary(workspaceRoot: string): z.infer<typeof AudioLibrarySummarySchema> {
  const absLibrary = join(workspaceRoot, "assets", "audio", "audio_library.json");
  const relLibrary = "assets/audio/audio_library.json";
  if (!existsSync(absLibrary)) {
    return {
      library_path: relLibrary,
      exists: false,
      total_active_tracks: 0,
      bgm_count: 0,
      sfx_count: 0,
      bgm_moods: [],
      sfx_tags: [],
    };
  }

  let parsed: { tracks?: RawAudioTrack[] };
  try {
    parsed = JSON.parse(readFileSync(absLibrary, "utf8")) as { tracks?: RawAudioTrack[] };
  } catch (error) {
    throw new Error(
      `Failed to parse ${absLibrary}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const tracks = Array.isArray(parsed.tracks) ? parsed.tracks : [];
  const bgmMoods = new Set<string>();
  const sfxTags = new Set<string>();
  let bgmCount = 0;
  let sfxCount = 0;

  for (const track of tracks) {
    if (
      track.status === "removed" ||
      (track.status !== undefined && track.status !== "active") ||
      track.removed === true
    ) {
      continue;
    }
    if (track.kind === "bgm") {
      bgmCount++;
      for (const m of track.mood_tags ?? []) {
        if (typeof m === "string" && m.trim()) bgmMoods.add(m.trim());
      }
      if (typeof track.bucket === "string" && track.bucket.trim()) {
        bgmMoods.add(track.bucket.trim());
      }
      if (typeof track.category === "string" && track.category.trim()) {
        bgmMoods.add(track.category.trim());
      }
    } else if (track.kind === "sfx") {
      sfxCount++;
      for (const t of track.tags ?? []) {
        if (typeof t === "string" && t.trim()) sfxTags.add(t.trim());
      }
      if (typeof track.bucket === "string" && track.bucket.trim()) {
        sfxTags.add(track.bucket.trim());
      }
      if (typeof track.category === "string" && track.category.trim()) {
        sfxTags.add(track.category.trim());
      }
    }
  }

  return {
    library_path: relLibrary,
    exists: true,
    total_active_tracks: bgmCount + sfxCount,
    bgm_count: bgmCount,
    sfx_count: sfxCount,
    bgm_moods: Array.from(bgmMoods).sort(),
    sfx_tags: Array.from(sfxTags).sort(),
  };
}

interface RawSlot {
  status?: string;
}

interface RawCharacterBible {
  character_id?: string;
  series_id?: string;
  name?: string;
  mouth_anchor?: unknown;
  expressions?: Record<string, RawSlot>;
}

interface RawLocationBible {
  location_id?: string;
  series_id?: string;
  name?: string;
  variants?: Record<string, RawSlot>;
}

function readLibrarySummaries(
  workspaceRoot: string,
): Array<z.infer<typeof LibraryCategorySummarySchema>> {
  const libRoot = join(workspaceRoot, "assets", "library");
  if (!existsSync(libRoot)) return [];
  const entries = readdirSync(libRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .sort((a, b) => a.name.localeCompare(b.name));

  const summaries: Array<z.infer<typeof LibraryCategorySummarySchema>> = [];
  for (const entry of entries) {
    const routerAbs = join(libRoot, entry.name, "catalog_router.json");
    const routerRel = toPosixRelative(workspaceRoot, routerAbs);
    if (!existsSync(routerAbs)) {
      summaries.push({
        category: entry.name,
        router_path: routerRel,
        exists: false,
        total_assets: 0,
        approved_assets: 0,
        shard_count: 0,
        counts_by_type: {},
      });
      continue;
    }
    let router;
    try {
      router = CatalogRouterSchema.parse(JSON.parse(readFileSync(routerAbs, "utf8")));
    } catch (error) {
      throw new Error(
        `Failed to parse ${routerAbs}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    summaries.push({
      category: router.category,
      router_path: routerRel,
      exists: true,
      total_assets: router.total_assets,
      approved_assets: router.approved_assets,
      shard_count: router.shards.length,
      counts_by_type: { ...router.counts_by_type },
    });
  }
  return summaries;
}

export interface SyncAssetsOptions {
  workspaceRoot?: string;
  outputPath?: string;
  write?: boolean;
  now?: Date;
}

export function syncAssetsIndex(options: SyncAssetsOptions = {}): {
  index: AssetsIndex;
  outputPath: string;
  written: boolean;
} {
  const workspaceRoot = resolve(options.workspaceRoot ?? findWorkspaceRoot());
  const outputPath = resolve(
    options.outputPath ?? join(workspaceRoot, "assets", "assets_index.json"),
  );

  // 1. Scan shared visual/brand assets under assets/shared/
  const sharedRoot = join(workspaceRoot, "assets", "shared");
  const sharedFiles = walkFiles(sharedRoot);
  const sharedAssets = sharedFiles.map((absPath) => {
    const relFromShared = toPosixRelative(sharedRoot, absPath);
    const parts = relFromShared.split("/");
    return {
      path: toPosixRelative(workspaceRoot, absPath),
      kind: classifySharedAssetKind(absPath),
      ...(parts.length > 1 ? { category_folder: parts[0] } : {}),
    };
  });

  // 2. Summarize audio library (strictly read-only on assets/audio/)
  const audioSummary = readAudioSummary(workspaceRoot);

  // 2b. Summarize sharded category asset libraries under assets/library/<category>/
  const librarySummary = readLibrarySummaries(workspaceRoot);

  // 3. Scan shows/ for approved Character & Location Bibles (strictly excluding pending / needs_regen)
  const showsRoot = join(workspaceRoot, "shows");
  const showFiles = walkFiles(showsRoot);
  const approvedCharacters: z.infer<typeof IndexedCharacterEntrySchema>[] = [];
  const approvedLocations: z.infer<typeof IndexedLocationEntrySchema>[] = [];

  for (const filePath of showFiles) {
    const normalized = filePath.replace(/\\/g, "/");
    if (normalized.endsWith("/character.json")) {
      let parsed: RawCharacterBible;
      try {
        parsed = JSON.parse(readFileSync(filePath, "utf8")) as RawCharacterBible;
      } catch {
        continue;
      }
      if (!parsed.character_id || !parsed.series_id || !parsed.name || !parsed.expressions) {
        continue;
      }
      const approvedExpressions: string[] = [];
      let pendingCount = 0;
      for (const [slotName, slot] of Object.entries(parsed.expressions)) {
        if (slot?.status === "approved") {
          approvedExpressions.push(slotName);
        } else {
          pendingCount++;
        }
      }
      if (approvedExpressions.length === 0) {
        continue;
      }
      approvedCharacters.push({
        character_id: parsed.character_id,
        series_id: parsed.series_id,
        name: parsed.name,
        character_json_path: toPosixRelative(workspaceRoot, filePath),
        approved_expressions: approvedExpressions.sort(),
        pending_expression_count: pendingCount,
        has_mouth_anchor: parsed.mouth_anchor != null,
      });
    } else if (normalized.endsWith("/location.json")) {
      let parsed: RawLocationBible;
      try {
        parsed = JSON.parse(readFileSync(filePath, "utf8")) as RawLocationBible;
      } catch {
        continue;
      }
      if (!parsed.location_id || !parsed.series_id || !parsed.name || !parsed.variants) {
        continue;
      }
      const approvedVariants: string[] = [];
      let pendingCount = 0;
      for (const [slotName, slot] of Object.entries(parsed.variants)) {
        if (slot?.status === "approved") {
          approvedVariants.push(slotName);
        } else {
          pendingCount++;
        }
      }
      if (approvedVariants.length === 0) {
        continue;
      }
      approvedLocations.push({
        location_id: parsed.location_id,
        series_id: parsed.series_id,
        name: parsed.name,
        location_json_path: toPosixRelative(workspaceRoot, filePath),
        approved_variants: approvedVariants.sort(),
        pending_variant_count: pendingCount,
      });
    }
  }

  approvedCharacters.sort((a, b) =>
    `${a.series_id}:${a.character_id}`.localeCompare(`${b.series_id}:${b.character_id}`),
  );
  approvedLocations.sort((a, b) =>
    `${a.series_id}:${a.location_id}`.localeCompare(`${b.series_id}:${b.location_id}`),
  );

  const index = AssetsIndexSchema.parse({
    schema_version: "1.0.0",
    updated_at: (options.now ?? new Date()).toISOString(),
    shared_assets: sharedAssets,
    audio_summary: audioSummary,
    library_summary: librarySummary,
    approved_characters: approvedCharacters,
    approved_locations: approvedLocations,
  });

  const shouldWrite = options.write !== false;
  if (shouldWrite) {
    mkdirSync(dirname(outputPath), { recursive: true });
    const tmpPath = `${outputPath}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmpPath, `${JSON.stringify(index, null, 2)}\n`, "utf8");
    renameSync(tmpPath, outputPath);
  }

  return { index, outputPath, written: shouldWrite };
}
