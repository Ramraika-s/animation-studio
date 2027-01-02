import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { findWorkspaceRoot, loadStudioConfig, validateEpisodeLicenseManifest, type StudioConfig } from "@history-studio/core";
import { CANVAS_16X9, CANVAS_9X16, SHORTS_SAFE_ZONE, computeResponsiveLayout } from "../engine/layout.js";
import { validateAtlasRoutePhysics, validateTacticalArrowPhysics } from "../maps/geo.js";
import { EpisodeSceneSchema, computeFramingShifts, getEpisodeDurationMs, type EpisodeScene, type SceneShot } from "./schema.js";

export const MIN_FRAMING_SHIFTS_PER_MINUTE = 3.0;
export const MAX_SHORT_DURATION_SECONDS = 120;
export const MAX_STATIC_HOLD_16X9_MS = 5000;
export const MIN_WCAG_CONTRAST_RATIO = 4.5;

const FORBIDDEN_PNG_CHUNKS = new Set(["tEXt", "iTXt", "zTXt", "eXIf", "caBX"]);
const LEAKED_TTS_TAG_RE = /\[(?:BEAT|BGM CUT|ENERGETIC|DEADPAN|FAST LIST|WHISPER|LAUGH|SIGH)(?:\s+[^\]]*)?\]/i;

export interface VerifySceneOptions {
  baseDir?: string;
  config?: StudioConfig;
  minFramingShiftsPerMinute?: number;
  maxStaticHold16x9Ms?: number;
}

export interface VerifySceneResult {
  valid: boolean;
  scene?: EpisodeScene;
  durationMs: number;
  framingShifts: number;
  framingShiftsPerMinute: number;
  errors: string[];
  warnings: string[];
}

function parseHexRgb(color: string): [number, number, number] | null {
  const m = color.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return null;
  const h = m[1]!;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function computeContrastRatio(fgColor: string, bgColor: string): number | null {
  const fg = parseHexRgb(fgColor);
  const bg = parseHexRgb(bgColor);
  if (!fg || !bg) return null;
  const lum = (rgb: [number, number, number]) => {
    const [r, g, b] = rgb.map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const l1 = lum(fg);
  const l2 = lum(bg);
  return Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
}

export function lintDiegeticText(text: string): string[] {
  const issues: string[] = [];
  const tag = text.match(LEAKED_TTS_TAG_RE);
  if (tag) issues.push(`leaked direction tag "${tag[0]}"`);
  return issues;
}

export function scanPngForMetadataChunks(filePath: string): string[] {
  const buf = readFileSync(filePath);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(sig)) return [];
  const found: string[] = [];
  let offset = 8;
  while (offset + 12 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("ascii");
    if (FORBIDDEN_PNG_CHUNKS.has(type)) found.push(type);
    const next = offset + 12 + len;
    if (next <= offset || next > buf.length || type === "IEND") break;
    offset = next;
  }
  return Array.from(new Set(found));
}

export function verifyScene(sceneInput: unknown, options: VerifySceneOptions = {}): VerifySceneResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const minShiftsPerMin = options.minFramingShiftsPerMinute ?? MIN_FRAMING_SHIFTS_PER_MINUTE;
  const maxStatic16x9Ms = options.maxStaticHold16x9Ms ?? MAX_STATIC_HOLD_16X9_MS;

  const parsed = EpisodeSceneSchema.safeParse(sceneInput);
  if (!parsed.success) {
    return {
      valid: false,
      durationMs: 0,
      framingShifts: 0,
      framingShiftsPerMinute: 0,
      errors: parsed.error.issues.map((i) => `Schema ${i.path.join(".") || "<root>"}: ${i.message}`),
      warnings,
    };
  }

  const scene = parsed.data;
  const workspaceRoot = (() => {
    try { return findWorkspaceRoot(); } catch { return process.cwd(); }
  })();
  const baseDir = options.baseDir ? resolve(options.baseDir) : workspaceRoot;
  const _config = options.config ?? (() => {
    try { return loadStudioConfig(); } catch { return undefined; }
  })();
  void _config;

  // 1. Monotonic gapless timeline
  if (scene.timeline[0]!.start_ms !== 0) {
    errors.push(`Timeline must start at 0ms (got ${scene.timeline[0]!.start_ms}ms)`);
  }
  for (let i = 1; i < scene.timeline.length; i += 1) {
    const prev = scene.timeline[i - 1]!;
    const curr = scene.timeline[i]!;
    if (curr.start_ms < prev.end_ms) errors.push(`Shot "${curr.shot_id}" overlaps "${prev.shot_id}"`);
    else if (curr.start_ms > prev.end_ms) errors.push(`Timeline gap between "${prev.shot_id}" and "${curr.shot_id}"`);
  }

  const durationMs = getEpisodeDurationMs(scene);
  const framingShifts = computeFramingShifts(scene.timeline);
  const durationMin = Math.max(durationMs / 60_000, 1e-6);
  const framingShiftsPerMinute = Number((framingShifts / durationMin).toFixed(2));
  if (durationMs >= 20_000 && framingShiftsPerMinute < minShiftsPerMin) {
    errors.push(`Framing shifts (${framingShiftsPerMinute}/min) below minimum ${minShiftsPerMin}/min.`);
  }

  // 2. Per-shot checks
  let prevShot: SceneShot | null = null;
  for (const shot of scene.timeline) {
    const durMs = shot.end_ms - shot.start_ms;
    const hasMotion = Boolean(
      (shot.motion_preset && shot.motion_preset !== "none") ||
      shot.camera.shake > 0 ||
      shot.atmosphere?.rain ||
      shot.atmosphere?.dust ||
      shot.location_layers?.background ||
      shot.cutaway_text ||
      (shot.visual_beats && shot.visual_beats.length > 0)
    );

    if (shot.hold_mode === "deadpan_hold") {
      if (durMs < 1200 || durMs > 2500) errors.push(`deadpan_hold "${shot.shot_id}" (${durMs}ms) must be 1200-2500ms.`);
    } else if (durMs > maxStatic16x9Ms && !hasMotion) {
      errors.push(`Static hold violation in "${shot.shot_id}" (${durMs}ms > ${maxStatic16x9Ms}ms).`);
    }

    if (shot.vintage_atlas) {
      for (const route of shot.vintage_atlas.routes) {
        const phys = validateAtlasRoutePhysics(route);
        if (!phys.valid) for (const v of phys.violations) errors.push(`Map physics (${shot.shot_id}): ${v.message}`);
      }
      for (const arrow of shot.vintage_atlas.tactical_arrows ?? []) {
        const phys = validateTacticalArrowPhysics(arrow);
        if (!phys.valid) for (const v of phys.violations) errors.push(`Map arrow (${shot.shot_id}): ${v.message}`);
      }
    }
    if (shot.dialogue_duration_ms !== undefined && shot.dialogue_duration_ms > durMs) {
      errors.push(`dialogue_duration_ms exceeds shot duration in "${shot.shot_id}"`);
    }
    if (shot.cutaway_text) {
      for (const iss of lintDiegeticText(shot.cutaway_text)) errors.push(`Shot "${shot.shot_id}" cutaway: ${iss}`);
    }
    for (const ui of shot.ui_overlays ?? []) {
      const ratio = computeContrastRatio(ui.fg_color, ui.bg_color);
      if (ratio !== null && ratio < MIN_WCAG_CONTRAST_RATIO) {
        errors.push(`WCAG contrast violation in "${shot.shot_id}" overlay "${ui.id}": ${ratio}:1 < ${MIN_WCAG_CONTRAST_RATIO}:1`);
      }
      for (const iss of lintDiegeticText(ui.text)) errors.push(`Overlay "${ui.id}": ${iss}`);
    }
    if (shot.characters.length > 0) {
      const l16 = computeResponsiveLayout({ aspect: "16:9", characters: shot.characters, camera: shot.camera });
      for (const p of l16.placements) {
        if (p.x < 0 || p.y < 0 || p.x + p.width > CANVAS_16X9.width || p.y + p.height > CANVAS_16X9.height) {
          warnings.push(`16:9 placement near edge for "${p.character_id}" in "${shot.shot_id}"`);
        }
      }
    }
    prevShot = shot;
  }

  // 3. Shorts duration ceiling & safe zones
  for (const clip of scene.shorts_clips) {
    const sec = (clip.end_ms - clip.start_ms) / 1000;
    if (clip.end_ms > durationMs) errors.push(`Short "${clip.short_id}" exceeds episode end.`);
    if (sec > MAX_SHORT_DURATION_SECONDS) errors.push(`Short "${clip.short_id}" (${sec.toFixed(1)}s) exceeds 120s max.`);
    const covered = scene.timeline.filter((s) => s.end_ms > clip.start_ms && s.start_ms < clip.end_ms);
    if (covered.length === 0) errors.push(`Short "${clip.short_id}" has zero covering shots.`);
    for (const shot of covered) {
      if (shot.characters.length > 0) {
        const l9 = computeResponsiveLayout({ aspect: "9:16", characters: shot.characters, reframeStrategy: clip.reframe_strategy, camera: shot.camera });
        for (const p of l9.placements) {
          if (p.x < SHORTS_SAFE_ZONE.left || p.y < SHORTS_SAFE_ZONE.top || p.x + p.width > CANVAS_9X16.width - SHORTS_SAFE_ZONE.right || p.y + p.height > CANVAS_9X16.height - SHORTS_SAFE_ZONE.bottom) {
            errors.push(`9:16 safe-zone violation in Short "${clip.short_id}" shot "${shot.shot_id}"`);
          }
        }
      }
    }
  }

  // 4. Optional licenses.json check
  if (scene.licenses_path) {
    const licPath = resolve(baseDir, scene.licenses_path);
    if (!existsSync(licPath)) {
      errors.push(`Missing licenses manifest: ${licPath}`);
    } else {
      try {
        validateEpisodeLicenseManifest(JSON.parse(readFileSync(licPath, "utf8")));
      } catch (err) {
        errors.push(`Invalid licenses.json: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    scene,
    durationMs,
    framingShifts,
    framingShiftsPerMinute,
    errors,
    warnings,
  };
}

export function verifySceneFile(scenePath: string, options: VerifySceneOptions = {}): VerifySceneResult {
  const abs = resolve(scenePath);
  if (!existsSync(abs)) {
    return {
      valid: false,
      durationMs: 0,
      framingShifts: 0,
      framingShiftsPerMinute: 0,
      errors: [`Scene file not found: ${abs}`],
      warnings: [],
    };
  }
  const raw = JSON.parse(readFileSync(abs, "utf8")) as unknown;
  return verifyScene(raw, { ...options, baseDir: options.baseDir ?? dirname(abs) });
}
