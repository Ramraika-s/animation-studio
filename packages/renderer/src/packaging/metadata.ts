import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  MAYA2_MIMI_ATTRIBUTION,
  type BrandProfile,
  type EpisodeLicenseManifest,
} from "@animation-studio/core";
import { z } from "zod";
import { getEpisodeDurationMs, type EpisodeScene } from "../scene/schema.js";

export { MAYA2_MIMI_ATTRIBUTION };
export const INDIC_SPEAK_ATTRIBUTION = "Built with Indic-Speak from Bodhan AI / AI4Bharat." as const;

export const YouTubeMetadataSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  episode_id: z.string().min(1),
  category: z.string().min(1),
  language: z.enum(["en", "hi", "hinglish"]),
  channel_name: z.string(),
  duration_ms: z.number().nonnegative(),
  title_candidates: z.array(z.string().min(1)).length(3),
  description: z.string().min(1),
  chapters: z.array(
    z.strictObject({
      timestamp: z.string().min(4),
      start_ms: z.number().int().nonnegative(),
      title: z.string().min(1),
    }),
  ),
  shorts: z.array(
    z.strictObject({
      short_id: z.string().min(1),
      title: z.string().min(1),
      hook_line: z.string().min(1),
      start_timestamp: z.string().min(4),
      end_timestamp: z.string().min(4),
      reframe_strategy: z.enum(["active_speaker", "vertical_split_screen", "dramatic_pan"]),
    }),
  ),
  srt_tracks: z.array(z.string().min(1)),
  licenses_path: z.string().min(1).nullable(),
  generated_at: z.iso.datetime(),
});
export type YouTubeMetadata = z.infer<typeof YouTubeMetadataSchema>;

/**
 * Formats millisecond timestamps as YouTube chapter timestamps (`MM:SS`, or `HH:MM:SS` for >= 1h).
 */
export function formatYouTubeTimestamp(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad2 = (n: number) => String(n).padStart(2, "0");
  if (hours > 0) {
    return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

export function licenseManifestUsesIndicSpeak(
  manifest: Pick<EpisodeLicenseManifest, "entries"> | null | undefined,
): boolean {
  if (!manifest?.entries) return false;
  return manifest.entries.some(
    (entry) =>
      entry.license === "Indic-Open-Model-1.0" ||
      /indic[\s_-]?speak/i.test(entry.name) ||
      /bodhan-ai\/indic-speak/i.test(entry.source_url ?? ""),
  );
}

export function licenseManifestUsesMaya2Native(
  manifest: Pick<EpisodeLicenseManifest, "entries"> | null | undefined,
): boolean {
  if (!manifest?.entries) return false;
  return manifest.entries.some(
    (entry) =>
      /maya[\s_-]?2[\s_-]?native/i.test(entry.name) ||
      /maya-research\/maya2-native/i.test(entry.source_url ?? "") ||
      /kyutai\s+mimi/i.test(entry.attribution_text ?? ""),
  );
}

function loadLicensesIfAvailable(options: {
  licenses?: Pick<EpisodeLicenseManifest, "entries"> | null;
  licensesPath?: string;
  sceneDir?: string;
  sceneLicensesPath?: string;
}): Pick<EpisodeLicenseManifest, "entries"> | null {
  if (options.licenses !== undefined) {
    return options.licenses;
  }
  const candidate =
    options.licensesPath ??
    (options.sceneDir && options.sceneLicensesPath
      ? resolve(options.sceneDir, options.sceneLicensesPath)
      : undefined);
  if (!candidate || !existsSync(candidate)) {
    return null;
  }
  try {
    return JSON.parse(readFileSync(candidate, "utf8")) as Pick<EpisodeLicenseManifest, "entries">;
  } catch {
    return null;
  }
}

export function generateYouTubeMetadata(options: {
  scene: EpisodeScene;
  brandProfile: BrandProfile;
  licenses?: Pick<EpisodeLicenseManifest, "entries"> | null;
  licensesPath?: string;
  sceneDir?: string;
  outputPath?: string;
}): YouTubeMetadata {
  const { scene, brandProfile } = options;
  const durationMs = getEpisodeDurationMs(scene);
  if (scene.chapters.length > 0) {
    if (scene.chapters[0]!.start_ms !== 0) {
      throw new Error(
        `First YouTube chapter must start at 0ms (00:00), received ${scene.chapters[0]!.start_ms}ms`,
      );
    }
    for (let i = 1; i < scene.chapters.length; i += 1) {
      if (scene.chapters[i]!.start_ms <= scene.chapters[i - 1]!.start_ms) {
        throw new Error(
          `YouTube chapters must be strictly monotonic: "${scene.chapters[i]!.title}" (${scene.chapters[i]!.start_ms}ms) <= "${scene.chapters[i - 1]!.title}" (${scene.chapters[i - 1]!.start_ms}ms)`,
        );
      }
    }
  }
  const rawChapters =
    scene.chapters.length > 0 ? scene.chapters : [{ title: "Intro", start_ms: 0 }];
  const chapters = rawChapters.map((ch) => ({
    timestamp: formatYouTubeTimestamp(ch.start_ms),
    start_ms: ch.start_ms,
    title: ch.title,
  }));

  const cleanChannel = brandProfile.channel_name.trim();
  const isPlaceholderChannel = /^placeholder[_\s-]?/i.test(cleanChannel);
  const displayChannel = cleanChannel && !isPlaceholderChannel ? cleanChannel : "";

  const chapterLines = chapters.map((c) => `${c.timestamp} ${c.title}`).join("\n");
  const titleCandidates = [
    scene.title,
    displayChannel ? `${scene.title} | ${displayChannel}` : `${scene.title} (${scene.category})`,
    `You Won't Believe This: ${scene.title}`,
  ];

  const descriptionLines = [
    scene.title,
    "",
    displayChannel
      ? `Produced by ${displayChannel} (${scene.category} / ${scene.language}).`
      : `Original animated episode (${scene.category} / ${scene.language}).`,
    "",
    "Chapters:",
    chapterLines,
    "",
    "Commercial-safe original animation. See licenses.json for full asset attribution.",
  ];

  const licenses = loadLicensesIfAvailable({
    ...(options.licenses !== undefined ? { licenses: options.licenses } : {}),
    ...(options.licensesPath ? { licensesPath: options.licensesPath } : {}),
    ...(options.sceneDir ? { sceneDir: options.sceneDir } : {}),
    ...(scene.licenses_path ? { sceneLicensesPath: scene.licenses_path } : {}),
  });
  if (licenseManifestUsesIndicSpeak(licenses)) {
    descriptionLines.push("", INDIC_SPEAK_ATTRIBUTION);
  }
  if (licenseManifestUsesMaya2Native(licenses)) {
    descriptionLines.push("", MAYA2_MIMI_ATTRIBUTION);
  }

  const description = descriptionLines.join("\n");

  const shorts = scene.shorts_clips.map((clip) => ({
    short_id: clip.short_id,
    title: clip.title,
    hook_line: clip.hook_line,
    start_timestamp: formatYouTubeTimestamp(clip.start_ms),
    end_timestamp: formatYouTubeTimestamp(clip.end_ms),
    reframe_strategy: clip.reframe_strategy,
  }));

  const metadata = YouTubeMetadataSchema.parse({
    schema_version: "1.0.0",
    episode_id: scene.episode_id,
    category: scene.category,
    language: scene.language,
    channel_name: displayChannel,
    duration_ms: durationMs,
    title_candidates: titleCandidates,
    description,
    chapters,
    shorts,
    srt_tracks: [...scene.srt_paths],
    licenses_path: scene.licenses_path ?? null,
    generated_at: new Date().toISOString(),
  });

  if (options.outputPath) {
    const full = resolve(options.outputPath);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, `${JSON.stringify(metadata, null, 2)}\n`, "utf8");
  }

  return metadata;
}
