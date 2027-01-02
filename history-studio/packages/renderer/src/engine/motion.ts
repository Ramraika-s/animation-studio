export interface SpeechInterval {
  startMs: number;
  endMs: number;
  intensity?: number;
}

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

export function seededRandom(seed: string | number): number {
  const input = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export interface BlinkState {
  isBlinking: boolean;
  eyeOpenness: number;
}

export function computeBlinkState(frame: number, characterId: string, fps: number = 24): BlinkState {
  const cycleFrames = Math.max(48, Math.round(fps * (3.0 + seededRandom(`blink_period:${characterId}`) * 2.2)));
  const offset = Math.floor(seededRandom(`blink_offset:${characterId}`) * cycleFrames);
  const blinkLen = Math.max(2, Math.round(fps * 0.125));
  const pos = (Math.max(0, frame) + offset) % cycleFrames;
  if (pos < blinkLen) {
    const mid = (blinkLen - 1) / 2;
    const dist = mid === 0 ? 0 : Math.abs(pos - mid) / mid;
    return { isBlinking: true, eyeOpenness: Math.min(1, Math.max(0, dist * 0.25)) };
  }
  return { isBlinking: false, eyeOpenness: 1 };
}

export function computeSquashStretch(localFrame: number, fps: number = 24, intensity: number = 0.08): { scaleX: number; scaleY: number } {
  const t = Math.max(0, localFrame) / Math.max(1, fps);
  const wave = Math.exp(-t * 10) * Math.cos(t * 24) * intensity;
  return { scaleX: Number((1 - wave).toFixed(4)), scaleY: Number((1 + wave).toFixed(4)) };
}

export function computeBreathingOffset(frame: number, characterId: string, fps: number = 24): { translateY: number; scaleY: number } {
  const phase = seededRandom(`breath:${characterId}`) * Math.PI * 2;
  const t = frame / Math.max(1, fps);
  const cycle = Math.sin(t * 1.6 + phase);
  return { translateY: Number((cycle * 3.5).toFixed(3)), scaleY: Number((1 + cycle * 0.012).toFixed(4)) };
}

export function computeLineBoilSeed(frame: number, timelineFps: number = 24, animFps: number = 12): number {
  const q = quantizeAnimFrame(frame, timelineFps, animFps);
  const boilStep = Math.floor(q / Math.max(1, Math.round(timelineFps / animFps)));
  return (boilStep % 4) + 1;
}

export function isSpeakingAtMs(intervals: ReadonlyArray<SpeechInterval> | undefined, timeMs: number): boolean {
  if (!intervals || intervals.length === 0) return false;
  return intervals.some((iv) => timeMs >= iv.startMs && timeMs < iv.endMs);
}

export interface SpeakingCadenceTransform {
  active: boolean;
  headBobY: number;
  tiltDeg: number;
  scaleX: number;
  scaleY: number;
}

export function computeSpeakingCadenceTransform(
  frame: number,
  fps: number,
  animFps: number,
  isSpeaking: boolean,
  characterId: string,
  intensity: number = 1.0,
): SpeakingCadenceTransform {
  if (!isSpeaking) return { active: false, headBobY: 0, tiltDeg: 0, scaleX: 1, scaleY: 1 };
  const q = quantizeAnimFrame(frame, fps, animFps);
  const step = Math.floor(q / Math.max(1, Math.round(fps / animFps)));
  const phase = seededRandom(`cadence:${characterId}`) * Math.PI * 2;
  const wave = Math.sin(step * 1.25 + phase);
  const amp = Math.max(0.2, Math.min(1.5, intensity));
  return {
    active: true,
    headBobY: Number((-Math.abs(wave) * 5.5 * amp).toFixed(2)),
    tiltDeg: Number((wave * 2.4 * amp).toFixed(2)),
    scaleX: Number((1 + Math.abs(wave) * 0.018 * amp).toFixed(4)),
    scaleY: Number((1 - Math.abs(wave) * 0.016 * amp).toFixed(4)),
  };
}
