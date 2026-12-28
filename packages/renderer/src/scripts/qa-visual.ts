import { dirname, join, resolve } from "node:path";
import { runVisualQaPipeline } from "../render/visual-qa.js";

const args = process.argv.slice(2);
const scenePath = args.find((a) => !a.startsWith("--"));
const skipSceneVerify = args.includes("--skip-scene-verify");
const outIdx = args.indexOf("--out");
const outputDir =
  outIdx !== -1 && args[outIdx + 1]
    ? resolve(args[outIdx + 1]!)
    : scenePath
      ? join(dirname(resolve(scenePath)), "renders")
      : "";

if (!scenePath) {
  console.error("Usage: npm run qa:visual -- <path/to/scene.json> [--out <dir>] [--skip-scene-verify]");
  process.exit(1);
}

try {
  const report = await runVisualQaPipeline({ scenePath, outputDir, skipSceneVerify });
  console.log(`Visual QA Contact Sheet: ${report.contact_sheet_path}`);
  console.log(`Shorts inspected (${report.shorts_inspected.length} × 5 pts): ${report.shorts_inspected.join(", ") || "none"}`);
  console.log(`Total frames analyzed: ${report.samples.length}`);
  if (!report.passed) {
    console.error("[FAIL] Visual QA gate rejected render:");
    for (const reason of report.failure_reasons) {
      console.error(`  - ${reason}`);
    }
    process.exit(1);
  }
  console.log("[PASS] Visual QA gate approved (0 blank frames, 0 low-variance frames).");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
