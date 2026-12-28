import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import type { AudioLibrary, AudioLibraryTrack, AudioTrackKind } from "../library/schema.js";
import {
  AcousticPerspectiveSchema,
  BeatTagSchema,
  PostProcessIntensitySchema,
  VocalRegisterSchema,
  buildAcousticPerspectiveFilter,
} from "./perspective.js";

const execFileAsync = promisify(execFile);

export const DialogueCueSchema = z.strictObject({
  line_id: z.string().min(1),
  wav_path: z.string().min(1),
  start_ms: z.number().int().nonnegative(),
  gain_db: z.number().min(-24).max(12).default(0),
  perspective: AcousticPerspectiveSchema.default("clean_close"),
  vocal_register: VocalRegisterSchema.optional(),
  perspective_intensity: PostProcessIntensitySchema.optional(),
  measured_wpm: z.number().positive().optional(),
  beat_tag: BeatTagSchema.optional(),
  audio_lead_ms: z.number().int().nonnegative().max(500).default(0),
  visual_lead_ms: z.number().int().nonnegative().max(500).default(0),
  crossfade_ms: z.number().int().nonnegative().max(50).default(0),
});
export type DialogueCue = z.infer<typeof DialogueCueSchema>;

export const AmbienceBedSchema = z.strictObject({
  bed_id: z.string().min(1),
  wav_path: z.string().min(1).optional(),
  tag: z.string().min(1).optional(),
  start_ms: z.number().int().nonnegative().default(0),
  duration_ms: z.number().int().positive(),
  gain_db: z.number().min(-50).max(-20).default(-37),
  fade_in_ms: z.number().int().nonnegative().default(400),
  fade_out_ms: z.number().int().nonnegative().default(400),
});
export type AmbienceBed = z.infer<typeof AmbienceBedSchema>;

export const BgmCutWindowSchema = z
  .strictObject({
    start_ms: z.number().int().nonnegative(),
    end_ms: z.number().int().positive(),
  })
  .superRefine((w, ctx) => {
    if (w.end_ms <= w.start_ms) {
      ctx.addIssue({
        code: "custom",
        path: ["end_ms"],
        message: "BGM cut window end_ms must be > start_ms",
      });
    }
  });
export type BgmCutWindow = z.infer<typeof BgmCutWindowSchema>;

export const SfxCueSchema = z.strictObject({
  cue_id: z.string().min(1),
  wav_path: z.string().min(1).optional(),
  tag: z.string().min(1).optional(),
  start_ms: z.number().int().nonnegative(),
  gain_db: z.number().min(-36).max(12).default(-3),
});
export type SfxCue = z.infer<typeof SfxCueSchema>;

export const BgmSegmentSchema = z.strictObject({
  segment_id: z.string().min(1),
  wav_path: z.string().min(1).optional(),
  mood: z.string().min(1).optional(),
  start_ms: z.number().int().nonnegative(),
  duration_ms: z.number().int().positive(),
  gain_db: z.number().min(-36).max(6).default(-10),
  fade_in_ms: z.number().int().nonnegative().default(500),
  fade_out_ms: z.number().int().nonnegative().default(500),
});
export type BgmSegment = z.infer<typeof BgmSegmentSchema>;

export const MixPlanSchema = z.strictObject({
  episode_id: z.string().min(1),
  target_lufs: z.number().min(-24).max(-6).default(-14),
  true_peak_dbtp: z.number().min(-6).max(0).default(-1.0),
  lra: z.number().positive().default(11),
  total_duration_ms: z.number().int().positive().optional(),
  ducking_threshold: z.number().min(0.001).max(1).default(0.02),
  ducking_ratio: z.number().min(1).max(20).default(10),
  ducking_attack_ms: z.number().int().positive().default(25),
  ducking_release_ms: z.number().int().positive().default(350),
  enable_room_tone: z.boolean().default(false),
  room_tone_dbfs: z.number().min(-72).max(-40).default(-55),
  normalize_dialogue_lines: z.boolean().default(true),
  dialogue_line_target_lufs: z.number().min(-24).max(-10).default(-16),
  dialogue: z.array(DialogueCueSchema).min(1),
  ambience: z.array(AmbienceBedSchema).default([]),
  sfx: z.array(SfxCueSchema).default([]),
  bgm: z.array(BgmSegmentSchema).default([]),
  bgm_cuts: z.array(BgmCutWindowSchema).default([]),
});
export type MixPlan = z.infer<typeof MixPlanSchema>;
export type MixPlanInput = z.input<typeof MixPlanSchema>;

export interface SequencedDialogueItem {
  line_id: string;
  wav_path: string;
  duration_ms: number;
  pause_after_ms?: number;
  gain_db?: number;
}

export function sequenceDialogueCues(
  items: ReadonlyArray<SequencedDialogueItem>,
  initialOffsetMs: number = 0,
): { cues: DialogueCue[]; total_duration_ms: number } {
  let cursor = initialOffsetMs;
  const cues: DialogueCue[] = [];

  for (const item of items) {
    cues.push({
      line_id: item.line_id,
      wav_path: item.wav_path,
      start_ms: Math.round(cursor),
      gain_db: item.gain_db ?? 0,
      perspective: "clean_close",
      audio_lead_ms: 0,
      visual_lead_ms: 0,
      crossfade_ms: 0,
    });
    cursor += Math.max(0, item.duration_ms) + Math.max(0, item.pause_after_ms ?? 250);
  }

  return {
    cues,
    total_duration_ms: Math.max(100, Math.round(cursor)),
  };
}

export function resolveLibraryAsset(
  library: AudioLibrary,
  kind: AudioTrackKind,
  tagOrMood: string,
  audioRoot: string,
): { track: AudioLibraryTrack; fullPath: string } {
  const needle = tagOrMood.toLowerCase();
  const candidates = library.tracks.filter(
    (t) =>
      t.status === "active" &&
      t.kind === kind &&
      (t.bucket.toLowerCase() === needle || t.tags.some((tag) => tag.toLowerCase() === needle)),
  );

  const track = candidates[0];
  if (!track) {
    throw new Error(
      `No active ${kind} track found in audio_library.json matching bucket/tag "${tagOrMood}".`,
    );
  }

  return {
    track,
    fullPath: join(audioRoot, track.relative_path),
  };
}

export interface ResolvedMixPlan {
  plan: MixPlan;
  inputs: string[];
  dialogueIndices: Array<{ idx: number; cue: DialogueCue }>;
  ambienceIndices: Array<{ idx: number; bed: AmbienceBed }>;
  sfxIndices: Array<{ idx: number; start_ms: number; gain_db: number }>;
  bgmIndices: Array<{ idx: number; seg: BgmSegment }>;
}

export function resolveMixPlanInputs(
  planInput: MixPlanInput,
  options?: { library?: AudioLibrary; audioRoot?: string },
): ResolvedMixPlan {
  const plan = MixPlanSchema.parse(planInput);
  const inputs: string[] = [];
  const dialogueIndices: Array<{ idx: number; cue: DialogueCue }> = [];
  const ambienceIndices: Array<{ idx: number; bed: AmbienceBed }> = [];
  const sfxIndices: Array<{ idx: number; start_ms: number; gain_db: number }> = [];
  const bgmIndices: Array<{ idx: number; seg: BgmSegment }> = [];

  for (const cue of plan.dialogue) {
    if (!existsSync(cue.wav_path)) {
      throw new Error(`Dialogue WAV not found: ${cue.wav_path}`);
    }
    const idx = inputs.length;
    inputs.push(cue.wav_path);
    dialogueIndices.push({ idx, cue });
  }

  for (const bed of plan.ambience) {
    let wavPath = bed.wav_path;
    if (!wavPath && bed.tag && options?.library && options.audioRoot) {
      wavPath = resolveLibraryAsset(options.library, "sfx", bed.tag, options.audioRoot).fullPath;
    }
    if (!wavPath) {
      throw new Error(`Ambience bed "${bed.bed_id}" requires wav_path or resolvable tag + library.`);
    }
    if (!existsSync(wavPath)) {
      throw new Error(`Ambience WAV not found: ${wavPath}`);
    }
    const idx = inputs.length;
    inputs.push(wavPath);
    ambienceIndices.push({ idx, bed });
  }

  for (const sfx of plan.sfx) {
    let wavPath = sfx.wav_path;
    if (!wavPath && sfx.tag && options?.library && options.audioRoot) {
      wavPath = resolveLibraryAsset(options.library, "sfx", sfx.tag, options.audioRoot).fullPath;
    }
    if (!wavPath) {
      throw new Error(`SFX cue "${sfx.cue_id}" requires wav_path or resolvable tag + library.`);
    }
    if (!existsSync(wavPath)) {
      throw new Error(`SFX WAV not found: ${wavPath}`);
    }
    const idx = inputs.length;
    inputs.push(wavPath);
    sfxIndices.push({ idx, start_ms: sfx.start_ms, gain_db: sfx.gain_db });
  }

  for (const seg of plan.bgm) {
    let wavPath = seg.wav_path;
    if (!wavPath && seg.mood && options?.library && options.audioRoot) {
      wavPath = resolveLibraryAsset(options.library, "bgm", seg.mood, options.audioRoot).fullPath;
    }
    if (!wavPath) {
      throw new Error(`BGM segment "${seg.segment_id}" requires wav_path or resolvable mood + library.`);
    }
    if (!existsSync(wavPath)) {
      throw new Error(`BGM WAV not found: ${wavPath}`);
    }
    const idx = inputs.length;
    inputs.push(wavPath);
    bgmIndices.push({ idx, seg });
  }

  return { plan, inputs, dialogueIndices, ambienceIndices, sfxIndices, bgmIndices };
}

export function buildMixFiltergraph(
  resolved: ResolvedMixPlan,
  options?: { skipLineNormIndices?: ReadonlySet<number> },
): {
  filterComplex: string;
  inputArgs: string[];
  outputLabel: string;
} {
  const { plan, inputs, dialogueIndices, ambienceIndices, sfxIndices, bgmIndices } = resolved;
  const inputArgs: string[] = [];
  const loopedInputSet = new Set([
    ...bgmIndices.map((b) => b.idx),
    ...ambienceIndices.map((a) => a.idx),
  ]);

  for (let i = 0; i < inputs.length; i += 1) {
    // Loop BGM & ambience bed inputs infinitely so any segment duration is seamlessly covered.
    if (loopedInputSet.has(i)) {
      inputArgs.push("-stream_loop", "-1");
    }
    inputArgs.push("-i", inputs[i]!);
  }

  const chains: string[] = [];
  const fmt = "aformat=sample_rates=48000:channel_layouts=stereo";

  // 1. Dialogue bus with acoustic perspective preset, anti-click fade, and J-cut lead offset
  const dlgLabels: string[] = [];
  dialogueIndices.forEach(({ idx, cue }, i) => {
    const label = `dlg_${i}`;
    const perspFilter = buildAcousticPerspectiveFilter(cue.perspective, {
      ...(cue.vocal_register ? { register: cue.vocal_register } : {}),
      ...(cue.perspective_intensity ? { intensity: cue.perspective_intensity } : {}),
      ...(cue.measured_wpm !== undefined ? { measuredWpm: cue.measured_wpm } : {}),
    });
    const shouldNormLine =
      plan.normalize_dialogue_lines && !options?.skipLineNormIndices?.has(idx);
    const lineNormClause = shouldNormLine
      ? `,loudnorm=I=${plan.dialogue_line_target_lufs}:TP=-1.5:LRA=11,aresample=48000,asetpts=PTS-STARTPTS`
      : "";
    const fadeClause =
      cue.crossfade_ms > 0 ? `,afade=t=in:st=0:d=${(cue.crossfade_ms / 1000).toFixed(3)}` : "";
    const effectiveStartMs = Math.max(0, cue.start_ms - cue.audio_lead_ms);
    dlgLabels.push(`[${label}]`);
    chains.push(
      `[${idx}:a]${fmt},${perspFilter}${lineNormClause}${fadeClause},volume=${cue.gain_db}dB,adelay=${effectiveStartMs}|${effectiveStartMs}[${label}]`,
    );
  });

  if (dlgLabels.length === 1) {
    chains.push(`${dlgLabels[0]}anull[dlg_raw]`);
  } else {
    chains.push(
      `${dlgLabels.join("")}amix=inputs=${dlgLabels.length}:duration=longest:normalize=0[dlg_raw]`,
    );
  }

  // Pad dialogue bus so BGM/SFX tails survive cleanly and sidechain key matches BGM length.
  const maxBgmEndMs =
    bgmIndices.length > 0
      ? Math.max(...bgmIndices.map(({ seg }) => seg.start_ms + seg.duration_ms))
      : undefined;
  const effectivePadMs = plan.total_duration_ms ?? maxBgmEndMs;
  if (effectivePadMs !== undefined) {
    const totalSec = (effectivePadMs / 1000).toFixed(3);
    chains.push(`[dlg_raw]apad=whole_dur=${totalSec},atrim=0:${totalSec}[dlg_bus]`);
  } else {
    chains.push(`[dlg_raw]anull[dlg_bus]`);
  }

  // 2. BGM bus with smooth sidechain ducking (~18 dB reduction under active dialogue)
  const finalMixLabels: string[] = [];
  if (bgmIndices.length > 0) {
    chains.push(`[dlg_bus]asplit=2[dlg_mix][dlg_sc]`);
    finalMixLabels.push("[dlg_mix]");

    const bgmLabels: string[] = [];
    bgmIndices.forEach(({ idx, seg }, i) => {
      const label = `bgm_${i}`;
      const durSec = (seg.duration_ms / 1000).toFixed(3);
      const fadeInSec = (Math.min(seg.fade_in_ms, seg.duration_ms / 2) / 1000).toFixed(3);
      const fadeOutDurMs = Math.min(seg.fade_out_ms, seg.duration_ms / 2);
      const fadeOutStartSec = ((seg.duration_ms - fadeOutDurMs) / 1000).toFixed(3);
      const fadeOutSec = (fadeOutDurMs / 1000).toFixed(3);
      bgmLabels.push(`[${label}]`);
      chains.push(
        `[${idx}:a]${fmt},atrim=0:${durSec},asetpts=PTS-STARTPTS,` +
        `afade=t=in:st=0:d=${fadeInSec},` +
        `afade=t=out:st=${fadeOutStartSec}:d=${fadeOutSec},` +
        `volume=${seg.gain_db}dB,` +
        `adelay=${seg.start_ms}|${seg.start_ms}[${label}]`,
      );
    });

    if (bgmLabels.length === 1) {
      chains.push(`${bgmLabels[0]}anull[bgm_raw]`);
    } else {
      chains.push(
        `${bgmLabels.join("")}amix=inputs=${bgmLabels.length}:duration=longest:normalize=0[bgm_raw]`,
      );
    }

    if (plan.bgm_cuts.length > 0) {
      chains.push(
        `[bgm_raw][dlg_sc]sidechaincompress=` +
        `threshold=${plan.ducking_threshold}:` +
        `ratio=${plan.ducking_ratio}:` +
        `attack=${plan.ducking_attack_ms}:` +
        `release=${plan.ducking_release_ms}:` +
        `makeup=1[bgm_ducked_pre]`,
      );
      const cutFilters = plan.bgm_cuts.map(
        (c) =>
          `volume=enable='between(t,${(c.start_ms / 1000).toFixed(3)},${(c.end_ms / 1000).toFixed(3)})':volume=0`,
      );
      chains.push(`[bgm_ducked_pre]${cutFilters.join(",")}[bgm_ducked]`);
    } else {
      chains.push(
        `[bgm_raw][dlg_sc]sidechaincompress=` +
        `threshold=${plan.ducking_threshold}:` +
        `ratio=${plan.ducking_ratio}:` +
        `attack=${plan.ducking_attack_ms}:` +
        `release=${plan.ducking_release_ms}:` +
        `makeup=1[bgm_ducked]`,
      );
    }
    finalMixLabels.push("[bgm_ducked]");
  } else {
    finalMixLabels.push("[dlg_bus]");
  }

  // 2b. Layer 1 World Ambience Bed (-34 to -40 dBFS) & optional room tone (-55 dBFS)
  if (ambienceIndices.length > 0) {
    const ambLabels: string[] = [];
    ambienceIndices.forEach(({ idx, bed }, i) => {
      const label = `amb_${i}`;
      const durSec = (bed.duration_ms / 1000).toFixed(3);
      const fadeInSec = (Math.min(bed.fade_in_ms, bed.duration_ms / 2) / 1000).toFixed(3);
      const fadeOutDurMs = Math.min(bed.fade_out_ms, bed.duration_ms / 2);
      const fadeOutStartSec = ((bed.duration_ms - fadeOutDurMs) / 1000).toFixed(3);
      const fadeOutSec = (fadeOutDurMs / 1000).toFixed(3);
      ambLabels.push(`[${label}]`);
      chains.push(
        `[${idx}:a]${fmt},atrim=0:${durSec},asetpts=PTS-STARTPTS,` +
        `afade=t=in:st=0:d=${fadeInSec},` +
        `afade=t=out:st=${fadeOutStartSec}:d=${fadeOutSec},` +
        `volume=${bed.gain_db}dB,` +
        `adelay=${bed.start_ms}|${bed.start_ms}[${label}]`,
      );
    });
    if (ambLabels.length === 1) {
      chains.push(`${ambLabels[0]}anull[amb_bus]`);
    } else {
      chains.push(
        `${ambLabels.join("")}amix=inputs=${ambLabels.length}:duration=longest:normalize=0[amb_bus]`,
      );
    }
    finalMixLabels.push("[amb_bus]");
  }

  if (plan.enable_room_tone && effectivePadMs !== undefined) {
    const durSec = (effectivePadMs / 1000).toFixed(3);
    const amp = Math.pow(10, plan.room_tone_dbfs / 20).toFixed(6);
    chains.push(
      `anoisesrc=d=${durSec}:c=pink:r=48000:a=${amp},aformat=sample_rates=48000:channel_layouts=stereo[room_tone]`,
    );
    finalMixLabels.push("[room_tone]");
  }

  // 3. SFX bus
  if (sfxIndices.length > 0) {
    const sfxLabels: string[] = [];
    sfxIndices.forEach(({ idx, start_ms, gain_db }, i) => {
      const label = `sfx_${i}`;
      sfxLabels.push(`[${label}]`);
      chains.push(
        `[${idx}:a]${fmt},volume=${gain_db}dB,adelay=${start_ms}|${start_ms}[${label}]`,
      );
    });
    if (sfxLabels.length === 1) {
      chains.push(`${sfxLabels[0]}anull[sfx_bus]`);
    } else {
      chains.push(
        `${sfxLabels.join("")}amix=inputs=${sfxLabels.length}:duration=longest:normalize=0[sfx_bus]`,
      );
    }
    finalMixLabels.push("[sfx_bus]");
  }

  // 4. Master pre-mix
  if (finalMixLabels.length === 1) {
    chains.push(`${finalMixLabels[0]}anull[master_pre]`);
  } else {
    chains.push(
      `${finalMixLabels.join("")}amix=inputs=${finalMixLabels.length}:duration=longest:normalize=0[master_pre]`,
    );
  }

  return {
    filterComplex: chains.join(";"),
    inputArgs,
    outputLabel: "[master_pre]",
  };
}

export interface LoudnessMeasurement {
  input_i: number;
  input_tp: number;
  input_lra: number;
  input_thresh: number;
  target_offset: number;
}

export function parseLoudnormNumber(raw: string | undefined): number {
  if (raw === undefined) {
    return NaN;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "-inf" || normalized === "-infinity") {
    return -Infinity;
  }
  if (normalized === "inf" || normalized === "+inf" || normalized === "infinity") {
    return Infinity;
  }
  return Number(normalized);
}

export function parseLoudnormJson(stderr: string): LoudnessMeasurement {
  const matches = [...stderr.matchAll(/\{[\s\S]*?"input_i"[\s\S]*?\}/g)];
  const lastJson = matches[matches.length - 1]?.[0];
  if (!lastJson) {
    throw new Error(`Could not locate FFmpeg loudnorm JSON block in stderr:\n${stderr.slice(-800)}`);
  }
  const parsed = JSON.parse(lastJson) as Record<string, string>;
  return {
    input_i: parseLoudnormNumber(parsed.input_i),
    input_tp: parseLoudnormNumber(parsed.input_tp),
    input_lra: parseLoudnormNumber(parsed.input_lra),
    input_thresh: parseLoudnormNumber(parsed.input_thresh),
    target_offset: parseLoudnormNumber(parsed.target_offset),
  };
}

export async function measureLoudness(
  wavPath: string,
  targets?: { targetLufs?: number; truePeakDbtp?: number; lra?: number },
): Promise<LoudnessMeasurement> {
  const targetI = targets?.targetLufs ?? -14;
  const targetTp = targets?.truePeakDbtp ?? -1.0;
  const targetLra = targets?.lra ?? 11;

  const { stderr } = await execFileAsync(
    "ffmpeg",
    [
      "-nostats",
      "-i",
      wavPath,
      "-af",
      `loudnorm=I=${targetI}:TP=${targetTp}:LRA=${targetLra}:print_format=json`,
      "-f",
      "null",
      "-",
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );

  return parseLoudnormJson(stderr);
}

export interface MixAndMasterResult {
  outputPath: string;
  targetLufs: number;
  pass1: LoudnessMeasurement;
  pass2: LoudnessMeasurement;
  skippedLoudnormBecauseSilent: boolean;
}

async function isAudioNearSilent(wavPath: string): Promise<boolean> {
  try {
    const { stderr } = await execFileAsync(
      "ffmpeg",
      ["-nostats", "-i", wavPath, "-af", "volumedetect", "-f", "null", "-"],
      { maxBuffer: 4 * 1024 * 1024 },
    );
    const match = stderr.match(/max_volume:\s*(-?\d+(?:\.\d+)?|-inf)\s*dB/i);
    if (!match?.[1]) return false;
    if (match[1].toLowerCase() === "-inf") return true;
    return Number(match[1]) < -70;
  } catch {
    return false;
  }
}

export async function mixAndMasterEpisode(
  planInput: MixPlanInput,
  outputPath: string,
  options?: { library?: AudioLibrary; audioRoot?: string },
): Promise<MixAndMasterResult> {
  const resolved = resolveMixPlanInputs(planInput, options);
  const { plan } = resolved;

  // Skip per-line loudnorm on pure/near digital silence so FFmpeg 9.x loudnorm never boosts DC/dither floor.
  const skipLineNormIndices = new Set<number>();
  if (plan.normalize_dialogue_lines) {
    for (const { idx, cue } of resolved.dialogueIndices) {
      if (await isAudioNearSilent(cue.wav_path)) {
        skipLineNormIndices.add(idx);
      }
    }
  }

  const { filterComplex, inputArgs, outputLabel } = buildMixFiltergraph(resolved, {
    skipLineNormIndices,
  });

  const tempDir = mkdtempSync(join(tmpdir(), "anim-studio-master-"));
  const preMasterPath = join(tempDir, "pre_master.wav");

  try {
    // Render pre-master WAV from filtergraph
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        ...inputArgs,
        "-filter_complex",
        filterComplex,
        "-map",
        outputLabel,
        "-map_metadata",
        "-1",
        "-fflags",
        "+bitexact",
        "-flags:a",
        "+bitexact",
        "-c:a",
        "pcm_s24le",
        "-ar",
        "48000",
        preMasterPath,
      ],
      { maxBuffer: 16 * 1024 * 1024 },
    );

    // Pass 1: measure pre-master loudness
    const pass1 = await measureLoudness(preMasterPath, {
      targetLufs: plan.target_lufs,
      truePeakDbtp: plan.true_peak_dbtp,
      lra: plan.lra,
    });

    mkdirSync(dirname(outputPath), { recursive: true });

    // Pure digital silence (-inf): skip linear loudnorm cleanly without crashing FFmpeg.
    if (!Number.isFinite(pass1.input_i)) {
      const { copyFileSync } = await import("node:fs");
      copyFileSync(preMasterPath, outputPath);
      return {
        outputPath,
        targetLufs: plan.target_lufs,
        pass1,
        pass2: pass1,
        skippedLoudnormBecauseSilent: true,
      };
    }

    // Pass 2: two-pass EBU R128 loudness normalization to broadcast 24-bit 48 kHz PCM
    const loudnormPass2 =
      `loudnorm=I=${plan.target_lufs}:TP=${plan.true_peak_dbtp}:LRA=${plan.lra}:` +
      `measured_I=${pass1.input_i}:measured_TP=${pass1.input_tp}:` +
      `measured_LRA=${pass1.input_lra}:measured_thresh=${pass1.input_thresh}:` +
      `offset=${pass1.target_offset}:linear=true:print_format=json`;

    const { stderr: pass2Stderr } = await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-i",
        preMasterPath,
        "-af",
        loudnormPass2,
        "-map_metadata",
        "-1",
        "-fflags",
        "+bitexact",
        "-flags:a",
        "+bitexact",
        "-ar",
        "48000",
        "-c:a",
        "pcm_s24le",
        outputPath,
      ],
      { maxBuffer: 16 * 1024 * 1024 },
    );

    const pass2 = parseLoudnormJson(pass2Stderr);
    return {
      outputPath,
      targetLufs: plan.target_lufs,
      pass1,
      pass2,
      skippedLoudnormBecauseSilent: false,
    };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}
