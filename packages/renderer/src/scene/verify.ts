import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { AudioLibrarySchema, type AudioLibrary } from "@animation-studio/audio";
import { CharacterBibleSchema, LocationBibleSchema } from "@animation-studio/cloud";
import {
  findWorkspaceRoot,
  loadStudioConfig,
  resolveCategoryConfig,
  validateEpisodeLicenseManifest,
  type StudioConfig,
} from "@animation-studio/core";
import { CANVAS_16X9, CANVAS_9X16, SHORTS_SAFE_ZONE, computeResponsiveLayout } from "../engine/layout.js";
import { validateAtlasRoutePhysics, validateTacticalArrowPhysics } from "../maps/geo.js";
import {
  EpisodeSceneSchema,
  computeFramingShifts,
  getEpisodeDurationMs,
  type EpisodeScene,
  type SceneShot,
} from "./schema.js";

export const MIN_FRAMING_SHIFTS_PER_MINUTE = 3.0;
export const MAX_SHORT_DURATION_SECONDS = 120;
export const MAX_STATIC_HOLD_16X9_MS = 5000;
export const MAX_DARK_ROMANCE_TENSION_HOLD_16X9_MS = 7500;
export const MIN_COMEDY_DEADPAN_HOLD_MS = 1200;
export const MAX_COMEDY_DEADPAN_HOLD_MS = 2500;
export const MAX_STATIC_HOLD_9X16_MS = 3500;
export const MAX_DARK_ROMANCE_SHORT_HOLD_9X16_MS = 4000;
export const MIN_WCAG_CONTRAST_RATIO = 4.5;

const WATERMARK_9X16_BOX = { x: 60, y: 150, width: 260, height: 48 } as const;

const PRE_MODERN_WORLD_TAG_RE = /\b(?:gothic_manor|victorian|medieval|ancient|feudal|edwardian|renaissance|classical|imperial_1904)\b/i;
const MODERN_ANACHRONISM_PROPS = new Set([
  "smartphone",
  "iphone",
  "android_phone",
  "laptop",
  "tablet",
  "ipad",
  "smartwatch",
  "drone",
  "wifi_router",
]);

const LEAKED_TTS_TAG_RE =
  /(?:<(?:laugh|laughs|sigh|sighs|gasp|whisper|cry|pause|beat|chuckle)[^>]*>|\[(?:BEAT|BGM CUT|ENERGETIC|DEADPAN|FAST LIST|WHISPER|INTERNAL MONOLOGUE|S1|S2|LAUGH|SIGH)(?:\s+[^\]]*)?\])/i;
const CRUSHED_KNOWN_RE =
  /\b(?:crossingtheir|intothe|fromthe|withthe|tothe|ofthe|onthe|inthe|forthe|atthe|bythe)\b/i;
const MISSING_SPACE_PUNCT_RE = /[a-z][.!?][A-Z][a-z]/;
const FORBIDDEN_PNG_CHUNKS = new Set(["tEXt", "iTXt", "zTXt", "eXIf", "caBX"]);
const UNSCRUBBED_PATH_RE = /(?:_raw(?:\.[a-z0-9]+)?$|unscrubbed|\.xmp$)/i;

export interface VerifySceneOptions {
  baseDir?: string;
  config?: StudioConfig;
  audioLibraryPath?: string;
  minFramingShiftsPerMinute?: number;
  maxStaticHold16x9Ms?: number;
  maxStaticHold9x16Ms?: number;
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

function loadJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

function parseHexRgb(color: string): [number, number, number] | null {
  const m = color.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (m) {
    const hex = m[1]!;
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  const m3 = color.trim().match(/^#([0-9a-fA-F]{3})$/);
  if (m3) {
    const h = m3[1]!;
    return [
      parseInt(h[0]! + h[0]!, 16),
      parseInt(h[1]! + h[1]!, 16),
      parseInt(h[2]! + h[2]!, 16),
    ];
  }
  return null;
}

function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Computes WCAG 2.1 contrast ratio between two `#RRGGBB` / `#RGB` colors.
 * Returns `null` if either color is not a parseable hex color.
 */
export function computeContrastRatio(fgColor: string, bgColor: string): number | null {
  const fg = parseHexRgb(fgColor);
  const bg = parseHexRgb(bgColor);
  if (!fg || !bg) return null;
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

/**
 * Lints diegetic art text, UI labels, or SRT text for leaked TTS direction tags
 * and crushed words (e.g. `crossingtheir`, missing space after punctuation, or
 * runaway unspaced alpha tokens >= 24 chars).
 */
export function lintDiegeticText(text: string): string[] {
  const issues: string[] = [];
  if (!text) return issues;
  const tagMatch = text.match(LEAKED_TTS_TAG_RE);
  if (tagMatch) {
    issues.push(`leaked TTS/direction tag "${tagMatch[0]}"`);
  }
  const crushedMatch = text.match(CRUSHED_KNOWN_RE);
  if (crushedMatch) {
    issues.push(`crushed word "${crushedMatch[0]}"`);
  }
  const punctMatch = text.match(MISSING_SPACE_PUNCT_RE);
  if (punctMatch) {
    issues.push(`missing whitespace after punctuation ("${punctMatch[0]}")`);
  }
  // Ignore URLs when scanning for long unspaced alpha tokens.
  const withoutUrls = text.replace(/https?:\/\/\S+/gi, " ");
  for (const tok of withoutUrls.split(/\s+/)) {
    const letters = tok.replace(/[^a-zA-Z]/g, "");
    if (letters.length >= 24) {
      issues.push(`suspiciously long unspaced word "${tok}" (${letters.length} chars)`);
    }
  }
  return issues;
}

/**
 * Scans a local PNG binary header/chunks for unscrubbed metadata/C2PA chunks
 * (`tEXt`, `iTXt`, `zTXt`, `eXIf`, `caBX`).
 */
export function scanPngForMetadataChunks(filePath: string): string[] {
  const buf = readFileSync(filePath);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(sig)) {
    return [];
  }
  const found: string[] = [];
  let offset = 8;
  while (offset + 12 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("ascii");
    if (FORBIDDEN_PNG_CHUNKS.has(type)) {
      found.push(type);
    }
    const next = offset + 12 + len;
    if (next <= offset || next > buf.length || type === "IEND") break;
    offset = next;
  }
  return Array.from(new Set(found));
}

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
): boolean {
  return !(
    a.x + a.width <= b.x ||
    a.x >= b.x + b.width ||
    a.y + a.height <= b.y ||
    a.y >= b.y + b.height
  );
}

function hasActiveAudioTag(library: AudioLibrary, kind: "bgm" | "sfx", tag: string): boolean {
  const needle = tag.toLowerCase();
  return library.tracks.some(
    (t) =>
      t.status === "active" &&
      t.kind === kind &&
      (t.bucket.toLowerCase() === needle ||
        t.tags.some((x) => x.toLowerCase() === needle) ||
        (t.mood_tags ?? []).some((x) => x.toLowerCase() === needle)),
  );
}

function hasExplicitMotionOrOverlay(shot: SceneShot): boolean {
  return Boolean(
    (shot.motion_preset && shot.motion_preset !== "none") ||
      shot.camera.shake > 0 ||
      shot.map_overlay ||
      shot.vintage_atlas ||
      shot.cutaway_text ||
      shot.atmosphere?.rain ||
      shot.atmosphere?.dust ||
      shot.location_layers?.background ||
      shot.location_layers?.midground ||
      shot.location_layers?.foreground ||
      shot.history_gag ||
      (shot.history_story_overlays && shot.history_story_overlays.length > 0) ||
      (shot.history_vehicles && shot.history_vehicles.length > 0) ||
      shot.flf2v_clip ||
      shot.series_outro ||
      (shot.beat_frames && shot.beat_frames.length > 0),
  );
}

function maxStaticSpanMs(
  segStartMs: number,
  segEndMs: number,
  shot: SceneShot,
): number {
  const beatTimes = (shot.visual_beats ?? [])
    .map((b) => shot.start_ms + b.at_ms)
    .filter((t) => t > segStartMs && t < segEndMs)
    .sort((a, b) => a - b);

  let prev = segStartMs;
  let maxGap = 0;
  for (const t of beatTimes) {
    maxGap = Math.max(maxGap, t - prev);
    prev = t;
  }
  maxGap = Math.max(maxGap, segEndMs - prev);
  return maxGap;
}

function parseEarliestYear(label?: string): number | null {
  if (!label) return null;
  const m = label.match(/\b(\d{4})\b/);
  return m ? Number(m[1]) : null;
}

function isValidDeadpanHold(category: string, shot: SceneShot): boolean {
  if ((category !== "comedy" && category !== "history") || shot.hold_mode !== "deadpan_hold") {
    return false;
  }
  const dur = shot.end_ms - shot.start_ms;
  return dur >= MIN_COMEDY_DEADPAN_HOLD_MS && dur <= MAX_COMEDY_DEADPAN_HOLD_MS;
}

export function verifyScene(
  sceneInput: unknown,
  options?: VerifySceneOptions,
): VerifySceneResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const minShiftsPerMin = options?.minFramingShiftsPerMinute ?? MIN_FRAMING_SHIFTS_PER_MINUTE;
  const maxStatic16x9Ms = options?.maxStaticHold16x9Ms ?? MAX_STATIC_HOLD_16X9_MS;

  const parsed = EpisodeSceneSchema.safeParse(sceneInput);
  if (!parsed.success) {
    return {
      valid: false,
      durationMs: 0,
      framingShifts: 0,
      framingShiftsPerMinute: 0,
      errors: parsed.error.issues.map(
        (i) => `Schema ${i.path.join(".") || "<root>"}: ${i.message}`,
      ),
      warnings,
    };
  }

  const scene = parsed.data;
  const isDarkRomance = scene.category === "dark_romance";
  const isComedy = scene.category === "comedy";
  const maxStatic9x16Ms =
    options?.maxStaticHold9x16Ms ??
    (isDarkRomance ? MAX_DARK_ROMANCE_SHORT_HOLD_9X16_MS : MAX_STATIC_HOLD_9X16_MS);

  const workspaceRoot = (() => {
    try {
      return findWorkspaceRoot();
    } catch {
      return process.cwd();
    }
  })();
  const baseDir = options?.baseDir ? resolve(options.baseDir) : workspaceRoot;
  const config = options?.config ?? loadStudioConfig();
  const resolveAssetPath = (p: string) => (p.startsWith("/") ? p : resolve(baseDir, p));

  // 1. Monotonic, gapless timeline timing
  if (scene.timeline[0]!.start_ms !== 0) {
    errors.push(`Timeline must start at 0ms (got ${scene.timeline[0]!.start_ms}ms)`);
  }
  for (let i = 1; i < scene.timeline.length; i += 1) {
    const prev = scene.timeline[i - 1]!;
    const curr = scene.timeline[i]!;
    if (curr.start_ms < prev.end_ms) {
      errors.push(
        `Shot "${curr.shot_id}" overlaps "${prev.shot_id}" (${curr.start_ms}ms < ${prev.end_ms}ms)`,
      );
    } else if (curr.start_ms > prev.end_ms) {
      errors.push(
        `Timeline gap between "${prev.shot_id}" (${prev.end_ms}ms) and "${curr.shot_id}" (${curr.start_ms}ms)`,
      );
    }
  }

  const durationMs = getEpisodeDurationMs(scene);
  const framingShifts = computeFramingShifts(scene.timeline);
  const durationMinutes = durationMs / 60_000;
  const framingShiftsPerMinute =
    durationMinutes > 0 ? Number((framingShifts / durationMinutes).toFixed(2)) : 0;

  // 2. Anti-Template Director Bar: minimum 3 camera/framing shifts per minute
  if (framingShiftsPerMinute < minShiftsPerMin) {
    errors.push(
      `Anti-template check failed: ${framingShifts} framing shifts over ${durationMinutes.toFixed(2)}m ` +
        `(${framingShiftsPerMinute}/min) is below the minimum ${minShiftsPerMin}/min. Add purposeful shot/zoom/pan/location shifts.`,
    );
  }

  // 3. Category config, Shorts bounds, and caption burn-flag match
  let resolvedCat: ReturnType<typeof resolveCategoryConfig> | null = null;
  try {
    resolvedCat = resolveCategoryConfig(config, scene.category, { language: scene.language });
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  if (resolvedCat) {
    const shortPreset = resolvedCat.category.format_presets.shorts;
    const maxShortSec = Math.min(shortPreset.max_duration_seconds, MAX_SHORT_DURATION_SECONDS);
    for (const clip of scene.shorts_clips) {
      const clipDurSec = (clip.end_ms - clip.start_ms) / 1000;
      if (clip.end_ms > durationMs) {
        errors.push(
          `Short "${clip.short_id}" ends at ${clip.end_ms}ms past episode end (${durationMs}ms)`,
        );
      }
      if (clipDurSec < shortPreset.min_duration_seconds || clipDurSec > maxShortSec) {
        errors.push(
          `Short "${clip.short_id}" duration ${clipDurSec.toFixed(1)}s is outside category bounds ` +
            `(${shortPreset.min_duration_seconds}–${maxShortSec}s)`,
        );
      }
    }
  }

  // 3b. Short9x16 timeline coverage, static-hold ceilings & safe-zone bounds
  const sortedTimeline = [...scene.timeline].sort((a, b) => a.start_ms - b.start_ms);
  for (const clip of scene.shorts_clips) {
    const overlapping = sortedTimeline.filter(
      (s) => s.end_ms > clip.start_ms && s.start_ms < clip.end_ms,
    );
    if (overlapping.length === 0) {
      errors.push(
        `Short "${clip.short_id}" (${clip.start_ms}ms–${clip.end_ms}ms) has zero covering timeline shots (completely blank/uncovered).`,
      );
      continue;
    }

    let cursor = clip.start_ms;
    for (const shot of overlapping) {
      const ovStart = Math.max(clip.start_ms, shot.start_ms);
      const ovEnd = Math.min(clip.end_ms, shot.end_ms);
      if (ovStart > cursor) {
        errors.push(
          `Short "${clip.short_id}" has an uncovered/blank timeline gap from ${cursor}ms to ${ovStart}ms.`,
        );
      }
      cursor = Math.max(cursor, ovEnd);

      const segDur = ovEnd - ovStart;
      if (
        segDur <= 250 &&
        overlapping.length > 1 &&
        (ovStart === clip.start_ms || ovEnd === clip.end_ms)
      ) {
        warnings.push(
          `Short "${clip.short_id}" has a ${segDur}ms boundary bleed into shot "${shot.shot_id}" ` +
            `(${(ovStart / 1000).toFixed(2)}s–${(ovEnd / 1000).toFixed(2)}s); align Short cuts cleanly to shot boundaries.`,
        );
      }

      if (shot.characters.length > 0) {
        const layout9 = computeResponsiveLayout({
          aspect: "9:16",
          characters: shot.characters,
          reframeStrategy: clip.reframe_strategy,
          camera: shot.camera,
        });
        for (const p of layout9.placements) {
          if (
            p.x < SHORTS_SAFE_ZONE.left ||
            p.y < SHORTS_SAFE_ZONE.top ||
            p.x + p.width > CANVAS_9X16.width - SHORTS_SAFE_ZONE.right ||
            p.y + p.height > CANVAS_9X16.height - SHORTS_SAFE_ZONE.bottom
          ) {
            errors.push(
              `Safe-zone violation (9:16): Short "${clip.short_id}" shot "${shot.shot_id}" character "${p.character_id}" exits YouTube Shorts safe zone.`,
            );
          }
        }
      }

      if (segDur > maxStatic9x16Ms && !isValidDeadpanHold(scene.category, shot)) {
        const relStartSec = ((ovStart - clip.start_ms) / 1000).toFixed(2);
        const relEndSec = ((ovEnd - clip.start_ms) / 1000).toFixed(2);
        const maxGap = maxStaticSpanMs(ovStart, ovEnd, shot);
        const hasFocalSubject =
          shot.characters.length > 0 ||
          Boolean(shot.map_overlay) ||
          Boolean(shot.vintage_atlas) ||
          Boolean(shot.cutaway_text) ||
          Boolean(shot.history_gag) ||
          Boolean(shot.history_story_overlays && shot.history_story_overlays.length > 0) ||
          Boolean(shot.history_vehicles && shot.history_vehicles.length > 0) ||
          Boolean(shot.flf2v_clip) ||
          Boolean(shot.series_outro) ||
          Boolean(shot.whole_scene_plate && shot.beat_frames && shot.beat_frames.length > 0) ||
          (isComedy && shot.backdrop_mode === "emotion_stage");

        if (!hasFocalSubject && maxGap > maxStatic9x16Ms) {
          errors.push(
            `Blank/empty visual stretch in Short "${clip.short_id}": shot "${shot.shot_id}" ` +
              `(${relStartSec}s–${relEndSec}s, ${(maxGap / 1000).toFixed(2)}s > ${(maxStatic9x16Ms / 1000).toFixed(1)}s) ` +
              `has no characters, map, cutaway, or visual beats.`,
          );
        } else if (!hasExplicitMotionOrOverlay(shot) && maxGap > maxStatic9x16Ms) {
          errors.push(
            `Static hold violation (9:16): Short "${clip.short_id}" shot "${shot.shot_id}" ` +
              `(${relStartSec}s–${relEndSec}s) is held statically for ${(maxGap / 1000).toFixed(2)}s ` +
              `(> ${(maxStatic9x16Ms / 1000).toFixed(1)}s) without motion, overlay, or visual beat change.`,
          );
        }
      }
    }

    const expectedEnd = Math.min(clip.end_ms, durationMs);
    if (cursor < expectedEnd) {
      errors.push(
        `Short "${clip.short_id}" has an uncovered/blank timeline tail from ${cursor}ms to ${expectedEnd}ms.`,
      );
    }
  }

  // 4. Audio library validation
  const audioLibPath =
    options?.audioLibraryPath ?? join(workspaceRoot, "assets", "audio", "audio_library.json");
  let audioLib: AudioLibrary | null = null;
  if (existsSync(audioLibPath)) {
    try {
      audioLib = AudioLibrarySchema.parse(loadJson(audioLibPath));
    } catch (err) {
      errors.push(
        `Invalid audio_library.json at ${audioLibPath}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // 5. Character & Location Bibles
  const loadedCharBibles = new Map<string, ReturnType<typeof CharacterBibleSchema.parse>>();
  for (const [charId, relPath] of Object.entries(scene.character_bibles)) {
    const full = resolveAssetPath(relPath);
    if (!existsSync(full)) {
      errors.push(`Character Bible not found for "${charId}": ${full}`);
      continue;
    }
    try {
      loadedCharBibles.set(charId, CharacterBibleSchema.parse(loadJson(full)));
    } catch (err) {
      errors.push(
        `Invalid Character Bible for "${charId}": ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const loadedLocBibles = new Map<string, ReturnType<typeof LocationBibleSchema.parse>>();
  for (const [locId, relPath] of Object.entries(scene.location_bibles)) {
    const full = resolveAssetPath(relPath);
    if (!existsSync(full)) {
      errors.push(`Location Bible not found for "${locId}": ${full}`);
      continue;
    }
    try {
      loadedLocBibles.set(locId, LocationBibleSchema.parse(loadJson(full)));
    } catch (err) {
      errors.push(
        `Invalid Location Bible for "${locId}": ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const requiresBibles = scene.style_pack === "noir_manhwa_cinema";
  const isHistory = scene.category === "history";
  let prevContinuityShot: SceneShot | null = null;
  let flf2vTotalMs = 0;

  const checkAssetScrubbing = (shotId: string, fieldName: string, assetPath: string) => {
    if (/^(https?:\/\/|data:|blob:)/i.test(assetPath)) return;
    if (UNSCRUBBED_PATH_RE.test(assetPath)) {
      errors.push(
        `Un-scrubbed asset reference in shot "${shotId}" (${fieldName}): "${assetPath}" looks like raw/unscrubbed media or sidecar.`,
      );
      return;
    }
    const full = resolveAssetPath(assetPath);
    if (existsSync(full) && /\.png$/i.test(full)) {
      const leaked = scanPngForMetadataChunks(full);
      if (leaked.length > 0) {
        errors.push(
          `Un-scrubbed PNG metadata chunks (${leaked.join(", ")}) detected in shot "${shotId}" (${fieldName}): ${assetPath}`,
        );
      }
    }
  };

  for (const shot of scene.timeline) {
    const shotDurMs = shot.end_ms - shot.start_ms;

    // 5a. Mandatory visual_intent (strict v2)
    if (!shot.visual_intent || shot.visual_intent.trim().length < 4) {
      errors.push(
        `Missing visual_intent in shot "${shot.shot_id}": every v2 shot must describe how visuals connect to the spoken beat.`,
      );
    }

    // 5b. Dialogue-to-shot duration sync
    if (shot.dialogue_duration_ms !== undefined && shot.dialogue_duration_ms > shotDurMs) {
      errors.push(
        `Dialogue sync violation in shot "${shot.shot_id}": dialogue_duration_ms (${shot.dialogue_duration_ms}ms) exceeds shot duration (${shotDurMs}ms).`,
      );
    }

    // 5c. Whitelist backdrop_mode: "emotion_stage" strictly in comedy
    if (shot.backdrop_mode === "emotion_stage" && !isComedy) {
      errors.push(
        `Invalid backdrop_mode "emotion_stage" in shot "${shot.shot_id}": emotion_stage is whitelisted ONLY for comedy (got "${scene.category}").`,
      );
    }

    // 5d. Blank / empty frame check & genre-aware hold ceilings
    const hasVisualContent = Boolean(
      shot.location_image_src ||
        shot.location_layers?.background ||
        shot.cg_plate_src ||
        loadedLocBibles.has(shot.location_id) ||
        shot.map_overlay ||
        shot.vintage_atlas ||
        shot.characters.length > 0 ||
        shot.cutaway_text ||
        shot.history_backdrop ||
        shot.history_gag ||
        (shot.history_story_overlays && shot.history_story_overlays.length > 0) ||
        (shot.history_vehicles && shot.history_vehicles.length > 0) ||
        shot.flf2v_clip ||
        shot.series_outro ||
        (shot.whole_scene_plate && shot.beat_frames && shot.beat_frames.length > 0) ||
        (isComedy && shot.backdrop_mode === "emotion_stage") ||
        (shot.visual_beats && shot.visual_beats.length > 0),
    );
    if (!hasVisualContent) {
      errors.push(
        `Blank frame violation: shot "${shot.shot_id}" (${(shot.start_ms / 1000).toFixed(2)}s–${(shot.end_ms / 1000).toFixed(2)}s) ` +
          `has no background image, Location Bible, map, character, cutaway, or visual beat.`,
      );
    }

    if (shot.hold_mode === "deadpan_hold") {
      if (!isComedy && !isHistory) {
        errors.push(
          `Invalid hold_mode "deadpan_hold" in shot "${shot.shot_id}": only allowed in comedy or history (got "${scene.category}").`,
        );
      } else if (shotDurMs < MIN_COMEDY_DEADPAN_HOLD_MS || shotDurMs > MAX_COMEDY_DEADPAN_HOLD_MS) {
        errors.push(
          `${isHistory ? "History" : "Comedy"} deadpan_hold violation in shot "${shot.shot_id}": duration ${shotDurMs}ms must stay within ${MIN_COMEDY_DEADPAN_HOLD_MS}–${MAX_COMEDY_DEADPAN_HOLD_MS}ms.`,
        );
      }
    } else if (shot.hold_mode === "tension_hold") {
      if (!isDarkRomance) {
        errors.push(
          `Invalid hold_mode "tension_hold" in shot "${shot.shot_id}": only allowed in dark_romance (got "${scene.category}").`,
        );
      } else if (shotDurMs > MAX_DARK_ROMANCE_TENSION_HOLD_16X9_MS) {
        errors.push(
          `Dark Romance tension_hold violation in shot "${shot.shot_id}": duration ${shotDurMs}ms exceeds ${MAX_DARK_ROMANCE_TENSION_HOLD_16X9_MS}ms ceiling.`,
        );
      } else if (!hasExplicitMotionOrOverlay(shot)) {
        errors.push(
          `Dark Romance tension_hold violation in shot "${shot.shot_id}": tension_hold requires active parallax, particle, atmosphere, or motion (never frozen).`,
        );
      }
    } else if (shotDurMs > maxStatic16x9Ms && !hasExplicitMotionOrOverlay(shot)) {
      const maxGap = maxStaticSpanMs(shot.start_ms, shot.end_ms, shot);
      if (maxGap > maxStatic16x9Ms) {
        errors.push(
          `Static hold violation (16:9): shot "${shot.shot_id}" (${(shot.start_ms / 1000).toFixed(2)}s–${(shot.end_ms / 1000).toFixed(2)}s) ` +
            `is held statically for ${(maxGap / 1000).toFixed(2)}s (> ${(maxStatic16x9Ms / 1000).toFixed(1)}s) ` +
            `without motion, overlay, or visual beat change.`,
        );
      }
    }

    // 5e. Offline d3-geo Vintage Atlas route/arrow physics & label lint
    if (shot.vintage_atlas) {
      for (const route of shot.vintage_atlas.routes) {
        const phys = validateAtlasRoutePhysics(route);
        if (!phys.valid) {
          for (const v of phys.violations) {
            errors.push(`Domain physics violation in shot "${shot.shot_id}": ${v.message}`);
          }
        }
        if (route.label) {
          for (const issue of lintDiegeticText(route.label)) {
            errors.push(`Diegetic text lint in shot "${shot.shot_id}" route "${route.id}": ${issue}`);
          }
        }
      }
      for (const arrow of shot.vintage_atlas.tactical_arrows ?? []) {
        const phys = validateTacticalArrowPhysics(arrow);
        if (!phys.valid) {
          for (const v of phys.violations) {
            errors.push(`Domain physics violation in shot "${shot.shot_id}" tactical_arrow "${arrow.id}": ${v.message}`);
          }
        }
        if (arrow.label) {
          for (const issue of lintDiegeticText(arrow.label)) {
            errors.push(`Diegetic text lint in shot "${shot.shot_id}" tactical_arrow "${arrow.id}": ${issue}`);
          }
        }
      }
      for (const pin of shot.vintage_atlas.pins) {
        for (const issue of lintDiegeticText(pin.label)) {
          errors.push(`Diegetic text lint in shot "${shot.shot_id}" pin "${pin.id}": ${issue}`);
        }
        if (pin.era_label) {
          for (const issue of lintDiegeticText(pin.era_label)) {
            errors.push(`Diegetic text lint in shot "${shot.shot_id}" pin "${pin.id}" era_label: ${issue}`);
          }
        }
      }
      for (const field of [
        shot.vintage_atlas.era_label,
        shot.vintage_atlas.year_label,
        shot.vintage_atlas.stat_callout,
      ]) {
        if (field) {
          for (const issue of lintDiegeticText(field)) {
            errors.push(`Diegetic text lint in shot "${shot.shot_id}" vintage_atlas: ${issue}`);
          }
        }
      }
    }

    // 5f. World-tag / era anachronism check
    const effectiveWorldTag = shot.world_tag ?? scene.world_tag ?? "";
    const effectiveYear =
      scene.era_year ??
      parseEarliestYear(shot.vintage_atlas?.year_label) ??
      parseEarliestYear(shot.map_overlay?.year_label);
    const isPreModern =
      PRE_MODERN_WORLD_TAG_RE.test(effectiveWorldTag) ||
      (effectiveYear !== null && effectiveYear < 1995);
    if (isPreModern && shot.camera.shot_type !== "cutaway") {
      const allProps = [
        ...shot.props,
        ...shot.characters.flatMap((c) => c.props),
      ];
      for (const prop of allProps) {
        if (MODERN_ANACHRONISM_PROPS.has(prop.toLowerCase())) {
          errors.push(
            `World-tag anachronism in shot "${shot.shot_id}": modern prop "${prop}" inside "${effectiveWorldTag || effectiveYear}" (only allowed in cutaway gags).`,
          );
        }
      }
    }

    // 5g. Continuity state check across consecutive shots in same location
    if (shot.continuity_state) {
      if (
        prevContinuityShot &&
        prevContinuityShot.location_id === shot.location_id &&
        !shot.continuity_state.scene_break &&
        prevContinuityShot.continuity_state
      ) {
        const prevC = prevContinuityShot.continuity_state;
        const currC = shot.continuity_state;
        for (const key of ["wardrobe", "outerwear", "hair"] as const) {
          if (prevC[key] && currC[key] && prevC[key] !== currC[key]) {
            errors.push(
              `Continuity violation in shot "${shot.shot_id}": ${key} changed from "${prevC[key]}" to "${currC[key]}" without continuity_state.scene_break=true.`,
            );
          }
        }
        if (prevC.injuries && currC.injuries) {
          const prevSet = [...prevC.injuries].sort().join("|");
          const currSet = [...currC.injuries].sort().join("|");
          if (prevSet !== currSet) {
            errors.push(
              `Continuity violation in shot "${shot.shot_id}": injuries changed from [${prevSet}] to [${currSet}] without continuity_state.scene_break=true.`,
            );
          }
        }
      }
      prevContinuityShot = shot;
    } else if (prevContinuityShot && prevContinuityShot.location_id !== shot.location_id) {
      prevContinuityShot = null;
    }

    // 5h. 16:9 safe-zone layout check for characters
    if (shot.characters.length > 0) {
      const layout16 = computeResponsiveLayout({
        aspect: "16:9",
        characters: shot.characters,
        camera: shot.camera,
      });
      for (const p of layout16.placements) {
        if (
          p.x < 0 ||
          p.y < 0 ||
          p.x + p.width > CANVAS_16X9.width ||
          p.y + p.height > CANVAS_16X9.height
        ) {
          errors.push(
            `Safe-zone violation (16:9): shot "${shot.shot_id}" character "${p.character_id}" exits 1920x1080 bounds.`,
          );
        }
      }
    }

    // 5i. UI overlays: WCAG 4.5:1 contrast, safe-zone bounds, collisions & text lint
    if (shot.ui_overlays && shot.ui_overlays.length > 0) {
      const seenBoxes: Array<{ id: string; aspect: "16:9" | "9:16"; box: { x: number; y: number; width: number; height: number } }> = [];
      for (const ui of shot.ui_overlays) {
        const ratio = computeContrastRatio(ui.fg_color, ui.bg_color);
        if (ratio !== null && ratio < MIN_WCAG_CONTRAST_RATIO) {
          errors.push(
            `WCAG contrast violation in shot "${shot.shot_id}" overlay "${ui.id}": ${ui.fg_color} on ${ui.bg_color} is ${ratio}:1 (< ${MIN_WCAG_CONTRAST_RATIO}:1 minimum).`,
          );
        }
        for (const issue of lintDiegeticText(ui.text)) {
          errors.push(`Diegetic text lint in shot "${shot.shot_id}" overlay "${ui.id}": ${issue}`);
        }
        if (ui.box) {
          const aspect = ui.aspect ?? "16:9";
          if (aspect === "9:16") {
            if (
              ui.box.x < SHORTS_SAFE_ZONE.left ||
              ui.box.y < SHORTS_SAFE_ZONE.top ||
              ui.box.x + ui.box.width > CANVAS_9X16.width - SHORTS_SAFE_ZONE.right ||
              ui.box.y + ui.box.height > CANVAS_9X16.height - SHORTS_SAFE_ZONE.bottom
            ) {
              errors.push(
                `Safe-zone violation (9:16) in shot "${shot.shot_id}" overlay "${ui.id}": box exits YouTube Shorts safe zone.`,
              );
            }
            if (rectsOverlap(ui.box, WATERMARK_9X16_BOX)) {
              errors.push(
                `Watermark collision (9:16) in shot "${shot.shot_id}" overlay "${ui.id}": box overlaps top-left @handle watermark.`,
              );
            }
          } else {
            if (
              ui.box.x < 24 ||
              ui.box.y < 24 ||
              ui.box.x + ui.box.width > CANVAS_16X9.width - 24 ||
              ui.box.y + ui.box.height > CANVAS_16X9.height - 24
            ) {
              errors.push(
                `Safe-zone violation (16:9) in shot "${shot.shot_id}" overlay "${ui.id}": box exits 1920x1080 safe margin.`,
              );
            }
          }
          for (const prev of seenBoxes) {
            if (prev.aspect === aspect && rectsOverlap(ui.box, prev.box)) {
              errors.push(
                `Overlay collision (${aspect}) in shot "${shot.shot_id}": "${ui.id}" overlaps "${prev.id}".`,
              );
            }
          }
          seenBoxes.push({ id: ui.id, aspect, box: ui.box });
        }
      }
    }

    // 5j. Cutaway & visual beat text + contrast lint
    if (shot.cutaway_text) {
      for (const issue of lintDiegeticText(shot.cutaway_text)) {
        errors.push(`Diegetic text lint in shot "${shot.shot_id}" cutaway_text: ${issue}`);
      }
    }
    for (const beat of shot.visual_beats ?? []) {
      if (beat.accent_color) {
        const ratio = computeContrastRatio(beat.accent_color, "#1C2522");
        if (ratio !== null && ratio < MIN_WCAG_CONTRAST_RATIO) {
          errors.push(
            `WCAG contrast violation in shot "${shot.shot_id}" visual_beat "${beat.kind}": accent ${beat.accent_color} on #1C2522 is ${ratio}:1 (< ${MIN_WCAG_CONTRAST_RATIO}:1 minimum).`,
          );
        }
      }
      if (beat.text) {
        for (const issue of lintDiegeticText(beat.text)) {
          errors.push(`Diegetic text lint in shot "${shot.shot_id}" visual_beat "${beat.kind}": ${issue}`);
        }
      }
      if (beat.subtext) {
        for (const issue of lintDiegeticText(beat.subtext)) {
          errors.push(`Diegetic text lint in shot "${shot.shot_id}" visual_beat "${beat.kind}" subtext: ${issue}`);
        }
      }
    }

    // 5k. Phase 5 History FLF2V, Gag & Storytelling Overlay validation
    if (shot.flf2v_clip) {
      flf2vTotalMs += shotDurMs;
      if (isHistory && shot.flf2v_clip.quantized_fps !== 12) {
        errors.push(
          `History FLF2V cadence violation in shot "${shot.shot_id}": quantized_fps must be 12 (got ${shot.flf2v_clip.quantized_fps}).`,
        );
      }
      for (const [k, src] of [
        ["video_src", shot.flf2v_clip.video_src],
        ["start_frame_src", shot.flf2v_clip.start_frame_src],
        ["end_frame_src", shot.flf2v_clip.end_frame_src],
      ] as const) {
        if (!src) continue;
        checkAssetScrubbing(shot.shot_id, `flf2v_clip.${k}`, src);
        if (!/^(https?:\/\/|data:|blob:)/i.test(src) && !existsSync(resolveAssetPath(src))) {
          errors.push(`Shot "${shot.shot_id}" missing flf2v_clip.${k}: ${resolveAssetPath(src)}`);
        }
      }
    }

    if (shot.history_gag) {
      const g = shot.history_gag;
      const lintStr = (label: string, text?: string) => {
        if (!text) return;
        for (const issue of lintDiegeticText(text)) {
          errors.push(`Diegetic text lint in shot "${shot.shot_id}" history_gag.${label}: ${issue}`);
        }
      };
      const checkContrast = (label: string, fg: string | undefined, bg: string) => {
        if (!fg) return;
        const ratio = computeContrastRatio(fg, bg);
        if (ratio !== null && ratio < MIN_WCAG_CONTRAST_RATIO) {
          errors.push(
            `WCAG contrast violation in shot "${shot.shot_id}" history_gag.${label}: ${fg} on ${bg} is ${ratio}:1 (< ${MIN_WCAG_CONTRAST_RATIO}:1 minimum).`,
          );
        }
      };
      if (g.kind === "fake_chat") {
        lintStr("channel_name", g.channel_name);
        lintStr("platform_badge", g.platform_badge);
        lintStr("typing_sender", g.typing_sender);
        for (const [mi, m] of g.messages.entries()) {
          lintStr(`messages[${mi}].sender`, m.sender);
          lintStr(`messages[${mi}].text`, m.text);
          lintStr(`messages[${mi}].role`, m.role);
          checkContrast(`messages[${mi}].avatar_color`, m.avatar_color, "#F6EFE2");
        }
      } else if (g.kind === "versus_clash") {
        lintStr("round_label", g.round_label);
        lintStr("vs_label", g.vs_label);
        lintStr("left.name", g.left.name);
        lintStr("left.subtitle", g.left.subtitle);
        lintStr("right.name", g.right.name);
        lintStr("right.subtitle", g.right.subtitle);
        checkContrast("left.accent_color", g.left.accent_color, "#1C2522");
        checkContrast("right.accent_color", g.right.accent_color, "#1C2522");
      } else if (g.kind === "checklist_strike") {
        lintStr("title", g.title);
        lintStr("subtitle", g.subtitle);
        lintStr("stamp_text", g.stamp_text);
        checkContrast("stamp_color", g.stamp_color, "#F6EFE2");
        for (const [ii, item] of g.items.entries()) {
          lintStr(`items[${ii}].text`, item.text);
        }
      } else if (g.kind === "prop_popup") {
        lintStr("headline", g.headline);
        lintStr("subtext", g.subtext);
        lintStr("date_tag", g.date_tag);
        lintStr("stamp_text", g.stamp_text);
      }
    }

    if (shot.history_story_overlays && shot.history_story_overlays.length > 0) {
      for (const [oi, o] of shot.history_story_overlays.entries()) {
        const lintStr = (label: string, text?: string) => {
          if (!text) return;
          for (const issue of lintDiegeticText(text)) {
            errors.push(`Diegetic text lint in shot "${shot.shot_id}" history_story_overlays[${oi}].${label}: ${issue}`);
          }
        };
        const checkContrast = (label: string, fg: string | undefined, bg: string) => {
          if (!fg) return;
          const ratio = computeContrastRatio(fg, bg);
          if (ratio !== null && ratio < MIN_WCAG_CONTRAST_RATIO) {
            errors.push(
              `WCAG contrast violation in shot "${shot.shot_id}" history_story_overlays[${oi}].${label}: ${fg} on ${bg} is ${ratio}:1 (< ${MIN_WCAG_CONTRAST_RATIO}:1 minimum).`,
            );
          }
        };
        if (o.kind === "era_header") {
          lintStr("era_title", o.era_title);
          o.milestone_labels?.forEach((m, mi) => lintStr(`milestone_labels[${mi}]`, m));
        } else if (o.kind === "portrait_card") {
          lintStr("name", o.name);
          lintStr("rank_badge", o.rank_badge);
          lintStr("title", o.title);
          lintStr("dates", o.dates);
          checkContrast("faction_color", o.faction_color, "#F6EFE2");
          if (o.image_src) checkAssetScrubbing(shot.shot_id, `history_story_overlays[${oi}].image_src`, o.image_src);
        } else if (o.kind === "split_compare") {
          lintStr("header", o.header);
          lintStr("left_label", o.left_label);
          lintStr("left_value", o.left_value);
          lintStr("left_detail", o.left_detail);
          lintStr("right_label", o.right_label);
          lintStr("right_value", o.right_value);
          lintStr("right_detail", o.right_detail);
          checkContrast("left_accent", o.left_accent, "#1C2522");
          checkContrast("right_accent", o.right_accent, "#1C2522");
        } else if (o.kind === "battle_stat") {
          lintStr("title", o.title);
          lintStr("verdict_stamp", o.verdict_stamp);
          o.rows.forEach((r, ri) => {
            lintStr(`rows[${ri}].label`, r.label);
            lintStr(`rows[${ri}].unit`, r.unit);
            checkContrast(`rows[${ri}].accent_color`, r.accent_color, "#1C2522");
          });
        } else if (o.kind === "tactical_markers") {
          o.arrows.forEach((a, ai) => lintStr(`arrows[${ai}].label`, a.label));
          o.x_markers.forEach((x, xi) => lintStr(`x_markers[${xi}].label`, x.label));
        } else if (o.kind === "quote_card") {
          lintStr("quote", o.quote);
          lintStr("attribution", o.attribution);
          lintStr("role_badge", o.role_badge);
          lintStr("year_tag", o.year_tag);
        } else if (o.kind === "deadpan_beat") {
          lintStr("headline", o.headline);
          lintStr("punchline", o.punchline);
        } else if (o.kind === "archival_frame") {
          lintStr("caption", o.caption);
          lintStr("date_tag", o.date_tag);
          lintStr("source_credit", o.source_credit);
          if (o.image_src) checkAssetScrubbing(shot.shot_id, `history_story_overlays[${oi}].image_src`, o.image_src);
        } else if (o.kind === "running_gag_counter") {
          lintStr("title", o.title);
          lintStr("subtext", o.subtext);
        }
      }
    }

    // 5k-1b. CinematicSeriesOutro validation (text lint, WCAG >= 4.5:1 on #0E0D0C, PNG scrubbing)
    if (shot.series_outro) {
      const o = shot.series_outro;
      for (const [label, text] of [
        ["eyebrow", o.eyebrow],
        ["next_episode_title", o.next_episode_title],
        ["teaser_line", o.teaser_line],
        ["continue_cta", o.continue_cta],
      ] as const) {
        if (!text) continue;
        for (const issue of lintDiegeticText(text)) {
          errors.push(`Diegetic text lint in shot "${shot.shot_id}" series_outro.${label}: ${issue}`);
        }
      }
      for (const [label, fg] of [
        ["accent_color", o.accent_color ?? "#E8B86D"],
        ["title_color", o.title_color ?? "#F5EAD4"],
      ] as const) {
        const ratio = computeContrastRatio(fg, "#0E0D0C");
        if (ratio !== null && ratio < MIN_WCAG_CONTRAST_RATIO) {
          errors.push(
            `WCAG contrast violation in shot "${shot.shot_id}" series_outro.${label}: ${fg} on #0E0D0C is ${ratio}:1 (< ${MIN_WCAG_CONTRAST_RATIO}:1 minimum).`,
          );
        }
      }
      if (o.plate_image_src) {
        checkAssetScrubbing(shot.shot_id, "series_outro.plate_image_src", o.plate_image_src);
      }
    }

    // 5k-2. Validate embedded war-room wall_map_atlas physics
    if (shot.wall_map_atlas) {
      for (const route of shot.wall_map_atlas.routes) {
        const phys = validateAtlasRoutePhysics(route);
        if (!phys.valid) {
          for (const v of phys.violations) {
            errors.push(`Domain physics violation in shot "${shot.shot_id}" wall_map_atlas: ${v.message}`);
          }
        }
      }
      for (const arrow of shot.wall_map_atlas.tactical_arrows ?? []) {
        const phys = validateTacticalArrowPhysics(arrow);
        if (!phys.valid) {
          for (const v of phys.violations) {
            errors.push(`Domain physics violation in shot "${shot.shot_id}" wall_map_atlas tactical_arrow "${arrow.id}": ${v.message}`);
          }
        }
      }
    }

    // 5k-3. Production History Anti-SVG-Placeholder Guard
    // Real production history scenes MUST provide forged character/background sprites
    // unless `allow_procedural_fallback: true` is explicitly set for dev/unit-tests.
    if (isHistory && scene.allow_procedural_fallback !== true) {
      const isNonSceneCutaway = Boolean(
        shot.vintage_atlas ||
          shot.flf2v_clip ||
          shot.cg_plate_src ||
          shot.history_gag ||
          shot.cutaway_text ||
          shot.series_outro ||
          shot.history_story_overlays?.some(
            (o) => o.kind === "split_compare" || o.kind === "archival_frame",
          ),
      );
      const locBibleEntry = loadedLocBibles.get(shot.location_id);
      const locVariantEntry = locBibleEntry?.variants[shot.location_variant];
      const hasForgedBg = Boolean(
        shot.location_image_src ||
          shot.location_layers?.background ||
          (locVariantEntry?.status === "approved" &&
            (locVariantEntry.image_path || locVariantEntry.layer_paths?.background)),
      );
      if (!isNonSceneCutaway && !hasForgedBg) {
        errors.push(
          `Procedural backdrop fallback forbidden in production history shot "${shot.shot_id}": provide a forged location_image_src, location_layers.background, or approved Location Bible variant (or set allow_procedural_fallback: true for dev/tests).`,
        );
      }
      for (const ch of shot.characters) {
        const cb = loadedCharBibles.get(ch.character_id);
        const slotKey = ch.plate_slot ?? ch.expression;
        const slot = ch.plate_slot
          ? cb?.poses?.[ch.plate_slot] ?? cb?.cg_plates?.[ch.plate_slot] ?? cb?.expressions[ch.plate_slot]
          : cb?.expressions[ch.expression] ?? cb?.poses?.[ch.expression] ?? cb?.cg_plates?.[ch.expression];
        const hasForgedChar = Boolean(
          ch.image_src ||
            ch.mini_cycle?.sprite_sheet_src ||
            (slot?.status === "approved" && slot.image_path),
        );
        if (!hasForgedChar) {
          errors.push(
            `Procedural SVG character fallback forbidden in production history shot "${shot.shot_id}" for "${ch.character_id}": provide a forged image_src, mini_cycle.sprite_sheet_src, or approved Character Bible slot (or set allow_procedural_fallback: true for dev/tests).`,
          );
        }
      }
    }

    // 5l. Scrubbed asset path checks
    if (shot.location_image_src) checkAssetScrubbing(shot.shot_id, "location_image_src", shot.location_image_src);
    if (shot.cg_plate_src) checkAssetScrubbing(shot.shot_id, "cg_plate_src", shot.cg_plate_src);
    if (shot.beat_frames) {
      shot.beat_frames.forEach((bf, bi) =>
        checkAssetScrubbing(shot.shot_id, `beat_frames[${bi}].image_src`, bf.image_src),
      );
    }
    if (shot.location_layers) {
      for (const plane of ["background", "midground", "foreground"] as const) {
        const lp = shot.location_layers[plane];
        if (lp) checkAssetScrubbing(shot.shot_id, `location_layers.${plane}`, lp);
      }
    }

    // Location Bible check
    const locBible = loadedLocBibles.get(shot.location_id);
    if (requiresBibles && !locBible && !shot.cg_plate_src) {
      errors.push(
        `Shot "${shot.shot_id}" references location "${shot.location_id}" with no Location Bible registered in scene.location_bibles`,
      );
    } else if (locBible) {
      const variant = locBible.variants[shot.location_variant];
      if (!variant) {
        errors.push(
          `Shot "${shot.shot_id}" references unknown variant "${shot.location_variant}" for location "${shot.location_id}"`,
        );
      } else {
        if (requiresBibles && variant.status !== "approved") {
          errors.push(
            `Checkpoint 2 gate failed: location "${shot.location_id}/${shot.location_variant}" status is "${variant.status}" (must be "approved")`,
          );
        }
        const locDir = dirname(resolveAssetPath(scene.location_bibles[shot.location_id]!));
        if (variant.image_path) {
          const imgFull = resolve(locDir, variant.image_path);
          if (!existsSync(imgFull)) {
            errors.push(
              `Missing location variant PNG for "${shot.location_id}/${shot.location_variant}": ${imgFull}`,
            );
          }
        } else if (requiresBibles && !variant.layer_paths?.background && !shot.cg_plate_src) {
          errors.push(
            `Location "${shot.location_id}/${shot.location_variant}" has no generated image_path yet`,
          );
        }
        if (variant.layer_paths) {
          for (const plane of ["background", "midground", "foreground"] as const) {
            const lp = variant.layer_paths[plane];
            if (lp && !existsSync(resolve(locDir, lp))) {
              errors.push(
                `Missing location parallax layer "${plane}" for "${shot.location_id}/${shot.location_variant}": ${resolve(locDir, lp)}`,
              );
            }
          }
        }
      }
    }

    if (shot.location_layers) {
      for (const plane of ["background", "midground", "foreground"] as const) {
        const lp = shot.location_layers[plane];
        if (lp && !/^(https?:\/\/|data:|blob:)/i.test(lp) && !existsSync(resolveAssetPath(lp))) {
          errors.push(
            `Shot "${shot.shot_id}" missing location_layers.${plane}: ${resolveAssetPath(lp)}`,
          );
        }
      }
    }

    if (
      shot.cg_plate_src &&
      !/^(https?:\/\/|data:|blob:)/i.test(shot.cg_plate_src) &&
      !existsSync(resolveAssetPath(shot.cg_plate_src))
    ) {
      errors.push(`Shot "${shot.shot_id}" missing cg_plate_src: ${resolveAssetPath(shot.cg_plate_src)}`);
    }

    // Characters check
    for (const ch of shot.characters) {
      if (ch.image_src) checkAssetScrubbing(shot.shot_id, `characters.${ch.character_id}.image_src`, ch.image_src);
      if (ch.mini_cycle?.sprite_sheet_src) {
        checkAssetScrubbing(
          shot.shot_id,
          `characters.${ch.character_id}.mini_cycle.sprite_sheet_src`,
          ch.mini_cycle.sprite_sheet_src,
        );
        if (
          !/^(https?:\/\/|data:|blob:)/i.test(ch.mini_cycle.sprite_sheet_src) &&
          !existsSync(resolveAssetPath(ch.mini_cycle.sprite_sheet_src))
        ) {
          errors.push(
            `Shot "${shot.shot_id}" missing mini_cycle.sprite_sheet_src for "${ch.character_id}": ${resolveAssetPath(ch.mini_cycle.sprite_sheet_src)}`,
          );
        }
      }
      const charBible = loadedCharBibles.get(ch.character_id);
      if (requiresBibles && !charBible) {
        errors.push(
          `Shot "${shot.shot_id}" references character "${ch.character_id}" with no Character Bible registered in scene.character_bibles (placeholder rectangles forbidden)`,
        );
      } else if (charBible) {
        const slotKey = ch.plate_slot ?? ch.expression;
        const slot = ch.plate_slot
          ? charBible.poses?.[ch.plate_slot] ??
            charBible.cg_plates?.[ch.plate_slot] ??
            charBible.expressions[ch.plate_slot]
          : charBible.expressions[ch.expression] ??
            charBible.poses?.[ch.expression] ??
            charBible.cg_plates?.[ch.expression];
        if (!slot) {
          errors.push(
            `Shot "${shot.shot_id}" references unknown ${ch.plate_slot ? "plate_slot" : "expression"} "${slotKey}" for character "${ch.character_id}"`,
          );
        } else {
          if (requiresBibles && slot.status !== "approved") {
            errors.push(
              `Checkpoint 2 gate failed: character "${ch.character_id}/${slotKey}" status is "${slot.status}" (must be "approved")`,
            );
          }
          if (slot.image_path) {
            const charDir = dirname(resolveAssetPath(scene.character_bibles[ch.character_id]!));
            const imgFull = resolve(charDir, slot.image_path);
            if (!existsSync(imgFull)) {
              errors.push(
                `Missing character plate PNG for "${ch.character_id}/${slotKey}": ${imgFull}`,
              );
            }
          } else if (requiresBibles) {
            errors.push(
              `Character "${ch.character_id}/${slotKey}" has no generated image_path yet (placeholder rectangles forbidden)`,
            );
          }
        }
      }

      if (
        requiresBibles &&
        scene.lip_sync_mode === "mouth_flaps" &&
        ch.is_speaking &&
        !ch.mouth_anchor &&
        !charBible?.mouth_anchor
      ) {
        errors.push(
          `Shot "${shot.shot_id}": speaking character "${ch.character_id}" requires mouth_anchor when lip_sync_mode is "mouth_flaps"`,
        );
      }

      if (ch.lipsync_path) {
        const fullLip = resolveAssetPath(ch.lipsync_path);
        if (!existsSync(fullLip)) {
          errors.push(
            `Shot "${shot.shot_id}" missing lipsync_path for "${ch.character_id}": ${fullLip}`,
          );
        }
      }
    }

    // BGM mood check
    if (shot.bgm_mood) {
      if (!audioLib) {
        errors.push(
          `Shot "${shot.shot_id}" references bgm_mood "${shot.bgm_mood}" but audio_library.json was not found`,
        );
      } else if (!hasActiveAudioTag(audioLib, "bgm", shot.bgm_mood)) {
        errors.push(
          `Shot "${shot.shot_id}" references bgm_mood "${shot.bgm_mood}" not found in active audio_library.json tracks`,
        );
      }
    }

    // SFX tag check
    for (const sfx of shot.sfx_cues) {
      if (!audioLib) {
        errors.push(
          `Shot "${shot.shot_id}" references sfx_tag "${sfx.sfx_tag}" but audio_library.json was not found`,
        );
      } else if (!hasActiveAudioTag(audioLib, "sfx", sfx.sfx_tag)) {
        errors.push(
          `Shot "${shot.shot_id}" references sfx_tag "${sfx.sfx_tag}" not found in active audio_library.json tracks`,
        );
      }
    }
  }

  // 6. Top-level artifact existence + SRT lint + caption config alignment + license ledger check
  if (scene.audio_master_path && !existsSync(resolveAssetPath(scene.audio_master_path))) {
    errors.push(`Missing audio_master_path: ${resolveAssetPath(scene.audio_master_path)}`);
  }

  for (const srt of scene.srt_paths) {
    const fullSrt = resolveAssetPath(srt);
    if (!existsSync(fullSrt)) {
      errors.push(`Missing SRT track: ${fullSrt}`);
    } else {
      const srtText = readFileSync(fullSrt, "utf8");
      for (const issue of lintDiegeticText(srtText)) {
        errors.push(`SRT lint failed in ${srt}: ${issue}`);
      }
    }
  }

  if (scene.captions_pages_path) {
    const capFull = resolveAssetPath(scene.captions_pages_path);
    if (!existsSync(capFull)) {
      errors.push(`Missing captions_pages_path: ${capFull}`);
    } else if (resolvedCat) {
      try {
        const capJson = loadJson(capFull) as {
          burn_16x9?: boolean;
          burn_9x16?: boolean;
          export_srt?: boolean;
        };
        const preset = resolvedCat.captionPreset;
        if (capJson.burn_16x9 !== preset.burn_captions_16x9) {
          errors.push(
            `captions_pages.json burn_16x9 (${capJson.burn_16x9}) does not match studio_config.json (${preset.burn_captions_16x9}) for ${scene.category}/${scene.language}`,
          );
        }
        if (capJson.burn_9x16 !== preset.burn_captions_9x16) {
          errors.push(
            `captions_pages.json burn_9x16 (${capJson.burn_9x16}) does not match studio_config.json (${preset.burn_captions_9x16}) for ${scene.category}/${scene.language}`,
          );
        }
        if (capJson.export_srt !== preset.export_srt) {
          errors.push(
            `captions_pages.json export_srt (${capJson.export_srt}) does not match studio_config.json (${preset.export_srt}) for ${scene.category}/${scene.language}`,
          );
        }
      } catch (err) {
        errors.push(
          `Failed to parse captions_pages_path: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  if (scene.licenses_path) {
    const licFull = resolveAssetPath(scene.licenses_path);
    if (!existsSync(licFull)) {
      errors.push(`Missing licenses_path: ${licFull}`);
    } else {
      try {
        validateEpisodeLicenseManifest(loadJson(licFull));
      } catch (err) {
        errors.push(`Invalid licenses.json: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } else {
    warnings.push("licenses_path not set; ensure licenses.json is validated before final export.");
  }

  if (isHistory && durationMs > 0 && flf2vTotalMs / durationMs > 0.25) {
    warnings.push(
      `History FLF2V share is ${((flf2vTotalMs / durationMs) * 100).toFixed(1)}% (> ~15–25% recommended hero-shot budget).`,
    );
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

export function verifySceneFile(
  scenePath: string,
  options?: Omit<VerifySceneOptions, "baseDir">,
): VerifySceneResult {
  const full = resolve(scenePath);
  if (!existsSync(full)) {
    return {
      valid: false,
      durationMs: 0,
      framingShifts: 0,
      framingShiftsPerMinute: 0,
      errors: [`Scene file not found: ${full}`],
      warnings: [],
    };
  }
  const raw = loadJson(full);
  return verifyScene(raw, { ...options, baseDir: dirname(full) });
}
