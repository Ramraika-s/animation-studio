import { verifySceneFile } from "../scene/verify.js";

const scenePath = process.argv[2];
if (!scenePath) {
  console.error("Usage: npm run verify:scene -- <path/to/scene.json>");
  process.exit(1);
}

const result = verifySceneFile(scenePath);
if (result.warnings.length > 0) {
  for (const w of result.warnings) {
    console.warn(`[WARN] ${w}`);
  }
}

if (!result.valid) {
  console.error(`[FAIL] verify:scene rejected ${scenePath}:`);
  for (const err of result.errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `[PASS] verify:scene approved ${scenePath}\n` +
    `  Duration:        ${(result.durationMs / 1000).toFixed(2)}s\n` +
    `  Framing shifts:  ${result.framingShifts} (${result.framingShiftsPerMinute}/min)`,
);
