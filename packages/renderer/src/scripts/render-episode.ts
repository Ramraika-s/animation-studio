import { dirname, join, resolve } from "node:path";
import { renderEpisodePipeline } from "../render/pipeline.js";

const args = process.argv.slice(2);
const scenePath = args.find((a) => !a.startsWith("--"));
const vaapi = args.includes("--vaapi");
const outIdx = args.indexOf("--out");
const outputDir =
  outIdx !== -1 && args[outIdx + 1]
    ? resolve(args[outIdx + 1]!)
    : scenePath
      ? join(dirname(resolve(scenePath)), "renders")
      : "";

if (!scenePath) {
  console.error("Usage: npm run render:episode -- <path/to/scene.json> [--out <dir>] [--vaapi]");
  process.exit(1);
}

try {
  const result = await renderEpisodePipeline({ scenePath, outputDir, vaapi });
  console.log("Episode render complete:");
  console.log(`  16:9:       ${result.longFormPath}`);
  console.log(`  Shorts:     ${result.shortPaths.length}`);
  console.log(`  Thumbnails: ${result.thumbnailPaths.length}`);
  console.log(`  Metadata:   ${result.metadataPath}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
