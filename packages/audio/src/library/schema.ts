import { z } from "zod";

export const AudioLibraryLicenseSchema = z.enum([
  "CC0-1.0",
  "YouTube-Audio-Library",
  "Public-Domain",
  "Original-Work",
  "Royalty-Free-Commercial",
  "Apache-2.0",
  "MIT",
  "Indic-Open-Model-1.0",
  "SIL-OFL-1.1",
]);
export type AudioLibraryLicense = z.infer<typeof AudioLibraryLicenseSchema>;

export const AudioTrackKindSchema = z.enum(["bgm", "sfx"]);
export type AudioTrackKind = z.infer<typeof AudioTrackKindSchema>;

export const AudioTrackSidecarSchema = z.strictObject({
  license: AudioLibraryLicenseSchema.optional(),
  source: z.string().min(1).optional(),
  author: z.string().min(1).optional(),
  source_url: z.url().optional(),
  tags: z.array(z.string().min(1)).optional(),
  mood_tags: z.array(z.string().min(1)).optional(),
  notes: z.string().optional(),
});
export type AudioTrackSidecar = z.infer<typeof AudioTrackSidecarSchema>;

export const AudioLibraryTrackSchema = z.strictObject({
  id: z.string().min(1),
  relative_path: z.string().min(1),
  kind: AudioTrackKindSchema,
  bucket: z.string().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  status: z.enum(["active", "removed"]),
  duration_sec: z.number().nonnegative(),
  sample_rate_hz: z.number().int().positive(),
  channels: z.number().int().positive(),
  integrated_lufs: z.number().nullable(),
  license: AudioLibraryLicenseSchema,
  source: z.string().min(1).optional(),
  author: z.string().min(1).optional(),
  source_url: z.url().optional(),
  tags: z.array(z.string().min(1)),
  mood_tags: z.array(z.string().min(1)).optional(),
  notes: z.string().optional(),
  first_seen_at: z.iso.datetime(),
  last_synced_at: z.iso.datetime(),
});
export type AudioLibraryTrack = z.infer<typeof AudioLibraryTrackSchema>;

export const AudioLibrarySchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  updated_at: z.iso.datetime(),
  tracks: z.array(AudioLibraryTrackSchema),
});
export type AudioLibrary = z.infer<typeof AudioLibrarySchema>;
