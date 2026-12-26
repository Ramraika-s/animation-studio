import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { LanguagePreset } from "@animation-studio/core";
import {
  createTikTokStyleCaptions,
  serializeSrt,
  type Caption,
} from "@remotion/captions";
import { z } from "zod";
import { ensureLeadingSpaces } from "./aligner.js";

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
  options?: { maxCharsPerLine?: number; breakOnSilenceAfterMs?: number },
): Caption[][] {
  const maxChars = options?.maxCharsPerLine ?? 42;
  const silenceGapMs = options?.breakOnSilenceAfterMs ?? 700;

  // Normalize leading spaces and enforce monotonic non-overlapping cue timestamps.
  const normalized = ensureLeadingSpaces(captions).map((c) => ({ ...c }));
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
  options?: { maxCharsPerLine?: number; breakOnSilenceAfterMs?: number },
): string {
  if (captions.length === 0) {
    return "";
  }
  const lines: Caption[][] = Array.isArray(captions[0])
    ? (captions as ReadonlyArray<ReadonlyArray<Caption>>).map((line) => [...line])
    : groupCaptionsIntoSrtLines(captions as ReadonlyArray<Caption>, options);

  return serializeSrt({ lines });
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
