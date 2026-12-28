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
  license: "Apache-2.0" | "MIT" | "Indic-Open-Model-1.0";
  supportsEmotionTags: boolean;
  supportsCloning: boolean;
  supportsTwoSpeaker: boolean;
  repoId: string;
  repoUrl: string;
  gated: boolean;
  sampleRateHz: number;
  requiredAttribution?: string;
}

export const VOICE_ENGINE_METADATA: Record<ApprovedVoiceEngine, VoiceEngineMetadata> = {
  voxcpm2: {
    engine: "voxcpm2",
    model: "VoxCPM2 2B",
    provider: "OpenBMB",
    license: "Apache-2.0",
    supportsEmotionTags: true,
    supportsCloning: true,
    supportsTwoSpeaker: false,
    repoId: "openbmb/VoxCPM2",
    repoUrl: "https://huggingface.co/openbmb/VoxCPM2",
    gated: false,
    sampleRateHz: 48000,
  },
  qwen3_tts: {
    engine: "qwen3_tts",
    model: "Qwen3-TTS 1.7B",
    provider: "Alibaba Qwen",
    license: "Apache-2.0",
    supportsEmotionTags: true,
    supportsCloning: true,
    supportsTwoSpeaker: false,
    repoId: "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign",
    repoUrl: "https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign",
    gated: false,
    sampleRateHz: 48000,
  },
  dia_1_6b: {
    engine: "dia_1_6b",
    model: "Dia 1.6B",
    provider: "Nari Labs",
    license: "Apache-2.0",
    supportsEmotionTags: true,
    supportsCloning: true,
    supportsTwoSpeaker: true,
    repoId: "nari-labs/dia",
    repoUrl: "https://huggingface.co/nari-labs/dia",
    gated: false,
    sampleRateHz: 48000,
  },
  orpheus_3b: {
    engine: "orpheus_3b",
    model: "Orpheus 3B",
    provider: "Canopy Labs",
    license: "Apache-2.0",
    supportsEmotionTags: true,
    supportsCloning: false,
    supportsTwoSpeaker: false,
    repoId: "canopylabs/orpheus-3b-0.1-ft",
    repoUrl: "https://huggingface.co/canopylabs/orpheus-3b-0.1-ft",
    gated: true,
    sampleRateHz: 24000,
  },
  indic_parler_tts: {
    engine: "indic_parler_tts",
    model: "Indic Parler-TTS",
    provider: "AI4Bharat",
    license: "Apache-2.0",
    supportsEmotionTags: false,
    supportsCloning: false,
    supportsTwoSpeaker: false,
    repoId: "ai4bharat/indic-parler-tts",
    repoUrl: "https://huggingface.co/ai4bharat/indic-parler-tts",
    gated: false,
    sampleRateHz: 44100,
  },
  indic_speak: {
    engine: "indic_speak",
    model: "Indic-Speak",
    provider: "Bodhan AI / AI4Bharat",
    license: "Indic-Open-Model-1.0",
    supportsEmotionTags: false,
    supportsCloning: false,
    supportsTwoSpeaker: false,
    repoId: "bodhan-ai/indic-speak",
    repoUrl: "https://huggingface.co/bodhan-ai/indic-speak",
    gated: true,
    sampleRateHz: 24000,
    requiredAttribution: "Built with Indic-Speak from Bodhan AI / AI4Bharat.",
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
  // Keep ZWJ/ZWNJ for Devanagari correctness; strip only BOM / zero-width space (\u200B, \uFEFF).
  let cleaned = text.replace(/[\u200B\uFEFF]/g, "").replace(/\r\n?/g, "\n");

  const keepSupportedInlineTags =
    options.target === "tts" &&
    options.engine !== undefined &&
    VOICE_ENGINE_METADATA[options.engine].supportsEmotionTags;

  if (keepSupportedInlineTags) {
    cleaned = cleaned.replace(INLINE_TAG_REGEX, (_full, inner: string) => {
      const normalized = inner.trim().toLowerCase();
      if (options.engine === "dia_1_6b" && /^s[12]$/.test(normalized)) {
        return `[${normalized.toUpperCase()}]`;
      }
      if (SUPPORTED_TAG_SET.has(normalized)) {
        return options.engine === "dia_1_6b" ? `(${normalized})` : `[${normalized}]`;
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
