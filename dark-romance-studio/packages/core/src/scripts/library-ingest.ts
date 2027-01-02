import { ingestForgeBundle } from "../library/manager.js";

const args = process.argv.slice(2);
const readFlag = (name: string): string | undefined => {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] && !args[idx + 1]!.startsWith("--") ? args[idx + 1] : undefined;
};

const bundleDir = readFlag("--bundle");
const category = readFlag("--category") ?? "dark_romance";
const episodeId = readFlag("--episode");
const onDuplicate = (readFlag("--on-duplicate") ?? "skip") as "skip" | "error" | "update";
const scrubPngs = !args.includes("--no-scrub");
const enforceEdgeClipCheck = !args.includes("--skip-edge-clip");
const requireAlpha = args.includes("--require-alpha");

if (!bundleDir || !episodeId) {
  console.error(
    "Usage: npm run library:ingest -- --bundle <kaggle-output-dir> --episode <episode_id> [--category dark_romance] [--on-duplicate skip|error|update] [--require-alpha] [--skip-edge-clip] [--no-scrub]",
  );
  process.exit(1);
}

try {
  const res = await ingestForgeBundle({
    bundleDir,
    category,
    episodeId,
    onDuplicate,
    scrubPngs,
    enforceEdgeClipCheck,
    requireAlpha,
  });
  console.log(JSON.stringify(res, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
