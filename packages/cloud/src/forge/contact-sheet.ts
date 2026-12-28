import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import {
  CharacterBibleSchema,
  LocationBibleSchema,
  type ForgeBible,
  type ForgeQualityTier,
  type SlotStatus,
} from "./schema.js";

const execFileAsync = promisify(execFile);

export interface ContactSheetSlotInput {
  slotNumber: number;
  slotName: string;
  status: SlotStatus;
  qualityTier?: ForgeQualityTier;
  imagePath: string | null;
}

export function formatTierBadge(tier: ForgeQualityTier = "standard"): "4-step" | "8-step" | "HD" {
  switch (tier) {
    case "ultra_detail":
      return "HD";
    case "high":
      return "8-step";
    case "standard":
    default:
      return "4-step";
  }
}

export function formatContactSheetSlotLabel(slot: Pick<ContactSheetSlotInput, "slotNumber" | "slotName" | "status" | "qualityTier">): string {
  const tierBadge = formatTierBadge(slot.qualityTier);
  return `[${slot.slotNumber}: ${slot.slotName}] ${tierBadge} · ${slot.status.toUpperCase()}`;
}

export interface ComposeContactSheetOptions {
  title: string;
  slots: ReadonlyArray<ContactSheetSlotInput>;
  outputPath: string;
  cols?: number;
  cellWidth?: number;
  cellHeight?: number;
  labelHeight?: number;
  titleHeight?: number;
}

export function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/%/g, "\\%");
}

function escapeFilterPath(path: string): string {
  return path.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

function statusBadgeColor(status: SlotStatus): string {
  switch (status) {
    case "approved":
      return "0x2E7D32";
    case "needs_regen":
      return "0xC62828";
    case "pending":
      return "0xE6A100";
  }
}

export function chooseGridColumns(slotCount: number): number {
  if (slotCount <= 1) return 1;
  if (slotCount <= 3) return slotCount;
  if (slotCount === 4) return 2;
  if (slotCount <= 6) return 3;
  return 4;
}

/**
 * Composites Character expression slots (e.g., 2x4 grid) or Location lighting variants
 * (e.g., 1x3 grid) into a single high-readability Contact Sheet PNG using system FFmpeg.
 * Uses `textfile=...:expansion=none` so special characters (`'`, `:`, `%`, brackets, Unicode)
 * never break filtergraph parsing, and composites transparent RGBA PNGs over a dark slate
 * matte so dark hair/ink lines stay crisp.
 */
export async function composeContactSheet(
  options: ComposeContactSheetOptions,
): Promise<{ outputPath: string; width: number; height: number }> {
  const ordered = [...options.slots].sort((a, b) => a.slotNumber - b.slotNumber);
  if (ordered.length === 0) {
    throw new Error("composeContactSheet requires at least one slot");
  }

  const cols = options.cols ?? chooseGridColumns(ordered.length);
  const rows = Math.ceil(ordered.length / cols);
  const totalCells = rows * cols;
  const cellW = options.cellWidth ?? 360;
  const cellH = options.cellHeight ?? 360;
  const labelH = options.labelHeight ?? 44;
  const titleH = options.titleHeight ?? 56;
  const tileH = cellH + labelH;
  const gridW = cols * cellW;
  const gridH = rows * tileH;
  const finalW = gridW;
  const finalH = gridH + titleH;

  const textTempDir = mkdtempSync(join(tmpdir(), "anim-studio-sheet-txt-"));
  try {
    const writeTextFile = (name: string, content: string): string => {
      const p = join(textTempDir, name);
      writeFileSync(p, content, "utf8");
      return escapeFilterPath(p);
    };

    const inputArgs: string[] = [];
    const chains: string[] = [];
    const tileLabels: string[] = [];
    let nextInputIdx = 0;

    for (let i = 0; i < totalCells; i += 1) {
      const slot = ordered[i];
      const tileLabel = `tile_${i}`;
      tileLabels.push(`[${tileLabel}]`);

      if (!slot) {
        const bgIdx = nextInputIdx++;
        inputArgs.push("-f", "lavfi", "-i", `color=c=0x16121C:s=${cellW}x${tileH}:d=1`);
        chains.push(`[${bgIdx}:v]format=rgba[${tileLabel}]`);
        continue;
      }

      const labelFile = writeTextFile(
        `label_${i}.txt`,
        formatContactSheetSlotLabel(slot),
      );
      const badgeColor = statusBadgeColor(slot.status);

      if (slot.imagePath && existsSync(slot.imagePath)) {
        // Composite onto an opaque dark neutral slate matte so transparent rembg cutouts remain readable.
        const matteIdx = nextInputIdx++;
        const imgIdx = nextInputIdx++;
        inputArgs.push("-f", "lavfi", "-i", `color=c=0x2B2638:s=${cellW}x${tileH}:d=1`);
        inputArgs.push("-i", slot.imagePath);
        chains.push(
          `[${imgIdx}:v]format=rgba,scale=${cellW}:${cellH}:force_original_aspect_ratio=decrease[fg_${i}]`,
        );
        chains.push(
          `[${matteIdx}:v]format=rgba[bg_${i}]`,
        );
        chains.push(
          `[bg_${i}][fg_${i}]overlay=(W-w)/2:${labelH}+(H-${labelH}-h)/2:shortest=1,` +
            `drawbox=x=0:y=0:w=${cellW}:h=${labelH}:color=${badgeColor}:t=fill,` +
            `drawtext=textfile='${labelFile}':expansion=none:fontcolor=white:fontsize=18:x=12:y=(${labelH}-text_h)/2,` +
            `format=rgba[${tileLabel}]`,
        );
      } else {
        const bgIdx = nextInputIdx++;
        const pendingFile = writeTextFile(`pending_${i}.txt`, "PENDING GENERATION");
        inputArgs.push("-f", "lavfi", "-i", `color=c=0x262030:s=${cellW}x${tileH}:d=1`);
        chains.push(
          `[${bgIdx}:v]format=rgba,` +
            `drawbox=x=0:y=0:w=${cellW}:h=${labelH}:color=${badgeColor}:t=fill,` +
            `drawtext=textfile='${labelFile}':expansion=none:fontcolor=white:fontsize=18:x=12:y=(${labelH}-text_h)/2,` +
            `drawtext=textfile='${pendingFile}':expansion=none:fontcolor=0xCFC7DA:fontsize=18:x=(w-text_w)/2:y=${labelH}+(${cellH}-text_h)/2,` +
            `format=rgba[${tileLabel}]`,
        );
      }
    }

    let gridOutputLabel = tileLabels[0]!;
    if (totalCells > 1) {
      const layoutCoords: string[] = [];
      for (let i = 0; i < totalCells; i += 1) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        layoutCoords.push(`${col * cellW}_${row * tileH}`);
      }
      chains.push(
        `${tileLabels.join("")}xstack=inputs=${totalCells}:layout=${layoutCoords.join("|")}[grid]`,
      );
      gridOutputLabel = "[grid]";
    }

    const titleFile = writeTextFile("title.txt", options.title);
    chains.push(
      `${gridOutputLabel}pad=${finalW}:${finalH}:0:${titleH}:color=0x0E0814,` +
        `drawtext=textfile='${titleFile}':expansion=none:fontcolor=0xF2E9E4:fontsize=24:x=20:y=(${titleH}-text_h)/2,` +
        `format=rgba[sheet]`,
    );

    mkdirSync(dirname(options.outputPath), { recursive: true });

    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        ...inputArgs,
        "-filter_complex",
        chains.join(";"),
        "-map",
        "[sheet]",
        "-frames:v",
        "1",
        "-update",
        "1",
        options.outputPath,
      ],
      { maxBuffer: 16 * 1024 * 1024 },
    );

    return { outputPath: options.outputPath, width: finalW, height: finalH };
  } finally {
    rmSync(textTempDir, { recursive: true, force: true });
  }
}

export async function composeBibleContactSheet(
  biblePath: string,
  outputPath?: string,
): Promise<{ outputPath: string; width: number; height: number }> {
  const fullBiblePath = resolve(biblePath);
  const bibleDir = dirname(fullBiblePath);
  const raw = JSON.parse(readFileSync(fullBiblePath, "utf8")) as { entity_kind?: string };
  const bible: ForgeBible =
    raw.entity_kind === "location"
      ? LocationBibleSchema.parse(raw)
      : CharacterBibleSchema.parse(raw);

  const entries =
    bible.entity_kind === "location"
      ? Object.entries(bible.variants)
      : [
          ...Object.entries(bible.expressions),
          ...Object.entries(bible.poses ?? {}),
          ...Object.entries(bible.cg_plates ?? {}),
        ];
  const slots: ContactSheetSlotInput[] = entries.map(([name, slot]) => ({
    slotNumber: slot.slot_number,
    slotName: name,
    status: slot.status,
    qualityTier: slot.quality_tier,
    imagePath: slot.image_path ? resolve(bibleDir, slot.image_path) : null,
  }));

  const targetOut = outputPath ? resolve(outputPath) : join(bibleDir, bible.contact_sheet_path);
  const cols = chooseGridColumns(slots.length);

  return composeContactSheet({
    title: `${bible.entity_kind.toUpperCase()} BIBLE: ${bible.name} (${bible.series_id})`,
    slots,
    outputPath: targetOut,
    cols,
    cellWidth: bible.entity_kind === "location" ? 480 : 320,
    cellHeight: bible.entity_kind === "location" ? 270 : 400,
  });
}
