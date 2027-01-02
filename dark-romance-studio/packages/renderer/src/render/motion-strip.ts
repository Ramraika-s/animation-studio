import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { scrubPngFile } from "@dark-romance-studio/core";
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";

const execFileAsync = promisify(execFile);

export type ThreeFrameStripMode = "start_mid_end" | "transition_trio";

export interface StripFrameSpec {
  label: string;
  frame: number;
  timeSec: number;
}

export interface ComposeThreeFrameInput {
  label: string;
  frame: number;
  timeSec: number;
  imagePath: string;
}

export interface ThreeFrameStripResult {
  outputPath: string;
  width: number;
  height: number;
  fileSizeBytes: number;
  frames: StripFrameSpec[];
}

function defaultEntryPoint(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "..", "index.ts");
}

function escapeFilterPath(path: string): string {
  return path.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

/**
 * Computes the 3 deterministic keyframe indices for either:
 * - `"start_mid_end"`: start (0 or small margin), midpoint, and final frame.
 * - `"transition_trio"`: `(center - 1, center, center + 1)` clamped to `[0, totalFrames - 1]`.
 */
export function computeThreeFrameStripIndices(options: {
  totalFrames: number;
  fps: number;
  mode?: ThreeFrameStripMode;
  centerFrame?: number;
}): StripFrameSpec[] {
  const totalFrames = Math.max(1, Math.floor(options.totalFrames));
  const fps = Math.max(1, options.fps);
  const mode = options.mode ?? "start_mid_end";
  const maxIdx = totalFrames - 1;

  const mk = (label: string, rawFrame: number): StripFrameSpec => {
    const frame = Math.min(maxIdx, Math.max(0, Math.round(rawFrame)));
    return { label, frame, timeSec: Number((frame / fps).toFixed(2)) };
  };

  if (mode === "transition_trio") {
    const center = Math.min(maxIdx, Math.max(0, Math.round(options.centerFrame ?? Math.floor(maxIdx / 2))));
    return [mk("t-1", center - 1), mk("t", center), mk("t+1", center + 1)];
  }

  return [mk("START", 0), mk("MID", Math.floor(maxIdx / 2)), mk("END", maxIdx)];
}

async function probeImageDimensions(imagePath: string): Promise<{ width: number; height: number }> {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height",
    "-of",
    "json",
    imagePath,
  ]);
  const parsed = JSON.parse(stdout) as { streams?: Array<{ width?: number; height?: number }> };
  const stream = parsed.streams?.[0];
  return {
    width: Number(stream?.width ?? 0),
    height: Number(stream?.height ?? 0),
  };
}

/**
 * Stitches 3 rendered PNG stills horizontally into a labeled contact strip PNG
 * (header title + per-frame label/frame/timestamp bar) and scrubs PNG metadata.
 */
export async function composeThreeFrameContactStrip(options: {
  title: string;
  frames: ReadonlyArray<ComposeThreeFrameInput>;
  outputPath: string;
  tileWidth?: number;
}): Promise<ThreeFrameStripResult> {
  if (options.frames.length !== 3) {
    throw new Error(
      `composeThreeFrameContactStrip expects exactly 3 frames (got ${options.frames.length})`,
    );
  }
  const outPath = resolve(options.outputPath);
  mkdirSync(dirname(outPath), { recursive: true });

  const firstDims = await probeImageDimensions(resolve(options.frames[0]!.imagePath));
  const tileWidth = Math.max(240, Math.round(options.tileWidth ?? 640));
  const aspect = firstDims.width > 0 && firstDims.height > 0 ? firstDims.height / firstDims.width : 9 / 16;
  const tileHeight = Math.max(180, Math.round(tileWidth * aspect));
  const headerH = 52;
  const labelH = 34;
  const totalTileH = tileHeight + labelH;
  const sheetW = tileWidth * 3;
  const sheetH = headerH + totalTileH;

  const textDir = mkdtempSync(join(tmpdir(), "dark-romance-studio-strip-txt-"));
  try {
    const writeTxt = (name: string, text: string): string => {
      const p = join(textDir, name);
      writeFileSync(p, text, "utf8");
      return escapeFilterPath(p);
    };

    const inputArgs: string[] = [];
    const chains: string[] = [];
    const tileLabels: string[] = [];

    options.frames.forEach((f, idx) => {
      const fullImg = resolve(f.imagePath);
      if (!existsSync(fullImg)) {
        throw new Error(`Strip frame PNG not found: ${fullImg}`);
      }
      const bgIdx = idx * 2;
      const imgIdx = idx * 2 + 1;
      const labelTxt = writeTxt(
        `lbl_${idx}.txt`,
        `${f.label} · f${f.frame} · ${f.timeSec.toFixed(2)}s`,
      );
      inputArgs.push("-f", "lavfi", "-i", `color=c=0x141816:s=${tileWidth}x${totalTileH}:d=1`);
      inputArgs.push("-i", fullImg);
      chains.push(
        `[${imgIdx}:v]format=rgba,scale=${tileWidth}:${tileHeight}:force_original_aspect_ratio=decrease[fg_${idx}]`,
      );
      chains.push(`[${bgIdx}:v]format=rgba[bg_${idx}]`);
      chains.push(
        `[bg_${idx}][fg_${idx}]overlay=(W-w)/2:${labelH}+(H-${labelH}-h)/2:shortest=1,` +
          `drawbox=x=0:y=0:w=${tileWidth}:h=${labelH}:color=0x1C2522:t=fill,` +
          `drawbox=x=0:y=${labelH - 2}:w=${tileWidth}:h=2:color=0xE8B86D:t=fill,` +
          `drawbox=x=0:y=0:w=2:h=${totalTileH}:color=0x0E1413:t=fill,` +
          `drawbox=x=${tileWidth - 2}:y=0:w=2:h=${totalTileH}:color=0x0E1413:t=fill,` +
          `drawtext=textfile='${labelTxt}':expansion=none:fontcolor=0xF5EAD4:fontsize=16:x=12:y=(${labelH}-text_h)/2,` +
          `format=rgba[tile_${idx}]`,
      );
      tileLabels.push(`[tile_${idx}]`);
    });

    const titleTxt = writeTxt("title.txt", options.title);
    const layoutCoords = `0_0|${tileWidth}_0|${tileWidth * 2}_0`;
    chains.push(
      `${tileLabels.join("")}xstack=inputs=3:layout=${layoutCoords},` +
        `pad=${sheetW}:${sheetH}:0:${headerH}:color=0x0E1413,` +
        `drawtext=textfile='${titleTxt}':expansion=none:fontcolor=0xE8B86D:fontsize=22:x=18:y=(${headerH}-text_h)/2,` +
        `format=rgba[sheet]`,
    );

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
        outPath,
      ],
      { maxBuffer: 32 * 1024 * 1024 },
    );

    // Clean-room metadata scrub on generated contact strip PNG.
    await scrubPngFile(outPath);
    const dims = await probeImageDimensions(outPath);
    const fileSizeBytes = statSync(outPath).size;

    return {
      outputPath: outPath,
      width: dims.width,
      height: dims.height,
      fileSizeBytes,
      frames: options.frames.map((f) => ({
        label: f.label,
        frame: f.frame,
        timeSec: f.timeSec,
      })),
    };
  } finally {
    rmSync(textDir, { recursive: true, force: true });
  }
}

export interface RenderCompositionStripOptions {
  compositionId: string;
  inputProps?: Record<string, unknown>;
  outputPath: string;
  title?: string;
  mode?: ThreeFrameStripMode;
  centerFrame?: number;
  tileWidth?: number;
  entryPoint?: string;
  publicDir?: string;
  serveUrl?: string;
}

/**
 * Bundles (or reuses `serveUrl`), renders 3 keyframe stills from a Remotion composition,
 * and stitches them into a clean-room labeled horizontal 3-frame contact strip PNG.
 */
export async function renderCompositionThreeFrameStrip(
  options: RenderCompositionStripOptions,
): Promise<ThreeFrameStripResult> {
  const ownsBundle = !options.serveUrl;
  let serveUrl = options.serveUrl ?? "";
  const tempDir = mkdtempSync(join(tmpdir(), "dark-romance-studio-strip-stills-"));

  try {
    if (!serveUrl) {
      serveUrl = await bundle({
        entryPoint: options.entryPoint ?? defaultEntryPoint(),
        ...(options.publicDir ? { publicDir: options.publicDir } : {}),
        webpackOverride: (currentConfig) => ({
          ...currentConfig,
          resolve: {
            ...currentConfig.resolve,
            extensionAlias: {
              ...(currentConfig.resolve?.extensionAlias ?? {}),
              ".js": [".ts", ".tsx", ".js"],
              ".jsx": [".tsx", ".jsx"],
            },
          },
        }),
      });
    }

    const inputProps = options.inputProps ?? {};
    const comp = await selectComposition({
      serveUrl,
      id: options.compositionId,
      inputProps,
    });
    const specs = computeThreeFrameStripIndices({
      totalFrames: comp.durationInFrames,
      fps: comp.fps,
      ...(options.mode ? { mode: options.mode } : {}),
      ...(options.centerFrame !== undefined ? { centerFrame: options.centerFrame } : {}),
    });

    const renderedFrames: ComposeThreeFrameInput[] = [];
    for (let i = 0; i < specs.length; i += 1) {
      const spec = specs[i]!;
      const pngPath = join(tempDir, `frame_${i}_f${spec.frame}.png`);
      await renderStill({
        composition: comp,
        serveUrl,
        frame: spec.frame,
        output: pngPath,
        inputProps,
      });
      renderedFrames.push({ ...spec, imagePath: pngPath });
    }

    return await composeThreeFrameContactStrip({
      title: options.title ?? `3-FRAME QA STRIP — ${options.compositionId} (${comp.width}x${comp.height} @ ${comp.fps}fps)`,
      frames: renderedFrames,
      outputPath: options.outputPath,
      ...(options.tileWidth !== undefined ? { tileWidth: options.tileWidth } : {}),
    });
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
    if (ownsBundle && serveUrl && existsSync(serveUrl)) {
      rmSync(serveUrl, { recursive: true, force: true });
    }
  }
}
