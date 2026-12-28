import type { AssociatedSfxBinding } from "@animation-studio/core";
import { z } from "zod";

export const AcousticPerspectiveSchema = z.enum([
  "clean_close",
  "internal_thought",
  "radio_phone",
  "hall_outdoor",
]);
export type AcousticPerspective = z.infer<typeof AcousticPerspectiveSchema>;

export const BeatTagSchema = z.enum([
  "fast_list",
  "conversational",
  "deadpan_beat",
  "mid_roll_breather",
  "slow_burn",
]);
export type BeatTag = z.infer<typeof BeatTagSchema>;

/**
 * Returns the FFmpeg audio filter chain for a named vocal acoustic scene perspective:
 *   - `clean_close`: crisp studio narration / intimate indoor dialogue (passthrough)
 *   - `internal_thought`: close-mic warmth + subtle -18 dB dreamy tail for Dark Romance monologues
 *   - `radio_phone`: 300 Hz - 3.4 kHz bandpass + gentle grit for radios, walkie-talkies, and phone calls
 *   - `hall_outdoor`: subtle 6-10% spatial reverb for battlefields, throne rooms, or marble hallways
 */
export function buildAcousticPerspectiveFilter(
  perspective: AcousticPerspective = "clean_close",
): string {
  switch (perspective) {
    case "internal_thought":
      return "lowpass=f=7200,equalizer=f=220:t=q:w=1.2:g=2.5,aecho=0.8:0.88:55|110:0.125|0.09";
    case "radio_phone":
      return "highpass=f=300,lowpass=f=3400,acompressor=threshold=-22dB:ratio=4:attack=5:release=60,volume=1.5dB";
    case "hall_outdoor":
      return "highpass=f=100,aecho=0.85:0.78:45|90|155:0.08|0.06|0.04";
    case "clean_close":
    default:
      return "anull";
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
