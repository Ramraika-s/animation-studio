import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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
  searchLibraryAssets,
  ingestForgeBundle,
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

  it("sorts shards deterministically by asset_id, supports era/world_tag/tags search, and separates ingest bundles cleanly", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "studio-lib-ingest-"));
    try {
      // Register out of alphabetical order
      for (const [id, era, tags, cameo] of [
        ["roman_senator", "44 BCE Roman Republic", ["roman", "politics"], true],
        ["admiral_nelson", "1805 Napoleonic naval war", ["naval", "british"], true],
        ["brass_sextant", "1805", ["naval", "prop"], false],
      ] as const) {
        registerLibraryAsset({
          workspaceRoot: tmp,
          manifest: makeManifest({
            asset_id: id,
            category: "history",
            asset_type: id === "brass_sextant" ? "props" : "characters",
            world_tag: id === "roman_senator" ? "ancient_rome" : "age_of_sail_1805",
            reusable_as_cameo: cameo,
            approval_status: id === "roman_senator" ? "approved" : "pending",
            visual_descriptors: {
              dominant_colors: ["#1C1815", "#F6EFE2"],
              silhouette_shape: "compact_doodle_chibi",
              era,
              tags: [...tags],
            },
          }),
        });
      }

      // Verify shard sorting by asset_id
      const charShard = loadLibraryShard(tmp, "assets/library/history/shards/characters_001.json");
      assert.deepEqual(
        charShard.items.map((i) => i.asset_id),
        ["admiral_nelson", "roman_senator"],
      );

      // Search-before-forge filters
      assert.deepEqual(
        searchLibraryAssets({ workspaceRoot: tmp, category: "history", era: "1805" }).map(
          (i) => i.asset_id,
        ),
        ["admiral_nelson", "brass_sextant"],
      );
      assert.deepEqual(
        searchLibraryAssets({
          workspaceRoot: tmp,
          category: "history",
          tags: ["naval", "british"],
          reusableAsCameo: true,
        }).map((i) => i.asset_id),
        ["admiral_nelson"],
      );
      assert.deepEqual(
        searchLibraryAssets({
          workspaceRoot: tmp,
          category: "history",
          worldTag: "ancient_rome",
          approvalStatus: "approved",
        }).map((i) => i.asset_id),
        ["roman_senator"],
      );

      // Build synthetic Colab Forge bundle with candidates/, transient GIF, and episode-only panels/
      const bundle = join(tmp, "colab_bundle");
      const newCharDir = join(bundle, "library", "history", "characters", "sailor_deck");
      const dupCharDir = join(bundle, "library", "history", "characters", "admiral_nelson");
      const panelsDir = join(bundle, "panels");
      mkdirSync(join(newCharDir, "candidates"), { recursive: true });
      mkdirSync(join(newCharDir, "poses"), { recursive: true });
      mkdirSync(dupCharDir, { recursive: true });
      mkdirSync(panelsDir, { recursive: true });

      // Minimal valid 1x1 flat RGB PNG bytes (pre-rembg Colab Forge output)
      const tinyPngPath = join(tmp, "tiny_rgb.png");
      execFileSync("python3", [
        "-c",
        "import sys; from PIL import Image; Image.new('RGB', (1, 1), (242, 237, 228)).save(sys.argv[1], 'PNG')",
        tinyPngPath,
      ]);
      const tinyPng = readFileSync(tinyPngPath);
      writeFileSync(join(newCharDir, "master_reference.png"), tinyPng);
      writeFileSync(join(newCharDir, "candidates", "master_seed_101.png"), tinyPng);
      writeFileSync(join(newCharDir, "candidates", "master_seed_202.png"), tinyPng);
      writeFileSync(join(newCharDir, "poses", "salute.png"), tinyPng);
      writeFileSync(join(newCharDir, "wave_preview_250ms.gif"), Buffer.from("GIF89a"));
      writeFileSync(
        join(newCharDir, "manifest.json"),
        JSON.stringify(
          makeManifest({
            asset_id: "sailor_deck",
            category: "history",
            asset_type: "characters",
            world_tag: "age_of_sail_1805",
            master_reference: "assets/library/history/characters/sailor_deck/master_reference.png",
          }),
        ),
      );
      writeFileSync(
        join(dupCharDir, "manifest.json"),
        JSON.stringify(
          makeManifest({
            asset_id: "admiral_nelson",
            category: "history",
            asset_type: "characters",
            world_tag: "age_of_sail_1805",
          }),
        ),
      );
      writeFileSync(join(panelsDir, "ep01_panel_orders.png"), tinyPng);
      // Add episode-only Option A whole-scene flat-stage beats (with candidates/ & preview GIF to strip)
      const sceneDir = join(bundle, "scenes", "sc01_admiralty");
      mkdirSync(join(sceneDir, "candidates"), { recursive: true });
      mkdirSync(join(sceneDir, "beats"), { recursive: true });
      writeFileSync(join(sceneDir, "candidates", "base_seed_701.png"), tinyPng);
      writeFileSync(join(sceneDir, "candidates", "base_seed_702.png"), tinyPng);
      writeFileSync(join(sceneDir, "base_reference.png"), tinyPng);
      writeFileSync(join(sceneDir, "beats", "beat_shock.png"), tinyPng);
      writeFileSync(join(sceneDir, "preview_sc01_admiralty_beats.gif"), Buffer.from("GIF89a"));

      const inspected: string[] = [];
      const ingest = await ingestForgeBundle({
        workspaceRoot: tmp,
        bundleDir: bundle,
        category: "history",
        episodeId: "ep01_trafalgar",
        onDuplicate: "skip",
        onInspectIsolatedPng: (p) => {
          inspected.push(p);
        },
      });

      assert.equal(ingest.promotedAssets.length, 1);
      assert.equal(ingest.promotedAssets[0]?.asset_id, "sailor_deck");
      assert.equal(ingest.skippedDuplicates.length, 1);
      assert.equal(ingest.skippedDuplicates[0]?.asset_id, "admiral_nelson");
      assert.equal(ingest.strippedCandidatesCount, 4);
      assert.equal(ingest.panelsFiled.length, 1);
      assert.equal(
        ingest.panelsFiled[0],
        "shows/history/ep01_trafalgar/panels/ep01_panel_orders.png",
      );
      assert.deepEqual(ingest.scenesFiled, [
        "shows/history/ep01_trafalgar/scenes/sc01_admiralty/base_reference.png",
        "shows/history/ep01_trafalgar/scenes/sc01_admiralty/beats/beat_shock.png",
      ]);
      assert.equal(
        existsSync(join(tmp, "shows/history/ep01_trafalgar/scenes/sc01_admiralty/candidates")),
        false,
      );
      assert.equal(
        existsSync(
          join(tmp, "shows/history/ep01_trafalgar/scenes/sc01_admiralty/preview_sc01_admiralty_beats.gif"),
        ),
        false,
      );
      assert.equal(existsSync(join(tmp, "assets/library/history/scenes")), false);
      assert.equal(existsSync(join(tmp, "shows/history/ep01_trafalgar/panels/ep01_panel_orders.png")), true);
      assert.equal(existsSync(join(tmp, "assets/library/history/panels")), false);
      assert.equal(
        existsSync(join(tmp, "assets/library/history/characters/sailor_deck/candidates")),
        false,
      );
      assert.equal(
        existsSync(join(tmp, "assets/library/history/characters/sailor_deck/wave_preview_250ms.gif")),
        false,
      );
      assert.equal(inspected.length, 2); // master_reference.png + poses/salute.png
      assert.equal(ingest.scrubbedPngCount, 5); // 2 char PNGs + 1 episode panel PNG + 2 episode scene PNGs
      assert.equal(ingest.edgeClipChecks.length, 2);
      assert.equal(ingest.pendingRembgWarnings.length, 2); // tinyPng is flat RGB

      // Shard remains sorted deterministically after rebuild
      const updatedShard = loadLibraryShard(tmp, "assets/library/history/shards/characters_001.json");
      assert.deepEqual(
        updatedShard.items.map((i) => i.asset_id),
        ["admiral_nelson", "roman_senator", "sailor_deck"],
      );

      // Duplicate error mode rejects clobbering existing asset_id
      await assert.rejects(
        () =>
          ingestForgeBundle({
            workspaceRoot: tmp,
            bundleDir: bundle,
            category: "history",
            episodeId: "ep01_trafalgar",
            onDuplicate: "error",
          }),
        /Duplicate asset_id "admiral_nelson"/,
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("enforces >= 15% Alpha Edge-Clip by default during ingestForgeBundle (blocks clipped RGBA, warns on flat RGB, hard-fails --require-alpha)", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "studio-lib-edgeclip-"));
    try {
      const makeCutoutPng = (outPath: string, mode: "RGB" | "RGBA", marginRatio: number) => {
        execFileSync("python3", [
          "-c",
          [
            "import sys",
            "from PIL import Image, ImageDraw",
            "out, mode, mr = sys.argv[1], sys.argv[2], float(sys.argv[3])",
            "w, h = 100, 100",
            "if mode == 'RGB':",
            "    im = Image.new('RGB', (w, h), (242, 237, 228))",
            "    ImageDraw.Draw(im).rectangle([25, 25, 74, 74], fill=(40, 50, 70))",
            "else:",
            "    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))",
            "    pad = int(round(w * mr))",
            "    ImageDraw.Draw(im).rectangle([pad, pad, w - 1 - pad, h - 1 - pad], fill=(40, 50, 70, 255))",
            "im.save(out, 'PNG')",
          ].join("\n"),
          outPath,
          mode,
          String(marginRatio),
        ]);
      };

      // 1. Clipped RGBA cutout (margin=0 -> touches all borders) MUST be blocked by default
      const clippedBundle = join(tmp, "bundle_clipped");
      const clippedDir = join(clippedBundle, "library", "history", "characters", "clipped_guy");
      mkdirSync(clippedDir, { recursive: true });
      makeCutoutPng(join(clippedDir, "master_reference.png"), "RGBA", 0.0);
      writeFileSync(
        join(clippedDir, "manifest.json"),
        JSON.stringify(
          makeManifest({
            asset_id: "clipped_guy",
            category: "history",
            asset_type: "characters",
            world_tag: "age_of_sail_1805",
            master_reference: "assets/library/history/characters/clipped_guy/master_reference.png",
          }),
        ),
      );
      await assert.rejects(
        () =>
          ingestForgeBundle({
            workspaceRoot: tmp,
            bundleDir: clippedBundle,
            category: "history",
            episodeId: "ep_clip",
          }),
        /Alpha Edge-Clip gate blocked.*border clipped/i,
      );
      assert.equal(existsSync(join(tmp, "assets/library/history/characters/clipped_guy")), false);

      // 2. Healthy FLUX framing (margin=7% -> 0 border clip, >= 3% hard min, < 10% advisory) MUST PASS with soft warning
      const fluxBundle = join(tmp, "bundle_flux_7pct");
      const fluxDir = join(fluxBundle, "library", "history", "characters", "flux_guy");
      mkdirSync(fluxDir, { recursive: true });
      makeCutoutPng(join(fluxDir, "master_reference.png"), "RGBA", 0.07);
      writeFileSync(
        join(fluxDir, "manifest.json"),
        JSON.stringify(
          makeManifest({
            asset_id: "flux_guy",
            category: "history",
            asset_type: "characters",
            world_tag: "age_of_sail_1805",
            master_reference: "assets/library/history/characters/flux_guy/master_reference.png",
          }),
        ),
      );
      const fluxRes = await ingestForgeBundle({
        workspaceRoot: tmp,
        bundleDir: fluxBundle,
        category: "history",
        episodeId: "ep_flux",
      });
      assert.equal(fluxRes.promotedAssets.length, 1);
      assert.equal(fluxRes.edgeClipChecks[0]?.ok, true);
      assert.ok((fluxRes.edgeClipChecks[0]?.warnings.length ?? 0) > 0, "Expected soft advisory warning below 10%");

      // 2b. Ultra-tight kiss-margin (margin=1% < 3% hard gate) MUST be hard-blocked
      const kissBundle = join(tmp, "bundle_kiss");
      const kissDir = join(kissBundle, "library", "history", "characters", "kiss_guy");
      mkdirSync(kissDir, { recursive: true });
      makeCutoutPng(join(kissDir, "master_reference.png"), "RGBA", 0.01);
      writeFileSync(
        join(kissDir, "manifest.json"),
        JSON.stringify(
          makeManifest({
            asset_id: "kiss_guy",
            category: "history",
            asset_type: "characters",
            world_tag: "age_of_sail_1805",
            master_reference: "assets/library/history/characters/kiss_guy/master_reference.png",
          }),
        ),
      );
      await assert.rejects(
        () =>
          ingestForgeBundle({
            workspaceRoot: tmp,
            bundleDir: kissBundle,
            category: "history",
            episodeId: "ep_kiss",
          }),
        /Alpha Edge-Clip gate blocked.*margin/i,
      );

      // 2c. Clean RGBA cutout (>= 20% margins) promotes cleanly with zero warnings
      const cleanBundle = join(tmp, "bundle_clean");
      const cleanDir = join(cleanBundle, "library", "history", "characters", "clean_guy");
      mkdirSync(cleanDir, { recursive: true });
      makeCutoutPng(join(cleanDir, "master_reference.png"), "RGBA", 0.22);
      writeFileSync(
        join(cleanDir, "manifest.json"),
        JSON.stringify(
          makeManifest({
            asset_id: "clean_guy",
            category: "history",
            asset_type: "characters",
            world_tag: "age_of_sail_1805",
            master_reference: "assets/library/history/characters/clean_guy/master_reference.png",
          }),
        ),
      );
      const cleanRes = await ingestForgeBundle({
        workspaceRoot: tmp,
        bundleDir: cleanBundle,
        category: "history",
        episodeId: "ep_clean",
      });
      assert.equal(cleanRes.promotedAssets.length, 1);
      assert.equal(cleanRes.pendingRembgWarnings.length, 0);
      assert.equal(cleanRes.edgeClipChecks[0]?.ok, true);
      assert.equal(cleanRes.edgeClipChecks[0]?.has_alpha, true);
      assert.equal(cleanRes.edgeClipChecks[0]?.warnings.length, 0);

      // 3. Flat RGB cutout warns + forces pending by default, hard-fails with requireAlpha: true
      const rgbBundle = join(tmp, "bundle_rgb");
      const rgbDir = join(rgbBundle, "library", "history", "props", "flat_sextant");
      mkdirSync(rgbDir, { recursive: true });
      makeCutoutPng(join(rgbDir, "master_reference.png"), "RGB", 0.25);
      writeFileSync(
        join(rgbDir, "manifest.json"),
        JSON.stringify(
          makeManifest({
            asset_id: "flat_sextant",
            category: "history",
            asset_type: "props",
            world_tag: "age_of_sail_1805",
            approval_status: "approved",
            master_reference: "assets/library/history/props/flat_sextant/master_reference.png",
          }),
        ),
      );
      await assert.rejects(
        () =>
          ingestForgeBundle({
            workspaceRoot: tmp,
            bundleDir: rgbBundle,
            category: "history",
            episodeId: "ep_rgb",
            requireAlpha: true,
          }),
        /--require-alpha rejected flat RGB isolated cutout/i,
      );
      const rgbRes = await ingestForgeBundle({
        workspaceRoot: tmp,
        bundleDir: rgbBundle,
        category: "history",
        episodeId: "ep_rgb",
      });
      assert.equal(rgbRes.promotedAssets.length, 1);
      assert.equal(rgbRes.pendingRembgWarnings.length, 1);
      const persisted = JSON.parse(
        readFileSync(join(tmp, rgbRes.promotedAssets[0]!.manifest_path), "utf8"),
      ) as { approval_status: string };
      assert.equal(persisted.approval_status, "pending");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
