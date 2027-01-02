import { resolve } from "node:path";
import { runVisualQaPipeline } from "../render/visual-qa.js";

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

async function main(): Promise<void> {
  const scenePath = parseArg("--scene") ?? process.argv[2];
  if (!scenePath) {
    console.error("Usage: npm run qa:visual -- <scene.json> [--out <dir>]");
    process.exit(1);
  }
  const outputDir = parseArg("--out") ?? resolve("renders", "qa");
  const report = await runVisualQaPipeline({ scenePath: resolve(scenePath), outputDir: resolve(outputDir) });
  console.log(`Visual QA ${report.passed ? "PASS" : "FAIL"}: ${report.contact_sheet_path}`);
  if (!report.passed) {
    for (const reason of report.failure_reasons) console.error(`  - ${reason}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
