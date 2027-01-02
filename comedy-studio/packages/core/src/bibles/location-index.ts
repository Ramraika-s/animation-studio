import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { CategoryIdSchema } from "../config/schema.js";
import { formatZodIssues } from "../config/loader.js";
import { SafeSlugSchema } from "./paths.js";

export const LocationIndexEntrySchema = z.strictObject({
  location_id: SafeSlugSchema,
  name: z.string().min(1),
  location_json_path: z.string().min(1),
  approved_variants: z.array(z.string().min(1)).default([]),
  lighting_mood_notes: z.string().min(1).optional(),
  tags: z.array(z.string().min(1)).default([]),
});
export type LocationIndexEntry = z.infer<typeof LocationIndexEntrySchema>;

export const SeriesLocationIndexSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  series_id: SafeSlugSchema,
  category: CategoryIdSchema,
  locations: z.record(SafeSlugSchema, LocationIndexEntrySchema).default({}),
  updated_at: z.iso.datetime(),
});
export type SeriesLocationIndex = z.infer<typeof SeriesLocationIndexSchema>;

export function createSeriesLocationIndex(options: {
  seriesId: string;
  category: string;
  now?: Date;
}): SeriesLocationIndex {
  return SeriesLocationIndexSchema.parse({
    schema_version: "1.0.0",
    series_id: options.seriesId,
    category: options.category,
    locations: {},
    updated_at: (options.now ?? new Date()).toISOString(),
  });
}

export function loadSeriesLocationIndex(filePath: string): SeriesLocationIndex {
  const absPath = resolve(filePath);
  const raw = readFileSync(absPath, "utf8");
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `Failed to parse location bible JSON at ${absPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const result = SeriesLocationIndexSchema.safeParse(parsedJson);
  if (!result.success) {
    throw new Error(
      `Invalid location bible at ${absPath}:\n${formatZodIssues(result.error.issues)}`,
    );
  }
  return result.data;
}

export function saveSeriesLocationIndex(
  filePath: string,
  index: SeriesLocationIndex,
): void {
  const validated = SeriesLocationIndexSchema.parse(index);
  const absPath = resolve(filePath);
  mkdirSync(dirname(absPath), { recursive: true });
  const tmpPath = `${absPath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmpPath, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
  renameSync(tmpPath, absPath);
}

export function upsertSeriesLocation(
  index: SeriesLocationIndex,
  entry: LocationIndexEntry,
  now: Date = new Date(),
): SeriesLocationIndex {
  const validatedEntry = LocationIndexEntrySchema.parse(entry);
  const next = structuredClone(index);
  next.locations[validatedEntry.location_id] = validatedEntry;
  next.updated_at = now.toISOString();
  return SeriesLocationIndexSchema.parse(next);
}
