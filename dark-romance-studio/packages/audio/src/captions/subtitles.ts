import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { LanguagePreset } from "@dark-romance-studio/core";
import {
  createTikTokStyleCaptions,
  serializeSrt,
  type Caption,
} from "@remotion/captions";
import { z } from "zod";
import { ensureLeadingSpaces } from "./aligner.js";
import { sanitizeSubtitleTokenText } from "./profanity.js";

export const CaptionPageSchema = z.strictObject({
  text: z.string(),
  startMs: z.number().nonnegative(),
  durationMs: z.number().nonnegative(),
  tokens: z.array(
    z.strictObject({
      text: z.string(),
      fromMs: z.number().nonnegative(),
      toMs: z.number().nonnegative(),
      pageBreakAfter: z.boolean().optional(),
    }),
  ),
});

export const CaptionPagesDocumentSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  burn_16x9: z.boolean(),
  burn_9x16: z.boolean(),
  export_srt: z.boolean(),
  combine_tokens_within_ms: z.number().positive(),
  break_on_silence_after_ms: z.number().positive(),
  pages: z.array(CaptionPageSchema),
});
export type CaptionPagesDocument = z.infer<typeof CaptionPagesDocumentSchema>;

export function groupCaptionsIntoSrtLines(
  captions: ReadonlyArray<Caption>,
  options?: { maxCharsPerLine?: number; breakOnSilenceAfterMs?: number; maskProfanity?: boolean },
): Caption[][] {
  const maxChars = options?.maxCharsPerLine ?? 42;
  const silenceGapMs = options?.breakOnSilenceAfterMs ?? 700;
  const shouldSanitize = options?.maskProfanity !== false;

  // Strip leaked TTS/beat tags + apply display-only hard-profanity masking (preserving blood/kill/war).
  const sanitizedInput = captions
    .map((c) => {
      if (!shouldSanitize) return { ...c };
      const cleaned = sanitizeSubtitleTokenText(c.text);
      if (!cleaned.trim()) return null;
      return { ...c, text: cleaned };
    })
    .filter((c): c is Caption => c !== null);

  if (sanitizedInput.length === 0) {
    return [];
  }

  // Normalize leading spaces and enforce monotonic non-overlapping cue timestamps.
  const normalized = ensureLeadingSpaces(sanitizedInput).map((c) => ({ ...c }));
  for (let i = 1; i < normalized.length; i += 1) {
    const prev = normalized[i - 1]!;
    const curr = normalized[i]!;
    if (curr.startMs < prev.endMs) {
      curr.startMs = prev.endMs;
      if (curr.endMs < curr.startMs) {
        curr.endMs = curr.startMs;
      }
    }
  }

  const lines: Caption[][] = [];
  let current: Caption[] = [];
  let currentChars = 0;

  for (const cap of normalized) {
    const prev = current[current.length - 1];
    const gap = prev ? cap.startMs - prev.endMs : 0;
    const tokenLen = cap.text.length;

    if (current.length > 0 && (gap >= silenceGapMs || currentChars + tokenLen > maxChars)) {
      lines.push(current);
      current = [];
      currentChars = 0;
    }

    // Ensure the first token of every SRT cue line has no stray leading whitespace.
    const tokenForLine: Caption =
      current.length === 0 ? { ...cap, text: cap.text.trimStart() } : cap;
    current.push(tokenForLine);
    currentChars += tokenForLine.text.length;

    if (cap.pageBreakAfter) {
      lines.push(current);
      current = [];
      currentChars = 0;
    }
  }

  if (current.length > 0) {
    lines.push(current);
  }

  return lines;
}

export function generateSrt(
  captions: ReadonlyArray<Caption> | ReadonlyArray<ReadonlyArray<Caption>>,
  options?: { maxCharsPerLine?: number; breakOnSilenceAfterMs?: number; maskProfanity?: boolean },
): string {
  if (captions.length === 0) {
    return "";
  }
  const shouldSanitize = options?.maskProfanity !== false;
  const lines: Caption[][] = Array.isArray(captions[0])
    ? (captions as ReadonlyArray<ReadonlyArray<Caption>>)
        .map((line) =>
          line
            .map((c) => {
              if (!shouldSanitize) return { ...c };
              const cleaned = sanitizeSubtitleTokenText(c.text);
              return cleaned.trim() ? { ...c, text: cleaned } : null;
            })
            .filter((c): c is Caption => c !== null),
        )
        .filter((line) => line.length > 0)
    : groupCaptionsIntoSrtLines(captions as ReadonlyArray<Caption>, options);

  if (lines.length === 0) {
    return "";
  }
  return serializeSrt({ lines });
}

export interface RebasedShortSrtOptions {
  maxCharsPerLine?: number;
  breakOnSilenceAfterMs?: number;
  maskProfanity?: boolean;
}

/**
 * Slices caption tokens to `[startMs, endMs]`, rebases timestamps cleanly to `00:00:00,000`,
 * strips leaked TTS/beat tags, applies display-only hard-profanity masking, and serializes `.srt`.
 */
export function generateRebasedShortSrt(
  captions: ReadonlyArray<Caption>,
  startMs: number,
  endMs: number,
  options?: RebasedShortSrtOptions,
): string {
  const winStart = Math.max(0, startMs);
  const winEnd = Math.max(winStart, endMs);
  const rebased: Caption[] = [];
  for (const cap of captions) {
    if (cap.endMs <= winStart || cap.startMs >= winEnd) {
      continue;
    }
    const clampedStart = Math.max(winStart, cap.startMs) - winStart;
    const clampedEnd = Math.min(winEnd, cap.endMs) - winStart;
    if (clampedEnd <= clampedStart) continue;
    rebased.push({
      ...cap,
      startMs: clampedStart,
      endMs: clampedEnd,
      timestampMs: cap.timestampMs !== null ? Math.max(0, cap.timestampMs - winStart) : null,
    });
  }
  return generateSrt(rebased, options);
}

export interface ShortSrtWindowSpec {
  short_id: string;
  start_ms: number;
  end_ms: number;
}

export interface ExportEpisodeAndShortSrtsOptions {
  captions: ReadonlyArray<Caption>;
  episodeId: string;
  languageTag: string;
  outputDir: string;
  shorts: ReadonlyArray<ShortSrtWindowSpec>;
  maxCharsPerLine?: number;
  breakOnSilenceAfterMs?: number;
}

export function exportEpisodeAndShortSrts(options: ExportEpisodeAndShortSrtsOptions): {
  masterSrtPath: string;
  shortSrtPaths: string[];
} {
  mkdirSync(options.outputDir, { recursive: true });
  const masterPath = `${options.outputDir}/${options.episodeId}.${options.languageTag}.srt`;
  const masterSrt = generateSrt(options.captions, {
    ...(options.maxCharsPerLine !== undefined ? { maxCharsPerLine: options.maxCharsPerLine } : {}),
    ...(options.breakOnSilenceAfterMs !== undefined
      ? { breakOnSilenceAfterMs: options.breakOnSilenceAfterMs }
      : {}),
  });
  writeFileSync(masterPath, masterSrt, "utf8");

  const shortSrtPaths: string[] = [];
  for (const s of options.shorts) {
    const shortPath = `${options.outputDir}/${s.short_id}.${options.languageTag}.srt`;
    const shortSrt = generateRebasedShortSrt(options.captions, s.start_ms, s.end_ms, {
      ...(options.maxCharsPerLine !== undefined ? { maxCharsPerLine: options.maxCharsPerLine } : {}),
      ...(options.breakOnSilenceAfterMs !== undefined
        ? { breakOnSilenceAfterMs: options.breakOnSilenceAfterMs }
        : {}),
    });
    writeFileSync(shortPath, shortSrt, "utf8");
    shortSrtPaths.push(shortPath);
  }
  return { masterSrtPath: masterPath, shortSrtPaths };
}

export interface MultiTrackSrtInput {
  tracks: Record<string, ReadonlyArray<Caption> | ReadonlyArray<ReadonlyArray<Caption>>>;
  maxCharsPerLine?: number;
  breakOnSilenceAfterMs?: number;
}

export function generateMultiTrackSrts(input: MultiTrackSrtInput): Record<string, string> {
  const output: Record<string, string> = {};
  for (const [trackName, trackCaptions] of Object.entries(input.tracks)) {
    output[trackName] = generateSrt(trackCaptions, {
      ...(input.maxCharsPerLine !== undefined ? { maxCharsPerLine: input.maxCharsPerLine } : {}),
      ...(input.breakOnSilenceAfterMs !== undefined
        ? { breakOnSilenceAfterMs: input.breakOnSilenceAfterMs }
        : {}),
    });
  }
  return output;
}

export interface GenerateCaptionPagesOptions {
  captions: Caption[];
  languagePreset: LanguagePreset;
  combineTokensWithinMilliseconds?: number;
  breakOnSilenceAfterMilliseconds?: number;
  outputPath?: string;
}

export function generateCaptionPages(
  options: GenerateCaptionPagesOptions,
): CaptionPagesDocument {
  const combineTokensWithinMilliseconds = options.combineTokensWithinMilliseconds ?? 1200;
  const breakOnSilenceAfterMilliseconds = options.breakOnSilenceAfterMilliseconds ?? 500;

  const { pages } = createTikTokStyleCaptions({
    captions: ensureLeadingSpaces(options.captions),
    combineTokensWithinMilliseconds,
    breakOnSilenceAfterMilliseconds,
  });

  const doc = CaptionPagesDocumentSchema.parse({
    schema_version: "1.0.0",
    burn_16x9: options.languagePreset.burn_captions_16x9,
    burn_9x16: options.languagePreset.burn_captions_9x16,
    export_srt: options.languagePreset.export_srt,
    combine_tokens_within_ms: combineTokensWithinMilliseconds,
    break_on_silence_after_ms: breakOnSilenceAfterMilliseconds,
    pages,
  });

  if (options.outputPath) {
    mkdirSync(dirname(options.outputPath), { recursive: true });
    writeFileSync(options.outputPath, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  }

  return doc;
}
