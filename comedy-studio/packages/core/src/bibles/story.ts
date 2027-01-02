import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { CategoryIdSchema, ShowLipSyncModeSchema } from "../config/schema.js";
import { formatZodIssues } from "../config/loader.js";
import { SafeSlugSchema } from "./paths.js";

export const StoryEpisodeStatusSchema = z.enum([
  "planned",
  "scripted",
  "in_production",
  "rendered",
  "published",
]);
export type StoryEpisodeStatus = z.infer<typeof StoryEpisodeStatusSchema>;

export const StoryEpisodeRecordSchema = z.strictObject({
  episode_number: z.number().int().positive(),
  episode_id: SafeSlugSchema,
  title: z.string().min(1),
  summary: z.string().min(1),
  key_reveals: z.array(z.string().min(1)).default([]),
  cliffhanger: z.string().min(1).optional(),
  production_order: z.number().int().positive().optional(),
  status: StoryEpisodeStatusSchema.default("planned"),
  updated_at: z.iso.datetime().optional(),
});
export type StoryEpisodeRecord = z.infer<typeof StoryEpisodeRecordSchema>;

export const StorySeasonSchema = z.strictObject({
  season_number: z.number().int().positive(),
  arc_summary: z.string().min(1).optional(),
  episodes: z.array(StoryEpisodeRecordSchema).default([]),
});
export type StorySeason = z.infer<typeof StorySeasonSchema>;

export const StoryCharacterStateSchema = z.strictObject({
  name: z.string().min(1),
  role: z.string().min(1).optional(),
  relationships: z.record(z.string().min(1), z.string().min(1)).default({}),
  secrets_known: z.array(z.string().min(1)).default([]),
  emotional_arc: z.string().min(1).optional(),
  outfit_or_injury_status: z.string().min(1).optional(),
  voice_lock_ref: z.string().min(1).optional(),
});
export type StoryCharacterState = z.infer<typeof StoryCharacterStateSchema>;

export const StoryBibleSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  series_id: SafeSlugSchema,
  category: CategoryIdSchema,
  title: z.string().min(1),
  premise: z.string().min(1),
  lip_sync_mode: ShowLipSyncModeSchema.optional(),
  seasons: z.array(StorySeasonSchema).default([]),
  characters: z.record(SafeSlugSchema, StoryCharacterStateSchema).default({}),
  world_rules: z.array(z.string().min(1)).default([]),
  updated_at: z.iso.datetime(),
});
export type StoryBible = z.infer<typeof StoryBibleSchema>;

export interface CreateStoryBibleOptions {
  seriesId: string;
  category: string;
  title: string;
  premise: string;
  lipSyncMode?: z.infer<typeof ShowLipSyncModeSchema>;
  worldRules?: string[];
  now?: Date;
}

export function createStoryBible(options: CreateStoryBibleOptions): StoryBible {
  const candidate = {
    schema_version: "1.0.0" as const,
    series_id: options.seriesId,
    category: options.category,
    title: options.title,
    premise: options.premise,
    ...(options.lipSyncMode ? { lip_sync_mode: options.lipSyncMode } : {}),
    seasons: [],
    characters: {},
    world_rules: options.worldRules ?? [],
    updated_at: (options.now ?? new Date()).toISOString(),
  };
  return StoryBibleSchema.parse(candidate);
}

export function loadStoryBible(filePath: string): StoryBible {
  const absPath = resolve(filePath);
  const raw = readFileSync(absPath, "utf8");
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `Failed to parse story bible JSON at ${absPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const result = StoryBibleSchema.safeParse(parsedJson);
  if (!result.success) {
    throw new Error(
      `Invalid story bible at ${absPath}:\n${formatZodIssues(result.error.issues)}`,
    );
  }
  return result.data;
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const absPath = resolve(filePath);
  mkdirSync(dirname(absPath), { recursive: true });
  const tmpPath = `${absPath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  renameSync(tmpPath, absPath);
}

export function saveStoryBible(filePath: string, storyBible: StoryBible): void {
  const validated = StoryBibleSchema.parse(storyBible);
  atomicWriteJson(filePath, validated);
}

export function upsertEpisodeRecord(
  storyBible: StoryBible,
  seasonNumber: number,
  episode: StoryEpisodeRecord,
  now: Date = new Date(),
): StoryBible {
  if (!Number.isInteger(seasonNumber) || seasonNumber < 1) {
    throw new Error(`Invalid seasonNumber "${seasonNumber}": must be >= 1.`);
  }
  const validatedEpisode = StoryEpisodeRecordSchema.parse({
    ...episode,
    updated_at: episode.updated_at ?? now.toISOString(),
  });

  const next: StoryBible = structuredClone(storyBible);
  let season = next.seasons.find((s) => s.season_number === seasonNumber);
  if (!season) {
    season = {
      season_number: seasonNumber,
      episodes: [],
    };
    next.seasons.push(season);
    next.seasons.sort((a, b) => a.season_number - b.season_number);
  }

  const existingIdx = season.episodes.findIndex(
    (ep) => ep.episode_number === validatedEpisode.episode_number,
  );
  if (existingIdx >= 0) {
    season.episodes[existingIdx] = validatedEpisode;
  } else {
    season.episodes.push(validatedEpisode);
  }
  season.episodes.sort((a, b) => a.episode_number - b.episode_number);
  next.updated_at = now.toISOString();

  return StoryBibleSchema.parse(next);
}

export interface PreviouslyOnContext {
  enabled: boolean;
  target_duration_seconds: number;
  prior_episodes_included: Array<{
    season_number: number;
    episode_number: number;
    episode_id: string;
    title: string;
    summary: string;
  }>;
  key_reveals: string[];
  active_cliffhanger: string | null;
  recap_prompt: string;
}

export function buildPreviouslyOnContext(
  storyBible: StoryBible,
  seasonNumber: number,
  episodeNumber: number,
  options: { maxPriorEpisodes?: number } = {},
): PreviouslyOnContext {
  const maxPrior = options.maxPriorEpisodes ?? 3;
  if (!Number.isInteger(seasonNumber) || seasonNumber < 1) {
    throw new Error(`Invalid seasonNumber "${seasonNumber}": must be >= 1.`);
  }
  if (!Number.isInteger(episodeNumber) || episodeNumber < 1) {
    throw new Error(`Invalid episodeNumber "${episodeNumber}": must be >= 1.`);
  }

  const orderedPrior: Array<{
    season_number: number;
    episode: StoryEpisodeRecord;
  }> = [];

  const sortedSeasons = [...storyBible.seasons].sort(
    (a, b) => a.season_number - b.season_number,
  );
  for (const season of sortedSeasons) {
    if (season.season_number > seasonNumber) continue;
    const sortedEpisodes = [...season.episodes].sort(
      (a, b) => a.episode_number - b.episode_number,
    );
    for (const ep of sortedEpisodes) {
      if (
        season.season_number < seasonNumber ||
        ep.episode_number < episodeNumber
      ) {
        orderedPrior.push({ season_number: season.season_number, episode: ep });
      }
    }
  }

  if (orderedPrior.length === 0) {
    return {
      enabled: false,
      target_duration_seconds: 0,
      prior_episodes_included: [],
      key_reveals: [],
      active_cliffhanger: null,
      recap_prompt: "",
    };
  }

  const windowSlice = orderedPrior.slice(-Math.max(1, maxPrior));
  const lastPrior = windowSlice[windowSlice.length - 1]!.episode;
  const activeCliffhanger = lastPrior.cliffhanger ?? null;

  const reveals: string[] = [];
  for (const item of windowSlice) {
    for (const rev of item.episode.key_reveals) {
      if (!reveals.includes(rev)) {
        reveals.push(rev);
      }
    }
  }

  const summaryLines = windowSlice.map(
    (item) =>
      `S${String(item.season_number).padStart(2, "0")}E${String(item.episode.episode_number).padStart(2, "0")} "${item.episode.title}": ${item.episode.summary}`,
  );
  const parts = ["Previously on " + storyBible.title + ":", ...summaryLines];
  if (activeCliffhanger) {
    parts.push(`Last cliffhanger: ${activeCliffhanger}`);
  }

  return {
    enabled: true,
    target_duration_seconds: 15,
    prior_episodes_included: windowSlice.map((item) => ({
      season_number: item.season_number,
      episode_number: item.episode.episode_number,
      episode_id: item.episode.episode_id,
      title: item.episode.title,
      summary: item.episode.summary,
    })),
    key_reveals: reveals,
    active_cliffhanger: activeCliffhanger,
    recap_prompt: parts.join(" "),
  };
}
