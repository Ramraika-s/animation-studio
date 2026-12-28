import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { findWorkspaceRoot } from "../config/loader.js";
import {
  AssetManifestSchema,
  CatalogRouterSchema,
  LIBRARY_ASSET_TYPES,
  LIBRARY_LAUNCH_CATEGORIES,
  LIBRARY_MAX_ITEMS_PER_SHARD,
  LibraryShardFileSchema,
  type ActionCycleEntry,
  type AssetManifest,
  type AssetPoseEntry,
  type AssociatedSfxBinding,
  type CatalogRouter,
  type CatalogRouterShardRef,
  type LibraryApprovalStatus,
  type LibraryAssetType,
  type LibraryShardEntry,
  type LibraryShardFile,
  type LightingProfileHook,
  type ModularPartEntry,
  type WardrobeLayerEntry,
} from "./schema.js";

function toPosixRelative(root: string, absPath: string): string {
  return relative(root, absPath).replace(/\\/g, "/");
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  renameSync(tmpPath, filePath);
}

function formatShardId(assetType: LibraryAssetType, shardIndex: number): string {
  return `${assetType}_${String(shardIndex).padStart(3, "0")}`;
}

function getCategoryLibraryRoot(workspaceRoot: string, category: string): string {
  return join(workspaceRoot, "assets", "library", category);
}

function getAssetDir(
  workspaceRoot: string,
  category: string,
  assetType: LibraryAssetType,
  assetId: string,
): string {
  return join(getCategoryLibraryRoot(workspaceRoot, category), assetType, assetId);
}

function getManifestPath(
  workspaceRoot: string,
  category: string,
  assetType: LibraryAssetType,
  assetId: string,
): string {
  return join(getAssetDir(workspaceRoot, category, assetType, assetId), "manifest.json");
}

function getRouterPath(workspaceRoot: string, category: string): string {
  return join(getCategoryLibraryRoot(workspaceRoot, category), "catalog_router.json");
}

function getShardsDir(workspaceRoot: string, category: string): string {
  return join(getCategoryLibraryRoot(workspaceRoot, category), "shards");
}

function buildShardEntry(workspaceRoot: string, manifest: AssetManifest): LibraryShardEntry {
  const manifestAbs = getManifestPath(
    workspaceRoot,
    manifest.category,
    manifest.asset_type,
    manifest.asset_id,
  );
  return {
    asset_id: manifest.asset_id,
    asset_type: manifest.asset_type,
    name: manifest.name,
    manifest_path: toPosixRelative(workspaceRoot, manifestAbs),
    ...(manifest.master_reference ? { master_reference: manifest.master_reference } : {}),
    world_tag: manifest.world_tag,
    origin_type: manifest.origin_type,
    reusable_as_cameo: manifest.reusable_as_cameo,
    approval_status: manifest.approval_status,
    silhouette_shape: manifest.visual_descriptors.silhouette_shape,
    dominant_colors: [...manifest.visual_descriptors.dominant_colors],
    ...(manifest.visual_descriptors.era ? { era: manifest.visual_descriptors.era } : {}),
    tags: [...manifest.visual_descriptors.tags],
    associated_sfx_ids: manifest.associated_sfx.map((s) => s.sfx_id),
    pose_count: manifest.poses.length,
    cycle_count: manifest.action_cycles.length,
    wardrobe_count: manifest.wardrobe.length,
    updated_at: manifest.updated_at,
  };
}

function buildEmptyCountsByType(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const t of LIBRARY_ASSET_TYPES) {
    counts[t] = 0;
  }
  return counts;
}

export function loadCatalogRouter(workspaceRoot: string, category: string): CatalogRouter {
  const root = resolve(workspaceRoot);
  const routerPath = getRouterPath(root, category);
  if (!existsSync(routerPath)) {
    throw new Error(`Missing catalog_router.json for category "${category}": ${routerPath}`);
  }
  const raw = JSON.parse(readFileSync(routerPath, "utf8")) as unknown;
  return CatalogRouterSchema.parse(raw);
}

export function loadLibraryShard(
  workspaceRoot: string,
  shardRelPath: string,
): LibraryShardFile {
  const abs = resolve(workspaceRoot, shardRelPath);
  const raw = JSON.parse(readFileSync(abs, "utf8")) as unknown;
  return LibraryShardFileSchema.parse(raw);
}

/**
 * Non-destructively scaffolds `assets/library/<category>/` with all typed subfolders,
 * `shards/`, `.gitkeep` markers, and an initial `catalog_router.json` if missing.
 */
export function scaffoldLibraryCategory(
  workspaceRoot: string,
  category: string,
  now?: Date,
): { categoryRoot: string; routerPath: string; router: CatalogRouter } {
  const root = resolve(workspaceRoot);
  const categoryRoot = getCategoryLibraryRoot(root, category);
  mkdirSync(categoryRoot, { recursive: true });

  for (const sub of [...LIBRARY_ASSET_TYPES, "shards"]) {
    const dir = join(categoryRoot, sub);
    mkdirSync(dir, { recursive: true });
    const entries = readdirSync(dir);
    if (entries.length === 0) {
      writeFileSync(join(dir, ".gitkeep"), "", "utf8");
    }
  }

  const routerPath = getRouterPath(root, category);
  if (existsSync(routerPath)) {
    return { categoryRoot, routerPath, router: loadCatalogRouter(root, category) };
  }

  const router = CatalogRouterSchema.parse({
    schema_version: "2.0.0",
    category,
    max_items_per_shard: LIBRARY_MAX_ITEMS_PER_SHARD,
    total_assets: 0,
    approved_assets: 0,
    counts_by_type: buildEmptyCountsByType(),
    updated_at: (now ?? new Date()).toISOString(),
    shards: [],
  });
  writeJsonAtomic(routerPath, router);
  return { categoryRoot, routerPath, router };
}

export function scaffoldAllLaunchLibraries(
  workspaceRoot?: string,
  now?: Date,
): Array<{ category: string; categoryRoot: string; routerPath: string }> {
  const root = resolve(workspaceRoot ?? findWorkspaceRoot());
  return LIBRARY_LAUNCH_CATEGORIES.map((category) => {
    const res = scaffoldLibraryCategory(root, category, now);
    return { category, categoryRoot: res.categoryRoot, routerPath: res.routerPath };
  });
}

function recalculateRouterStats(
  workspaceRoot: string,
  router: CatalogRouter,
  timestamp: string,
): CatalogRouter {
  const counts = buildEmptyCountsByType();
  let total = 0;
  let approved = 0;
  for (const ref of router.shards) {
    const shard = loadLibraryShard(workspaceRoot, ref.path);
    ref.item_count = shard.items.length;
    ref.asset_ids = shard.items.map((item) => item.asset_id);
    counts[ref.asset_type] = (counts[ref.asset_type] ?? 0) + shard.items.length;
    total += shard.items.length;
    approved += shard.items.filter((item) => item.approval_status === "approved").length;
  }
  router.total_assets = total;
  router.approved_assets = approved;
  router.counts_by_type = counts;
  router.updated_at = timestamp;
  return CatalogRouterSchema.parse(router);
}

export interface RegisterLibraryAssetOptions {
  workspaceRoot?: string;
  manifest: AssetManifest;
  now?: Date;
}

export interface RegisterLibraryAssetResult {
  manifest: AssetManifest;
  manifestPath: string;
  shardId: string;
  shardPath: string;
  router: CatalogRouter;
}

/**
 * Validates and persists an asset `manifest.json`, inserts/updates its compact shard entry
 * (strictly rolling over to `<type>_002.json`, `_003.json`, ... at 25 items/shard),
 * and atomically updates `catalog_router.json`.
 */
export function registerLibraryAsset(
  options: RegisterLibraryAssetOptions,
): RegisterLibraryAssetResult {
  const root = resolve(options.workspaceRoot ?? findWorkspaceRoot());
  const manifest = AssetManifestSchema.parse(options.manifest);
  const nowIso = (options.now ?? new Date()).toISOString();

  scaffoldLibraryCategory(root, manifest.category, options.now);

  const assetDir = getAssetDir(root, manifest.category, manifest.asset_type, manifest.asset_id);
  mkdirSync(assetDir, { recursive: true });
  const manifestPath = getManifestPath(
    root,
    manifest.category,
    manifest.asset_type,
    manifest.asset_id,
  );
  writeJsonAtomic(manifestPath, manifest);

  const routerPath = getRouterPath(root, manifest.category);
  const router = loadCatalogRouter(root, manifest.category);
  const shardEntry = buildShardEntry(root, manifest);

  // 1. Check if asset already lives in an existing shard
  let targetRef: CatalogRouterShardRef | undefined = router.shards.find(
    (s) => s.asset_type === manifest.asset_type && s.asset_ids.includes(manifest.asset_id),
  );

  let targetShard: LibraryShardFile;
  if (targetRef) {
    targetShard = loadLibraryShard(root, targetRef.path);
    const idx = targetShard.items.findIndex((item) => item.asset_id === manifest.asset_id);
    if (idx >= 0) {
      targetShard.items[idx] = shardEntry;
    } else {
      targetShard.items.push(shardEntry);
    }
    targetShard.updated_at = nowIso;
    writeJsonAtomic(resolve(root, targetRef.path), LibraryShardFileSchema.parse(targetShard));
  } else {
    // 2. Find an existing shard of this type with room (< 25)
    targetRef = router.shards.find(
      (s) => s.asset_type === manifest.asset_type && s.item_count < LIBRARY_MAX_ITEMS_PER_SHARD,
    );
    if (targetRef) {
      targetShard = loadLibraryShard(root, targetRef.path);
      targetShard.items.push(shardEntry);
      targetShard.updated_at = nowIso;
      writeJsonAtomic(resolve(root, targetRef.path), LibraryShardFileSchema.parse(targetShard));
    } else {
      // 3. Roll over to next shard index (_001, _002, ...)
      const sameTypeShards = router.shards.filter((s) => s.asset_type === manifest.asset_type);
      const nextIndex = sameTypeShards.length + 1;
      const shardId = formatShardId(manifest.asset_type, nextIndex);
      const shardAbs = join(getShardsDir(root, manifest.category), `${shardId}.json`);
      const shardRel = toPosixRelative(root, shardAbs);
      targetShard = LibraryShardFileSchema.parse({
        schema_version: "2.0.0",
        category: manifest.category,
        asset_type: manifest.asset_type,
        shard_id: shardId,
        shard_index: nextIndex,
        max_items: LIBRARY_MAX_ITEMS_PER_SHARD,
        updated_at: nowIso,
        items: [shardEntry],
      });
      writeJsonAtomic(shardAbs, targetShard);
      targetRef = {
        shard_id: shardId,
        asset_type: manifest.asset_type,
        path: shardRel,
        item_count: 1,
        asset_ids: [manifest.asset_id],
      };
      router.shards.push(targetRef);
    }
  }

  router.shards.sort((a, b) => a.shard_id.localeCompare(b.shard_id));
  const updatedRouter = recalculateRouterStats(root, router, nowIso);
  writeJsonAtomic(routerPath, updatedRouter);

  return {
    manifest,
    manifestPath,
    shardId: targetRef.shard_id,
    shardPath: targetRef.path,
    router: updatedRouter,
  };
}

export interface AppendAssetVariantsOptions {
  workspaceRoot?: string;
  category: string;
  assetType: LibraryAssetType;
  assetId: string;
  poses?: AssetPoseEntry[];
  actionCycles?: ActionCycleEntry[];
  parts?: ModularPartEntry[];
  wardrobe?: WardrobeLayerEntry[];
  associatedSfx?: AssociatedSfxBinding[];
  lightingProfiles?: LightingProfileHook[];
  now?: Date;
}

/**
 * Append-only expansion helper: adds new poses, 2-4f action mini-cycles, modular parts,
 * wardrobe layers, lighting profiles, or associated_sfx bindings to an existing asset.
 * Refuses to overwrite any previously approved sprite/variant entry.
 */
export function appendAssetVariants(options: AppendAssetVariantsOptions): RegisterLibraryAssetResult {
  const root = resolve(options.workspaceRoot ?? findWorkspaceRoot());
  const manifestPath = getManifestPath(root, options.category, options.assetType, options.assetId);
  if (!existsSync(manifestPath)) {
    throw new Error(
      `Cannot append variants: missing asset manifest at ${manifestPath}`,
    );
  }
  const existing = AssetManifestSchema.parse(JSON.parse(readFileSync(manifestPath, "utf8")));
  const nowIso = (options.now ?? new Date()).toISOString();

  const mergeByKey = <T extends { approval_status?: LibraryApprovalStatus }>(
    current: T[],
    incoming: T[] | undefined,
    getKey: (item: T) => string,
    kindLabel: string,
  ): T[] => {
    if (!incoming || incoming.length === 0) return current;
    const next = [...current];
    for (const item of incoming) {
      const key = getKey(item);
      const idx = next.findIndex((c) => getKey(c) === key);
      if (idx >= 0) {
        if (next[idx]?.approval_status === "approved") {
          throw new Error(
            `Refusing to overwrite approved ${kindLabel} "${key}" on asset "${existing.asset_id}"`,
          );
        }
        next[idx] = item;
      } else {
        next.push(item);
      }
    }
    return next;
  };

  const mergedPoses = mergeByKey(existing.poses, options.poses, (p) => p.pose_id, "pose");
  const mergedCycles = mergeByKey(
    existing.action_cycles,
    options.actionCycles,
    (c) => c.cycle_id,
    "action_cycle",
  );
  const mergedParts = mergeByKey(existing.parts, options.parts, (p) => p.part_id, "part");
  const mergedWardrobe = mergeByKey(
    existing.wardrobe,
    options.wardrobe,
    (w) => w.layer_id,
    "wardrobe layer",
  );

  const mergedLighting = [...existing.lighting_profiles];
  for (const lp of options.lightingProfiles ?? []) {
    const idx = mergedLighting.findIndex((cur) => cur.profile_id === lp.profile_id);
    if (idx >= 0) mergedLighting[idx] = lp;
    else mergedLighting.push(lp);
  }

  const mergedSfx = [...existing.associated_sfx];
  for (const sfx of options.associatedSfx ?? []) {
    const key = `${sfx.sfx_id}::${sfx.trigger}`;
    const idx = mergedSfx.findIndex((cur) => `${cur.sfx_id}::${cur.trigger}` === key);
    if (idx >= 0) mergedSfx[idx] = sfx;
    else mergedSfx.push(sfx);
  }

  const updated = AssetManifestSchema.parse({
    ...existing,
    poses: mergedPoses,
    action_cycles: mergedCycles,
    parts: mergedParts,
    wardrobe: mergedWardrobe,
    lighting_profiles: mergedLighting,
    associated_sfx: mergedSfx,
    updated_at: nowIso,
  });

  return registerLibraryAsset({
    workspaceRoot: root,
    manifest: updated,
    now: options.now,
  });
}

export interface LibraryLookupResult {
  manifest: AssetManifest;
  shardId: string;
  shardPath: string;
  shardEntry: LibraryShardEntry;
}

/**
 * Uses `catalog_router.json` to load ONLY the matching shard and local `manifest.json`.
 */
export function lookupLibraryAsset(
  workspaceRoot: string,
  category: string,
  assetId: string,
  assetType?: LibraryAssetType,
): LibraryLookupResult | null {
  const root = resolve(workspaceRoot);
  const router = loadCatalogRouter(root, category);
  const ref = router.shards.find(
    (s) => (!assetType || s.asset_type === assetType) && s.asset_ids.includes(assetId),
  );
  if (!ref) return null;

  const shard = loadLibraryShard(root, ref.path);
  const entry = shard.items.find((i) => i.asset_id === assetId);
  if (!entry) return null;

  const manifestAbs = resolve(root, entry.manifest_path);
  if (!existsSync(manifestAbs)) return null;
  const manifest = AssetManifestSchema.parse(JSON.parse(readFileSync(manifestAbs, "utf8")));
  return { manifest, shardId: ref.shard_id, shardPath: ref.path, shardEntry: entry };
}

export interface QueryLibraryFilter {
  assetType?: LibraryAssetType;
  worldTag?: string;
  approvalStatus?: LibraryApprovalStatus;
  reusableAsCameo?: boolean;
}

export function queryLibraryRouter(
  workspaceRoot: string,
  category: string,
  filter: QueryLibraryFilter = {},
): LibraryShardEntry[] {
  const root = resolve(workspaceRoot);
  const router = loadCatalogRouter(root, category);
  const matchingRefs = router.shards.filter(
    (s) => !filter.assetType || s.asset_type === filter.assetType,
  );
  const results: LibraryShardEntry[] = [];
  for (const ref of matchingRefs) {
    const shard = loadLibraryShard(root, ref.path);
    for (const item of shard.items) {
      if (filter.worldTag !== undefined && item.world_tag !== filter.worldTag) continue;
      if (filter.approvalStatus !== undefined && item.approval_status !== filter.approvalStatus) {
        continue;
      }
      if (
        filter.reusableAsCameo !== undefined &&
        item.reusable_as_cameo !== filter.reusableAsCameo
      ) {
        continue;
      }
      results.push(item);
    }
  }
  return results;
}

/**
 * Deterministically rebuilds all `<= 25`-item shards and `catalog_router.json`
 * from on-disk `manifest.json` files inside `assets/library/<category>/`.
 */
export function rebuildCategoryCatalogRouter(
  workspaceRoot: string,
  category: string,
  now?: Date,
): CatalogRouter {
  const root = resolve(workspaceRoot);
  const nowIso = (now ?? new Date()).toISOString();
  scaffoldLibraryCategory(root, category, now);

  const shardsDir = getShardsDir(root, category);
  for (const file of readdirSync(shardsDir)) {
    if (file.endsWith(".json")) {
      rmSync(join(shardsDir, file), { force: true });
    }
  }

  const categoryRoot = getCategoryLibraryRoot(root, category);
  const counts = buildEmptyCountsByType();
  const shardRefs: CatalogRouterShardRef[] = [];
  let total = 0;
  let approved = 0;

  for (const assetType of LIBRARY_ASSET_TYPES) {
    const typeDir = join(categoryRoot, assetType);
    if (!existsSync(typeDir)) continue;
    const subdirs = readdirSync(typeDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();

    const entries: LibraryShardEntry[] = [];
    for (const sub of subdirs) {
      const mPath = join(typeDir, sub, "manifest.json");
      if (!existsSync(mPath)) continue;
      const manifest = AssetManifestSchema.parse(JSON.parse(readFileSync(mPath, "utf8")));
      entries.push(buildShardEntry(root, manifest));
    }

    counts[assetType] = entries.length;
    total += entries.length;
    approved += entries.filter((e) => e.approval_status === "approved").length;

    for (let i = 0; i < entries.length; i += LIBRARY_MAX_ITEMS_PER_SHARD) {
      const slice = entries.slice(i, i + LIBRARY_MAX_ITEMS_PER_SHARD);
      const shardIndex = Math.floor(i / LIBRARY_MAX_ITEMS_PER_SHARD) + 1;
      const shardId = formatShardId(assetType, shardIndex);
      const shardAbs = join(shardsDir, `${shardId}.json`);
      const shardRel = toPosixRelative(root, shardAbs);
      const shardFile = LibraryShardFileSchema.parse({
        schema_version: "2.0.0",
        category,
        asset_type: assetType,
        shard_id: shardId,
        shard_index: shardIndex,
        max_items: LIBRARY_MAX_ITEMS_PER_SHARD,
        updated_at: nowIso,
        items: slice,
      });
      writeJsonAtomic(shardAbs, shardFile);
      shardRefs.push({
        shard_id: shardId,
        asset_type: assetType,
        path: shardRel,
        item_count: slice.length,
        asset_ids: slice.map((e) => e.asset_id),
      });
    }
  }

  const router = CatalogRouterSchema.parse({
    schema_version: "2.0.0",
    category,
    max_items_per_shard: LIBRARY_MAX_ITEMS_PER_SHARD,
    total_assets: total,
    approved_assets: approved,
    counts_by_type: counts,
    updated_at: nowIso,
    shards: shardRefs,
  });
  writeJsonAtomic(getRouterPath(root, category), router);
  return router;
}
