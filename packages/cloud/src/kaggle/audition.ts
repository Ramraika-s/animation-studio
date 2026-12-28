import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isBannedModelName } from "@animation-studio/core";
import { z } from "zod";

export const KAGGLE_AUDITION_HF_HOME = "/tmp/hf_cache" as const;

/**
 * Round 2 expressive commercial-safe (Apache-2.0 + MIT SNAC) audition roster
 * ordered so shared Llama+SNAC models run FIRST and `dia_1_6b` runs strictly LAST.
 */
export const APPROVED_AUDITION_MODELS = [
  {
    model_id: "maya1",
    display_name: "Maya1 3B",
    repo_id: "maya-research/maya1",
    license: "Apache-2.0",
    role: "Expressive English acting & natural-language Voice Design (Llama-3B + MIT SNAC 24 kHz)",
    supports_languages: ["en"],
    supports_two_speaker: false,
  },
  {
    model_id: "orpheus_3b",
    display_name: "Orpheus 3B",
    repo_id: "canopylabs/orpheus-3b-0.1-ft",
    license: "Apache-2.0",
    role: "Expressive English preset voices (zac, leo, tara) + inline tags",
    supports_languages: ["en"],
    supports_two_speaker: false,
  },
  {
    model_id: "svara_tts_v1",
    display_name: "Svara-TTS v1",
    repo_id: "kenpath/svara-tts-v1",
    license: "Apache-2.0",
    role: "Expressive Indian-English / Hinglish banter (Orpheus-style + MIT SNAC 24 kHz)",
    supports_languages: ["hi", "hinglish"],
    supports_two_speaker: false,
  },
  {
    model_id: "indic_parler_tts",
    display_name: "Indic Parler-TTS",
    repo_id: "ai4bharat/indic-parler-tts",
    license: "Apache-2.0",
    role: "Energetic Indian-English / Hinglish cast variety via expressive speaker captions",
    supports_languages: ["hi", "hinglish"],
    supports_two_speaker: false,
  },
  {
    model_id: "dia_1_6b",
    display_name: "Dia 1.6B",
    repo_id: "nari-labs/Dia-1.6B",
    license: "Apache-2.0",
    role: "2-speaker cold-open banter & confrontation skits (runs strictly LAST)",
    supports_languages: ["en"],
    supports_two_speaker: true,
  },
] as const;

export type ApprovedAuditionModelId = (typeof APPROVED_AUDITION_MODELS)[number]["model_id"];

const DISALLOWED_AUDITION_PATTERNS: ReadonlyArray<RegExp> = [
  /chatterbox/i,
  /(?:maya[\s._-]*2|maya[\s._-]*3)/i,
  /xtts/i,
  /voxtral/i,
  /dia[\s._-]*2/i,
  /fish[\s._-]*audio/i,
  /vibevoice/i,
  /higgs[\s._-]*tts/i,
  /mms[\s._-]*tts/i,
  /edge[\s._-]*tts/i,
  /kokoro/i,
];

export function assertAuditionModelAllowed(modelIdOrRepo: string): void {
  if (isBannedModelName(modelIdOrRepo)) {
    throw new Error(`Banned non-commercial model rejected from voice audition: "${modelIdOrRepo}"`);
  }
  for (const pat of DISALLOWED_AUDITION_PATTERNS) {
    if (pat.test(modelIdOrRepo)) {
      throw new Error(
        `Banned or skipped-by-default model rejected from voice audition: "${modelIdOrRepo}"`,
      );
    }
  }
}

export const AuditionModelSpecSchema = z
  .strictObject({
    model_id: z.enum([
      "maya1",
      "orpheus_3b",
      "svara_tts_v1",
      "indic_parler_tts",
      "dia_1_6b",
    ]),
    display_name: z.string().min(1),
    repo_id: z.string().min(1),
    license: z.literal("Apache-2.0"),
    role: z.string().min(1),
    supports_languages: z.array(z.enum(["en", "hi", "hinglish"])).min(1),
    supports_two_speaker: z.boolean().default(false),
  })
  .superRefine((m, ctx) => {
    for (const candidate of [m.model_id, m.display_name, m.repo_id]) {
      try {
        assertAuditionModelAllowed(candidate);
      } catch (err) {
        ctx.addIssue({
          code: "custom",
          path: ["model_id"],
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  });
export type AuditionModelSpec = z.infer<typeof AuditionModelSpecSchema>;

export const AuditionReelSchema = z.strictObject({
  reel_id: z.string().min(1),
  category: z.enum(["history", "comedy", "dark_romance"]),
  language: z.enum(["en", "hi", "hinglish"]),
  title: z.string().min(1),
  target_duration_sec: z.number().positive().max(60),
  two_speaker: z.boolean().default(false),
  voice_hint: z.string().min(1).optional(),
  voice_direction: z.string().min(1),
  tts_text: z.string().min(1),
  subtitle_text: z.string().min(1),
});
export type AuditionReel = z.infer<typeof AuditionReelSchema>;

export const AuditionQualityThresholdsSchema = z.strictObject({
  max_wer: z.number().min(0).max(1).default(0.18),
  max_retries: z.number().int().min(1).max(5).default(3),
  min_wpm: z.number().positive().default(95),
  max_wpm: z.number().positive().default(235),
  min_pitch_std_hz: z.number().nonnegative().default(12),
});
export type AuditionQualityThresholds = z.infer<typeof AuditionQualityThresholdsSchema>;

export const AuditionJobConfigSchema = z.strictObject({
  schema_version: z.literal("2.0.0"),
  job_id: z.string().min(1),
  hf_home: z.literal(KAGGLE_AUDITION_HF_HOME).default(KAGGLE_AUDITION_HF_HOME),
  isolate_subprocesses: z.literal(true).default(true),
  scrub_exported_audio: z.literal(true).default(true),
  sample_rate_hz: z.literal(48000).default(48000),
  max_wall_clock_sec: z.number().int().positive().max(5400).default(1500),
  quality_thresholds: AuditionQualityThresholdsSchema.default({
    max_wer: 0.18,
    max_retries: 2,
    min_wpm: 95,
    max_wpm: 235,
    min_pitch_std_hz: 12,
  }),
  models: z.array(AuditionModelSpecSchema).min(1),
  reels: z.array(AuditionReelSchema).min(1),
  created_at: z.iso.datetime(),
});
export type AuditionJobConfig = z.infer<typeof AuditionJobConfigSchema>;

export const ROUND2_AUDITION_REELS: readonly AuditionReel[] = [
  {
    reel_id: "history_buried_timeline",
    category: "history",
    language: "en",
    title: "Buried Timeline — Energetic Witty History + Deadpan Twist",
    target_duration_sec: 25,
    two_speaker: false,
    voice_hint: "zac",
    voice_direction:
      "30-year-old charismatic American male YouTube storyteller, energetic witty pacing, crisp studio mic, amused inflection with dry deadpan comedic drop.",
    tts_text:
      "In 1904, the Russian Navy sailed eighteen thousand miles to fight Japan. They brought defective binoculars, too much coal, and a wild rumor about torpedo boats. <chuckle> So naturally, they opened fire on British fishing trawlers. <sigh> Spoiler: the fish survived.",
    subtitle_text:
      "In 1904, the Russian Navy sailed eighteen thousand miles to fight Japan. They brought defective binoculars, too much coal, and a wild rumor about torpedo boats. So naturally, they opened fire on British fishing trawlers. Spoiler: the fish survived.",
  },
  {
    reel_id: "dark_romance_male_lead",
    category: "dark_romance",
    language: "en",
    title: "Midnight Alibi — Male Lead (Deep Controlled Baritone)",
    target_duration_sec: 20,
    two_speaker: false,
    voice_hint: "leo",
    voice_direction:
      "32-year-old male, deep controlled velvety baritone, slow deliberate noir pacing, dangerous quiet restraint, intimate close-mic studio voice.",
    tts_text:
      "You knew locking the penthouse door wouldn't stop me. <sigh> Look me in the eye and tell me you actually wanted to leave. You're shaking, little alibi... and it isn't from the rain.",
    subtitle_text:
      "You knew locking the penthouse door wouldn't stop me. Look me in the eye and tell me you actually wanted to leave. You're shaking, little alibi... and it isn't from the rain.",
  },
  {
    reel_id: "dark_romance_female_lead",
    category: "dark_romance",
    language: "en",
    title: "Midnight Alibi — Female Lead (Sharp Velvety Lead + Monologue)",
    target_duration_sec: 20,
    two_speaker: false,
    voice_hint: "tara",
    voice_direction:
      "26-year-old female, sharp velvety sultry alto, poised tension, close-mic breathy internal monologue shifting to defiant whisper.",
    tts_text:
      "<gasp> Don't step any closer. I shouldn't stay close enough to hear his heartbeat through the rain <sigh> ...and yet my hand never reaches for the handle.",
    subtitle_text:
      "Don't step any closer. I shouldn't stay close enough to hear his heartbeat through the rain ...and yet my hand never reaches for the handle.",
  },
  {
    reel_id: "comedy_zero_survival",
    category: "comedy",
    language: "hinglish",
    title: "Zero Survival Skills — Expressive Hinglish Comedy Banter",
    target_duration_sec: 25,
    two_speaker: false,
    voice_hint: "Hindi (Male)",
    voice_direction:
      "Rohit speaks quickly with lively, expressive comedic energy and crisp pronunciation in a very clear, close-sounding studio recording with no background noise.",
    tts_text:
      "Bhai, maine bola tha plan simple hai—bus train pakad ke Goa pahunch jayenge! Teen ghante baad hum galat platform pe chai pee rahe hain. Aur ek British tourist pooch raha hai, Excuse me mate, is this the express? Nahi sir, yeh life lesson hai! <happy>",
    subtitle_text:
      "Bhai, maine bola tha plan simple hai—bus train pakad ke Goa pahunch jayenge! Teen ghante baad hum galat platform pe chai pee rahe hain. Aur ek British tourist pooch raha hai, Excuse me mate, is this the express? Nahi sir, yeh life lesson hai!",
  },
  {
    reel_id: "two_speaker_skit_dia",
    category: "history",
    language: "en",
    title: "2-Speaker Skit — Cold Open Banter with Reactions",
    target_duration_sec: 25,
    two_speaker: true,
    voice_direction:
      "Snappy two-speaker back-and-forth cold open with natural (laughs) and (sighs) cues.",
    tts_text:
      "[S1] Admiral, we just spotted Japanese torpedo boats in the North Sea! [S2] (sighs) Lieutenant, we are twelve thousand miles from Japan. Those are fishing boats. [S1] So... stop shooting? [S2] (laughs) Oh, no, keep firing—just try not to hit our own flagship.",
    subtitle_text:
      "Admiral, we just spotted Japanese torpedo boats in the North Sea! Lieutenant, we are twelve thousand miles from Japan. Those are fishing boats. So... stop shooting? Oh, no, keep firing—just try not to hit our own flagship.",
  },
  {
    reel_id: "two_speaker_dark_romance_dia",
    category: "dark_romance",
    language: "en",
    title: "2-Speaker Skit — Dark Romance Confrontation",
    target_duration_sec: 20,
    two_speaker: true,
    voice_direction: "Intense close-mic Dark Romance confrontation between deep male lead and sharp female lead.",
    tts_text:
      "[S1] Give me the key, Julian. This game ends tonight. [S2] (sighs) Oh, Elena... you never wanted it to end. [S1] Watch me.",
    subtitle_text:
      "Give me the key, Julian. This game ends tonight. Oh, Elena... you never wanted it to end. Watch me.",
  },
] as const;

export const DEFAULT_AUDITION_REELS = ROUND2_AUDITION_REELS;

export function buildDefaultAuditionJob(options?: {
  jobId?: string;
  models?: ReadonlyArray<ApprovedAuditionModelId>;
  reels?: ReadonlyArray<AuditionReel>;
  maxRetries?: number;
  maxWer?: number;
  now?: Date;
}): AuditionJobConfig {
  const requestedIds = options?.models;
  const selectedModels = requestedIds
    ? requestedIds.map((id) => {
        assertAuditionModelAllowed(id);
        const found = APPROVED_AUDITION_MODELS.find((m) => m.model_id === id);
        if (!found) {
          throw new Error(`Unsupported audition model id: "${id}"`);
        }
        return { ...found, supports_languages: [...found.supports_languages] };
      })
    : APPROVED_AUDITION_MODELS.map((m) => ({
        ...m,
        supports_languages: [...m.supports_languages],
      }));

  return AuditionJobConfigSchema.parse({
    schema_version: "2.0.0",
    job_id: options?.jobId ?? "voice_audition_v2_round2",
    hf_home: KAGGLE_AUDITION_HF_HOME,
    isolate_subprocesses: true,
    scrub_exported_audio: true,
    sample_rate_hz: 48000,
    max_wall_clock_sec: 1500,
    quality_thresholds: {
      max_wer: options?.maxWer ?? 0.18,
      max_retries: options?.maxRetries ?? 2,
      min_wpm: 95,
      max_wpm: 235,
      min_pitch_std_hz: 12,
    },
    models: selectedModels,
    reels: (options?.reels ?? ROUND2_AUDITION_REELS).map((r) => ({ ...r })),
    created_at: (options?.now ?? new Date()).toISOString(),
  });
}

export const buildRound2AuditionJob = buildDefaultAuditionJob;

export function writeAuditionJobBundle(
  outputDir: string,
  options?: Parameters<typeof buildDefaultAuditionJob>[0],
): { jobPath: string; config: AuditionJobConfig } {
  const dir = resolve(outputDir);
  mkdirSync(dir, { recursive: true });
  const config = buildDefaultAuditionJob(options);
  const jobPath = join(dir, "audition_job.json");
  writeFileSync(jobPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return { jobPath, config };
}

function tokenizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/\([^)]+\)/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Computes normalized Word Error Rate (WER) via Levenshtein word distance.
 */
export function computeWordErrorRate(reference: string, hypothesis: string): number {
  const ref = tokenizeWords(reference);
  const hyp = tokenizeWords(hypothesis);
  if (ref.length === 0) return hyp.length === 0 ? 0 : 1;

  const prev = Array.from({ length: hyp.length + 1 }, (_, i) => i);
  const curr = new Array<number>(hyp.length + 1).fill(0);
  for (let i = 1; i <= ref.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= hyp.length; j++) {
      const cost = ref[i - 1] === hyp[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (curr[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost,
      );
    }
    for (let j = 0; j <= hyp.length; j++) prev[j] = curr[j] ?? 0;
  }
  return Number(((prev[hyp.length] ?? 0) / ref.length).toFixed(4));
}

/**
 * Detects if a TTS engine spoke inline reaction cues literally (e.g., `(laughs)`, `<sigh>`).
 */
export function detectSpokenTagGlitch(
  ttsText: string,
  subtitleText: string,
  transcript: string,
): string[] {
  const tagMatches = Array.from(ttsText.matchAll(/(?:\(([^)]+)\)|<([^>]+)>)/g))
    .map((m) => (m[1] ?? m[2] ?? "").trim().toLowerCase())
    .filter(Boolean);
  if (tagMatches.length === 0) return [];

  const subWords = new Set(tokenizeWords(subtitleText));
  const hypWords = new Set(tokenizeWords(transcript));
  const glitches = new Set<string>();

  for (const tag of tagMatches) {
    const tagTokens = tokenizeWords(tag);
    for (const tok of tagTokens) {
      if (tok.length >= 3 && !subWords.has(tok) && hypWords.has(tok)) {
        glitches.add(tok);
      }
    }
  }
  return Array.from(glitches).sort();
}

export interface AuditionTakeMetrics {
  ttsText: string;
  subtitleText: string;
  transcript: string;
  durationSec: number;
  pitchStdHz: number;
  language?: "en" | "hi" | "hinglish";
  rms?: number;
  thresholds?: Partial<AuditionQualityThresholds>;
}

export interface AuditionTakeEvaluation {
  pass: boolean;
  wer: number | null;
  wer_mode: "exact_en" | "hinglish_sanity";
  wpm: number;
  pitch_std_hz: number;
  spoken_tag_glitches: string[];
  failure_reasons: string[];
}

export function evaluateAuditionTake(metrics: AuditionTakeMetrics): AuditionTakeEvaluation {
  const t: AuditionQualityThresholds = {
    max_wer: metrics.thresholds?.max_wer ?? 0.18,
    max_retries: metrics.thresholds?.max_retries ?? 2,
    min_wpm: metrics.thresholds?.min_wpm ?? 95,
    max_wpm: metrics.thresholds?.max_wpm ?? 235,
    min_pitch_std_hz: metrics.thresholds?.min_pitch_std_hz ?? 12,
  };

  const isIndic = metrics.language === "hinglish" || metrics.language === "hi";
  const wer = isIndic ? null : computeWordErrorRate(metrics.subtitleText, metrics.transcript);
  const wordCount = tokenizeWords(metrics.subtitleText).length;
  const wpm =
    metrics.durationSec > 0 ? Number(((wordCount / metrics.durationSec) * 60).toFixed(1)) : 0;
  const spokenTags = detectSpokenTagGlitch(
    metrics.ttsText,
    metrics.subtitleText,
    metrics.transcript,
  );

  const reasons: string[] = [];
  if (!isIndic && wer !== null && wer > t.max_wer) {
    reasons.push(`WER ${wer.toFixed(3)} exceeds max ${t.max_wer.toFixed(3)}`);
  }
  if (isIndic && metrics.durationSec < 2.0) {
    reasons.push(`Duration too short for Hinglish/Hindi take (${metrics.durationSec.toFixed(2)}s)`);
  }
  if (metrics.rms !== undefined && metrics.rms < 0.01) {
    reasons.push(`Audio RMS too low / near-silent (${metrics.rms.toFixed(4)})`);
  }
  if (spokenTags.length > 0) {
    reasons.push(`Spoken-tag glitch detected: ${spokenTags.join(", ")}`);
  }
  if (wpm < t.min_wpm || wpm > t.max_wpm) {
    reasons.push(`Speaking rate ${wpm} WPM outside [${t.min_wpm}, ${t.max_wpm}]`);
  }
  if (metrics.pitchStdHz < t.min_pitch_std_hz) {
    reasons.push(`Flat pitch variance (${metrics.pitchStdHz} Hz < ${t.min_pitch_std_hz} Hz)`);
  }

  return {
    pass: reasons.length === 0,
    wer,
    wer_mode: isIndic ? "hinglish_sanity" : "exact_en",
    wpm,
    pitch_std_hz: metrics.pitchStdHz,
    spoken_tag_glitches: spokenTags,
    failure_reasons: reasons,
  };
}
