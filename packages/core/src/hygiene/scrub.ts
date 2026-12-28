import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface ScrubPngResult {
  method: "pillow" | "magick";
  outputPath: string;
}

export interface ScrubAudioResult {
  outputPath: string;
  codec: string;
}

export interface ScrubVideoResult {
  outputPath: string;
  videoCodec: string;
  strippedSei: boolean;
}

function makeTempSiblingPath(targetPath: string, fallbackExt: string): string {
  const dir = dirname(targetPath);
  const ext = extname(targetPath) || fallbackExt;
  const nonce = `${process.pid}-${Date.now()}-${randomBytes(4).toString("hex")}`;
  return join(dir, `.scrub-${nonce}${ext}`);
}

function cleanupTempFile(tempPath: string): void {
  try {
    if (existsSync(tempPath)) {
      rmSync(tempPath, { force: true });
    }
  } catch {
    // Best-effort cleanup of temp sibling file
  }
}

async function probeFirstStreamCodec(
  filePath: string,
  streamSelector: "v:0" | "a:0",
): Promise<string> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "quiet",
        "-select_streams",
        streamSelector,
        "-show_entries",
        "stream=codec_name",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { maxBuffer: 2 * 1024 * 1024 },
    );
    return stdout.trim().toLowerCase().split(/\r?\n/)[0] ?? "";
  } catch {
    return "";
  }
}

/**
 * Layer B — Image & Thumbnail PNG Scrubber.
 * Rebuilds PNGs from raw pixel buffers via Pillow (`pnginfo=None`) to guarantee removal
 * of all `tEXt`, `iTXt`, `zTXt`, `eXIf`, and `caBX` (C2PA) chunks, prompts, and seeds.
 * Falls back cleanly to ImageMagick v7 (`magick <src> -strip PNG:<dst>`).
 */
export async function scrubPngFile(
  inputPath: string,
  outputPath?: string,
): Promise<ScrubPngResult> {
  const src = resolve(inputPath);
  const target = resolve(outputPath ?? inputPath);
  mkdirSync(dirname(target), { recursive: true });
  const tmpPath = makeTempSiblingPath(target, ".png");

  try {
    const pyScript = [
      "import sys",
      "from PIL import Image",
      "src, dst = sys.argv[1], sys.argv[2]",
      "with Image.open(src) as im:",
      "    if im.mode in ('P', 'PA'):",
      "        has_alpha = im.mode == 'PA' or 'transparency' in im.info",
      "        im = im.convert('RGBA' if has_alpha else 'RGB')",
      "    elif im.mode not in ('1', 'L', 'LA', 'RGB', 'RGBA', 'I;16'):",
      "        im = im.convert('RGBA' if 'A' in im.mode else 'RGB')",
      "    raw = im.tobytes()",
      "    clean = Image.frombytes(im.mode, im.size, raw)",
      "    clean.save(dst, format='PNG', pnginfo=None)",
    ].join("\n");

    let method: "pillow" | "magick" = "pillow";
    try {
      await execFileAsync("python3", ["-c", pyScript, src, tmpPath], {
        maxBuffer: 4 * 1024 * 1024,
      });
    } catch (pillowErr) {
      cleanupTempFile(tmpPath);
      try {
        await execFileAsync("magick", [src, "-strip", `PNG:${tmpPath}`], {
          maxBuffer: 4 * 1024 * 1024,
        });
        method = "magick";
      } catch (magickErr) {
        const pMsg = pillowErr instanceof Error ? pillowErr.message : String(pillowErr);
        const mMsg = magickErr instanceof Error ? magickErr.message : String(magickErr);
        throw new Error(
          `PNG scrubbing failed (Pillow error: ${pMsg}; ImageMagick error: ${mMsg})`,
        );
      }
    }

    renameSync(tmpPath, target);
    return { method, outputPath: target };
  } finally {
    cleanupTempFile(tmpPath);
  }
}

/**
 * Layer C — Audio Scrubber (WAV / AAC / M4A).
 * Strips RIFF `INFO`, `LIST`, ID3, BWF (`bext`), `iXML`, and encoder metadata tags
 * via FFmpeg bitexact remux / raw PCM rewrite.
 */
export async function scrubAudioFile(
  inputPath: string,
  outputPath?: string,
): Promise<ScrubAudioResult> {
  const src = resolve(inputPath);
  const target = resolve(outputPath ?? inputPath);
  mkdirSync(dirname(target), { recursive: true });
  const ext = extname(target).toLowerCase() || ".wav";
  const tmpPath = makeTempSiblingPath(target, ext);

  try {
    let codec = "copy";
    let args: string[];

    if (ext === ".wav") {
      const probed = await probeFirstStreamCodec(src, "a:0");
      if (probed === "pcm_s24le" || probed === "pcm_s32le" || probed === "pcm_f32le") {
        codec = probed;
      } else {
        codec = "pcm_s16le";
      }
      args = [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        src,
        "-map",
        "0:a:0",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        "-fflags",
        "+bitexact",
        "-flags:a",
        "+bitexact",
        "-c:a",
        codec,
        "-write_bext",
        "0",
        tmpPath,
      ];
    } else {
      args = [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        src,
        "-map",
        "0:a:0",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        "-fflags",
        "+bitexact",
        "-flags:a",
        "+bitexact",
        "-c:a",
        "copy",
        tmpPath,
      ];
    }

    await execFileAsync("ffmpeg", args, { maxBuffer: 8 * 1024 * 1024 });
    renameSync(tmpPath, target);
    return { outputPath: target, codec };
  } finally {
    cleanupTempFile(tmpPath);
  }
}

const FORBIDDEN_MP4_BOXES = new Set(["udta", "uuid", "c2pa", "caBX", "XMP_"]);
const CONTAINER_MP4_BOXES = new Set(["moov", "trak", "mdia", "minf", "stbl", "meta"]);

function neutralizeMp4BoxesInPlace(buf: Buffer, start: number, end: number, depth: number): number {
  if (depth > 8) return 0;
  let modified = 0;
  let offset = start;
  while (offset + 8 <= end) {
    let size = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("latin1");
    let headerSize = 8;

    if (size === 1) {
      if (offset + 16 > end) break;
      const big = buf.readBigUInt64BE(offset + 8);
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) break;
      size = Number(big);
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }

    if (size < headerSize || offset + size > end) break;

    const payloadStart = offset + headerSize;
    const boxEnd = offset + size;

    if (FORBIDDEN_MP4_BOXES.has(type)) {
      // Rewrite 4-byte box type to "free" and zero its payload so box length & stco/co64 offsets stay valid.
      buf.write("free", offset + 4, 4, "latin1");
      buf.fill(0, payloadStart, boxEnd);
      modified += 1;
    } else if (CONTAINER_MP4_BOXES.has(type)) {
      const childStart = type === "meta" ? payloadStart + 4 : payloadStart;
      modified += neutralizeMp4BoxesInPlace(buf, childStart, boxEnd, depth + 1);
    }

    offset = boxEnd;
  }
  return modified;
}

export function neutralizeMp4MetadataBoxes(filePath: string): number {
  const buf = readFileSync(filePath);
  const count = neutralizeMp4BoxesInPlace(buf, 0, buf.length, 0);
  if (count > 0) {
    writeFileSync(filePath, buf);
  }
  return count;
}

/**
 * Layer D — Video Container, Stream, Chapter, AAC DSE & H.264 SEI Scrubber.
 * Uses an atomic sibling temp file and removes:
 * - All container, stream, and chapter metadata (`-map_metadata -1`, `-map_chapters -1`)
 * - Encoder tags (`Lavf`, `Lavc`, `Made with Remotion`, `comment`) via `+bitexact`
 * - AAC Data Stream Element encoder string (`Lavc...`) by re-encoding audio with `+bitexact`
 * - H.264 x264 SEI `user_data_unregistered` NAL units via `-bsf:v filter_units=remove_types=6`
 * - Any residual `udta`/`uuid`/`c2pa`/`caBX`/`XMP_` MP4 boxes by rewriting to zeroed `free` atoms.
 */
export async function scrubVideoFile(
  inputPath: string,
  outputPath?: string,
): Promise<ScrubVideoResult> {
  const src = resolve(inputPath);
  const target = resolve(outputPath ?? inputPath);
  mkdirSync(dirname(target), { recursive: true });
  const ext = extname(target).toLowerCase() || ".mp4";
  const tmpPath = makeTempSiblingPath(target, ext);

  try {
    const videoCodec = await probeFirstStreamCodec(src, "v:0");
    const audioCodec = await probeFirstStreamCodec(src, "a:0");
    const isH264 = videoCodec === "h264";
    const hasAudio = audioCodec.length > 0;
    const args = [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      src,
      "-map",
      "0:v?",
      "-map",
      "0:a?",
      "-c:v",
      "copy",
      ...(hasAudio ? ["-c:a", "aac", "-b:a", "192k", "-ar", "48000"] : []),
      ...(isH264 ? ["-bsf:v", "filter_units=remove_types=6"] : []),
      "-map_metadata",
      "-1",
      "-map_metadata:s:v",
      "-1",
      "-map_metadata:s:a",
      "-1",
      "-map_chapters",
      "-1",
      "-fflags",
      "+bitexact",
      "-flags:v",
      "+bitexact",
      "-flags:a",
      "+bitexact",
      tmpPath,
    ];

    await execFileAsync("ffmpeg", args, { maxBuffer: 8 * 1024 * 1024 });
    if (ext === ".mp4" || ext === ".mov") {
      neutralizeMp4MetadataBoxes(tmpPath);
    }
    renameSync(tmpPath, target);
    return { outputPath: target, videoCodec, strippedSei: isH264 };
  } finally {
    cleanupTempFile(tmpPath);
  }
}

/**
 * Alias matching the v2 studio hygiene API (`scrubImageFile`).
 */
export const scrubImageFile = scrubPngFile;

/**
 * Extension-based dispatcher for universal Clean-Export scrubbing.
 */
export async function scrubMediaFile(
  inputPath: string,
  outputPath?: string,
): Promise<ScrubPngResult | ScrubAudioResult | ScrubVideoResult> {
  const ext = extname(inputPath).toLowerCase();
  if (ext === ".png") {
    return scrubPngFile(inputPath, outputPath);
  }
  if (ext === ".wav" || ext === ".aac" || ext === ".m4a") {
    return scrubAudioFile(inputPath, outputPath);
  }
  if (ext === ".mp4" || ext === ".mov" || ext === ".mkv") {
    return scrubVideoFile(inputPath, outputPath);
  }
  throw new Error(`Unsupported file extension for Clean-Export scrubbing: "${ext}" (${inputPath})`);
}
