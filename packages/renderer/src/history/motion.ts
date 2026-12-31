import {
  quantizeAnimFrame,
  seededRandom,
  type BlinkState,
  type RhubarbMouthShape,
} from "../engine/motion.js";
import type { HistoryMiniCycleKind } from "./schema.js";

export type PoseSwapPhase = "anticipation" | "smear" | "overshoot" | "settle" | "idle";

export interface PoseSwapSpringResult {
  phase: PoseSwapPhase;
  scaleX: number;
  scaleY: number;
  rotateDeg: number;
  translateX: number;
  translateY: number;
  smearOpacity: number;
  isSwapped: boolean;
}

/**
 * Layer 1 — `12 fps` Cartoon Physics Spring on Pose Swaps (Doc #1):
 * Anticipation (2f) -> Snap/Smear (2f) -> Overshoot (2f) -> Settle (2f) -> Idle.
 * Zero CSS transitions, zero `Math.random()`.
 */
export function computePoseSwapSpring(options: {
  localFrame: number;
  swapFrame?: number;
  fps?: number;
  animFps?: number;
  direction?: "left" | "right" | "up" | "down";
}): PoseSwapSpringResult {
  const fps = Math.max(1, options.fps ?? 24);
  const animFps = Math.max(1, Math.min(fps, options.animFps ?? 12));
  const step = Math.max(1, Math.round(fps / animFps));
  const rel = options.localFrame - (options.swapFrame ?? 0);
  const direction = options.direction ?? "right";
  const sign = direction === "left" || direction === "up" ? -1 : 1;
  const vertical = direction === "up" || direction === "down";

  if (rel < 0) {
    return {
      phase: "idle",
      scaleX: 1,
      scaleY: 1,
      rotateDeg: 0,
      translateX: 0,
      translateY: 0,
      smearOpacity: 0,
      isSwapped: false,
    };
  }

  const q = Math.floor(rel / step) * step;

  if (q < 2) {
    return {
      phase: "anticipation",
      scaleX: vertical ? 1.09 : 1.08,
      scaleY: vertical ? 0.89 : 0.9,
      rotateDeg: -4 * sign,
      translateX: vertical ? 0 : -6 * sign,
      translateY: vertical ? -6 * sign : 6,
      smearOpacity: 0,
      isSwapped: false,
    };
  }
  if (q < 4) {
    return {
      phase: "smear",
      scaleX: vertical ? 0.88 : 0.88,
      scaleY: vertical ? 1.14 : 1.12,
      rotateDeg: 3 * sign,
      translateX: vertical ? 0 : 10 * sign,
      translateY: vertical ? 10 * sign : -4,
      smearOpacity: 0.85,
      isSwapped: true,
    };
  }
  if (q < 6) {
    return {
      phase: "overshoot",
      scaleX: 0.94,
      scaleY: 1.07,
      rotateDeg: 5 * sign,
      translateX: vertical ? 0 : 4 * sign,
      translateY: vertical ? 4 * sign : -2,
      smearOpacity: 0.25,
      isSwapped: true,
    };
  }
  if (q < 8) {
    return {
      phase: "settle",
      scaleX: 1.01,
      scaleY: 0.99,
      rotateDeg: -1 * sign,
      translateX: 0,
      translateY: 0,
      smearOpacity: 0,
      isSwapped: true,
    };
  }
  return {
    phase: "idle",
    scaleX: 1,
    scaleY: 1,
    rotateDeg: 0,
    translateX: 0,
    translateY: 0,
    smearOpacity: 0,
    isSwapped: true,
  };
}

export interface MiniCycleIndexResult {
  stepIndex: number;
  col: number;
  row: number;
  cols: number;
  rows: number;
}

/**
 * Layer 2 — Computes the active frame cell inside a 2x2 (4-frame) or 2x1 (2-frame)
 * forged action mini-cycle sprite sheet on `12 fps` twos.
 */
export function computeMiniCycleIndex(options: {
  frame: number;
  fps?: number;
  animFps?: number;
  layout?: "2x2" | "2x1";
  frameCount?: 2 | 4;
  holdSteps?: number;
}): MiniCycleIndexResult {
  const fps = Math.max(1, options.fps ?? 24);
  const animFps = Math.max(1, Math.min(fps, options.animFps ?? 12));
  const step = Math.max(1, Math.round(fps / animFps));
  const holdSteps = Math.max(1, Math.floor(options.holdSteps ?? 1));
  const layout = options.layout ?? "2x2";
  const frameCount = options.frameCount ?? (layout === "2x1" ? 2 : 4);
  const cols = 2;
  const rows = layout === "2x2" ? 2 : 1;

  const q = quantizeAnimFrame(options.frame, fps, animFps);
  const animStep = Math.floor(q / step);
  const stepIndex = Math.floor(animStep / holdSteps) % frameCount;
  const col = stepIndex % cols;
  const row = Math.min(rows - 1, Math.floor(stepIndex / cols));

  return { stepIndex, col, row, cols, rows };
}

export interface MiniCycleKinematics {
  bodyOffsetX: number;
  bodyOffsetY: number;
  bodyTiltDeg: number;
  leftArmDeg: number;
  rightArmDeg: number;
  headTiltDeg: number;
  impactBurst: boolean;
}

/**
 * Deterministic procedural kinematics for all 7 Doc #1 action mini-cycles
 * (used when a Doodle-Chibi rig runs a mini-cycle without a forged sprite sheet).
 */
export function computeMiniCycleKinematics(
  kind: HistoryMiniCycleKind,
  stepIndex: number,
): MiniCycleKinematics {
  const i = ((stepIndex % 4) + 4) % 4;
  switch (kind) {
    case "walk_hop_slide": {
      const table: MiniCycleKinematics[] = [
        { bodyOffsetX: -4, bodyOffsetY: -10, bodyTiltDeg: -3.5, leftArmDeg: -16, rightArmDeg: 16, headTiltDeg: 1.5, impactBurst: false },
        { bodyOffsetX: 0, bodyOffsetY: 0, bodyTiltDeg: 0, leftArmDeg: 0, rightArmDeg: 0, headTiltDeg: 0, impactBurst: false },
        { bodyOffsetX: 4, bodyOffsetY: -10, bodyTiltDeg: 3.5, leftArmDeg: 16, rightArmDeg: -16, headTiltDeg: -1.5, impactBurst: false },
        { bodyOffsetX: 0, bodyOffsetY: 0, bodyTiltDeg: 0, leftArmDeg: 0, rightArmDeg: 0, headTiltDeg: 0, impactBurst: false },
      ];
      return table[i]!;
    }
    case "marching": {
      const table: MiniCycleKinematics[] = [
        { bodyOffsetX: -2, bodyOffsetY: -6, bodyTiltDeg: -3, leftArmDeg: -26, rightArmDeg: 26, headTiltDeg: 2, impactBurst: false },
        { bodyOffsetX: 0, bodyOffsetY: 2, bodyTiltDeg: 0, leftArmDeg: 0, rightArmDeg: 0, headTiltDeg: -1, impactBurst: false },
        { bodyOffsetX: 2, bodyOffsetY: -6, bodyTiltDeg: 3, leftArmDeg: 26, rightArmDeg: -26, headTiltDeg: -2, impactBurst: false },
        { bodyOffsetX: 0, bodyOffsetY: 2, bodyTiltDeg: 0, leftArmDeg: 0, rightArmDeg: 0, headTiltDeg: 1, impactBurst: false },
      ];
      return table[i]!;
    }
    case "slamming_desk": {
      const table: MiniCycleKinematics[] = [
        { bodyOffsetX: 0, bodyOffsetY: -10, bodyTiltDeg: -6, leftArmDeg: -58, rightArmDeg: 58, headTiltDeg: -5, impactBurst: false },
        { bodyOffsetX: 0, bodyOffsetY: -4, bodyTiltDeg: 2, leftArmDeg: -20, rightArmDeg: 20, headTiltDeg: 3, impactBurst: false },
        { bodyOffsetX: 0, bodyOffsetY: 10, bodyTiltDeg: 8, leftArmDeg: 36, rightArmDeg: -36, headTiltDeg: 8, impactBurst: true },
        { bodyOffsetX: 0, bodyOffsetY: 2, bodyTiltDeg: 2, leftArmDeg: 12, rightArmDeg: -12, headTiltDeg: 2, impactBurst: false },
      ];
      return table[i]!;
    }
    case "waving_flag": {
      const table: MiniCycleKinematics[] = [
        { bodyOffsetX: -2, bodyOffsetY: 0, bodyTiltDeg: -3, leftArmDeg: -8, rightArmDeg: -38, headTiltDeg: -2, impactBurst: false },
        { bodyOffsetX: 0, bodyOffsetY: -3, bodyTiltDeg: 0, leftArmDeg: -4, rightArmDeg: -22, headTiltDeg: 1, impactBurst: false },
        { bodyOffsetX: 2, bodyOffsetY: 0, bodyTiltDeg: 3, leftArmDeg: 6, rightArmDeg: -48, headTiltDeg: 3, impactBurst: false },
        { bodyOffsetX: 0, bodyOffsetY: 2, bodyTiltDeg: 1, leftArmDeg: -2, rightArmDeg: -30, headTiltDeg: 0, impactBurst: false },
      ];
      return table[i]!;
    }
    case "shrugging": {
      const table: MiniCycleKinematics[] = [
        { bodyOffsetX: 0, bodyOffsetY: 2, bodyTiltDeg: 0, leftArmDeg: 10, rightArmDeg: -10, headTiltDeg: 0, impactBurst: false },
        { bodyOffsetX: 0, bodyOffsetY: -7, bodyTiltDeg: -2, leftArmDeg: -34, rightArmDeg: 34, headTiltDeg: -6, impactBurst: false },
        { bodyOffsetX: 0, bodyOffsetY: -9, bodyTiltDeg: 2, leftArmDeg: -42, rightArmDeg: 42, headTiltDeg: 6, impactBurst: false },
        { bodyOffsetX: 0, bodyOffsetY: -2, bodyTiltDeg: 0, leftArmDeg: -16, rightArmDeg: 16, headTiltDeg: 2, impactBurst: false },
      ];
      return table[i]!;
    }
    case "laughing": {
      const table: MiniCycleKinematics[] = [
        { bodyOffsetX: 0, bodyOffsetY: -5, bodyTiltDeg: -5, leftArmDeg: -18, rightArmDeg: 18, headTiltDeg: -8, impactBurst: false },
        { bodyOffsetX: 0, bodyOffsetY: 4, bodyTiltDeg: 4, leftArmDeg: 14, rightArmDeg: -14, headTiltDeg: 6, impactBurst: false },
        { bodyOffsetX: 0, bodyOffsetY: -7, bodyTiltDeg: -6, leftArmDeg: -24, rightArmDeg: 24, headTiltDeg: -10, impactBurst: true },
        { bodyOffsetX: 0, bodyOffsetY: 2, bodyTiltDeg: 3, leftArmDeg: 10, rightArmDeg: -10, headTiltDeg: 4, impactBurst: false },
      ];
      return table[i]!;
    }
    case "panic_shaking": {
      const table: MiniCycleKinematics[] = [
        { bodyOffsetX: -7, bodyOffsetY: -3, bodyTiltDeg: -5, leftArmDeg: -52, rightArmDeg: 52, headTiltDeg: -6, impactBurst: true },
        { bodyOffsetX: 7, bodyOffsetY: 2, bodyTiltDeg: 5, leftArmDeg: -44, rightArmDeg: 44, headTiltDeg: 6, impactBurst: false },
        { bodyOffsetX: -6, bodyOffsetY: 1, bodyTiltDeg: -4, leftArmDeg: -56, rightArmDeg: 56, headTiltDeg: -5, impactBurst: true },
        { bodyOffsetX: 6, bodyOffsetY: -4, bodyTiltDeg: 4, leftArmDeg: -46, rightArmDeg: 46, headTiltDeg: 5, impactBurst: false },
      ];
      return table[i]!;
    }
    case "throwing_prop": {
      const table: MiniCycleKinematics[] = [
        { bodyOffsetX: -5, bodyOffsetY: 3, bodyTiltDeg: -8, leftArmDeg: 20, rightArmDeg: -64, headTiltDeg: -6, impactBurst: false },
        { bodyOffsetX: 1, bodyOffsetY: -4, bodyTiltDeg: 3, leftArmDeg: 8, rightArmDeg: -18, headTiltDeg: 2, impactBurst: false },
        { bodyOffsetX: 8, bodyOffsetY: -2, bodyTiltDeg: 10, leftArmDeg: -18, rightArmDeg: 48, headTiltDeg: 7, impactBurst: true },
        { bodyOffsetX: 2, bodyOffsetY: 1, bodyTiltDeg: 2, leftArmDeg: -6, rightArmDeg: 16, headTiltDeg: 1, impactBurst: false },
      ];
      return table[i]!;
    }
  }
}

/**
 * Verified Post-Phase 4B walk motion: single side-stride cutout + deterministic `12 fps`
 * procedural hop-bob, subtle forward/back tilt, and horizontal slide (zero 4-frame
 * independent diffusion walk sheets or `2x2` grids required).
 */
export function computeWalkHopSlideKinematics(options: {
  localFrame: number;
  fps?: number;
  animFps?: number;
  hopHeightPx?: number;
  slideDistancePx?: number;
  facing?: "left" | "right" | "front" | "none";
}): { translateX: number; translateY: number; tiltDeg: number; stepPhase: number } {
  const fps = Math.max(1, options.fps ?? 24);
  const animFps = Math.max(1, Math.min(fps, options.animFps ?? 12));
  const step = Math.max(1, Math.round(fps / animFps));
  const q = Math.floor(Math.max(0, options.localFrame) / step) * step;
  const stepIdx = Math.floor(q / step);
  const hopH = Math.max(0, options.hopHeightPx ?? 12);
  const slideDist = options.slideDistancePx ?? 0;
  const dir = options.facing === "left" ? -1 : 1;

  // 4-step hop cycle quantized to 12 fps (contact -> peak -> contact -> peak)
  const wave = Math.abs(Math.sin((stepIdx * Math.PI) / 2));
  const translateY = Number((-wave * hopH).toFixed(2));
  const tiltDeg = Number((Math.cos((stepIdx * Math.PI) / 2) * 3.5 * dir).toFixed(2));
  const slideProgress = Math.min(1, q / Math.max(1, fps * 2));
  const translateX = Number((slideDist * slideProgress * dir).toFixed(2));

  return { translateX, translateY, tiltDeg, stepPhase: stepIdx % 4 };
}

/**
 * Computes active frame index for planted 2-frame front/three-quarter action pairs
 * (`slam_up`/`slam_down`, `wave_l`/`wave_r`) quantized to `cycleFps` (default `4 fps` = 250 ms/beat).
 */
export function computeActionPairFrameIndex(options: {
  frame: number;
  fps?: number;
  cycleFps?: number;
  frameCount: number;
}): number {
  const fps = Math.max(1, options.fps ?? 24);
  const cycleFps = Math.max(1, Math.min(fps, options.cycleFps ?? 4));
  const holdFrames = Math.max(1, Math.round(fps / cycleFps));
  const count = Math.max(1, options.frameCount);
  return Math.floor(Math.max(0, options.frame) / holdFrames) % count;
}

/**
 * Layer 3 — `12 fps`-quantized automatic eye blinks every 2.5–4.0s (Doc #1).
 */
export function computeHistoryBlinkState(
  frame: number,
  characterId: string,
  fps: number = 24,
  animFps: number = 12,
): BlinkState {
  const safeFps = Math.max(1, fps);
  const qFrame = quantizeAnimFrame(frame, safeFps, animFps);
  const periodSec = 2.5 + seededRandom(`hist_blink_period:${characterId}`) * 1.5;
  const cycleFrames = Math.max(40, Math.round(safeFps * periodSec));
  const offset = Math.floor(seededRandom(`hist_blink_offset:${characterId}`) * cycleFrames);
  const blinkLen = Math.max(2, Math.round(safeFps * 0.125)); // ~3f at 24 fps
  const pos = (Math.max(0, qFrame) + offset) % cycleFrames;

  if (pos < blinkLen) {
    const mid = (blinkLen - 1) / 2;
    const dist = mid === 0 ? 0 : Math.abs(pos - mid) / mid;
    return { isBlinking: true, eyeOpenness: Math.min(1, Math.max(0, dist * 0.2)) };
  }
  return { isBlinking: false, eyeOpenness: 1 };
}

/**
 * Layer 3 — Subtle syllable-reactive head bob & tilt driven strictly when `isSpeaking`.
 */
export function computeSyllableHeadBob(
  mouthShape: RhubarbMouthShape,
  animFrame: number,
  isSpeaking: boolean,
  characterId: string,
): { headBobY: number; headTiltDeg: number } {
  if (!isSpeaking) {
    return { headBobY: 0, headTiltDeg: 0 };
  }
  const openness: Record<RhubarbMouthShape, number> = {
    X: 0,
    A: 0.15,
    B: 0.45,
    F: 0.4,
    G: 0.5,
    C: 0.72,
    E: 0.68,
    H: 0.85,
    D: 1.0,
  };
  const amp = openness[mouthShape];
  if (amp <= 0) {
    return { headBobY: 0, headTiltDeg: 0 };
  }
  const phase = seededRandom(`hist_bob:${characterId}`) * Math.PI * 2;
  const headBobY = Number((-amp * 4.5).toFixed(2));
  const headTiltDeg = Number((Math.sin(animFrame * 0.55 + phase) * amp * 3.8).toFixed(2));
  return { headBobY, headTiltDeg };
}

/**
 * Layer 4 — Quantizes playback timestamp for FLF2V hero video shots strictly to
 * `12 fps` ("on twos") so AI-bridged motion matches hand-drawn sprite cuts.
 */
export function quantizeFlf2vTimeSec(
  localFrame: number,
  fps: number = 24,
  targetFps: number = 12,
): number {
  const safeFps = Math.max(1, fps);
  const safeTarget = Math.max(1, targetFps);
  const rawSec = Math.max(0, localFrame) / safeFps;
  const stepped = Math.floor(rawSec * safeTarget) / safeTarget;
  return Number(stepped.toFixed(4));
}

export interface ParchmentFiber {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  opacity: number;
  strokeWidth: number;
}

export interface ParchmentSpeck {
  cx: number;
  cy: number;
  r: number;
  opacity: number;
}

export interface ParchmentGrainSpec {
  fibers: ParchmentFiber[];
  specks: ParchmentSpeck[];
}

/**
 * Deterministic seeded parchment fiber & ink speck generator (normalized 0..1 coords).
 * Zero `Math.random()`.
 */
export function generateParchmentGrainSpec(
  seed: string | number,
  count: number = 48,
): ParchmentGrainSpec {
  const safeCount = Math.max(4, Math.min(200, Math.floor(count)));
  const fibers: ParchmentFiber[] = [];
  const specks: ParchmentSpeck[] = [];

  for (let i = 0; i < safeCount; i += 1) {
    const x1 = seededRandom(`${seed}:fx1:${i}`);
    const y1 = seededRandom(`${seed}:fy1:${i}`);
    const angle = seededRandom(`${seed}:fa:${i}`) * Math.PI * 2;
    const len = 0.015 + seededRandom(`${seed}:fl:${i}`) * 0.045;
    fibers.push({
      x1: Number(x1.toFixed(4)),
      y1: Number(y1.toFixed(4)),
      x2: Number((x1 + Math.cos(angle) * len).toFixed(4)),
      y2: Number((y1 + Math.sin(angle) * len * 0.6).toFixed(4)),
      opacity: Number((0.045 + seededRandom(`${seed}:fo:${i}`) * 0.06).toFixed(3)),
      strokeWidth: Number((0.8 + seededRandom(`${seed}:fw:${i}`) * 1.1).toFixed(2)),
    });
  }

  const speckCount = Math.max(8, Math.floor(safeCount * 1.25));
  for (let i = 0; i < speckCount; i += 1) {
    specks.push({
      cx: Number(seededRandom(`${seed}:sx:${i}`).toFixed(4)),
      cy: Number(seededRandom(`${seed}:sy:${i}`).toFixed(4)),
      r: Number((0.7 + seededRandom(`${seed}:sr:${i}`) * 1.9).toFixed(2)),
      opacity: Number((0.05 + seededRandom(`${seed}:so:${i}`) * 0.09).toFixed(3)),
    });
  }

  return { fibers, specks };
}
