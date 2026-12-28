import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  createEpisodeLicenseManifest,
  scrubImageFile,
  type FramingMode,
} from "@animation-studio/core";
import { assertSafeContainedPath, prepareOutputRoot } from "../kaggle/ingest.js";
import type { KaggleQuotaGatekeeper } from "../quota/guard.js";
import { composeBibleContactSheet } from "./contact-sheet.js";
import {
  buildSurgicalRegenEscalation,
  detectAlphaEdgeClip,
  type EdgeClipAnchorInput,
  type EdgeClipEscalation,
} from "./edge-clip.js";
import { collectAllBibleSlots, loadForgeBible, saveForgeBible } from "./manager.js";
import { ForgeOutputManifestSchema, type ForgeBible, type ForgeOutputManifest } from "./schema.js";

export interface IngestForgeOutputOptions {
  biblePath: string;
  outputDirOrZip: string;
  gatekeeper?: KaggleQuotaGatekeeper;
  recomposeContactSheet?: boolean;
  /** Default `true`. Rejects edge-clipped / low-margin transparent cutouts before Contact Sheet. */
  enforceEdgeClipCheck?: boolean;
  minMarginRatio?: number;
  /** Default `true`. Strips PNG tEXt/iTXt/zTXt/eXIf/caBX chunks on ingest & Contact Sheet. */
  scrubPngMetadata?: boolean;
}

export interface IngestForgeOutputResult {
  manifest: ForgeOutputManifest;
  updatedBible: ForgeBible;
  updatedSlots: string[];
  rejectedSlots: EdgeClipEscalation[];
  preservedApprovedSlots: string[];
  contactSheetPath: string | null;
}

/**
 * Unpacks newly generated PNGs from a Kaggle output folder or Colab `.zip` download into
 * a multi-genre Character/Location Bible folder (`history`, `comedy`, `dark_romance`):
 *   1. Validates commercial licenses before touching any Bible files.
 *   2. Runs Alpha Edge-Clip pre-flight (`>= 15%` margins + anchor opacity) BEFORE Contact Sheet.
 *   3. Auto-rejects failing sprites with structured surgical-regen escalations.
 *   4. Scrubs all accepted PNGs & Contact Sheet PNG with `scrubImageFile` (zero C2PA/tEXt/eXIf leaks).
 */
export async function ingestForgeOutput(
  options: IngestForgeOutputOptions,
): Promise<IngestForgeOutputResult> {
  const fullBiblePath = resolve(options.biblePath);
  const bibleDir = dirname(fullBiblePath);
  const bible = loadForgeBible(fullBiblePath);
  const { rootDir, cleanup } = await prepareOutputRoot(options.outputDirOrZip);

  try {
    const manifestPath = assertSafeContainedPath(rootDir, "forge_output_manifest.json");
    if (!existsSync(manifestPath)) {
      throw new Error(`Missing forge_output_manifest.json in forge output: ${rootDir}`);
    }
    const raw = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
    const manifest = ForgeOutputManifestSchema.parse(raw);
    const activeCategory = manifest.category ?? bible.category ?? "dark_romance";

    // Validate commercial licenses before touching any Bible files.
    createEpisodeLicenseManifest({
      episode_id: manifest.job_id,
      category: activeCategory,
      series_id: manifest.series_id,
      entries: manifest.licenses,
    });

    const entityId = bible.entity_kind === "character" ? bible.character_id : bible.location_id;
    if (manifest.entity_id !== entityId || manifest.entity_kind !== bible.entity_kind) {
      throw new Error(
        `Forge output mismatch: manifest is for ${manifest.entity_kind}/${manifest.entity_id}, bible is ${bible.entity_kind}/${entityId}`,
      );
    }

    const allSlots = collectAllBibleSlots(bible);
    const findSlot = (slotName: string, slotGroup?: string) => {
      if (slotGroup) {
        const exact = allSlots.find((s) => s.group === slotGroup && s.name === slotName);
        if (exact) return exact;
      }
      return allSlots.find((s) => s.name === slotName);
    };

    // Validate ALL manifest slots and paths before copying any files.
    const validatedItems = manifest.items.map((item) => {
      const entry = findSlot(item.slot_name, item.slot_group);
      if (!entry) {
        throw new Error(`Manifest slot "${item.slot_name}" does not exist in bible "${entityId}"`);
      }
      const srcPng = assertSafeContainedPath(rootDir, item.image_relative_path);
      if (!existsSync(srcPng)) {
        throw new Error(`Missing generated slot PNG: ${item.image_relative_path}`);
      }
      return { item, entry, srcPng };
    });

    const enforceEdgeClip = options.enforceEdgeClipCheck !== false;
    const shouldScrub = options.scrubPngMetadata !== false;
    const updatedSlots: string[] = [];
    const rejectedSlots: EdgeClipEscalation[] = [];

    for (const { item, entry, srcPng } of validatedItems) {
      const framingMode: FramingMode =
        item.framing_mode ??
        entry.slot.framing_mode ??
        (bible.entity_kind === "location" ||
        entry.slot.slot_kind === "cg_plate" ||
        !item.background_removed
          ? "full_bleed_cg"
          : "full_body");

      if (enforceEdgeClip && framingMode !== "full_bleed_cg") {
        const anchorPoints: EdgeClipAnchorInput[] = [];
        if (
          bible.entity_kind === "character" &&
          bible.mouth_anchor &&
          (entry.slot.slot_kind === "expression" || entry.slot.slot_kind === "pose")
        ) {
          anchorPoints.push({
            name: "mouth_anchor",
            x: bible.mouth_anchor.x,
            y: bible.mouth_anchor.y,
          });
        }
        const report = await detectAlphaEdgeClip(srcPng, {
          framingMode,
          ...(options.minMarginRatio !== undefined ? { minMarginRatio: options.minMarginRatio } : {}),
          anchorPoints,
          canvasWidth: bible.canvas_width,
          canvasHeight: bible.canvas_height,
        });
        if (!report.ok) {
          const escalation = buildSurgicalRegenEscalation(item.slot_name, entry.slot.slot_number, report);
          entry.slot.status = escalation.status;
          entry.slot.quality_tier = escalation.quality_tier;
          entry.slot.detail_trigger = escalation.detail_trigger;
          entry.slot.detail_reason = escalation.detail_reason;
          entry.slot.prompt_adjustment = escalation.prompt_adjustment;
          entry.slot.seed = item.seed;
          entry.slot.revision += 1;
          rejectedSlots.push(escalation);
          continue;
        }
      }

      const slotSubdir = entry.group;
      const destDir = join(bibleDir, slotSubdir);
      mkdirSync(destDir, { recursive: true });
      const relDest = `${slotSubdir}/${item.slot_name}.png`;
      const absDest = join(bibleDir, relDest);
      if (shouldScrub) {
        await scrubImageFile(srcPng, absDest);
      } else {
        copyFileSync(srcPng, absDest);
      }

      entry.slot.image_path = relDest;
      entry.slot.seed = item.seed;
      entry.slot.quality_tier = item.quality_tier;
      entry.slot.framing_mode = framingMode;
      entry.slot.revision += 1;
      entry.slot.status = "pending"; // awaiting Checkpoint 2 human approval
      updatedSlots.push(item.slot_name);
    }

    const rejectedNames = new Set(rejectedSlots.map((r) => r.slot_name));
    const preservedApprovedSlots = allSlots
      .filter(
        (e) =>
          e.slot.status === "approved" &&
          !updatedSlots.includes(e.name) &&
          !rejectedNames.has(e.name),
      )
      .map((e) => e.name);

    // Deduplicate and persist license records
    const existingIds = new Set(bible.licenses.map((l) => l.asset_id));
    for (const entry of manifest.licenses) {
      if (!existingIds.has(entry.asset_id)) {
        bible.licenses.push(entry);
        existingIds.add(entry.asset_id);
      }
    }

    saveForgeBible(fullBiblePath, bible);

    if (options.gatekeeper && manifest.compute_backend === "kaggle") {
      options.gatekeeper.recordUsage({
        job_id: manifest.job_id,
        kind: "forge",
        gpu_seconds: manifest.gpu_seconds_used,
      });
    }

    let contactSheetPath: string | null = null;
    if (options.recomposeContactSheet !== false) {
      const sheet = await composeBibleContactSheet(fullBiblePath);
      contactSheetPath = sheet.outputPath;
      if (shouldScrub && existsSync(contactSheetPath)) {
        await scrubImageFile(contactSheetPath);
      }
    }

    return {
      manifest,
      updatedBible: bible,
      updatedSlots,
      rejectedSlots,
      preservedApprovedSlots,
      contactSheetPath,
    };
  } finally {
    cleanup();
  }
}
