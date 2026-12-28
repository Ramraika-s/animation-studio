import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  LIBRARY_MAX_ITEMS_PER_SHARD,
  appendAssetVariants,
  loadCatalogRouter,
  loadLibraryShard,
  lookupLibraryAsset,
  queryLibraryRouter,
  rebuildCategoryCatalogRouter,
  registerLibraryAsset,
  scaffoldAllLaunchLibraries,
  syncAssetsIndex,
  type AssetManifest,
} from "../src/index.js";

function makeManifest(overrides: Partial<AssetManifest> & Pick<AssetManifest, "asset_id" | "category" | "asset_type">): AssetManifest {
  const now = "2026-12-28T15:00:00.000Z";
  return {
    schema_version: "2.0.0",
    name: overrides.asset_id,
    visual_descriptors: {
      dominant_colors: ["#1C1815", "#F6EFE2"],
      silhouette_shape: "compact_doodle_chibi",
      era: "1904",
      style_notes: "sepia ink",
      tags: ["naval"],
    },
    layout_metrics: {
      scale_ratio: 1,
      facing_default: "right",
      ground_anchor_y: 0.94,
      waist_occlusion_y: 0.62,
      framing_mode: "full_body",
      anchor_points: {
        mouth_anchor: { x: 0.5, y: 0.36, normalized: true, scale: 1, rotation: 0 },
      },
    },
    associated_sfx: [
      { sfx_id: "ship_creak_bed", trigger: "on_enter", gain_db: -18, loop: true },
    ],
    world_tag: "imperial_russia_1904",
    origin_type: "historical_figure",
    reusable_as_cameo: true,
    approval_status: "pending",
    license: {
      asset_id: overrides.asset_id,
      kind: "image_model",
      name: "FLUX.2 Klein 4B",
      provider_or_author: "Black Forest Labs",
      license: "Apache-2.0",
      usage_stage: "final",
      source_url: "https://huggingface.co/black-forest-labs/FLUX.2-klein-4B",
      attribution_required: false,
      verified_at: now,
    },
    poses: [],
    action_cycles: [],
    parts: [],
    wardrobe: [],
    lighting_profiles: [],
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe("Sharded, category-isolated asset library (assets/library/)", () => {
  it("scaffolds history/comedy/dark_romance cleanly and rolls over shards at 25 items (_001 -> _002)", () => {
    const tmp = mkdtempSync(join(tmpdir(), "studio-lib-shard-"));
    try {
      const scaffolded = scaffoldAllLaunchLibraries(tmp);
      assert.equal(scaffolded.length, 3);
      for (const cat of ["history", "comedy", "dark_romance"]) {
        const router = loadCatalogRouter(tmp, cat);
        assert.equal(router.category, cat);
        assert.equal(router.max_items_per_shard, LIBRARY_MAX_ITEMS_PER_SHARD);
        assert.equal(router.total_assets, 0);
        for (const sub of [
          "characters",
          "archetypes",
          "props",
          "vehicles",
          "locations",
          "fx",
          "voices",
          "shards",
        ]) {
          assert.equal(existsSync(join(tmp, "assets", "library", cat, sub)), true);
        }
      }

      // Register 27 props into history -> MUST roll over from props_001.json (25) to props_002.json (2)
      for (let i = 1; i <= 27; i++) {
        const id = `prop_${String(i).padStart(2, "0")}`;
        registerLibraryAsset({
          workspaceRoot: tmp,
          manifest: makeManifest({
            asset_id: id,
            category: "history",
            asset_type: "props",
            name: `Historical Prop ${i}`,
            approval_status: i % 2 === 0 ? "approved" : "pending",
          }),
        });
      }

      const router = loadCatalogRouter(tmp, "history");
      assert.equal(router.total_assets, 27);
      assert.equal(router.approved_assets, 13);
      assert.equal(router.counts_by_type.props, 27);
      assert.equal(router.shards.length, 2);
      assert.equal(router.shards[0]?.shard_id, "props_001");
      assert.equal(router.shards[0]?.item_count, 25);
      assert.equal(router.shards[1]?.shard_id, "props_002");
      assert.equal(router.shards[1]?.item_count, 2);

      const shard1 = loadLibraryShard(tmp, router.shards[0]!.path);
      const shard2 = loadLibraryShard(tmp, router.shards[1]!.path);
      assert.equal(shard1.items.length, 25);
      assert.equal(shard2.items.length, 2);

      // Router lookup loads ONLY the matching shard & full manifest with associated_sfx
      const found = lookupLibraryAsset(tmp, "history", "prop_27", "props");
      assert.ok(found);
      assert.equal(found.shardId, "props_002");
      assert.equal(found.manifest.associated_sfx[0]?.sfx_id, "ship_creak_bed");
      assert.equal(found.manifest.layout_metrics.anchor_points?.mouth_anchor?.normalized, true);

      // Query filter by approval_status
      const approved = queryLibraryRouter(tmp, "history", {
        assetType: "props",
        approvalStatus: "approved",
      });
      assert.equal(approved.length, 13);

      // Rebuild deterministically reproduces identical shard sizes
      const rebuilt = rebuildCategoryCatalogRouter(tmp, "history");
      assert.equal(rebuilt.total_assets, 27);
      assert.equal(rebuilt.shards.length, 2);
      assert.equal(rebuilt.shards[0]?.item_count, 25);
      assert.equal(rebuilt.shards[1]?.item_count, 2);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("supports append-only poses, 2-4f action cycles, wardrobe layers, and refuses to overwrite approved entries", () => {
    const tmp = mkdtempSync(join(tmpdir(), "studio-lib-append-"));
    try {
      scaffoldAllLaunchLibraries(tmp);
      registerLibraryAsset({
        workspaceRoot: tmp,
        manifest: makeManifest({
          asset_id: "seraphina",
          category: "dark_romance",
          asset_type: "characters",
          name: "Seraphina",
          world_tag: "midnight_alibi_s1",
          origin_type: "series_squad",
          reusable_as_cameo: false,
          approval_status: "approved",
          poses: [
            {
              pose_id: "idle_locked",
              path: "poses/idle_locked.png",
              framing_mode: "full_body",
              approval_status: "approved",
            },
          ],
          wardrobe: [
            {
              layer_id: "base_body_neutral",
              z_order: 1,
              slot: "body",
              path: "wardrobe/base_body.png",
              neutral_key_lit: true,
              approval_status: "approved",
            },
          ],
        }),
      });

      // Append new pose + 3-frame walk cycle + outer coat layer (z_order 4) + lighting hook
      const res = appendAssetVariants({
        workspaceRoot: tmp,
        category: "dark_romance",
        assetType: "characters",
        assetId: "seraphina",
        poses: [
          {
            pose_id: "over_shoulder_glare",
            path: "poses/over_shoulder_glare.png",
            framing_mode: "waist_up",
            approval_status: "pending",
          },
        ],
        actionCycles: [
          {
            cycle_id: "hair_sway",
            frames: ["cycles/hair_1.png", "cycles/hair_2.png", "cycles/hair_3.png"],
            fps: 12,
            loop: true,
            approval_status: "pending",
          },
        ],
        wardrobe: [
          {
            layer_id: "crimson_trench",
            z_order: 4,
            slot: "outerwear",
            path: "wardrobe/crimson_trench.png",
            neutral_key_lit: true,
            approval_status: "pending",
          },
        ],
        lightingProfiles: [
          { profile_id: "noir_rain", key_color: "#8BA5C4", rim_color: "#8B1E2D", shadow_opacity: 0.55 },
        ],
      });

      assert.equal(res.manifest.poses.length, 2);
      assert.equal(res.manifest.action_cycles.length, 1);
      assert.equal(res.manifest.wardrobe.length, 2);
      assert.equal(res.manifest.lighting_profiles.length, 1);

      const shard = loadLibraryShard(tmp, res.shardPath);
      assert.equal(shard.items[0]?.pose_count, 2);
      assert.equal(shard.items[0]?.cycle_count, 1);
      assert.equal(shard.items[0]?.wardrobe_count, 2);

      // Must refuse overwriting an already approved pose or wardrobe layer
      assert.throws(
        () =>
          appendAssetVariants({
            workspaceRoot: tmp,
            category: "dark_romance",
            assetType: "characters",
            assetId: "seraphina",
            poses: [
              {
                pose_id: "idle_locked",
                path: "poses/evil_overwrite.png",
                framing_mode: "full_body",
                approval_status: "pending",
              },
            ],
          }),
        /Refusing to overwrite approved pose "idle_locked"/,
      );

      // syncAssetsIndex summarizes sharded library cleanly without mutating assets/audio/
      mkdirSync(join(tmp, "assets", "audio"), { recursive: true });
      const audioLibPath = join(tmp, "assets", "audio", "audio_library.json");
      const audioContent = JSON.stringify({
        schema_version: "1.0.0",
        updated_at: "2026-12-28T00:00:00.000Z",
        tracks: [{ kind: "sfx", status: "active", bucket: "foley", tags: ["ship"] }],
      });
      writeFileSync(audioLibPath, audioContent, "utf8");

      const { index } = syncAssetsIndex({ workspaceRoot: tmp });
      assert.equal(index.library_summary.length, 3);
      const drSummary = index.library_summary.find((s) => s.category === "dark_romance");
      assert.ok(drSummary);
      assert.equal(drSummary.exists, true);
      assert.equal(drSummary.total_assets, 1);
      assert.equal(drSummary.approved_assets, 1);
      assert.equal(drSummary.shard_count, 1);
      assert.equal(readFileSync(audioLibPath, "utf8"), audioContent);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
