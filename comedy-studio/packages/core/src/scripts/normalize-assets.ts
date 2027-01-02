import { existsSync, readdirSync } from "node:fs";
import { resolve, join, extname } from "node:path";
import { normalizeCharacterOrPropPng } from "../library/normalizer.js";

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

async function main(): Promise<void> {
  const target = parseArg("--dir") ?? parseArg("--file") ?? process.argv[2];
  if (!target) {
    console.error("Usage: npm run normalize:assets -- <file.png|dir> [--out <out>] [--height 1000]");
    process.exit(1);
  }
  const outArg = parseArg("--out");
  const heightArg = Number(parseArg("--height") ?? "1000");
  const abs = resolve(target);
  if (!existsSync(abs)) {
    console.error(`Path not found: ${abs}`);
    process.exit(1);
  }

  const files: string[] = [];
  if (extname(abs).toLowerCase() === ".png") {
    files.push(abs);
  } else {
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      if (entry.isFile() && extname(entry.name).toLowerCase() === ".png") {
        files.push(join(abs, entry.name));
      }
    }
  }

  let failures = 0;
  for (const file of files) {
    const outPath = files.length === 1 && outArg ? resolve(outArg) : file;
    const res = await normalizeCharacterOrPropPng(file, outPath, { targetHeight: heightArg });
    if (!res.ok) {
      failures += 1;
      console.error(`[FAIL] ${file}: ${res.retryReason ?? "normalization failed"}`);
    } else {
      console.log(`[OK] ${file} -> ${res.normalizedSize?.width}x${res.normalizedSize?.height} (base_y=${res.baseAnchorY})`);
    }
  }

  if (failures > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
