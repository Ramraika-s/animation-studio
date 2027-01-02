import { syncAssetsIndex } from "../assets/sync.js";

function main(): void {
  const { index, outputPath } = syncAssetsIndex();
  const libAssets = index.library_summary.reduce((sum, l) => sum + l.total_assets, 0);
  const libCategories = index.library_summary.map((l) => `${l.category}:${l.total_assets}`).join(",");
  console.log(
    `[sync:assets] Updated ${outputPath} | shared=${index.shared_assets.length} | bgm=${index.audio_summary.bgm_count} | sfx=${index.audio_summary.sfx_count} | library_categories=${index.library_summary.length} (${libCategories || "none"}) | library_assets=${libAssets} | approved_chars=${index.approved_characters.length} | approved_locations=${index.approved_locations.length}`,
  );
}

try {
  main();
} catch (error) {
  console.error(`[sync:assets] FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
