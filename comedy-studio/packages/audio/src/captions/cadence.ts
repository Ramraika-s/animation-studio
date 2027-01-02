import { z } from "zod";
import type { WordTiming } from "./aligner.js";

export const SpeechIntervalSchema = z.strictObject({
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
  wordCount: z.number().int().positive().default(1),
  intensity: z.number().min(0).max(1).default(0.8),
});
export type SpeechInterval = z.infer<typeof SpeechIntervalSchema>;

/**
 * Derives clean speech-activity intervals directly from faster-whisper word timestamps
 * to drive pose-swap/head-bob speaking cadence in Remotion.
 */
export function buildSpeechIntervalsFromWords(
  words: ReadonlyArray<WordTiming>,
  options: { pauseThresholdMs?: number; minIntervalMs?: number } = {},
): SpeechInterval[] {
  if (words.length === 0) return [];
  const pauseThresholdMs = Math.max(0, options.pauseThresholdMs ?? 180);
  const minIntervalMs = Math.max(10, options.minIntervalMs ?? 80);

  const sorted = [...words].sort((a, b) => a.startMs - b.startMs);
  const intervals: SpeechInterval[] = [];

  let curStart = sorted[0]!.startMs;
  let curEnd = Math.max(curStart + minIntervalMs, sorted[0]!.endMs);
  let curWords = 1;
  let confSum = sorted[0]!.confidence ?? 0.85;

  for (let i = 1; i < sorted.length; i += 1) {
    const w = sorted[i]!;
    const gap = w.startMs - curEnd;
    if (gap <= pauseThresholdMs) {
      curEnd = Math.max(curEnd, w.endMs);
      curWords += 1;
      confSum += w.confidence ?? 0.85;
    } else {
      const avgConf = confSum / curWords;
      intervals.push({
        startMs: Math.round(curStart),
        endMs: Math.round(curEnd),
        wordCount: curWords,
        intensity: Number(Math.min(1, Math.max(0.45, avgConf)).toFixed(2)),
      });
      curStart = w.startMs;
      curEnd = Math.max(curStart + minIntervalMs, w.endMs);
      curWords = 1;
      confSum = w.confidence ?? 0.85;
    }
  }

  const avgConf = confSum / curWords;
  intervals.push({
    startMs: Math.round(curStart),
    endMs: Math.round(curEnd),
    wordCount: curWords,
    intensity: Number(Math.min(1, Math.max(0.45, avgConf)).toFixed(2)),
  });

  return intervals;
}
