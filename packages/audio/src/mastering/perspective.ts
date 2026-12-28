import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { AssociatedSfxBinding } from "@animation-studio/core";
import { z } from "zod";

const execFileAsync = promisify(execFile);

export const AcousticPerspectiveSchema = z.enum([
  "clean_close",
  "internal_thought",
  "radio_phone",
  "hall_outdoor",
  "velvet_intimate",
  "history_narrator",
  "maya2_studio",
]);
export type AcousticPerspective = z.infer<typeof AcousticPerspectiveSchema>;

export const VocalRegisterSchema = z.enum(["velvet_boy", "velvet_girl"]);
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
  /** When > 135 WPM inside `velvet_intimate`, applies pitch-preserved `atempo=0.95` micro-cadence pullback. */
  measuredWpm?: number;
  /** Appends subtle dark bedroom micro-room tail (`-24 dB` wet, `< 0.4s` decay). Default true for `velvet_intimate`. */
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

function buildVelvetCoreChain(
  register: VocalRegister = "velvet_boy",
  intensity: PostProcessIntensity = "full",
  measuredWpm?: number,
): string {
  const isPostClone = intensity === "post_clone";
  const parts: string[] = [];

  if (register === "velvet_girl") {
    parts.push(
      "highpass=f=105:poles=2",
      `equalizer=f=215:t=q:w=1.2:g=${isPostClone ? 1.1 : 2.2}`,
      `equalizer=f=450:t=q:w=1.5:g=${isPostClone ? -1.2 : -2.5}`,
      `equalizer=f=2400:t=q:w=1.8:g=${isPostClone ? -0.7 : -1.4}`,
      `equalizer=f=4200:t=q:w=1.3:g=${isPostClone ? 0.65 : 1.3}`,
      `deesser=i=${isPostClone ? 0.25 : 0.45}:m=${isPostClone ? 0.35 : 0.55}:f=0.50:s=o`,
      // Soft breath-lifting detail compression (subtle inhales/exhales/fry 3 inches from ear)
      isPostClone
        ? "acompressor=threshold=-28dB:ratio=1.4:attack=20:release=200:knee=6:makeup=1.08"
        : "acompressor=threshold=-28dB:ratio=1.8:attack=18:release=200:knee=6:makeup=1.18",
      isPostClone
        ? "acompressor=threshold=-20dB:ratio=1.6:attack=24:release=180:knee=4:makeup=1.08"
        : "acompressor=threshold=-17dB:ratio=2.8:attack=6:release=65:knee=3:makeup=1",
      "asoftclip=type=quintic:threshold=0.95",
      `aexciter=amount=${isPostClone ? 0.4 : 1.0}:drive=${isPostClone ? 2.5 : 4.5}:blend=${isPostClone ? 3 : 8}:freq=7500:ceil=16500`,
    );
  } else {
    parts.push(
      "highpass=f=65:poles=2",
      `equalizer=f=115:t=q:w=1.1:g=${isPostClone ? 1.2 : 2.5}`,
      `equalizer=f=310:t=q:w=1.5:g=${isPostClone ? -1.3 : -2.8}`,
      `equalizer=f=950:t=q:w=1.8:g=${isPostClone ? -0.6 : -1.2}`,
      `equalizer=f=2800:t=q:w=1.2:g=${isPostClone ? 0.8 : 1.6}`,
      `deesser=i=${isPostClone ? 0.2 : 0.35}:m=${isPostClone ? 0.3 : 0.45}:f=0.55:s=o`,
      // Soft breath-lifting detail compression (chest proximity & quiet vocal fry)
      isPostClone
        ? "acompressor=threshold=-28dB:ratio=1.4:attack=20:release=200:knee=6:makeup=1.08"
        : "acompressor=threshold=-28dB:ratio=1.8:attack=18:release=200:knee=6:makeup=1.18",
      isPostClone
        ? "acompressor=threshold=-19dB:ratio=1.7:attack=22:release=175:knee=4:makeup=1.08"
        : "acompressor=threshold=-16dB:ratio=3.2:attack=5:release=60:knee=3:makeup=1",
      "asoftclip=type=tanh:threshold=1.0",
      `aexciter=amount=${isPostClone ? 0.35 : 0.8}:drive=${isPostClone ? 2.2 : 4.0}:blend=${isPostClone ? 2.5 : 6}:freq=6500:ceil=15000`,
    );
  }

  if (measuredWpm !== undefined && measuredWpm > 135) {
    parts.push("atempo=0.95");
  }

  return parts.join(",");
}

/**
 * Returns a single-pad FFmpeg audio filter chain for a named vocal acoustic scene perspective:
 *   - `clean_close`: crisp studio narration / intimate indoor dialogue (passthrough)
 *   - `internal_thought`: close-mic warmth + subtle -18 dB dreamy tail for Dark Romance monologues
 *   - `radio_phone`: 300 Hz - 3.4 kHz bandpass + gentle grit for radios, walkie-talkies, and phone calls
 *   - `hall_outdoor`: subtle 6-10% spatial reverb for battlefields, throne rooms, or marble hallways
 *   - `velvet_intimate`: gender-tuned Dark Romance close-mic preset (`velvet_boy`/`velvet_girl`)
 *       with breath-lifting compression, optional `atempo=0.95` cadence guard (WPM > 135),
 *       and dark bedroom micro-room tail (`-24 dB` wet, `< 0.4s` decay).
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
    case "velvet_intimate": {
      const core = buildVelvetCoreChain(
        options.register ?? "velvet_boy",
        intensity,
        options.measuredWpm,
      );
      if (options.includeMicroRoomTail === false) {
        return core;
      }
      // Subtle dark bedroom micro-room tail (-24 dB wet equivalent, < 0.4s decay)
      return `${core},aecho=0.94:0.94:45|115|210:0.063|0.038|0.018`;
    }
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
 * Full split dry/wet `-filter_complex` graph for seductive close-mic `velvet_intimate` previews:
 * applies register-tuned tonal/breath DSP (+ optional `atempo=0.95` when WPM > 135) and blends
 * a dark bedroom micro-room send strictly low-passed above 3 kHz at `-24 dB` wet (`< 0.4s` decay).
 */
export function buildVelvetCloseMicFiltergraph(
  options: AcousticPerspectiveOptions = {},
): string {
  const core = buildVelvetCoreChain(
    options.register ?? "velvet_boy",
    options.intensity ?? "post_clone",
    options.measuredWpm,
  );
  if (options.includeMicroRoomTail === false) {
    return `[0:a]aformat=sample_rates=48000:channel_layouts=mono,asetpts=PTS-STARTPTS,${core}[out]`;
  }
  return (
    `[0:a]aformat=sample_rates=48000:channel_layouts=mono,asetpts=PTS-STARTPTS,${core},asplit=2[dry][wet_in];` +
    `[wet_in]lowpass=f=3000,aecho=1.0:0.75:45|115|210:0.45|0.25|0.12,volume=-24dB,asetpts=PTS-STARTPTS[wet];` +
    `[dry][wet]amix=inputs=2:duration=first:normalize=0:dropout_transition=0,asetpts=PTS-STARTPTS[out]`
  );
}

/**
 * Duration-exact FFmpeg `-filter_complex` graph mixing `velvet_intimate` close-mic voice (`[0:a]`)
 * over a looped rain ambience bed (`[1:a]`).
 *
 * CRITICAL (FFmpeg 4.4 / 9.0.3 fix): NEVER run 1-pass `loudnorm` BEFORE the second `amix`,
 * because `loudnorm` upsamples to 192 kHz and shifts PTS by ~3s lookahead, causing `amix`
 * against a 48 kHz rain loop at PTS=0 to truncate ~2.9s. Instead, trim rain explicitly to the
 * effective voice duration, apply `amix=duration=first:dropout_transition=0`, and run ONE single
 * `loudnorm` pass at the end followed by `aresample=48000,atrim=0:<dur>,asetpts=PTS-STARTPTS`.
 */
export function buildVelvetRainMixFiltergraph(
  options: AcousticPerspectiveOptions & {
    voiceDurationSec: number;
    rainGainDb?: number;
    targetLufs?: number;
  },
): string {
  const intensity = options.intensity ?? "post_clone";
  const core = buildVelvetCoreChain(
    options.register ?? "velvet_boy",
    intensity,
    options.measuredWpm,
  );
  const rainGainDb = options.rainGainDb ?? -36;
  const targetLufs = options.targetLufs ?? -16;
  const effectiveVoiceDur =
    options.measuredWpm !== undefined && options.measuredWpm > 135
      ? options.voiceDurationSec / 0.95
      : options.voiceDurationSec;
  const durStr = Math.max(0.1, effectiveVoiceDur).toFixed(3);
  const voiceStage =
    options.includeMicroRoomTail === false
      ? `[0:a]aformat=sample_rates=48000:channel_layouts=mono,asetpts=PTS-STARTPTS,${core},asetpts=PTS-STARTPTS[voice_velvet]`
      : `[0:a]aformat=sample_rates=48000:channel_layouts=mono,asetpts=PTS-STARTPTS,${core},asplit=2[dry][wet_in];` +
        `[wet_in]lowpass=f=3000,aecho=1.0:0.75:45|115|210:0.45|0.25|0.12,volume=-24dB,asetpts=PTS-STARTPTS[wet];` +
        `[dry][wet]amix=inputs=2:duration=first:normalize=0:dropout_transition=0,asetpts=PTS-STARTPTS[voice_velvet]`;

  return (
    `${voiceStage};` +
    `[1:a]aformat=sample_rates=48000:channel_layouts=mono,atrim=0:${durStr},asetpts=PTS-STARTPTS,volume=${rainGainDb}dB[rain];` +
    `[voice_velvet][rain]amix=inputs=2:duration=first:normalize=0:dropout_transition=0,asetpts=PTS-STARTPTS,` +
    `loudnorm=I=${targetLufs}:TP=-1.5:LRA=10,aresample=48000,atrim=0:${durStr},asetpts=PTS-STARTPTS[out]`
  );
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
 *   - `slow_burn` OR `dark_romance`: NEVER speed-trims slow-burn pauses (preserves full requested pause).
 */
export function resolvePauseMsForBeat(options: ResolvePauseOptions): number {
  const requested = Math.max(0, Math.round(options.requestedPauseMs ?? 220));
  if (options.beatTag === "mid_roll_breather") {
    return 1000;
  }
  // HARD RULE: Never speed-trim Dark Romance slow-burn pauses.
  if (options.category === "dark_romance" || options.beatTag === "slow_burn") {
    return Math.max(requested, options.beatTag === "slow_burn" ? 450 : requested);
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
