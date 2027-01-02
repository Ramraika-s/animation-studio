import { execFile } from "node:child_process";
import { constants, accessSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { exportEpisodeAndShortSrts } from "@dark-romance-studio/audio";
import {
  findWorkspaceRoot,
  loadStudioConfig,
  resolveCategoryConfig,
  scrubPngFile,
  scrubVideoFile,
} from "@dark-romance-studio/core";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { generateYouTubeMetadata } from "../packaging/metadata.js";
import type { ThumbnailVariant } from "../scene/schema.js";
import { verifySceneFile } from "../scene/verify.js";
import { stageEpisodePublicAssets } from "./staging.js";
import { verifyVisualQaReport } from "./visual-qa.js";

const execFileAsync = promisify(execFile);

const THUMBNAIL_VARIANTS: readonly ThumbnailVariant[] = [
  "dramatic_closeup",
  "versus_split",
  "hook_reaction",
];

export const DEFAULT_VAAPI_DEVICE = "/dev/dri/renderD128";

export interface RenderEpisodeOptions {
  scenePath: string;
  outputDir: string;
  vaapi?: boolean;
  burnCaptions?: boolean;
  entryPoint?: string;
  requireVisualQa?: boolean;
  qaReportPath?: string;
}

export interface RenderEpisodeResult {
  longFormPath: string;
  shortPaths: string[];
  thumbnailPaths: string[];
  metadataPath: string;
  masterSrtPath: string | null;
  shortSrtPaths: string[];
}

function defaultEntryPoint(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "..", "index.ts");
}

export function buildVaapiFfmpegArgs(
  inputMp4: string,
  outputMp4: string,
  devicePath: string = DEFAULT_VAAPI_DEVICE,
): string[] {
  return [
    "-y",
    "-vaapi_device",
    devicePath,
    "-i",
    inputMp4,
    "-vf",
    "format=nv12,hwupload",
    "-c:v",
    "h264_vaapi",
    "-c:a",
    "copy", // Losslessly preserve -14 LUFS mastered audio stream
    outputMp4,
  ];
}

export async function reencodeWithVaapi(
  inputMp4: string,
  outputMp4: string,
  devicePath: string = DEFAULT_VAAPI_DEVICE,
): Promise<void> {
  if (!existsSync(devicePath)) {
    throw new Error(
      `VA-API render device "${devicePath}" not found. Re-run without --vaapi to use software libx264.`,
    );
  }
  try {
    accessSync(devicePath, constants.R_OK | constants.W_OK);
  } catch {
    throw new Error(
      `VA-API render device "${devicePath}" is not readable/writable by the current user. Add your user to the "render"/"video" group or re-run without --vaapi to use software libx264.`,
    );
  }
  await execFileAsync("ffmpeg", buildVaapiFfmpegArgs(inputMp4, outputMp4, devicePath));
}

/**
 * End-to-end episode render pipeline:
 *   verify:scene -> stage local assets into publicDir -> @remotion/bundler ->
 *   Episode16x9 + Short9x16[] + 3 Thumbnail PNGs + metadata.json (+ optional lossless-audio VA-API pass).
 * Uses Remotion's pinned Chrome Headless Shell (`npx remotion browser ensure`) and defaults to libx264.
 */
export async function renderEpisodePipeline(
  options: RenderEpisodeOptions,
): Promise<RenderEpisodeResult> {
  // Always run verify:scene first and abort before bundling if invalid.
  const check = verifySceneFile(options.scenePath);
  if (!check.valid || !check.scene) {
    throw new Error(`verify:scene failed:\n  - ${check.errors.join("\n  - ")}`);
  }

  // Enforce Visual QA Contact Sheet gate when required (default in CLI before full MP4 export).
  if (options.requireVisualQa) {
    const qaPath = options.qaReportPath ?? join(resolve(options.outputDir), "qa_report.json");
    const qaCheck = verifyVisualQaReport(options.scenePath, qaPath);
    if (!qaCheck.valid) {
      throw new Error(`Visual QA gate failed:\n  - ${qaCheck.errors.join("\n  - ")}`);
    }
  }

  const sceneDir = dirname(resolve(options.scenePath));
  const config = loadStudioConfig();
  const resolvedCat = resolveCategoryConfig(config, check.scene.category, {
    language: check.scene.language,
    ...(options.burnCaptions !== undefined ? { burnCaptions: options.burnCaptions } : {}),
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

  const publicDir = mkdtempSync(join(tmpdir(), "dark-romance-studio-public-"));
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

    const outDir = resolve(options.outputDir);
    mkdirSync(outDir, { recursive: true });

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

    // 1. 16:9 Episode
    const epComp = await selectComposition({
      serveUrl,
      id: "Episode16x9",
      inputProps: baseInputProps,
    });
    const rawLongForm = join(outDir, `${staged.scene.episode_id}_16x9.mp4`);
    await renderMedia({
      composition: epComp,
      serveUrl,
      codec: "h264",
      outputLocation: rawLongForm,
      inputProps: baseInputProps,
    });
    let longFormPath = rawLongForm;
    if (options.vaapi) {
      const vaapiOut = join(outDir, `${staged.scene.episode_id}_16x9_vaapi.mp4`);
      await reencodeWithVaapi(rawLongForm, vaapiOut);
      if (existsSync(rawLongForm)) {
        rmSync(rawLongForm, { force: true });
      }
      longFormPath = vaapiOut;
    }
    await scrubVideoFile(longFormPath);

    // 2. 9:16 Shorts
    const shortPaths: string[] = [];
    for (const clip of staged.scene.shorts_clips) {
      const shortProps = { ...baseInputProps, aspect: "9:16", shortId: clip.short_id };
      const shortComp = await selectComposition({
        serveUrl,
        id: "Short9x16",
        inputProps: shortProps,
      });
      const outShort = join(outDir, `${staged.scene.episode_id}_${clip.short_id}_9x16.mp4`);
      await renderMedia({
        composition: shortComp,
        serveUrl,
        codec: "h264",
        outputLocation: outShort,
        inputProps: shortProps,
      });
      await scrubVideoFile(outShort);
      shortPaths.push(outShort);
    }

    // 3. 3 Thumbnail PNGs (1280x720) — clamp headlines strictly to punchy 3–5 word hooks
    const thumbnailPaths: string[] = [];
    for (const variant of THUMBNAIL_VARIANTS) {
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
      const outThumb = join(outDir, `${staged.scene.episode_id}_thumb_${variant}.png`);
      await renderStill({
        composition: thumbComp,
        serveUrl,
        output: outThumb,
        inputProps: thumbProps,
      });
      await scrubPngFile(outThumb);
      thumbnailPaths.push(outThumb);
    }

    // 4. YouTube metadata.json
    const metadataPath = join(outDir, "metadata.json");
    generateYouTubeMetadata({
      scene: staged.scene,
      brandProfile,
      sceneDir,
      outputPath: metadataPath,
    });

    // 5. Companion master + per-Short rebased .srt files (Romanized Hinglish for Comedy)
    let masterSrtPath: string | null = null;
    let shortSrtPaths: string[] = [];
    if (resolvedCat.captionPreset.export_srt && Array.isArray(captionPages) && captionPages.length > 0) {
      const captionTokens = (
        captionPages as Array<{
          tokens?: Array<{ text: string; fromMs: number; toMs: number }>;
        }>
      ).flatMap((p) =>
        (p.tokens ?? []).map((t) => ({
          text: t.text,
          startMs: t.fromMs,
          endMs: t.toMs,
          timestampMs: t.fromMs,
          confidence: 1,
        })),
      );
      if (captionTokens.length > 0) {
        const langTag = staged.scene.language === "hinglish" ? "en" : staged.scene.language;
        const srtOut = exportEpisodeAndShortSrts({
          captions: captionTokens,
          episodeId: staged.scene.episode_id,
          languageTag: langTag,
          outputDir: outDir,
          shorts: staged.scene.shorts_clips.map((c) => ({
            short_id: c.short_id,
            start_ms: c.start_ms,
            end_ms: c.end_ms,
          })),
        });
        masterSrtPath = srtOut.masterSrtPath;
        shortSrtPaths = srtOut.shortSrtPaths;
      }
    }

    return { longFormPath, shortPaths, thumbnailPaths, metadataPath, masterSrtPath, shortSrtPaths };
  } finally {
    if (serveUrl && existsSync(serveUrl)) {
      rmSync(serveUrl, { recursive: true, force: true });
    }
    if (existsSync(publicDir)) {
      rmSync(publicDir, { recursive: true, force: true });
    }
  }
}
