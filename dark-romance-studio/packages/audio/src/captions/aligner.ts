import type { LanguageCode } from "@dark-romance-studio/core";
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

function normalizeMatchKey(token: string): string {
  return token
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function charSimilarity(a: string, b: string): number {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  const dp = new Uint16Array((m + 1) * (n + 1));
  for (let i = 0; i <= m; i += 1) dp[i * (n + 1)] = i;
  for (let j = 0; j <= n; j += 1) dp[j] = j;
  for (let i = 1; i <= m; i += 1) {
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const del = dp[(i - 1) * (n + 1) + j]! + 1;
      const ins = dp[i * (n + 1) + (j - 1)]! + 1;
      const sub = dp[(i - 1) * (n + 1) + (j - 1)]! + cost;
      dp[i * (n + 1) + j] = Math.min(del, ins, sub);
    }
  }
  const dist = dp[m * (n + 1) + n]!;
  return 1 - dist / Math.max(m, n);
}

/**
 * Locks displayed caption text STRICTLY to the canonical script (`subtitle_text`)
 * while borrowing monotonic word-level timestamps from Whisper ASR via DP alignment
 * (handling phonetic typos like "Comchatka" -> "Kamchatka", "Oriole" -> "Oryol",
 * "Togo" -> "Tōgō", and split proper nouns like "Rozhest" + "vensky" -> "Rozhestvensky").
 */
export function alignScriptWordsToAsrTimings(
  scriptText: string,
  asrWords: ReadonlyArray<WordTiming>,
  startMs: number,
  endMs: number,
  language: LanguageCode,
): WordTiming[] {
  const cleaned = normalizeDialogueText(scriptText, { target: "subtitle", language });
  if (!cleaned) {
    return [];
  }
  const scriptTokens = cleaned.split(/\s+/).filter(Boolean);
  if (scriptTokens.length === 0) {
    return [];
  }
  if (asrWords.length === 0) {
    return proportionalAlignText(scriptText, startMs, endMs, language);
  }

  const m = scriptTokens.length;
  const n = asrWords.length;
  const sKeys = scriptTokens.map(normalizeMatchKey);
  const aKeys = asrWords.map((w) => normalizeMatchKey(w.text));

  // DP allowing 1:1 match/sub, 1:2 merged-ASR (split proper noun), skip script, skip ASR.
  const NEG_INF = -1e9;
  const dp = new Float64Array((m + 1) * (n + 1)).fill(NEG_INF);
  // backtrack op codes: 1 = 1:1 match, 2 = skip script (del), 3 = skip asr (ins), 4 = 1:2 (script[i] covers asr[j..j+1])
  const bt = new Uint8Array((m + 1) * (n + 1));
  const idx = (i: number, j: number) => i * (n + 1) + j;

  dp[idx(0, 0)] = 0;
  for (let i = 1; i <= m; i += 1) {
    dp[idx(i, 0)] = dp[idx(i - 1, 0)]! - 0.5;
    bt[idx(i, 0)] = 2;
  }
  for (let j = 1; j <= n; j += 1) {
    dp[idx(0, j)] = dp[idx(0, j - 1)]! - 0.45;
    bt[idx(0, j)] = 3;
  }

  for (let i = 1; i <= m; i += 1) {
    const sk = sKeys[i - 1]!;
    for (let j = 1; j <= n; j += 1) {
      const ak = aKeys[j - 1]!;
      const sim1 = charSimilarity(sk, ak);
      const subScore = sim1 >= 0.4 ? sim1 * 2.0 : -0.35;

      let best = dp[idx(i - 1, j - 1)]! + subScore;
      let op = 1;

      const delScore = dp[idx(i - 1, j)]! - 0.5;
      if (delScore > best) {
        best = delScore;
        op = 2;
      }

      const insScore = dp[idx(i, j - 1)]! - 0.45;
      if (insScore > best) {
        best = insScore;
        op = 3;
      }

      if (j >= 2) {
        const mergedKey = `${aKeys[j - 2]!}${ak}`;
        const sim2 = charSimilarity(sk, mergedKey);
        if (sim2 >= 0.72) {
          const mergeScore = dp[idx(i - 1, j - 2)]! + sim2 * 2.4 - 0.1;
          if (mergeScore > best) {
            best = mergeScore;
            op = 4;
          }
        }
      }

      dp[idx(i, j)] = best;
      bt[idx(i, j)] = op;
    }
  }

  // Backtrack matched timestamp spans for each script token.
  const matched: Array<{ startMs: number; endMs: number; confidence: number | null } | null> =
    new Array(m).fill(null);

  let ci = m;
  let cj = n;
  while (ci > 0 || cj > 0) {
    const op = bt[idx(ci, cj)];
    if (op === 1 && ci > 0 && cj > 0) {
      const w = asrWords[cj - 1]!;
      matched[ci - 1] = {
        startMs: w.startMs,
        endMs: Math.max(w.startMs, w.endMs),
        confidence: w.confidence,
      };
      ci -= 1;
      cj -= 1;
    } else if (op === 4 && ci > 0 && cj >= 2) {
      const w1 = asrWords[cj - 2]!;
      const w2 = asrWords[cj - 1]!;
      matched[ci - 1] = {
        startMs: w1.startMs,
        endMs: Math.max(w1.startMs, w2.endMs),
        confidence:
          w1.confidence !== null && w2.confidence !== null
            ? Math.min(w1.confidence, w2.confidence)
            : w1.confidence ?? w2.confidence,
      };
      ci -= 1;
      cj -= 2;
    } else if (op === 2 && ci > 0) {
      ci -= 1;
    } else if (cj > 0) {
      cj -= 1;
    } else {
      break;
    }
  }

  // Interpolate any unmatched runs proportionally between anchored neighbors.
  const clampedStart = Math.max(0, Math.round(startMs));
  const clampedEnd = Math.max(clampedStart + m, Math.round(endMs));
  const result: WordTiming[] = new Array(m);

  let i = 0;
  while (i < m) {
    if (matched[i] !== null) {
      const span = matched[i]!;
      const s = Math.max(clampedStart, Math.min(clampedEnd, Math.round(span.startMs)));
      const e = Math.max(s, Math.min(clampedEnd, Math.round(span.endMs)));
      result[i] = {
        text: scriptTokens[i]!,
        startMs: s,
        endMs: e,
        confidence: span.confidence,
      };
      i += 1;
    } else {
      const runStart = i;
      while (i < m && matched[i] === null) i += 1;
      const runEnd = i - 1;
      const prevEnd = runStart > 0 ? result[runStart - 1]!.endMs : clampedStart;
      const nextStart =
        runEnd + 1 < m && matched[runEnd + 1] !== null
          ? Math.max(prevEnd, Math.min(clampedEnd, Math.round(matched[runEnd + 1]!.startMs)))
          : clampedEnd;
      const runText = scriptTokens.slice(runStart, runEnd + 1).join(" ");
      const filled = proportionalAlignText(runText, prevEnd, Math.max(prevEnd + (runEnd - runStart + 1) * 20, nextStart), language);
      for (let k = runStart; k <= runEnd; k += 1) {
        const f = filled[k - runStart]!;
        result[k] = {
          text: scriptTokens[k]!,
          startMs: f.startMs,
          endMs: Math.max(f.startMs, f.endMs),
          confidence: null,
        };
      }
    }
  }

  // Enforce strict monotonic non-overlapping bounds inside [clampedStart, clampedEnd].
  let cursor = clampedStart;
  for (let k = 0; k < m; k += 1) {
    const cur = result[k]!;
    const s = Math.max(cursor, Math.min(clampedEnd, cur.startMs));
    const e = Math.max(s, Math.min(clampedEnd, cur.endMs));
    result[k] = { ...cur, startMs: s, endMs: e };
    cursor = e;
  }

  return result;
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
