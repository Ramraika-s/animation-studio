import type { ApprovedVoiceEngine, LanguageCode } from "@animation-studio/core";

export const SUPPORTED_EMOTION_TAGS = [
  "laughs",
  "sighs",
  "whispers",
  "chuckles",
  "gasps",
  "coughs",
  "giggles",
  "groans",
  "yawns",
  "snorts",
] as const;

export type SupportedEmotionTag = (typeof SUPPORTED_EMOTION_TAGS)[number];

export interface VoiceEngineMetadata {
  engine: ApprovedVoiceEngine;
  model: string;
  provider: string;
  license: "Apache-2.0" | "MIT";
  supportsEmotionTags: boolean;
}

export const VOICE_ENGINE_METADATA: Record<ApprovedVoiceEngine, VoiceEngineMetadata> = {
  maya2_native: {
    engine: "maya2_native",
    model: "Maya 2 Native (Maya3)",
    provider: "Maya Research",
    license: "Apache-2.0",
    supportsEmotionTags: true,
  },
  orpheus_3b: {
    engine: "orpheus_3b",
    model: "Orpheus 3B",
    provider: "Canopy Labs",
    license: "Apache-2.0",
    supportsEmotionTags: true,
  },
  chatterbox_multilingual: {
    engine: "chatterbox_multilingual",
    model: "Chatterbox Multilingual",
    provider: "Resemble AI",
    license: "MIT",
    supportsEmotionTags: false,
  },
  indic_f5: {
    engine: "indic_f5",
    model: "IndicF5",
    provider: "AI4Bharat",
    license: "MIT",
    supportsEmotionTags: false,
  },
  indic_parler_tts: {
    engine: "indic_parler_tts",
    model: "Indic Parler-TTS",
    provider: "AI4Bharat",
    license: "Apache-2.0",
    supportsEmotionTags: false,
  },
};

const INLINE_TAG_REGEX = /\[([^\[\]]+)\]/g;
const SUPPORTED_TAG_SET = new Set<string>(SUPPORTED_EMOTION_TAGS);

export function extractEmotionTags(text: string): string[] {
  const tags: string[] = [];
  for (const match of text.matchAll(INLINE_TAG_REGEX)) {
    const raw = match[1]?.trim().toLowerCase();
    if (raw) {
      tags.push(raw);
    }
  }
  return tags;
}

export interface NormalizeDialogueOptions {
  target: "tts" | "subtitle" | "rhubarb";
  engine?: ApprovedVoiceEngine;
  language: LanguageCode;
}

export function normalizeDialogueText(
  text: string,
  options: NormalizeDialogueOptions,
): string {
  // Remove invisible zero-width joiners/marks only when safe? Keep ZWJ/ZWNJ for Devanagari correctness,
  // strip only BOM / zero-width space (\u200B, \uFEFF).
  let cleaned = text.replace(/[\u200B\uFEFF]/g, "").replace(/\r\n?/g, "\n");

  const keepSupportedInlineTags =
    options.target === "tts" &&
    options.engine !== undefined &&
    VOICE_ENGINE_METADATA[options.engine].supportsEmotionTags;

  if (keepSupportedInlineTags) {
    cleaned = cleaned.replace(INLINE_TAG_REGEX, (_full, inner: string) => {
      const normalized = inner.trim().toLowerCase();
      if (SUPPORTED_TAG_SET.has(normalized)) {
        return `[${normalized}]`;
      }
      return " ";
    });
  } else {
    cleaned = cleaned.replace(INLINE_TAG_REGEX, " ");
  }

  // Collapse repeated whitespace and clean spacing before punctuation.
  cleaned = cleaned
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;!?।॥])/g, "$1")
    .trim();

  return cleaned;
}
