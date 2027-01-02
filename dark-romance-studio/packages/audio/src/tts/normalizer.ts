import {
  MAYA2_MIMI_ATTRIBUTION,
  type ApprovedVoiceEngine,
  type LanguageCode,
} from "@dark-romance-studio/core";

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
  supportsCloning: boolean;
  repoId: string;
  repoUrl: string;
  kaggleDatasetRef: string;
  mountPath: string;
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
    repoId: "openbmb/VoxCPM2",
    repoUrl: "https://huggingface.co/openbmb/VoxCPM2",
    kaggleDatasetRef: "shivamramraika/voxcpm2-weights",
    mountPath: "/kaggle/input/voxcpm2-weights",
    sampleRateHz: 48000,
  },
  maya2_native: {
    engine: "maya2_native",
    model: "Maya 2 Native",
    provider: "Maya Research",
    license: "Apache-2.0",
    supportsEmotionTags: true,
    supportsCloning: true,
    repoId: "maya-research/maya2-native",
    repoUrl: "https://huggingface.co/maya-research/maya2-native",
    kaggleDatasetRef: "shivamramraika/maya2-native-weights",
    mountPath: "/kaggle/input/maya2-native-weights",
    sampleRateHz: 24000,
    requiredAttribution: MAYA2_MIMI_ATTRIBUTION,
  },
};

const INLINE_TAG_REGEX = /\[([^\[\]]+)\]/g;
const SUPPORTED_TAG_SET = new Set<string>(SUPPORTED_EMOTION_TAGS);

const EN_ONES = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
  "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
] as const;
const EN_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"] as const;
const EN_MONTHS = [
  "", "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

const HI_ROMAN_0_99 = [
  "shunya", "ek", "do", "teen", "chaar", "paanch", "chhah", "saat", "aath", "nau",
  "das", "gyarah", "barah", "terah", "chaudah", "pandrah", "solah", "satrah", "atharah", "unnees",
  "bees", "ikkees", "baees", "teees", "chaubees", "pachchees", "chhabbees", "sattaees", "atthaees", "untees",
  "tees", "ikattees", "battees", "taintees", "chauntees", "paintees", "chhattees", "saintees", "adtees", "untaalees",
  "chaalees", "iktaalees", "bayaalees", "taintaalees", "chauvaalees", "paintaalees", "chhiyaalees", "saintaalees", "adtaalees", "unchaas",
  "pachaas", "ikyaavan", "baavan", "tirpan", "chauvan", "pachpan", "chhappan", "sattaavan", "atthaavan", "unsath",
  "saath", "iksath", "baasath", "tirsath", "chaunsath", "painsath", "chhiyasath", "sadsath", "adsath", "unhattar",
  "sattar", "ikhattar", "bahattar", "tihattar", "chauhattar", "pachhattar", "chhihattar", "sathattar", "athhattar", "unaasi",
  "assi", "ikyaasi", "bayaasi", "tiraasi", "chauraasi", "pachaasi", "chhiyaasi", "sataasi", "athaasi", "navaasi",
  "nabbe", "ikyaanave", "baanave", "tiraanave", "chauraanave", "pachaanave", "chhiyaanave", "sataanave", "athaanave", "ninyaanave",
] as const;

const HI_MONTHS = [
  "", "Janvari", "Farvari", "March", "April", "Mai", "June",
  "July", "August", "Sitambar", "Aktubar", "Navambar", "Disambar",
] as const;

const EN_ORDINALS = new Map<number, string>([
  [1, "first"], [2, "second"], [3, "third"], [4, "fourth"], [5, "fifth"],
  [6, "sixth"], [7, "seventh"], [8, "eighth"], [9, "ninth"], [10, "tenth"],
  [11, "eleventh"], [12, "twelfth"], [13, "thirteenth"], [20, "twentieth"], [30, "thirtieth"],
]);

function intToEnglishWords(n: number): string {
  if (!Number.isFinite(n) || n < 0) return String(n);
  const num = Math.floor(n);
  if (num < 20) return EN_ONES[num]!;
  if (num < 100) {
    const tens = EN_TENS[Math.floor(num / 10)]!;
    const rem = num % 10;
    return rem ? `${tens} ${EN_ONES[rem]!}` : tens;
  }
  if (num < 1000) {
    const hundreds = Math.floor(num / 100);
    const rem = num % 100;
    return rem ? `${EN_ONES[hundreds]!} hundred ${intToEnglishWords(rem)}` : `${EN_ONES[hundreds]!} hundred`;
  }
  if (num < 1_000_000) {
    const thousands = Math.floor(num / 1000);
    const rem = num % 1000;
    return rem ? `${intToEnglishWords(thousands)} thousand ${intToEnglishWords(rem)}` : `${intToEnglishWords(thousands)} thousand`;
  }
  if (num < 1_000_000_000) {
    const millions = Math.floor(num / 1_000_000);
    const rem = num % 1_000_000;
    return rem ? `${intToEnglishWords(millions)} million ${intToEnglishWords(rem)}` : `${intToEnglishWords(millions)} million`;
  }
  return String(num).split("").map((d) => EN_ONES[Number(d)]!).join(" ");
}

function intToRomanHindiWords(n: number): string {
  if (!Number.isFinite(n) || n < 0) return String(n);
  const num = Math.floor(n);
  if (num < 100) return HI_ROMAN_0_99[num]!;
  if (num < 1000) {
    const hundreds = Math.floor(num / 100);
    const rem = num % 100;
    return rem ? `${HI_ROMAN_0_99[hundreds]!} sau ${intToRomanHindiWords(rem)}` : `${HI_ROMAN_0_99[hundreds]!} sau`;
  }
  if (num < 100_000) {
    const thousands = Math.floor(num / 1000);
    const rem = num % 1000;
    return rem ? `${intToRomanHindiWords(thousands)} hazaar ${intToRomanHindiWords(rem)}` : `${intToRomanHindiWords(thousands)} hazaar`;
  }
  if (num < 10_000_000) {
    const lakhs = Math.floor(num / 100_000);
    const rem = num % 100_000;
    return rem ? `${intToRomanHindiWords(lakhs)} lakh ${intToRomanHindiWords(rem)}` : `${intToRomanHindiWords(lakhs)} lakh`;
  }
  const crores = Math.floor(num / 10_000_000);
  const rem = num % 10_000_000;
  return rem ? `${intToRomanHindiWords(crores)} crore ${intToRomanHindiWords(rem)}` : `${intToRomanHindiWords(crores)} crore`;
}

function numberStringToSpoken(raw: string, language: LanguageCode): string {
  const clean = raw.replace(/,/g, "");
  const isIndic = language === "hi" || language === "hinglish";
  const toInt = (v: number) => (isIndic ? intToRomanHindiWords(v) : intToEnglishWords(v));
  const dotWord = isIndic ? "dashamlav" : "point";
  const digits = clean.split(".");
  if (digits.length === 2) {
    const intPart = toInt(Number(digits[0]));
    const fracPart = digits[1]!
      .split("")
      .map((d) => (isIndic ? HI_ROMAN_0_99[Number(d)]! : EN_ONES[Number(d)]!))
      .join(" ");
    return `${intPart} ${dotWord} ${fracPart}`;
  }
  return toInt(Number(clean));
}

function normalizeTextSegmentForMaya2Native(segment: string, language: LanguageCode): string {
  const isIndic = language === "hi" || language === "hinglish";
  let out = segment;

  // 1. URLs -> spoken words
  out = out.replace(/\b(?:https?:\/\/|www\.)[^\s]+/gi, (url) => {
    const stripped = url.replace(/^https?:\/\//i, "");
    return stripped
      .replace(/\./g, " dot ")
      .replace(/\//g, " slash ")
      .replace(/-/g, " dash ")
      .replace(/_/g, " underscore ")
      .replace(/\?/g, " question mark ")
      .replace(/&/g, " and ")
      .replace(/=/g, " equals ")
      .replace(/@/g, " at ")
      .replace(/\s+/g, " ")
      .trim();
  });

  // 2. ISO dates (YYYY-MM-DD)
  out = out.replace(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, (full, y: string, m: string, d: string) => {
    const monthIdx = Number(m);
    const dayNum = Number(d);
    if (monthIdx < 1 || monthIdx > 12 || dayNum < 1 || dayNum > 31) return full;
    const monthName = isIndic ? HI_MONTHS[monthIdx]! : EN_MONTHS[monthIdx]!;
    return `${numberStringToSpoken(String(dayNum), language)} ${monthName} ${numberStringToSpoken(y, language)}`;
  });

  // 3. Slash/dash dates (DD/MM/YYYY or DD-MM-YYYY)
  out = out.replace(/\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})\b/g, (full, d: string, m: string, y: string) => {
    const monthIdx = Number(m);
    const dayNum = Number(d);
    if (monthIdx < 1 || monthIdx > 12 || dayNum < 1 || dayNum > 31) return full;
    const monthName = isIndic ? HI_MONTHS[monthIdx]! : EN_MONTHS[monthIdx]!;
    return `${numberStringToSpoken(String(dayNum), language)} ${monthName} ${numberStringToSpoken(y, language)}`;
  });

  // 4. Currencies (₹, Rs., INR, $, €, £)
  out = out.replace(
    /(?:₹|\bRs\.?\s*|\bINR\s*)(\d[\d,]*(?:\.\d+)?)/gi,
    (_m, amount: string) => {
      const spoken = numberStringToSpoken(amount, language);
      const unit = isIndic ? "rupaye" : Number(amount.replace(/,/g, "")) === 1 ? "rupee" : "rupees";
      return `${spoken} ${unit}`;
    },
  );
  out = out.replace(/\$(\d[\d,]*(?:\.\d+)?)/g, (_m, amount: string) => {
    const spoken = numberStringToSpoken(amount, language);
    const unit = Number(amount.replace(/,/g, "")) === 1 ? "dollar" : "dollars";
    return `${spoken} ${unit}`;
  });
  out = out.replace(/€(\d[\d,]*(?:\.\d+)?)/g, (_m, amount: string) => {
    const spoken = numberStringToSpoken(amount, language);
    const unit = Number(amount.replace(/,/g, "")) === 1 ? "euro" : "euros";
    return `${spoken} ${unit}`;
  });
  out = out.replace(/£(\d[\d,]*(?:\.\d+)?)/g, (_m, amount: string) => {
    const spoken = numberStringToSpoken(amount, language);
    const unit = Number(amount.replace(/,/g, "")) === 1 ? "pound" : "pounds";
    return `${spoken} ${unit}`;
  });

  // 5. Temperatures & common symbols
  out = out.replace(/(\d[\d,]*(?:\.\d+)?)\s*°\s*C\b/g, (_m, v: string) => `${numberStringToSpoken(v, language)} degrees Celsius`);
  out = out.replace(/(\d[\d,]*(?:\.\d+)?)\s*°\s*F\b/g, (_m, v: string) => `${numberStringToSpoken(v, language)} degrees Fahrenheit`);
  out = out.replace(/(\d[\d,]*(?:\.\d+)?)\s*%/g, (_m, v: string) => `${numberStringToSpoken(v, language)} ${isIndic ? "pratishat" : "percent"}`);
  out = out.replace(/%/g, isIndic ? " pratishat " : " percent ");
  out = out.replace(/&/g, isIndic ? " aur " : " and ");
  out = out.replace(/\+/g, " plus ");
  out = out.replace(/=/g, " equals ");
  out = out.replace(/@/g, " at ");
  out = out.replace(/#/g, " number ");

  // 6. Ordinals (1st, 2nd, 3rd, 4th...)
  out = out.replace(/\b(\d+)(?:st|nd|rd|th)\b/gi, (full, numStr: string) => {
    if (isIndic) return numberStringToSpoken(numStr, language);
    const n = Number(numStr);
    return EN_ORDINALS.get(n) ?? `${intToEnglishWords(n)}th`;
  });

  // 7. Standalone numbers (comma-grouped integers & decimals)
  out = out.replace(/\b\d[\d,]*(?:\.\d+)?\b/g, (numStr) => numberStringToSpoken(numStr, language));

  return out;
}

/**
 * Mandatory spoken-word text normalization for Maya 2 Native.
 * Converts numbers, dates, currencies (`₹500` -> `paanch sau rupaye` / `five hundred rupees`),
 * symbols, and URLs to spoken words while preserving inline `[emotion]` tags intact.
 */
export function normalizeTextForMaya2Native(text: string, language: LanguageCode): string {
  const parts: string[] = [];
  let cursor = 0;
  for (const match of text.matchAll(INLINE_TAG_REGEX)) {
    const idx = match.index ?? 0;
    if (idx > cursor) {
      parts.push(normalizeTextSegmentForMaya2Native(text.slice(cursor, idx), language));
    }
    parts.push(match[0]);
    cursor = idx + match[0].length;
  }
  if (cursor < text.length) {
    parts.push(normalizeTextSegmentForMaya2Native(text.slice(cursor), language));
  }
  return parts
    .join("")
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;!?।॥])/g, "$1")
    .trim();
}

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
  target: "tts" | "subtitle";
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
      if (SUPPORTED_TAG_SET.has(normalized)) {
        return `[${normalized}]`;
      }
      return " ";
    });
  } else {
    cleaned = cleaned.replace(INLINE_TAG_REGEX, " ");
  }

  if (options.target === "tts" && options.engine === "maya2_native") {
    cleaned = normalizeTextForMaya2Native(cleaned, options.language);
  }

  // Collapse repeated whitespace and clean spacing before punctuation.
  cleaned = cleaned
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;!?।॥])/g, "$1")
    .trim();

  return cleaned;
}
