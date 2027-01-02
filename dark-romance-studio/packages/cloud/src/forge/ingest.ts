import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  createEpisodeLicenseManifest,
  normalizeCharacterOrPropPng,
  scrubImageFile,
  type FramingMode,
} from "@dark-romance-studio/core";
import { assertSafeContainedPath, prepareOutputRoot } from "../kaggle/ingest.js";
import type { KaggleQuotaGatekeeper } from "../quota/guard.js";
import { composeBibleContactSheet } from "./contact-sheet.js";
import { collectAllBibleSlots, loadForgeBible, saveForgeBible } from "./manager.js";
import { ForgeOutputManifestSchema, type ForgeBible, type ForgeOutputManifest } from "./schema.js";

export interface RejectedForgeSlot {
  slot_name: string;
  slot_number: number;
  reason: string;
  clipped_borders: string[];
}

export interface IngestForgeOutputOptions {
  biblePath: string;
  outputDirOrZip: string;
  gatekeeper?: KaggleQuotaGatekeeper;
  recomposeContactSheet?: boolean;
  /** Run Canonical Alpha-BBox Auto-Normalizer (1000px height, base at y=1000) on isolated cutouts. */
  normalizeCutouts?: boolean;
  scrubPngMetadata?: boolean;
}

export interface IngestForgeOutputResult {
  manifest: ForgeOutputManifest;
  updatedBible: ForgeBible;
  updatedSlots: string[];
  rejectedSlots: RejectedForgeSlot[];
  contactSheetPath: string | null;
}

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
      throw new Error(`Missing forge_output_manifest.json in ${rootDir}`);
    }
    const manifest = ForgeOutputManifestSchema.parse(JSON.parse(readFileSync(manifestPath, "utf8")));
    createEpisodeLicenseManifest({
      episode_id: manifest.job_id,
      category: "dark_romance",
      series_id: manifest.series_id,
      entries: manifest.licenses,
    });

    const allSlots = collectAllBibleSlots(bible);
    const updatedSlots: string[] = [];
    const rejectedSlots: RejectedForgeSlot[] = [];
    const shouldNormalize = options.normalizeCutouts !== false;
    const shouldScrub = options.scrubPngMetadata !== false;

    for (const item of manifest.items) {
      const entry = allSlots.find(
        (s) => (!item.slot_group || s.group === item.slot_group) && s.name === item.slot_name,
      );
      if (!entry) throw new Error(`Manifest slot "${item.slot_name}" not found in bible`);
      const srcPng = assertSafeContainedPath(rootDir, item.image_relative_path);
      if (!existsSync(srcPng)) throw new Error(`Missing PNG: ${item.image_relative_path}`);

      const framingMode: FramingMode =
        item.framing_mode ??
        entry.slot.framing_mode ??
        (bible.entity_kind === "location" || !item.background_removed ? "full_bleed_cg" : "full_body");

      const relDest = `${entry.group}/${item.slot_name}.png`;
      const absDest = join(bibleDir, relDest);
      mkdirSync(dirname(absDest), { recursive: true });

      if (shouldNormalize && framingMode !== "full_bleed_cg") {
        const norm = await normalizeCharacterOrPropPng(srcPng, absDest, {
          targetHeight: 1000,
          framingMode,
        });
        if (!norm.ok) {
          entry.slot.status = "needs_regen";
          entry.slot.notes = norm.retryReason ?? "Alpha-BBox normalization failed";
          entry.slot.revision += 1;
          rejectedSlots.push({
            slot_name: item.slot_name,
            slot_number: entry.slot.slot_number,
            reason: norm.retryReason ?? "Malformed cutout",
            clipped_borders: norm.clippedBorders,
          });
          continue;
        }
      } else if (shouldScrub) {
        await scrubImageFile(srcPng, absDest);
      } else {
        copyFileSync(srcPng, absDest);
      }

      entry.slot.image_path = relDest;
      entry.slot.seed = item.seed;
      entry.slot.framing_mode = framingMode;
      entry.slot.revision += 1;
      entry.slot.status = "pending";
      updatedSlots.push(item.slot_name);
    }

    const existingIds = new Set(bible.licenses.map((l) => l.asset_id));
    for (const lic of manifest.licenses) {
      if (!existingIds.has(lic.asset_id)) {
        bible.licenses.push(lic);
        existingIds.add(lic.asset_id);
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
    if (options.recomposeContactSheet !== false && updatedSlots.length > 0) {
      const sheet = await composeBibleContactSheet(fullBiblePath);
      contactSheetPath = sheet.outputPath;
      if (shouldScrub && existsSync(contactSheetPath)) await scrubImageFile(contactSheetPath);
    }

    return { manifest, updatedBible: bible, updatedSlots, rejectedSlots, contactSheetPath };
  } finally {
    cleanup();
  }
}
