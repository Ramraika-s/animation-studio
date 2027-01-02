import { staticFile } from "remotion";

/**
 * Resolves an asset reference for Remotion `<Img>` / `<Audio>` tags so Headless Chrome
 * loads local episode files cleanly from `publicDir` instead of blocked `file:///` paths.
 * Remote HTTP(S), data, and blob URLs pass through unchanged.
 */
export function resolveAssetUrl(src: string): string {
  if (/^(https?:\/\/|data:|blob:)/i.test(src)) {
    return src;
  }
  const normalized = src.replace(/^\/+/, "").replace(/\\/g, "/");
  return staticFile(normalized);
}

export interface ShortAudioWindow {
  clipStartMs: number;
  clipEndMs: number | null;
  startFrom: number;
  endAt: number | undefined;
}

/**
 * Maps a mid-episode Short clip window (in ms) onto exact Remotion `<Audio>`
 * `startFrom` / `endAt` frame offsets so audio never restarts from `0:00`.
 */
export function computeShortAudioWindow(
  shortClip: { start_ms: number; end_ms: number } | undefined,
  fps: number,
): ShortAudioWindow {
  if (!shortClip) {
    return {
      clipStartMs: 0,
      clipEndMs: null,
      startFrom: 0,
      endAt: undefined,
    };
  }
  return {
    clipStartMs: shortClip.start_ms,
    clipEndMs: shortClip.end_ms,
    startFrom: Math.max(0, Math.round((shortClip.start_ms / 1000) * fps)),
    endAt: Math.max(1, Math.round((shortClip.end_ms / 1000) * fps)),
  };
}
