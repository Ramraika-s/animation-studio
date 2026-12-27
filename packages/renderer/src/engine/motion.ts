export type RhubarbMouthShape = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "X";

export interface SimpleMouthCue {
  start: number;
  end: number;
  value: RhubarbMouthShape;
}

/**
 * Quantizes a smooth timeline frame (e.g., 24 fps) onto a lower character
 * animation cadence ("on twos" = 12 fps) so character poses, blinks, mouths,
 * and line-boil snap crisply while cameras/parallax stay silky smooth.
 */
export function quantizeAnimFrame(
  frame: number,
  timelineFps: number = 24,
  animFps: number = 12,
): number {
  const safeTimeline = Math.max(1, timelineFps);
  const safeAnim = Math.max(1, Math.min(safeTimeline, animFps));
  const step = Math.max(1, Math.round(safeTimeline / safeAnim));
  return Math.floor(Math.max(0, frame) / step) * step;
}

/**
 * Pure deterministic hash-based PRNG returning a float in [0, 1).
 * NEVER uses Math.random(), ensuring frame-identical renders across workers.
 */
export function seededRandom(seed: string | number): number {
  const input = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  // Final avalanche mix (Murmur3 style)
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export interface BlinkState {
  isBlinking: boolean;
  eyeOpenness: number; // 0 = closed, 1 = open
}

export function computeBlinkState(
  frame: number,
  characterId: string,
  fps: number = 24,
): BlinkState {
  const cycleFrames = Math.max(48, Math.round(fps * (3.0 + seededRandom(`blink_period:${characterId}`) * 2.2)));
  const offset = Math.floor(seededRandom(`blink_offset:${characterId}`) * cycleFrames);
  const blinkLen = Math.max(2, Math.round(fps * 0.125)); // ~3 frames at 24 fps
  const pos = (Math.max(0, frame) + offset) % cycleFrames;

  if (pos < blinkLen) {
    const mid = (blinkLen - 1) / 2;
    const dist = mid === 0 ? 0 : Math.abs(pos - mid) / mid;
    return { isBlinking: true, eyeOpenness: Math.min(1, Math.max(0, dist * 0.25)) };
  }
  return { isBlinking: false, eyeOpenness: 1 };
}

export function computeSquashStretch(
  localFrame: number,
  fps: number = 24,
  intensity: number = 0.08,
): { scaleX: number; scaleY: number } {
  const t = Math.max(0, localFrame) / Math.max(1, fps);
  // Crisp decaying pop-in spring
  const wave = Math.exp(-t * 10) * Math.cos(t * 24) * intensity;
  return {
    scaleX: Number((1 - wave).toFixed(4)),
    scaleY: Number((1 + wave).toFixed(4)),
  };
}

export function computeBreathingOffset(
  frame: number,
  characterId: string,
  fps: number = 24,
): { translateY: number; scaleY: number } {
  const phase = seededRandom(`breath:${characterId}`) * Math.PI * 2;
  const t = frame / Math.max(1, fps);
  const cycle = Math.sin(t * 1.6 + phase);
  return {
    translateY: Number((cycle * 3.5).toFixed(3)),
    scaleY: Number((1 + cycle * 0.012).toFixed(4)),
  };
}

/**
 * Deterministic 12 fps SVG `feTurbulence` seed for hand-drawn line boil.
 */
export function computeLineBoilSeed(
  frame: number,
  timelineFps: number = 24,
  animFps: number = 12,
): number {
  const q = quantizeAnimFrame(frame, timelineFps, animFps);
  const boilStep = Math.floor(q / Math.max(1, Math.round(timelineFps / animFps)));
  return (boilStep % 4) + 1;
}

export function getMouthShapeAtMs(
  cues: ReadonlyArray<SimpleMouthCue> | undefined,
  timeMs: number,
): RhubarbMouthShape {
  if (!cues || cues.length === 0) {
    return "X";
  }
  const timeSec = timeMs / 1000;
  for (const cue of cues) {
    if (timeSec >= cue.start && timeSec < cue.end) {
      return cue.value;
    }
  }
  return "X";
}

export function mapMouthToAnimeState(shape: RhubarbMouthShape): "closed" | "mid" | "open" {
  switch (shape) {
    case "A":
    case "X":
      return "closed";
    case "B":
    case "E":
    case "F":
    case "G":
    case "H":
      return "mid";
    case "C":
    case "D":
      return "open";
  }
}
