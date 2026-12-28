import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import { verifyExports } from "@animation-studio/core";
import {
  APPROVED_FORGE_EDIT_MODEL,
  APPROVED_FORGE_MASTER_MODEL,
  buildSurgicalRegenEscalation,
  createCharacterBible,
  createInitialForgeJob,
  detectAlphaEdgeClip,
  ingestForgeOutput,
  loadCharacterBible,
} from "../src/index.js";

const execFileAsync = promisify(execFile);

async function writeRgbaBoxPng(
  filePath: string,
  size: [number, number],
  box: [number, number, number, number],
  injectDirtyChunks = false,
): Promise<void> {
  mkdirSync(dirname(filePath), { recursive: true });
  const script = `
import struct, zlib
from PIL import Image, ImageDraw, PngImagePlugin
im = Image.new("RGBA", (${size[0]}, ${size[1]}), (0, 0, 0, 0))
ImageDraw.Draw(im).rectangle([${box[0]}, ${box[1]}, ${box[2]}, ${box[3]}], fill=(40, 30, 55, 255))
info = PngImagePlugin.PngInfo()
${injectDirtyChunks ? 'info.add_text("parameters", "prompt: secret seed: 42 ComfyUI workflow")' : ""}
im.save(${JSON.stringify(filePath)}, "PNG", pnginfo=info if ${injectDirtyChunks ? "True" : "False"} else None)
`;
  await execFileAsync("python3", ["-c", script]);

  if (injectDirtyChunks) {
    // Inject a synthetic caBX (C2PA) chunk right before IEND
    const raw = readFileSync(filePath);
    const iendPos = raw.length - 12;
    const tag = Buffer.from("caBX", "ascii");
    const data = Buffer.from("c2pa fake manifest SynthID", "utf8");
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(0, 0);
    const patched = Buffer.concat([raw.subarray(0, iendPos), len, tag, data, crc, raw.subarray(iendPos)]);
    writeFileSync(filePath, patched);
  }
}

describe("Alpha Edge-Clip detector & multi-genre Clean-Export forge ingest", () => {
  it("passes clean centered cutouts, flags top/left/right clipping & bad anchors, and exempts bottom on waist_up/desk_lean", async () => {
    const dir = mkdtempSync(join(tmpdir(), "studio-edge-clip-"));
    try {
      // 1. Clean centered 200x200 sprite with 20% margins on all 4 sides
      const cleanPath = join(dir, "clean.png");
      await writeRgbaBoxPng(cleanPath, [200, 200], [40, 40, 159, 159]);
      const cleanReport = await detectAlphaEdgeClip(cleanPath, {
        framingMode: "full_body",
        anchorPoints: [{ name: "mouth_anchor", x: 100, y: 80 }],
      });
      assert.equal(cleanReport.ok, true);
      assert.equal(cleanReport.violations.length, 0);

      // 2. Top-clipped hat (touches y=0) & left-clipped arm (touches x=0)
      const clippedPath = join(dir, "clipped.png");
      await writeRgbaBoxPng(clippedPath, [200, 200], [0, 0, 199, 159]);
      const clippedReport = await detectAlphaEdgeClip(clippedPath, { framingMode: "full_body" });
      assert.equal(clippedReport.ok, false);
      const borders = clippedReport.violations
        .filter((v) => v.code === "border_clipped")
        .map((v) => v.border);
      assert.ok(borders.includes("top"));
      assert.ok(borders.includes("left"));
      assert.ok(borders.includes("right"));
      assert.ok(clippedReport.surgical_regen_prompt_hint);

      const escalation = buildSurgicalRegenEscalation("salute_pose", 3, clippedReport);
      assert.equal(escalation.status, "needs_regen");
      assert.equal(escalation.quality_tier, "ultra_detail");
      assert.equal(escalation.detail_trigger, "checkpoint2_regen_escalation");

      // 3. Waist-up / desk_lean touching bottom border (y=199) MUST PASS when top/left/right have >= 15% margin
      const waistUpPath = join(dir, "waist_up.png");
      await writeRgbaBoxPng(waistUpPath, [200, 200], [40, 40, 159, 199]);
      const waistUpPass = await detectAlphaEdgeClip(waistUpPath, { framingMode: "waist_up" });
      assert.equal(waistUpPass.ok, true);
      const deskLeanPass = await detectAlphaEdgeClip(waistUpPath, { framingMode: "desk_lean" });
      assert.equal(deskLeanPass.ok, true);
      // Same image under full_body MUST FAIL bottom border clip
      const fullBodyFail = await detectAlphaEdgeClip(waistUpPath, { framingMode: "full_body" });
      assert.equal(fullBodyFail.ok, false);
      assert.equal(fullBodyFail.violations.some((v) => v.border === "bottom"), true);

      // 4. Anchor landing on transparent pixel MUST FAIL
      const badAnchorReport = await detectAlphaEdgeClip(cleanPath, {
        framingMode: "full_body",
        anchorPoints: [{ name: "mouth_anchor", x: 10, y: 10 }],
      });
      assert.equal(badAnchorReport.ok, false);
      assert.equal(
        badAnchorReport.violations.some(
          (v) => v.code === "anchor_on_transparent" && v.anchor_name === "mouth_anchor",
        ),
        true,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("supports history & comedy bibles, auto-rejects clipped sprites before Contact Sheet, and scrubs ingested PNGs clean", async () => {
    const dir = mkdtempSync(join(tmpdir(), "studio-multigenre-ingest-"));
    try {
      const historyBiblePath = join(dir, "history_admiral", "character.json");
      const historyBible = createCharacterBible({
        characterId: "admiral_roz",
        seriesId: "buried_timeline",
        category: "history",
        worldTag: "imperial_russia_1904",
        name: "Admiral Roz",
        stylePrompt: "Minimalist Doodle-Chibi parchment-ivory face dark sepia ink",
        masterSeed: 1904,
        customExpressions: ["neutral", "shocked"],
        outputPath: historyBiblePath,
      });
      assert.equal(historyBible.category, "history");
      assert.match(historyBible.expressions.neutral!.preserve_invariants!, /Doodle-Chibi/);

      const comedyBible = createCharacterBible({
        characterId: "rohan",
        seriesId: "zero_survival",
        category: "comedy",
        name: "Rohan",
        stylePrompt: "Snappy flat-cartoon bold charcoal outlines",
        masterSeed: 42,
        customExpressions: ["deadpan"],
      });
      assert.equal(comedyBible.category, "comedy");
      assert.match(comedyBible.expressions.deadpan!.preserve_invariants!, /#FBF9F6/);

      const initJob = createInitialForgeJob(historyBiblePath);
      assert.equal(initJob.category, "history");

      // Prepare mock Kaggle output:
      //  - `neutral`: clean centered cutout WITH dirty tEXt + caBX chunks (must be accepted & scrubbed clean!)
      //  - `shocked`: clipped at top/left border (must be auto-rejected with surgical-regen escalation!)
      const outDir = join(dir, "kaggle_out");
      await writeRgbaBoxPng(join(outDir, "slots", "neutral.png"), [200, 200], [40, 40, 159, 159], true);
      await writeRgbaBoxPng(join(outDir, "slots", "shocked.png"), [200, 200], [0, 0, 159, 159], false);

      writeFileSync(
        join(outDir, "forge_output_manifest.json"),
        JSON.stringify({
          schema_version: "1.0.0",
          job_id: initJob.job_id,
          category: "history",
          entity_kind: "character",
          entity_id: "admiral_roz",
          series_id: "buried_timeline",
          compute_backend: "local",
          gpu_seconds_used: 0,
          wall_clock_sec: 1.2,
          completed_at: "2026-12-28T15:00:00.000Z",
          aborted_timeout: false,
          remaining_slots: [],
          items: [
            {
              slot_number: 1,
              slot_name: "neutral",
              slot_group: "expressions",
              image_relative_path: "slots/neutral.png",
              seed: 1905,
              model_used: APPROVED_FORGE_EDIT_MODEL,
              quality_tier: "standard",
              background_removed: true,
            },
            {
              slot_number: 2,
              slot_name: "shocked",
              slot_group: "expressions",
              image_relative_path: "slots/shocked.png",
              seed: 1906,
              model_used: APPROVED_FORGE_EDIT_MODEL,
              quality_tier: "standard",
              background_removed: true,
            },
          ],
          licenses: [
            {
              asset_id: "flux2_klein_4b",
              kind: "image_model",
              name: APPROVED_FORGE_MASTER_MODEL,
              provider_or_author: "Black Forest Labs",
              license: "Apache-2.0",
              usage_stage: "final",
              source_url: "https://huggingface.co/black-forest-labs/FLUX.2-klein-4B",
              attribution_required: false,
              verified_at: "2026-12-28T15:00:00.000Z",
            },
          ],
        }),
      );

      const res = await ingestForgeOutput({ biblePath: historyBiblePath, outputDirOrZip: outDir });
      assert.deepEqual(res.updatedSlots, ["neutral"]);
      assert.equal(res.rejectedSlots.length, 1);
      assert.equal(res.rejectedSlots[0]?.slot_name, "shocked");
      assert.equal(res.rejectedSlots[0]?.quality_tier, "ultra_detail");
      assert.equal(res.rejectedSlots[0]?.detail_trigger, "checkpoint2_regen_escalation");

      // Clipped slot MUST NOT be copied into Bible expressions dir
      const neutralDest = join(dir, "history_admiral", "expressions", "neutral.png");
      const shockedDest = join(dir, "history_admiral", "expressions", "shocked.png");
      assert.equal(existsSync(neutralDest), true);
      assert.equal(existsSync(shockedDest), false);

      const reloaded = loadCharacterBible(historyBiblePath);
      assert.equal(reloaded.expressions.neutral?.status, "pending");
      assert.equal(reloaded.expressions.shocked?.status, "needs_regen");
      assert.equal(reloaded.expressions.shocked?.quality_tier, "ultra_detail");

      // Clean-Export verification: accepted PNG + Contact Sheet MUST have 0 leaked chunks/C2PA/prompts
      const cleanReport = await verifyExports(neutralDest);
      assert.equal(cleanReport.passed, true, `Leaked PNG metadata: ${JSON.stringify(cleanReport.findings)}`);
      assert.ok(res.contactSheetPath);
      const sheetReport = await verifyExports(res.contactSheetPath);
      assert.equal(sheetReport.passed, true, `Leaked sheet metadata: ${JSON.stringify(sheetReport.findings)}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
