import { syncAssetsIndex } from "../assets/sync.js";

function main(): void {
  const { index, outputPath } = syncAssetsIndex();
  console.log(
    `[sync:assets] Updated ${outputPath} | shared=${index.shared_assets.length} | bgm=${index.audio_summary.bgm_count} | sfx=${index.audio_summary.sfx_count} | approved_chars=${index.approved_characters.length} | approved_locations=${index.approved_locations.length}`,
  );
}

try {
  main();
} catch (error) {
  console.error(`[sync:assets] FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
