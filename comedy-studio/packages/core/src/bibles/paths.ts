import { isAbsolute, join, relative, resolve } from "node:path";
import { z } from "zod";

const RESERVED_SLUGS = new Set(["__proto__", "constructor", "prototype"]);

export const SafeSlugSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(
    /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/,
    "Slug must be lowercase alphanumeric with optional single underscores or hyphens (no path separators or traversal).",
  )
  .refine(
    (s) => !RESERVED_SLUGS.has(s),
    "Reserved prototype property name is not allowed as a slug",
  );
export type SafeSlug = z.infer<typeof SafeSlugSchema>;

export function assertSafeSlug(value: string, label: string = "slug"): string {
  const result = SafeSlugSchema.safeParse(value);
  if (!result.success) {
    throw new Error(
      `Invalid ${label} "${value}": ${result.error.issues[0]?.message ?? "invalid slug"}`,
    );
  }
  return result.data;
}

export function formatTwoDigit(num: number, label: string = "number"): string {
  if (!Number.isInteger(num) || num < 1 || num > 999) {
    throw new Error(`Invalid ${label} "${num}": must be an integer between 1 and 999.`);
  }
  return String(num).padStart(2, "0");
}

function assertConfinedToShowsRoot(showsRoot: string, targetPath: string): string {
  const absRoot = resolve(showsRoot);
  const absTarget = resolve(targetPath);
  const rel = relative(absRoot, absTarget);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`Resolved path escapes shows root: "${targetPath}"`);
  }
  return absTarget;
}

export function resolveCategoryShowsDir(workspaceRoot: string, category: string): string {
  const safeCategory = assertSafeSlug(category, "category");
  const showsRoot = join(resolve(workspaceRoot), "shows");
  return assertConfinedToShowsRoot(showsRoot, join(showsRoot, safeCategory));
}

export function resolveSeriesRootDir(
  workspaceRoot: string,
  category: string,
  seriesId: string,
): string {
  const safeCategory = assertSafeSlug(category, "category");
  const safeSeries = assertSafeSlug(seriesId, "series_id");
  const showsRoot = join(resolve(workspaceRoot), "shows");
  return assertConfinedToShowsRoot(showsRoot, join(showsRoot, safeCategory, "series", safeSeries));
}

export function resolveSerializedEpisodeDir(
  workspaceRoot: string,
  category: string,
  seriesId: string,
  season: number,
  episodeNumber: number,
): string {
  const seriesRoot = resolveSeriesRootDir(workspaceRoot, category, seriesId);
  const showsRoot = join(resolve(workspaceRoot), "shows");
  const seasonDir = `season_${formatTwoDigit(season, "season")}`;
  const epDir = `ep_${formatTwoDigit(episodeNumber, "episode_number")}`;
  return assertConfinedToShowsRoot(showsRoot, join(seriesRoot, seasonDir, epDir));
}

export function resolveStandaloneSkitDir(
  workspaceRoot: string,
  category: string,
  episodeId: string,
): string {
  const safeCategory = assertSafeSlug(category, "category");
  const safeEpisode = assertSafeSlug(episodeId, "episode_id");
  const showsRoot = join(resolve(workspaceRoot), "shows");
  return assertConfinedToShowsRoot(showsRoot, join(showsRoot, safeCategory, "skits", safeEpisode));
}

export function resolveSeriesCharacterDir(
  workspaceRoot: string,
  category: string,
  seriesId: string,
  characterId: string,
): string {
  const seriesRoot = resolveSeriesRootDir(workspaceRoot, category, seriesId);
  const safeCharacter = assertSafeSlug(characterId, "character_id");
  const showsRoot = join(resolve(workspaceRoot), "shows");
  return assertConfinedToShowsRoot(showsRoot, join(seriesRoot, "cast", safeCharacter));
}

export function resolveSeriesLocationDir(
  workspaceRoot: string,
  category: string,
  seriesId: string,
  locationId: string,
): string {
  const seriesRoot = resolveSeriesRootDir(workspaceRoot, category, seriesId);
  const safeLocation = assertSafeSlug(locationId, "location_id");
  const showsRoot = join(resolve(workspaceRoot), "shows");
  return assertConfinedToShowsRoot(showsRoot, join(seriesRoot, "locations", safeLocation));
}

export function resolveStoryBiblePath(
  workspaceRoot: string,
  category: string,
  seriesId: string,
): string {
  return join(resolveSeriesRootDir(workspaceRoot, category, seriesId), "story_bible.json");
}

export function resolveLocationBiblePath(
  workspaceRoot: string,
  category: string,
  seriesId: string,
): string {
  return join(resolveSeriesRootDir(workspaceRoot, category, seriesId), "location_bible.json");
}
