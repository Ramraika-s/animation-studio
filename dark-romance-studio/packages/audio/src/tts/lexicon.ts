import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { LanguageCodeSchema, type LanguageCode } from "@dark-romance-studio/core";
import { z } from "zod";

export const PronunciationLexiconEntrySchema = z.strictObject({
  term: z.string().min(1),
  tts_hint: z.string().min(1),
  subtitle_canonical: z.string().min(1).optional(),
  languages: z.array(LanguageCodeSchema).optional(),
  case_sensitive: z.boolean().default(false),
  notes: z.string().optional(),
});
export type PronunciationLexiconEntry = z.infer<typeof PronunciationLexiconEntrySchema>;

export const PronunciationLexiconSchema = z.strictObject({
  schema_version: z.literal("2.0.0"),
  entries: z.array(PronunciationLexiconEntrySchema),
});
export type PronunciationLexicon = z.infer<typeof PronunciationLexiconSchema>;

export function loadPronunciationLexicon(filePath: string): PronunciationLexicon {
  const abs = resolve(filePath);
  if (!existsSync(abs)) {
    throw new Error(`Pronunciation lexicon file not found: ${abs}`);
  }
  const raw = JSON.parse(readFileSync(abs, "utf8")) as unknown;
  return PronunciationLexiconSchema.parse(raw);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface DualFieldLexiconResult {
  ttsText: string;
  subtitleText: string;
  appliedTerms: string[];
}

/**
 * Produces dual-field text from a studio `pronunciation_lexicon.json`:
 *   - `ttsText`: phonetic stress / Devanagari hints fed strictly to TTS engines.
 *   - `subtitleText`: canonical English or Romanized Hinglish display text for `.srt`.
 */
export function applyPronunciationLexicon(
  text: string,
  lexicon: PronunciationLexicon | undefined,
  language: LanguageCode,
): DualFieldLexiconResult {
  if (!lexicon || lexicon.entries.length === 0) {
    return { ttsText: text, subtitleText: text, appliedTerms: [] };
  }

  let ttsText = text;
  let subtitleText = text;
  const appliedTerms: string[] = [];

  // Longest terms first so multi-word phrases override shorter substrings cleanly.
  const ordered = [...lexicon.entries].sort((a, b) => b.term.length - a.term.length);

  for (const entry of ordered) {
    if (entry.languages && entry.languages.length > 0 && !entry.languages.includes(language)) {
      continue;
    }
    const flags = entry.case_sensitive ? "gu" : "giu";
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(entry.term)}(?![\\p{L}\\p{N}])`, flags);
    if (pattern.test(ttsText)) {
      appliedTerms.push(entry.term);
      ttsText = ttsText.replace(pattern, () => entry.tts_hint);
      if (entry.subtitle_canonical) {
        subtitleText = subtitleText.replace(pattern, () => entry.subtitle_canonical!);
      }
    }
  }

  return { ttsText, subtitleText, appliedTerms };
}
