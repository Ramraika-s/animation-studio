import { alignScriptWordsToAsrTimings, type WordTiming } from "../captions/aligner.js";
import type { ResolvedVoiceLine } from "./router.js";

export interface ThoughtChunkOptions {
  /** Minimum sentences/lines target per chunk when contiguous (default 2). */
  minLines?: number;
  /** Maximum consecutive lines per chunk (default 4). */
  maxLines?: number;
  /** Target max spoken duration in seconds (default 18). */
  maxDurationSec?: number;
  /** Estimated words per minute if line WPM is absent (default 155). */
  defaultWpm?: number;
  /** Break chunk before any line following a pause >= this threshold (default 900 ms = mid-roll). */
  breakPauseThresholdMs?: number;
}

export interface ThoughtChunk {
  chunk_id: string;
  character_id: string;
  engine: ResolvedVoiceLine["engine"];
  language: ResolvedVoiceLine["language"];
  voice_id: string;
  line_ids: string[];
  lines: ResolvedVoiceLine[];
  tts_text: string;
  subtitle_text: string;
  estimated_duration_sec: number;
}

function estimateLineDurationSec(line: ResolvedVoiceLine, defaultWpm: number): number {
  const words = line.subtitleText.trim().split(/\s+/).filter(Boolean).length;
  const effectiveWpm = Math.max(80, defaultWpm * (line.speed || 1));
  const speechSec = words > 0 ? (words / effectiveWpm) * 60 : 0.6;
  return Number((speechSec + Math.max(0, line.pauseAfterMs) / 1000).toFixed(3));
}

/**
 * Groups 2-4 consecutive same-speaker, same-engine, same-language lines into 8-18s
 * emotional thought-chunks so TTS avoids stiff single-sentence news-anchor cadence.
 * Always isolates human drop-ins and breaks cleanly on speaker changes or mid-roll breathers.
 */
export function groupLinesIntoThoughtChunks(
  resolvedLines: ReadonlyArray<ResolvedVoiceLine>,
  options: ThoughtChunkOptions = {},
): ThoughtChunk[] {
  const maxLines = Math.max(1, options.maxLines ?? 4);
  const maxDurationSec = Math.max(4, options.maxDurationSec ?? 18);
  const defaultWpm = options.defaultWpm ?? 155;
  const breakPauseThresholdMs = options.breakPauseThresholdMs ?? 900;

  const chunks: ThoughtChunk[] = [];
  let current: ResolvedVoiceLine[] = [];
  let currentDurSec = 0;

  const flush = () => {
    if (current.length === 0) return;
    const first = current[0]!;
    chunks.push({
      chunk_id: `chunk_${String(chunks.length + 1).padStart(3, "0")}`,
      character_id: first.characterId,
      engine: first.engine,
      language: first.language,
      voice_id: first.voiceId,
      line_ids: current.map((l) => l.lineId),
      lines: [...current],
      tts_text: current.map((l) => l.ttsText.trim()).filter(Boolean).join(" "),
      subtitle_text: current.map((l) => l.subtitleText.trim()).filter(Boolean).join(" "),
      estimated_duration_sec: Number(currentDurSec.toFixed(3)),
    });
    current = [];
    currentDurSec = 0;
  };

  for (const line of resolvedLines) {
    const lineDur = estimateLineDurationSec(line, defaultWpm);

    if (line.source === "human_drop_in") {
      flush();
      current.push(line);
      currentDurSec = lineDur;
      flush();
      continue;
    }

    if (current.length > 0) {
      const prev = current[current.length - 1]!;
      const sameVoice =
        prev.source !== "human_drop_in" &&
        prev.characterId === line.characterId &&
        prev.engine === line.engine &&
        prev.language === line.language &&
        prev.voiceId === line.voiceId;
      const exceedsLines = current.length >= maxLines;
      const exceedsDuration = currentDurSec + lineDur > maxDurationSec;
      const midRollBreak = prev.pauseAfterMs >= breakPauseThresholdMs;

      if (!sameVoice || exceedsLines || exceedsDuration || midRollBreak) {
        flush();
      }
    }

    current.push(line);
    currentDurSec += lineDur;
  }

  flush();
  return chunks;
}

export interface SplitLineTimingResult {
  line_id: string;
  subtitle_text: string;
  start_ms: number;
  end_ms: number;
  words: WordTiming[];
}

/**
 * Aligns ASR word timestamps strictly to each line's canonical `subtitle_text` spelling
 * and splits a synthesized thought-chunk back into per-line word timing windows.
 */
export function splitChunkTimingsToLines(
  chunk: ThoughtChunk,
  asrWords: ReadonlyArray<WordTiming>,
): SplitLineTimingResult[] {
  const fallbackStart = asrWords[0]?.startMs ?? 0;
  const fallbackEnd =
    asrWords[asrWords.length - 1]?.endMs ??
    Math.max(fallbackStart + 100, Math.round(chunk.estimated_duration_sec * 1000));
  const aligned = alignScriptWordsToAsrTimings(
    chunk.subtitle_text,
    asrWords,
    fallbackStart,
    fallbackEnd,
    chunk.language,
  );
  const results: SplitLineTimingResult[] = [];
  let cursor = 0;

  for (const line of chunk.lines) {
    const lineTokens = line.subtitleText.trim().split(/\s+/).filter(Boolean);
    const count = lineTokens.length;
    const slice = aligned.slice(cursor, cursor + count);
    cursor += count;

    const startMs = slice[0]?.startMs ?? (results[results.length - 1]?.end_ms ?? 0);
    const endMs = slice[slice.length - 1]?.endMs ?? startMs;
    results.push({
      line_id: line.lineId,
      subtitle_text: line.subtitleText,
      start_ms: startMs,
      end_ms: Math.max(startMs, endMs),
      words: slice,
    });
  }

  return results;
}
