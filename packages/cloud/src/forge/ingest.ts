import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createEpisodeLicenseManifest } from "@animation-studio/core";
import { assertSafeContainedPath, prepareOutputRoot } from "../kaggle/ingest.js";
import type { KaggleQuotaGatekeeper } from "../quota/guard.js";
import { composeBibleContactSheet } from "./contact-sheet.js";
import { collectAllBibleSlots, loadForgeBible, saveForgeBible } from "./manager.js";
import { ForgeOutputManifestSchema, type ForgeBible, type ForgeOutputManifest } from "./schema.js";

export interface IngestForgeOutputOptions {
  biblePath: string;
  outputDirOrZip: string;
  gatekeeper?: KaggleQuotaGatekeeper;
  recomposeContactSheet?: boolean;
}

export interface IngestForgeOutputResult {
  manifest: ForgeOutputManifest;
  updatedBible: ForgeBible;
  updatedSlots: string[];
  preservedApprovedSlots: string[];
  contactSheetPath: string | null;
}

/**
 * Unpacks newly generated PNGs from a Kaggle output folder or Colab `.zip` download into
 * the Character/Location Bible folder, validates commercial licenses first, preserves
 * untouched approved slots, and re-composites the Contact Sheet PNG for Checkpoint 2.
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

    // Validate commercial licenses before touching any Bible files.
    createEpisodeLicenseManifest({
      episode_id: manifest.job_id,
      category: "dark_romance",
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

    const updatedSlots: string[] = [];
    for (const { item, entry, srcPng } of validatedItems) {
      const slotSubdir = entry.group;
      const destDir = join(bibleDir, slotSubdir);
      mkdirSync(destDir, { recursive: true });
      const relDest = `${slotSubdir}/${item.slot_name}.png`;
      copyFileSync(srcPng, join(bibleDir, relDest));

      entry.slot.image_path = relDest;
      entry.slot.seed = item.seed;
      entry.slot.quality_tier = item.quality_tier;
      entry.slot.revision += 1;
      entry.slot.status = "pending"; // awaiting Checkpoint 2 human approval
      updatedSlots.push(item.slot_name);
    }

    const preservedApprovedSlots = allSlots
      .filter((e) => e.slot.status === "approved" && !updatedSlots.includes(e.name))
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
    }

    return {
      manifest,
      updatedBible: bible,
      updatedSlots,
      preservedApprovedSlots,
      contactSheetPath,
    };
  } finally {
    cleanup();
  }
}
