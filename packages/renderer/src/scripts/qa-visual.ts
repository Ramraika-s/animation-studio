import { dirname, join, resolve } from "node:path";
import { renderCompositionThreeFrameStrip, type ThreeFrameStripMode } from "../render/motion-strip.js";
import { runLocalVlmCritique } from "../render/vlm-critic.js";
import { runVisualQaPipeline } from "../render/visual-qa.js";

const args = process.argv.slice(2);
const readFlag = (name: string): string | undefined => {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] && !args[idx + 1]!.startsWith("--") ? args[idx + 1] : undefined;
};

const stripCompId = readFlag("--strip-composition");
const stripMode = (readFlag("--strip-mode") ?? "start_mid_end") as ThreeFrameStripMode;
const categoryFlag = readFlag("--category") ?? "history";
const aspectFlag = readFlag("--aspect") ?? (stripCompId?.includes("9x16") ? "9:16" : "16:9");
const outFlag = readFlag("--out");
const skipSceneVerify = args.includes("--skip-scene-verify");
const runVlm = args.includes("--vlm");

const flagsWithValues = new Set(["--out", "--strip-composition", "--strip-mode", "--category", "--aspect"]);
const scenePath = args.find((a, idx) => {
  if (a.startsWith("--")) return false;
  const prev = args[idx - 1];
  return !(prev && flagsWithValues.has(prev));
});

if (!stripCompId && !scenePath) {
  console.error(
    "Usage:\n" +
      "  npm run qa:visual -- <path/to/scene.json> [--out <dir>] [--skip-scene-verify] [--vlm]\n" +
      "  npm run qa:visual -- --strip-composition <CompositionId> --out <dir> [--strip-mode start_mid_end|transition_trio] [--vlm]",
  );
  process.exit(1);
}

try {
  if (stripCompId) {
    const outDir = resolve(outFlag ?? join(process.cwd(), "renders", "qa_strips"));
    const stripPath = join(outDir, `${stripCompId}_3frame_strip.png`);
    const strip = await renderCompositionThreeFrameStrip({
      compositionId: stripCompId,
      outputPath: stripPath,
      mode: stripMode,
    });
    console.log(
      `3-Frame Strip rendered: ${strip.outputPath}\n` +
        `  Dimensions: ${strip.width}x${strip.height}\n` +
        `  Size:       ${strip.fileSizeBytes} bytes\n` +
        `  Frames:     ${strip.frames.map((f) => `${f.label}=f${f.frame}(${f.timeSec.toFixed(2)}s)`).join(", ")}`,
    );
    if (runVlm) {
      const vlm = await runLocalVlmCritique({
        imagePaths: [strip.outputPath],
        category: categoryFlag,
        aspect: aspectFlag,
        contextNotes: `3-frame horizontal motion strip for Remotion composition ${stripCompId} (${stripMode}).`,
      });
      console.log(
        `Local VLM Critique (reused=${vlm.serverWasReused}, elapsed=${vlm.elapsedMs}ms):\n` +
          JSON.stringify(vlm.critique, null, 2),
      );
    }
    process.exit(0);
  }

  const outputDir = outFlag ? resolve(outFlag) : join(dirname(resolve(scenePath!)), "renders");
  const report = await runVisualQaPipeline({
    scenePath: scenePath!,
    outputDir,
    skipSceneVerify,
  });
  console.log(`Visual QA Contact Sheet: ${report.contact_sheet_path}`);
  if (report.motion_strips && report.motion_strips.length > 0) {
    console.log(`3-Frame Motion Strips:   ${report.motion_strips.join(", ")}`);
  }
  console.log(
    `Shorts inspected (${report.shorts_inspected.length} × 5 pts): ${report.shorts_inspected.join(", ") || "none"}`,
  );
  console.log(`Total frames analyzed: ${report.samples.length}`);

  if (runVlm) {
    const vlmImages = [report.contact_sheet_path, ...(report.motion_strips ?? []).slice(0, 1)];
    const vlm = await runLocalVlmCritique({
      imagePaths: vlmImages,
      category: categoryFlag,
      aspect: aspectFlag,
      contextNotes: `Visual QA contact sheet and 3-frame motion strip for episode ${report.episode_id}.`,
    });
    console.log(
      `Local VLM Critique (reused=${vlm.serverWasReused}, elapsed=${vlm.elapsedMs}ms):\n` +
        JSON.stringify(vlm.critique, null, 2),
    );
  }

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
