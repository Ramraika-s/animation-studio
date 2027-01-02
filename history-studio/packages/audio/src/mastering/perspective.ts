import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { AssociatedSfxBinding } from "@history-studio/core";
import { z } from "zod";

const execFileAsync = promisify(execFile);

export const AcousticPerspectiveSchema = z.enum([
  "clean_close",
  "internal_thought",
  "radio_phone",
  "hall_outdoor",
  "history_narrator",
  "maya2_studio",
]);
export type AcousticPerspective = z.infer<typeof AcousticPerspectiveSchema>;

export const VocalRegisterSchema = z.enum(["male_narrator", "female_narrator", "history_boy"]);
export type VocalRegister = z.infer<typeof VocalRegisterSchema>;

export const PostProcessIntensitySchema = z.enum(["full", "post_clone"]);
export type PostProcessIntensity = z.infer<typeof PostProcessIntensitySchema>;

export const AgeCameoTuningPresetSchema = z.enum([
  "charvi_teen_13_15",
  "ahana_college_18_19",
  "cameo_shift",
]);
export type AgeCameoTuningPreset = z.infer<typeof AgeCameoTuningPresetSchema>;

export const CAMEO_SHIFT_MAX_SEMITONES = 1.0 as const;

export interface AcousticPerspectiveOptions {
  register?: VocalRegister;
  intensity?: PostProcessIntensity;
  /** Optional measured WPM for pacing pullback guard. */
  measuredWpm?: number;
  /** Optional micro-room tail toggle. */
  includeMicroRoomTail?: boolean;
}

export const BeatTagSchema = z.enum([
  "fast_list",
  "conversational",
  "deadpan_beat",
  "mid_roll_breather",
  "slow_burn",
]);
export type BeatTag = z.infer<typeof BeatTagSchema>;

/**
 * Returns a single-pad FFmpeg audio filter chain for a named vocal acoustic scene perspective:
 *   - `clean_close`: crisp studio narration / intimate indoor dialogue (passthrough)
 *   - `internal_thought`: close-mic warmth + subtle -18 dB dreamy tail for inner monologues
 *   - `radio_phone`: 300 Hz - 3.4 kHz bandpass + gentle grit for radios, walkie-talkies, and phone calls
 *   - `hall_outdoor`: subtle 6-10% spatial reverb for battlefields, throne rooms, or marble hallways
 *   - `history_narrator`: crisp authoritative documentary narrator (`history_boy`)
 *   - `maya2_studio`: lively Indian-studio voice polish (`maya2`)
 */
export function buildAcousticPerspectiveFilter(
  perspective: AcousticPerspective = "clean_close",
  options: AcousticPerspectiveOptions = {},
): string {
  const intensity = options.intensity ?? "full";
  const isPostClone = intensity === "post_clone";

  switch (perspective) {
    case "internal_thought":
      return "lowpass=f=7200,equalizer=f=220:t=q:w=1.2:g=2.5,aecho=0.8:0.88:55|110:0.125|0.09";
    case "radio_phone":
      return "highpass=f=300,lowpass=f=3400,acompressor=threshold=-22dB:ratio=4:attack=5:release=60,volume=1.5dB";
    case "hall_outdoor":
      return "highpass=f=100,aecho=0.85:0.78:45|90|155:0.08|0.06|0.04";
    case "history_narrator": {
      const parts = [
        "highpass=f=75:poles=2",
        `equalizer=f=135:t=q:w=1.2:g=${isPostClone ? 1.0 : 2.0}`,
        `equalizer=f=340:t=q:w=1.5:g=${isPostClone ? -1.3 : -2.6}`,
        `equalizer=f=3200:t=q:w=1.2:g=${isPostClone ? 1.1 : 2.2}`,
        `deesser=i=${isPostClone ? 0.18 : 0.3}:m=${isPostClone ? 0.25 : 0.4}:f=0.55:s=o`,
        isPostClone
          ? "acompressor=threshold=-20dB:ratio=1.7:attack=16:release=130:knee=3:makeup=1.08"
          : "acompressor=threshold=-16dB:ratio=3.2:attack=5:release=55:knee=3:makeup=1,acompressor=threshold=-21dB:ratio=2.0:attack=20:release=140:knee=3:makeup=1.25",
        "asoftclip=type=quintic:threshold=0.95",
        `aexciter=amount=${isPostClone ? 0.3 : 0.7}:drive=${isPostClone ? 2.2 : 3.5}:blend=${isPostClone ? 2 : 4}:freq=6000:ceil=15000`,
      ];
      if (options.measuredWpm !== undefined && options.measuredWpm > 165) {
        parts.push("atempo=0.95");
      }
      return parts.join(",");
    }
    case "maya2_studio":
      return [
        "highpass=f=85:poles=2",
        `equalizer=f=175:t=q:w=1.2:g=${isPostClone ? 0.8 : 1.6}`,
        `equalizer=f=380:t=q:w=1.4:g=${isPostClone ? -1.0 : -2.0}`,
        `equalizer=f=3500:t=q:w=1.2:g=${isPostClone ? 0.9 : 1.8}`,
        `deesser=i=${isPostClone ? 0.18 : 0.3}:m=${isPostClone ? 0.25 : 0.4}:f=0.55:s=o`,
        isPostClone
          ? "acompressor=threshold=-20dB:ratio=1.6:attack=16:release=130:knee=3:makeup=1.06"
          : "acompressor=threshold=-16dB:ratio=3.0:attack=6:release=60:knee=3:makeup=1,acompressor=threshold=-21dB:ratio=1.9:attack=20:release=140:knee=3:makeup=1.2",
        "asoftclip=type=quintic:threshold=0.95",
      ].join(",");
    case "clean_close":
    default:
      return "anull";
  }
}

/**
 * Converts a pitch shift in semitones to a linear frequency ratio (`2^(semitones/12)`).
 */
export function semitonesToPitchRatio(semitones: number): number {
  return Number(Math.pow(2, semitones / 12).toFixed(6));
}

/**
 * Probes whether the local `ffmpeg` binary ships with the `rubberband` formant-preserving filter.
 */
export async function probeFfmpegRubberbandSupport(ffmpegBin: string = "ffmpeg"): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(ffmpegBin, ["-hide_banner", "-filters"], {
      maxBuffer: 4 * 1024 * 1024,
    });
    return /\brubberband\b/.test(stdout);
  } catch {
    return false;
  }
}

/**
 * Builds clean, artifact-free age/cameo vocal tuning FFmpeg filter strings.
 *   - `charvi_teen_13_15`: ZERO `rubberband` / ZERO pitch-shift; clean `-16 LUFS` leveling + crisp presence EQ + subtle `1.03×` clean `atempo`.
 *   - `ahana_college_18_19`: ZERO `rubberband` / ZERO pitch-shift; clean `-16 LUFS` leveling + crisp presence EQ (`+1.5 dB @ 4.5 kHz`).
 *   - `cameo_shift`: **OFF by default** (`useRubberband: false`); strictly opt-in formant-preserved `rubberband` capped at `±1.0` semitone when explicitly requested (NEVER raw `asetrate`).
 */
export function buildAgeCameoTuningFilter(
  preset: AgeCameoTuningPreset,
  options: { semitones?: number; useRubberband?: boolean } = {},
): string {
  switch (preset) {
    case "charvi_teen_13_15":
      return "highpass=f=110:poles=2,equalizer=f=3800:t=q:w=1.2:g=1.4,atempo=1.03,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,asetpts=PTS-STARTPTS";
    case "ahana_college_18_19":
      return "highpass=f=100:poles=2,equalizer=f=4500:t=q:w=1.2:g=1.5,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,asetpts=PTS-STARTPTS";
    case "cameo_shift": {
      const useRubberband = options.useRubberband ?? false;
      const raw = options.semitones ?? 0;
      const clamped = Math.max(-CAMEO_SHIFT_MAX_SEMITONES, Math.min(CAMEO_SHIFT_MAX_SEMITONES, raw));
      if (useRubberband) {
        const ratio = semitonesToPitchRatio(clamped);
        return `rubberband=pitch=${ratio}:formant=preserved`;
      }
      // Off-by-default clean spectral EQ tilt (zero pitch modulation, zero asetrate distortion)
      const shelfGain = Number((clamped * 1.4).toFixed(2));
      const lowGain = Number((-clamped * 1.2).toFixed(2));
      return `equalizer=f=220:t=q:w=1.2:g=${lowGain},equalizer=f=3600:t=q:w=1.2:g=${shelfGain}`;
    }
  }
}

export interface ResolvePauseOptions {
  beatTag?: BeatTag;
  category?: string;
  requestedPauseMs?: number;
}

/**
 * Dynamic dead-air trimming strictly obeying genre rules:
 *   - `fast_list`: 60-120 ms
 *   - `conversational`: 160-240 ms
 *   - `deadpan_beat`: 350-550 ms
 *   - `mid_roll_breather`: 1000 ms
 *   - `slow_burn`: preserves full requested pause.
 */
export function resolvePauseMsForBeat(options: ResolvePauseOptions): number {
  const requested = Math.max(0, Math.round(options.requestedPauseMs ?? 220));
  if (options.beatTag === "mid_roll_breather") {
    return 1000;
  }
  if (options.beatTag === "slow_burn") {
    return Math.max(requested, 450);
  }
  switch (options.beatTag) {
    case "fast_list":
      return Math.min(120, Math.max(60, requested));
    case "deadpan_beat":
      return Math.min(550, Math.max(350, requested));
    case "conversational":
    default:
      return Math.min(240, Math.max(160, requested));
  }
}

export interface JLCutSpec {
  audio_lead_ms?: number;
  visual_lead_ms?: number;
}

export interface JLCutResolvedWindow {
  audio_start_ms: number;
  audio_end_ms: number;
  visual_start_ms: number;
  visual_end_ms: number;
  audio_lead_ms: number;
  visual_lead_ms: number;
}

/**
 * Computes J-cut (`audio_lead_ms`: audio starts before visual) and L-cut
 * (`visual_lead_ms`: reaction visual cuts in before outgoing line ends) offsets
 * clamped cleanly to non-negative timeline positions (`120-250 ms` typical).
 */
export function computeJLCutOffsets(
  shotStartMs: number,
  shotEndMs: number,
  cut: JLCutSpec = {},
): JLCutResolvedWindow {
  const audioLead = Math.max(0, Math.min(500, Math.round(cut.audio_lead_ms ?? 0)));
  const visualLead = Math.max(0, Math.min(500, Math.round(cut.visual_lead_ms ?? 0)));
  return {
    audio_start_ms: Math.max(0, Math.round(shotStartMs) - audioLead),
    audio_end_ms: Math.max(0, Math.round(shotEndMs)),
    visual_start_ms: Math.max(0, Math.round(shotStartMs)),
    visual_end_ms: Math.max(0, Math.round(shotEndMs) + visualLead),
    audio_lead_ms: audioLead,
    visual_lead_ms: visualLead,
  };
}

export interface EntitySfxPlacement {
  entity_id: string;
  start_ms: number;
  associated_sfx: ReadonlyArray<AssociatedSfxBinding>;
}

/**
 * Converts sharded asset `manifest.json` `associated_sfx[]` bindings into
 * Layer 2 entity-linked foley cues clamped into broadcast `-14 to -20 dBFS` by default.
 */
export function resolveEntityAssociatedSfxCues(
  placements: ReadonlyArray<EntitySfxPlacement>,
): Array<{ cue_id: string; tag: string; start_ms: number; gain_db: number }> {
  const cues: Array<{ cue_id: string; tag: string; start_ms: number; gain_db: number }> = [];
  for (const p of placements) {
    p.associated_sfx.forEach((binding, idx) => {
      // Map library gain into studio foley band [-20, -14] dB when default 0 dB is specified.
      const gainDb = binding.gain_db === 0 ? -17 : Math.max(-36, Math.min(12, binding.gain_db));
      cues.push({
        cue_id: `entity_${p.entity_id}_${binding.sfx_id}_${idx + 1}`,
        tag: binding.sfx_id,
        start_ms: Math.max(0, Math.round(p.start_ms)),
        gain_db: gainDb,
      });
    });
  }
  return cues;
}
