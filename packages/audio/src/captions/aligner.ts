import type { LanguageCode } from "@animation-studio/core";
import type { Caption } from "@remotion/captions";
import { z } from "zod";
import { normalizeDialogueText } from "../tts/normalizer.js";

export const WordTimingSchema = z.strictObject({
  text: z.string().min(1),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
  confidence: z.number().min(0).max(1).nullable().default(null),
});
export type WordTiming = z.infer<typeof WordTimingSchema>;

interface RawAsrWord {
  word?: string;
  text?: string;
  start?: number;
  end?: number;
  startMs?: number;
  endMs?: number;
  probability?: number;
  confidence?: number;
}

interface RawAsrPayload {
  words?: RawAsrWord[];
  segments?: Array<{
    words?: RawAsrWord[];
  }>;
}

export function fromAsrJsonToWords(payload: unknown): WordTiming[] {
  let rawWords: RawAsrWord[] = [];
  if (Array.isArray(payload)) {
    rawWords = payload as RawAsrWord[];
  } else if (payload && typeof payload === "object") {
    const asr = payload as RawAsrPayload;
    if (Array.isArray(asr.words)) {
      rawWords = asr.words;
    } else if (Array.isArray(asr.segments)) {
      for (const seg of asr.segments) {
        if (Array.isArray(seg.words)) {
          rawWords.push(...seg.words);
        }
      }
    }
  } else {
    throw new Error("ASR payload must be an array of words or an object with words/segments.");
  }

  return rawWords.map((w, idx) => {
    const rawText = (w.word ?? w.text ?? "").trim();
    if (!rawText) {
      throw new Error(`ASR word at index ${idx} is missing word/text.`);
    }

    const startMs =
      w.startMs !== undefined
        ? w.startMs
        : w.start !== undefined
          ? Math.round(w.start * 1000)
          : undefined;
    const endMs =
      w.endMs !== undefined
        ? w.endMs
        : w.end !== undefined
          ? Math.round(w.end * 1000)
          : undefined;

    if (startMs === undefined || endMs === undefined) {
      throw new Error(`ASR word "${rawText}" at index ${idx} is missing start/end timestamps.`);
    }

    const conf = w.confidence ?? w.probability ?? null;
    return WordTimingSchema.parse({
      text: rawText,
      startMs: Math.max(0, startMs),
      endMs: Math.max(startMs, endMs),
      confidence: conf === null ? null : Math.min(1, Math.max(0, conf)),
    });
  });
}

export function proportionalAlignText(
  text: string,
  startMs: number,
  endMs: number,
  language: LanguageCode,
): WordTiming[] {
  const cleaned = normalizeDialogueText(text, { target: "subtitle", language });
  if (!cleaned) {
    return [];
  }
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  const totalDuration = Math.max(tokens.length * 10, endMs - startMs);
  const weights = tokens.map((t) => Math.max(1, Array.from(t).length));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  let cursor = startMs;
  return tokens.map((token, idx) => {
    const isLast = idx === tokens.length - 1;
    const share = (weights[idx]! / totalWeight) * totalDuration;
    const wordStart = Math.round(cursor);
    const wordEnd = isLast ? Math.max(wordStart, Math.round(startMs + totalDuration)) : Math.round(cursor + share);
    cursor += share;
    return {
      text: token,
      startMs: wordStart,
      endMs: Math.max(wordStart, wordEnd),
      confidence: null,
    };
  });
}

export function wordsToRemotionCaptions(
  words: ReadonlyArray<WordTiming>,
  options?: { leadingSpaceOnFirst?: boolean },
): Caption[] {
  const leadingSpaceOnFirst = options?.leadingSpaceOnFirst ?? false;
  return words.map((word, idx) => {
    const trimmed = word.text.trim();
    const needsSpace = idx > 0 || leadingSpaceOnFirst;
    return {
      text: needsSpace ? ` ${trimmed}` : trimmed,
      startMs: word.startMs,
      endMs: word.endMs,
      timestampMs: Math.round((word.startMs + word.endMs) / 2),
      confidence: word.confidence,
    };
  });
}

/**
 * Guarantees token 0 has no leading whitespace and every token at index > 0
 * begins with a single leading space so `@remotion/captions` never concatenates
 * adjacent words ("HelloWorld") or misses silence-break boundaries.
 */
export function ensureLeadingSpaces(captions: ReadonlyArray<Caption>): Caption[] {
  return captions.map((cap, idx) => {
    const trimmed = cap.text.trimStart();
    if (!trimmed) {
      return { ...cap };
    }
    return {
      ...cap,
      text: idx === 0 ? trimmed : ` ${trimmed}`,
    };
  });
}

export function mergeCaptionSequences(
  sequences: ReadonlyArray<ReadonlyArray<Caption>>,
): Caption[] {
  return ensureLeadingSpaces(sequences.flatMap((seq) => seq));
}
