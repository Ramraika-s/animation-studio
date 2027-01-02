import { loadStudioEnv } from "@dark-romance-studio/core";
import { fetchFreesoundCc0 } from "../library/freesound.js";
import { syncAudioLibrary } from "../library/sync.js";

loadStudioEnv();

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

const args = process.argv.slice(2);
const query = parseFlag(args, "--query") ?? args.find((a) => !a.startsWith("--"));
const kindRaw = parseFlag(args, "--kind");
const kind = kindRaw === "bgm" || kindRaw === "sfx" ? kindRaw : "sfx";
const bucket = parseFlag(args, "--bucket") ?? "general";
const limitRaw = parseFlag(args, "--limit");
const limit = limitRaw ? Number(limitRaw) : 5;
const download = args.includes("--download");

if (!query) {
  console.error(
    'Usage: npm run fetch:cc0-audio -- --query "comic boing" [--kind sfx|bgm] [--bucket comedy] [--limit 5] [--download]',
  );
  process.exit(1);
}

try {
  const output = await fetchFreesoundCc0({ query, kind, bucket, limit, download });
  console.log(`Found ${output.results.length} CC0-1.0 track(s) for "${query}":`);
  for (const r of output.results) {
    console.log(`  - [${r.id}] ${r.name} by ${r.username} (${r.duration.toFixed(1)}s) — ${r.url}`);
  }
  if (download && output.downloadedFiles.length > 0) {
    console.log(`Downloaded ${output.downloadedFiles.length} file(s). Syncing audio_library.json...`);
    const sync = await syncAudioLibrary();
    console.log(`Library updated: +${sync.added} added, ${sync.skipped} skipped.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
