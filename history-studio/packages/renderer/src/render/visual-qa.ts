import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { findWorkspaceRoot, loadStudioConfig, resolveCategoryConfig } from "@history-studio/core";
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import {
  getEpisodeDurationMs,
  type EpisodeScene,
  type ThumbnailVariant,
} from "../scene/schema.js";
import { verifySceneFile } from "../scene/verify.js";
import {
  composeThreeFrameContactStrip,
  computeThreeFrameStripIndices,
} from "./motion-strip.js";
import { stageEpisodePublicAssets } from "./staging.js";

const execFileAsync = promisify(execFile);

export const SHORT_QA_SAMPLE_POINTS = [
  { label: "START", fraction: 0.02 },
  { label: "25%", fraction: 0.25 },
  { label: "50%", fraction: 0.5 },
  { label: "75%", fraction: 0.75 },
  { label: "END", fraction: 0.98 },
] as const;

export const WIDE_QA_SAMPLE_POINTS = [
  { label: "COLD OPEN", fraction: 0.02 },
  { label: "25%", fraction: 0.25 },
  { label: "50%", fraction: 0.5 },
  { label: "75%", fraction: 0.75 },
] as const;

const QA_THUMBNAIL_VARIANTS: readonly ThumbnailVariant[] = [
  "dramatic_closeup",
  "versus_split",
  "hook_reaction",
];

export interface WideQaSampleSpec {
  id: string;
  label: string;
  fraction: number;
  frame: number;
  timeMs: number;
}

export interface ShortQaSampleSpec {
  id: string;
  shortId: string;
  label: string;
  fraction: number;
  localFrame: number;
  localSec: number;
  episodeTimeMs: number;
}

export interface VisualQaSamplePlan {
  wideSamples: WideQaSampleSpec[];
  shortSampleRows: Array<{
    shortId: string;
    title: string;
    durationSec: number;
    samples: ShortQaSampleSpec[];
  }>;
  thumbnailVariants: ThumbnailVariant[];
}

export interface FrameVarianceMetrics {
  imagePath: string;
  yavg: number;
  ymin: number;
  ymax: number;
  dynamicRange: number;
  satavg: number;
  isBlank: boolean;
  isLowVariance: boolean;
  sha256: string;
}

export interface VisualQaSampleResult {
  kind: "16x9" | "short_9x16" | "thumbnail";
  id: string;
  label: string;
  shortId?: string;
  imagePath: string;
  metrics: FrameVarianceMetrics;
}

export interface VisualQaReport {
  schema_version: "1.0.0";
  episode_id: string;
  scene_sha256: string;
  generated_at: string;
  passed: boolean;
  contact_sheet_path: string;
  motion_strips?: string[];
  shorts_inspected: string[];
  blank_frames: string[];
  low_variance_frames: string[];
  duplicate_short_samples: string[];
  failure_reasons: string[];
  samples: VisualQaSampleResult[];
}

export interface RunVisualQaOptions {
  scenePath: string;
  outputDir: string;
  entryPoint?: string;
  skipSceneVerify?: boolean;
}

function defaultEntryPoint(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "..", "index.ts");
}

export function computeFileSha256(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function escapeFilterPath(path: string): string {
  return path.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

/**
 * Builds the deterministic Visual QA sampling plan covering:
 * - 4 representative 16:9 master frames
 * - ALL Shorts in `scene.shorts_clips` at 5 exact points (START, 25%, 50%, 75%, END)
 * - All 3 Thumbnail variants
 */
export function buildVisualQaSamplePlan(scene: EpisodeScene): VisualQaSamplePlan {
  const fps = Math.max(1, scene.fps);
  const durationMs = Math.max(1, getEpisodeDurationMs(scene));
  const totalFrames = Math.max(1, Math.ceil((durationMs / 1000) * fps));

  const wideSamples: WideQaSampleSpec[] = WIDE_QA_SAMPLE_POINTS.map((pt, idx) => {
    const frame = Math.min(totalFrames - 1, Math.max(0, Math.floor((totalFrames - 1) * pt.fraction)));
    const timeMs = Math.round((frame / fps) * 1000);
    return {
      id: `16x9_${String(idx + 1).padStart(2, "0")}`,
      label: `16:9 ${pt.label} (${(timeMs / 1000).toFixed(1)}s)`,
      fraction: pt.fraction,
      frame,
      timeMs,
    };
  });

  const shortSampleRows = scene.shorts_clips.map((clip, rowIdx) => {
    const durMs = Math.min(120_000, Math.max(1, clip.end_ms - clip.start_ms));
    const clipFrames = Math.max(1, Math.ceil((durMs / 1000) * fps));
    const samples: ShortQaSampleSpec[] = SHORT_QA_SAMPLE_POINTS.map((pt, colIdx) => {
      const localFrame = Math.min(
        clipFrames - 1,
        Math.max(0, Math.floor((clipFrames - 1) * pt.fraction)),
      );
      const localSec = Number((localFrame / fps).toFixed(2));
      const episodeTimeMs = Math.round(clip.start_ms + (localFrame / fps) * 1000);
      return {
        id: `short_${String(rowIdx + 1).padStart(2, "0")}_${clip.short_id}_${colIdx}_${pt.label.replace(/[^a-z0-9]/gi, "").toLowerCase()}`,
        shortId: clip.short_id,
        label: `${clip.short_id} ${pt.label} (${localSec.toFixed(1)}s)`,
        fraction: pt.fraction,
        localFrame,
        localSec,
        episodeTimeMs,
      };
    });

    return {
      shortId: clip.short_id,
      title: clip.title,
      durationSec: Number((durMs / 1000).toFixed(2)),
      samples,
    };
  });

  return {
    wideSamples,
    shortSampleRows,
    thumbnailVariants: [...QA_THUMBNAIL_VARIANTS],
  };
}

/**
 * Automated blank & low-variance frame detector powered by FFmpeg `signalstats`.
 * Flags solid color voids, pure black/white screens, and collapsed low-dynamic-range stills.
 */
export async function analyzeFrameVariance(imagePath: string): Promise<FrameVarianceMetrics> {
  const fullPath = resolve(imagePath);
  const { stdout } = await execFileAsync(
    "ffmpeg",
    ["-hide_banner", "-i", fullPath, "-vf", "signalstats,metadata=print:file=-", "-f", "null", "-"],
    { maxBuffer: 4 * 1024 * 1024 },
  );

  const readStat = (key: string): number => {
    const re = new RegExp(`lavfi\\.signalstats\\.${key}=([0-9.+-]+)`, "i");
    const m = stdout.match(re);
    return m ? Number(m[1]) : 0;
  };

  const yavg = readStat("YAVG");
  const ymin = readStat("YMIN");
  const ymax = readStat("YMAX");
  const satavg = readStat("SATAVG");
  const dynamicRange = Number(Math.max(0, ymax - ymin).toFixed(2));
  const isBlank =
    dynamicRange < 14 ||
    (yavg < 10 && ymax < 24) ||
    (yavg > 245 && ymin > 231);
  const isLowVariance = isBlank || dynamicRange < 28 || (satavg < 1.5 && dynamicRange < 45);

  return {
    imagePath: fullPath,
    yavg: Number(yavg.toFixed(2)),
    ymin: Number(ymin.toFixed(2)),
    ymax: Number(ymax.toFixed(2)),
    dynamicRange,
    satavg: Number(satavg.toFixed(2)),
    isBlank,
    isLowVariance,
    sha256: computeFileSha256(fullPath),
  };
}

/**
 * Composites a unified Visual QA Contact Sheet PNG with:
 * - 16:9 key frames
 * - All 3 Thumbnail variants
 * - Dedicated 5-column matrix (START, 25%, 50%, 75%, END) for EVERY Short clip
 * with green PASS / red BLANK or LOW-VAR status banners.
 */
export async function composeVisualQaContactSheet(options: {
  title: string;
  wideSamples: ReadonlyArray<VisualQaSampleResult>;
  thumbnailSamples: ReadonlyArray<VisualQaSampleResult>;
  shortRows: ReadonlyArray<ReadonlyArray<VisualQaSampleResult>>;
  outputPath: string;
}): Promise<{ outputPath: string }> {
  const outPath = resolve(options.outputPath);
  mkdirSync(dirname(outPath), { recursive: true });

  const sheetW = 1600;
  const titleH = 60;
  const labelH = 30;
  const textTempDir = mkdtempSync(join(tmpdir(), "history-studio-vqa-txt-"));

  try {
    const writeTxt = (name: string, content: string): string => {
      const p = join(textTempDir, name);
      writeFileSync(p, content, "utf8");
      return escapeFilterPath(p);
    };

    const inputArgs: string[] = [];
    const chains: string[] = [];
    const rowLabels: string[] = [];
    let nextInput = 0;

    const addRow = (
      rowKey: string,
      items: ReadonlyArray<VisualQaSampleResult>,
      cols: number,
      cellH: number,
    ) => {
      if (items.length === 0) return;
      const cellW = Math.floor(sheetW / cols);
      const tileH = cellH + labelH;
      const tiles: string[] = [];

      for (let i = 0; i < cols; i += 1) {
        const item = items[i];
        const tLabel = `${rowKey}_t${i}`;
        tiles.push(`[${tLabel}]`);
        if (!item || !existsSync(item.imagePath)) {
          const idx = nextInput++;
          inputArgs.push("-f", "lavfi", "-i", `color=c=0x161B1A:s=${cellW}x${tileH}:d=1`);
          chains.push(`[${idx}:v]format=rgba[${tLabel}]`);
          continue;
        }
        const badgeColor = item.metrics.isBlank
          ? "0xC62828"
          : item.metrics.isLowVariance
            ? "0xD87A00"
            : "0x2E7D32";
        const statusTag = item.metrics.isBlank
          ? "BLANK"
          : item.metrics.isLowVariance
            ? "LOW-VAR"
            : "PASS";
        const lblPath = writeTxt(`${tLabel}.txt`, `${item.label} · ${statusTag}`);
        const bgIdx = nextInput++;
        const imgIdx = nextInput++;
        inputArgs.push("-f", "lavfi", "-i", `color=c=0x111615:s=${cellW}x${tileH}:d=1`);
        inputArgs.push("-i", item.imagePath);
        chains.push(
          `[${imgIdx}:v]format=rgba,scale=${cellW}:${cellH}:force_original_aspect_ratio=decrease[fg_${tLabel}]`,
        );
        chains.push(`[${bgIdx}:v]format=rgba[bg_${tLabel}]`);
        chains.push(
          `[bg_${tLabel}][fg_${tLabel}]overlay=(W-w)/2:${labelH}+(H-${labelH}-h)/2:shortest=1,` +
            `drawbox=x=0:y=0:w=${cellW}:h=${labelH}:color=${badgeColor}:t=fill,` +
            `drawtext=textfile='${lblPath}':expansion=none:fontcolor=white:fontsize=14:x=8:y=(${labelH}-text_h)/2,` +
            `format=rgba[${tLabel}]`,
        );
      }

      if (cols === 1) {
        rowLabels.push(tiles[0]!);
      } else {
        const coords = Array.from({ length: cols }, (_, i) => `${i * cellW}_0`).join("|");
        const stackW = cellW * cols;
        if (stackW < sheetW) {
          chains.push(
            `${tiles.join("")}xstack=inputs=${cols}:layout=${coords},pad=${sheetW}:ih:${Math.floor((sheetW - stackW) / 2)}:0:color=0x0E1413[${rowKey}]`,
          );
        } else {
          chains.push(`${tiles.join("")}xstack=inputs=${cols}:layout=${coords}[${rowKey}]`);
        }
        rowLabels.push(`[${rowKey}]`);
      }
    };

    // Row 1: 16:9 key frames (4 columns)
    if (options.wideSamples.length > 0) {
      addRow("wide", options.wideSamples, Math.max(1, options.wideSamples.length), 225);
    }

    // Row 2: 3 Thumbnail variants (3 columns)
    if (options.thumbnailSamples.length > 0) {
      addRow("thumbs", options.thumbnailSamples, Math.max(1, options.thumbnailSamples.length), 295);
    }

    // Rows 3..N: Every Short across all 5 points (START, 25%, 50%, 75%, END)
    options.shortRows.forEach((row, rIdx) => {
      addRow(`short_r${rIdx}`, row, SHORT_QA_SAMPLE_POINTS.length, 460);
    });

    if (rowLabels.length === 0) {
      throw new Error("composeVisualQaContactSheet requires at least one sample image");
    }

    let stackedLabel = rowLabels[0]!;
    if (rowLabels.length > 1) {
      chains.push(`${rowLabels.join("")}vstack=inputs=${rowLabels.length}[body]`);
      stackedLabel = "[body]";
    }

    const titlePath = writeTxt("title.txt", options.title);
    chains.push(
      `${stackedLabel}pad=iw:ih+${titleH}:0:${titleH}:color=0x0E1413,` +
        `drawtext=textfile='${titlePath}':expansion=none:fontcolor=0xF5EAD4:fontsize=24:x=20:y=(${titleH}-text_h)/2,` +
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

    return { outputPath: outPath };
  } finally {
    rmSync(textTempDir, { recursive: true, force: true });
  }
}

/**
 * Renders Visual QA stills (16:9 frames, ALL Shorts at start/25%/50%/75%/end, and 3 thumbnails),
 * runs automated blank/low-variance analysis, composites `qa_contact_sheet.png`, and writes
 * `qa_report.json` — zero MP4 renders required.
 */
export async function runVisualQaPipeline(options: RunVisualQaOptions): Promise<VisualQaReport> {
  const fullScenePath = resolve(options.scenePath);
  const check = verifySceneFile(fullScenePath);
  if (!check.scene) {
    throw new Error(`Failed to parse scene.json:\n  - ${check.errors.join("\n  - ")}`);
  }
  if (!options.skipSceneVerify && !check.valid) {
    throw new Error(`verify:scene failed before visual QA:\n  - ${check.errors.join("\n  - ")}`);
  }

  const sceneDir = dirname(fullScenePath);
  const config = loadStudioConfig();
  const resolvedCat = resolveCategoryConfig(config, check.scene.category, {
    language: check.scene.language,
  });
  const brandProfile = resolvedCat.category.brand_profile;

  const captionPages =
    check.scene.captions_pages_path && existsSync(resolve(sceneDir, check.scene.captions_pages_path))
      ? (JSON.parse(readFileSync(resolve(sceneDir, check.scene.captions_pages_path), "utf8")) as {
          pages?: unknown[];
        }).pages ?? []
      : [];

  const workspaceRoot = (() => {
    try {
      return findWorkspaceRoot();
    } catch {
      return sceneDir;
    }
  })();

  const outDir = resolve(options.outputDir);
  const stillsDir = join(outDir, "qa_stills");
  mkdirSync(stillsDir, { recursive: true });

  const publicDir = mkdtempSync(join(tmpdir(), "history-studio-vqa-public-"));
  let serveUrl: string | null = null;

  try {
    const staged = stageEpisodePublicAssets({
      scene: check.scene,
      sceneDir,
      brandProfile,
      publicDir,
      workspaceRoot,
    });

    const brand = {
      channel_name: brandProfile.channel_name,
      handle: brandProfile.handle,
      ...(staged.logoSrc ? { logo_src: staged.logoSrc } : {}),
      ...(staged.watermarkSrc ? { watermark_src: staged.watermarkSrc } : {}),
      ...(staged.introVideoSrc ? { intro_video_src: staged.introVideoSrc } : {}),
      ...(staged.introStingAudioSrc ? { intro_sting_audio_src: staged.introStingAudioSrc } : {}),
      ...(staged.outroBgmSrc ? { outro_bgm_src: staged.outroBgmSrc } : {}),
      watermark_position: brandProfile.watermark.position,
      watermark_opacity: brandProfile.watermark_opacity,
      burn_watermark_16x9: brandProfile.burn_watermark_16x9,
      burn_watermark_9x16: brandProfile.burn_watermark_9x16,
      burn_captions_16x9: brandProfile.burn_captions_16x9,
      burn_captions_9x16: brandProfile.burn_captions_9x16,
      intro_style: brandProfile.intro_style,
      intro_sting_duration_sec: brandProfile.intro_sting_duration_sec,
      cold_open_default_sec: brandProfile.cold_open_default_sec,
      mid_video_cta: brandProfile.mid_video_cta,
      outro_end_screen_sec: brandProfile.outro_end_screen_sec,
      primary: brandProfile.color_palette.primary,
      secondary: brandProfile.color_palette.secondary,
      accent: brandProfile.color_palette.accent,
      background: brandProfile.color_palette.background,
      ...(brandProfile.color_palette.muted ? { muted: brandProfile.color_palette.muted } : {}),
      ...(brandProfile.color_palette.surface ? { surface: brandProfile.color_palette.surface } : {}),
      text: brandProfile.color_palette.text,
      font_family: brandProfile.font_family,
    };

    serveUrl = await bundle({
      entryPoint: options.entryPoint ?? defaultEntryPoint(),
      publicDir,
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

    const baseInputProps = {
      scene: staged.scene,
      aspect: "16:9",
      brand,
      captionFlags: {
        burn_16x9: resolvedCat.captionPreset.burn_captions_16x9,
        burn_9x16: resolvedCat.captionPreset.burn_captions_9x16,
      },
      captionPages,
      speechIntervalsByCharacter: staged.speechIntervalsByCharacter,
      ...(staged.audioSrc ? { audioSrc: staged.audioSrc } : {}),
    };

    const plan = buildVisualQaSamplePlan(staged.scene);
    const wideResults: VisualQaSampleResult[] = [];
    const thumbResults: VisualQaSampleResult[] = [];
    const shortRowResults: VisualQaSampleResult[][] = [];

    // 1. Render 16:9 stills
    const epComp = await selectComposition({
      serveUrl,
      id: "Episode16x9",
      inputProps: baseInputProps,
    });
    for (const sample of plan.wideSamples) {
      const outPng = join(stillsDir, `${sample.id}.png`);
      await renderStill({
        composition: epComp,
        serveUrl,
        frame: sample.frame,
        output: outPng,
        inputProps: baseInputProps,
      });
      const metrics = await analyzeFrameVariance(outPng);
      wideResults.push({
        kind: "16x9",
        id: sample.id,
        label: sample.label,
        imagePath: outPng,
        metrics,
      });
    }

    // 2. Render all 3 Thumbnail variants
    for (const variant of plan.thumbnailVariants) {
      const hookText =
        staged.scene.thumbnail_hooks?.[variant] ??
        staged.scene.shorts_clips[0]?.hook_line ??
        staged.scene.title;
      const thumbProps = {
        variant,
        title: staged.scene.thumbnail_title ?? staged.scene.title,
        hookText,
        brand,
        stylePack: staged.scene.style_pack,
        language: staged.scene.language,
        ...staged.thumbnailAssets,
      };
      const thumbComp = await selectComposition({
        serveUrl,
        id: "ThumbnailStill",
        inputProps: thumbProps,
      });
      const outPng = join(stillsDir, `thumb_${variant}.png`);
      await renderStill({
        composition: thumbComp,
        serveUrl,
        output: outPng,
        inputProps: thumbProps,
      });
      const metrics = await analyzeFrameVariance(outPng);
      thumbResults.push({
        kind: "thumbnail",
        id: `thumb_${variant}`,
        label: `THUMB: ${variant}`,
        imagePath: outPng,
        metrics,
      });
    }

    // 3. Render ALL Shorts across all 5 points (START, 25%, 50%, 75%, END)
    const duplicateShortSamples: string[] = [];
    for (const row of plan.shortSampleRows) {
      const shortProps = { ...baseInputProps, aspect: "9:16", shortId: row.shortId };
      const shortComp = await selectComposition({
        serveUrl,
        id: "Short9x16",
        inputProps: shortProps,
      });
      const rowRes: VisualQaSampleResult[] = [];
      let prevHash: string | null = null;
      for (const sample of row.samples) {
        const outPng = join(stillsDir, `${sample.id}.png`);
        await renderStill({
          composition: shortComp,
          serveUrl,
          frame: sample.localFrame,
          output: outPng,
          inputProps: shortProps,
        });
        const metrics = await analyzeFrameVariance(outPng);
        if (prevHash && metrics.sha256 === prevHash) {
          duplicateShortSamples.push(sample.label);
        }
        prevHash = metrics.sha256;
        rowRes.push({
          kind: "short_9x16",
          id: sample.id,
          label: sample.label,
          shortId: row.shortId,
          imagePath: outPng,
          metrics,
        });
      }
      shortRowResults.push(rowRes);
    }

    const allSamples = [...wideResults, ...thumbResults, ...shortRowResults.flat()];
    const blankFrames = allSamples.filter((s) => s.metrics.isBlank).map((s) => s.label);
    const lowVarianceFrames = allSamples
      .filter((s) => !s.metrics.isBlank && s.metrics.isLowVariance)
      .map((s) => s.label);

    const failureReasons: string[] = [];
    if (blankFrames.length > 0) {
      failureReasons.push(`Blank frames detected: ${blankFrames.join(", ")}`);
    }
    if (lowVarianceFrames.length > 0) {
      failureReasons.push(`Low-variance/flat frames detected: ${lowVarianceFrames.join(", ")}`);
    }
    if (duplicateShortSamples.length > 0) {
      failureReasons.push(
        `Identical consecutive Short sample frames (frozen visual hold): ${duplicateShortSamples.join(", ")}`,
      );
    }

    const contactSheetPath = join(outDir, "qa_contact_sheet.png");
    await composeVisualQaContactSheet({
      title: `VISUAL QA — ${staged.scene.episode_id} (${shortRowResults.length} Shorts × 5 Points · ${failureReasons.length === 0 ? "PASS" : "FAIL"})`,
      wideSamples: wideResults,
      thumbnailSamples: thumbResults,
      shortRows: shortRowResults,
      outputPath: contactSheetPath,
    });

    // 4. Generate 3-frame motion/transition strip for the first transition or vintage_atlas shot
    const motionStrips: string[] = [];
    const targetShot =
      staged.scene.timeline.find((s) => Boolean(s.vintage_atlas)) ??
      staged.scene.timeline.find((s) => s.camera.transition !== "cut") ??
      staged.scene.timeline[0];
    if (targetShot) {
      const stripMode = targetShot.vintage_atlas ? "start_mid_end" : "transition_trio";
      const shotStartFrame = Math.floor((targetShot.start_ms / 1000) * epComp.fps);
      const shotEndFrame = Math.max(
        shotStartFrame + 2,
        Math.floor((targetShot.end_ms / 1000) * epComp.fps) - 1,
      );
      const localSpecs = computeThreeFrameStripIndices({
        totalFrames: shotEndFrame - shotStartFrame + 1,
        fps: epComp.fps,
        mode: stripMode,
      });
      const stripFrames = [];
      for (let i = 0; i < localSpecs.length; i += 1) {
        const sp = localSpecs[i]!;
        const absFrame = Math.min(epComp.durationInFrames - 1, shotStartFrame + sp.frame);
        const pngPath = join(stillsDir, `strip_${targetShot.shot_id}_${i}.png`);
        await renderStill({
          composition: epComp,
          serveUrl,
          frame: absFrame,
          output: pngPath,
          inputProps: baseInputProps,
        });
        stripFrames.push({
          label: sp.label,
          frame: absFrame,
          timeSec: Number((absFrame / epComp.fps).toFixed(2)),
          imagePath: pngPath,
        });
      }
      const stripPath = join(outDir, `motion_strip_${targetShot.shot_id}.png`);
      await composeThreeFrameContactStrip({
        title: `3-FRAME MOTION STRIP — ${targetShot.shot_id} (${stripMode})`,
        frames: stripFrames,
        outputPath: stripPath,
      });
      motionStrips.push(stripPath);
    }

    const report: VisualQaReport = {
      schema_version: "1.0.0",
      episode_id: staged.scene.episode_id,
      scene_sha256: computeFileSha256(fullScenePath),
      generated_at: new Date().toISOString(),
      passed: failureReasons.length === 0,
      contact_sheet_path: contactSheetPath,
      motion_strips: motionStrips,
      shorts_inspected: plan.shortSampleRows.map((r) => r.shortId),
      blank_frames: blankFrames,
      low_variance_frames: lowVarianceFrames,
      duplicate_short_samples: duplicateShortSamples,
      failure_reasons: failureReasons,
      samples: allSamples,
    };

    writeFileSync(join(outDir, "qa_report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    return report;
  } finally {
    if (serveUrl && existsSync(serveUrl)) {
      rmSync(serveUrl, { recursive: true, force: true });
    }
    if (existsSync(publicDir)) {
      rmSync(publicDir, { recursive: true, force: true });
    }
  }
}

export interface TailBleedSample {
  label: string;
  offsetFromEndSec: number;
  timestampSec: number;
  imagePath: string;
  metrics: FrameVarianceMetrics;
}

export interface TailBleedReport {
  durationSec: number;
  samples: TailBleedSample[];
  hasBlankTailBleed: boolean;
}

/**
 * Extracts MP4 tail boundary-bleed inspection frames at `-0.12s`, `-0.04s`, and
 * the final frame via `ffprobe` + `ffmpeg`, flagging blank/black-flash tail frames.
 */
export async function extractMp4TailBleedFrames(
  mp4Path: string,
  outputDir: string,
): Promise<TailBleedReport> {
  const fullMp4 = resolve(mp4Path);
  const outDir = resolve(outputDir);
  mkdirSync(outDir, { recursive: true });

  const { stdout } = await execFileAsync("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "json",
    fullMp4,
  ]);
  const parsed = JSON.parse(stdout) as { format?: { duration?: string } };
  const durationSec = Number(parsed.format?.duration ?? 0);
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error(`Unable to determine MP4 duration for tail-bleed check: ${fullMp4}`);
  }

  const framesDir = join(outDir, ".tail_frames_tmp");
  mkdirSync(framesDir, { recursive: true });
  const { copyFileSync, readdirSync } = await import("node:fs");

  try {
    const tailWindowSec = Math.min(durationSec, 0.5);
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-sseof",
        `-${tailWindowSec.toFixed(3)}`,
        "-i",
        fullMp4,
        "-fps_mode",
        "passthrough",
        join(framesDir, "f_%04d.png"),
      ],
      { maxBuffer: 16 * 1024 * 1024 },
    );

    const extracted = readdirSync(framesDir)
      .filter((f) => f.endsWith(".png"))
      .sort()
      .map((f) => join(framesDir, f));
    if (extracted.length === 0) {
      throw new Error(`No tail frames could be extracted from MP4: ${fullMp4}`);
    }

    const secPerFrame = tailWindowSec / extracted.length;
    const pickFromEnd = (offsetSec: number): string => {
      const stepsBack = Math.round(offsetSec / Math.max(0.001, secPerFrame));
      const idx = Math.max(0, Math.min(extracted.length - 1, extracted.length - 1 - stepsBack));
      return extracted[idx]!;
    };

    const probes = [
      { label: "TAIL_-0.12s", offsetFromEndSec: 0.12, src: pickFromEnd(0.12) },
      { label: "TAIL_-0.04s", offsetFromEndSec: 0.04, src: pickFromEnd(0.04) },
      { label: "TAIL_LAST", offsetFromEndSec: 0, src: extracted[extracted.length - 1]! },
    ] as const;

    const samples: TailBleedSample[] = [];
    for (const probe of probes) {
      const timestampSec = Math.max(0, Number((durationSec - probe.offsetFromEndSec).toFixed(3)));
      const imagePath = join(outDir, `${probe.label.toLowerCase()}.png`);
      copyFileSync(probe.src, imagePath);
      const metrics = await analyzeFrameVariance(imagePath);
      samples.push({
        label: probe.label,
        offsetFromEndSec: probe.offsetFromEndSec,
        timestampSec,
        imagePath,
        metrics,
      });
    }

    return {
      durationSec: Number(durationSec.toFixed(3)),
      samples,
      hasBlankTailBleed: samples.some((s) => s.metrics.isBlank),
    };
  } finally {
    rmSync(framesDir, { recursive: true, force: true });
  }
}

/**
 * Validates that a passing, up-to-date `qa_report.json` exists for `scenePath`
 * inspecting every Short across all 5 points with zero blank/low-variance frames.
 */
export function verifyVisualQaReport(
  scenePath: string,
  qaReportPath: string,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const fullScene = resolve(scenePath);
  const fullReport = resolve(qaReportPath);

  if (!existsSync(fullReport)) {
    return {
      valid: false,
      errors: [
        `Visual QA gate blocked render: missing ${fullReport}. Run "npm run qa:visual -- ${scenePath}" and inspect qa_contact_sheet.png first.`,
      ],
    };
  }

  try {
    const scene = JSON.parse(readFileSync(fullScene, "utf8")) as EpisodeScene;
    const report = JSON.parse(readFileSync(fullReport, "utf8")) as VisualQaReport;
    const expectedHash = computeFileSha256(fullScene);

    if (report.scene_sha256 !== expectedHash) {
      errors.push(
        `Visual QA report is stale (scene.json changed since last qa:visual run). Re-run "npm run qa:visual -- ${scenePath}".`,
      );
    }
    if (!report.passed) {
      errors.push(
        `Visual QA report did not pass: ${(report.failure_reasons ?? []).join("; ") || "unknown failure"}`,
      );
    }
    if ((report.blank_frames ?? []).length > 0) {
      errors.push(`Visual QA detected blank frames: ${report.blank_frames.join(", ")}`);
    }
    if ((report.low_variance_frames ?? []).length > 0) {
      errors.push(`Visual QA detected low-variance frames: ${report.low_variance_frames.join(", ")}`);
    }
    for (const clip of scene.shorts_clips ?? []) {
      if (!(report.shorts_inspected ?? []).includes(clip.short_id)) {
        errors.push(`Visual QA report did not inspect Short "${clip.short_id}".`);
      } else {
        const sampleCount = (report.samples ?? []).filter(
          (s) => s.kind === "short_9x16" && s.shortId === clip.short_id,
        ).length;
        if (sampleCount < SHORT_QA_SAMPLE_POINTS.length) {
          errors.push(
            `Visual QA report only inspected ${sampleCount}/${SHORT_QA_SAMPLE_POINTS.length} points for Short "${clip.short_id}".`,
          );
        }
      }
    }
  } catch (err) {
    errors.push(
      `Failed reading Visual QA report ${fullReport}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  return { valid: errors.length === 0, errors };
}
