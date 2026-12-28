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
import {
  EpisodeSceneSchema,
  computeFramingShifts,
  getEpisodeDurationMs,
  type EpisodeScene,
} from "./schema.js";

export const MIN_FRAMING_SHIFTS_PER_MINUTE = 3.0;
export const MAX_SHORT_DURATION_SECONDS = 120;
export const MAX_STATIC_HOLD_16X9_MS = 5000;
export const MAX_STATIC_HOLD_9X16_MS = 3500;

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

function hasExplicitMotionOrOverlay(shot: EpisodeScene["timeline"][number]): boolean {
  return Boolean(
    (shot.motion_preset && shot.motion_preset !== "none") ||
      shot.camera.shake > 0 ||
      shot.map_overlay ||
      shot.cutaway_text ||
      shot.atmosphere?.rain ||
      shot.atmosphere?.dust,
  );
}

function maxStaticSpanMs(
  segStartMs: number,
  segEndMs: number,
  shot: EpisodeScene["timeline"][number],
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

export function verifyScene(
  sceneInput: unknown,
  options?: VerifySceneOptions,
): VerifySceneResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const minShiftsPerMin = options?.minFramingShiftsPerMinute ?? MIN_FRAMING_SHIFTS_PER_MINUTE;
  const maxStatic16x9Ms = options?.maxStaticHold16x9Ms ?? MAX_STATIC_HOLD_16X9_MS;
  const maxStatic9x16Ms = options?.maxStaticHold9x16Ms ?? MAX_STATIC_HOLD_9X16_MS;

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
      if (
        clipDurSec < shortPreset.min_duration_seconds ||
        clipDurSec > maxShortSec
      ) {
        errors.push(
          `Short "${clip.short_id}" duration ${clipDurSec.toFixed(1)}s is outside category bounds ` +
            `(${shortPreset.min_duration_seconds}–${maxShortSec}s)`,
        );
      }
    }
  }

  // 3b. Short9x16 timeline coverage (zero gaps / uncovered frames) & static-hold / blank checks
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

      if (segDur > maxStatic9x16Ms) {
        const relStartSec = ((ovStart - clip.start_ms) / 1000).toFixed(2);
        const relEndSec = ((ovEnd - clip.start_ms) / 1000).toFixed(2);
        const maxGap = maxStaticSpanMs(ovStart, ovEnd, shot);
        const hasFocalSubject =
          shot.characters.length > 0 || Boolean(shot.map_overlay) || Boolean(shot.cutaway_text);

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

  // 4. Audio library validation for referenced sfx_tag and bgm_mood
  const audioLibPath =
    options?.audioLibraryPath ?? join(workspaceRoot, "assets", "audio", "audio_library.json");
  let audioLib: AudioLibrary | null = null;
  if (existsSync(audioLibPath)) {
    try {
      audioLib = AudioLibrarySchema.parse(loadJson(audioLibPath));
    } catch (err) {
      errors.push(`Invalid audio_library.json at ${audioLibPath}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 5. Character & Location Bibles, expressions, variants, lip-sync files, and SFX/BGM references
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
      errors.push(`Invalid Character Bible for "${charId}": ${err instanceof Error ? err.message : String(err)}`);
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
      errors.push(`Invalid Location Bible for "${locId}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const requiresBibles = scene.style_pack === "noir_manhwa_cinema";
  for (const shot of scene.timeline) {
    // 5a. Blank / empty frame check & 16:9 static-hold ceiling check
    const hasVisualContent = Boolean(
      shot.location_image_src ||
        shot.location_layers?.background ||
        shot.cg_plate_src ||
        loadedLocBibles.has(shot.location_id) ||
        shot.map_overlay ||
        shot.characters.length > 0 ||
        shot.cutaway_text ||
        (shot.visual_beats && shot.visual_beats.length > 0),
    );
    if (!hasVisualContent) {
      errors.push(
        `Blank frame violation: shot "${shot.shot_id}" (${(shot.start_ms / 1000).toFixed(2)}s–${(shot.end_ms / 1000).toFixed(2)}s) ` +
          `has no background image, Location Bible, map, character, cutaway, or visual beat.`,
      );
    }

    const shotDurMs = shot.end_ms - shot.start_ms;
    if (shotDurMs > maxStatic16x9Ms && !hasExplicitMotionOrOverlay(shot)) {
      const maxGap = maxStaticSpanMs(shot.start_ms, shot.end_ms, shot);
      if (maxGap > maxStatic16x9Ms) {
        errors.push(
          `Static hold violation (16:9): shot "${shot.shot_id}" (${(shot.start_ms / 1000).toFixed(2)}s–${(shot.end_ms / 1000).toFixed(2)}s) ` +
            `is held statically for ${(maxGap / 1000).toFixed(2)}s (> ${(maxStatic16x9Ms / 1000).toFixed(1)}s) ` +
            `without motion, overlay, or visual beat change.`,
        );
      }
    }

    // Location check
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
        // Dark Romance Checkpoint 2 Gate: only approved Location variants may render.
        if (requiresBibles && variant.status !== "approved") {
          errors.push(
            `Checkpoint 2 gate failed: location "${shot.location_id}/${shot.location_variant}" status is "${variant.status}" (must be "approved")`,
          );
        }
        const locDir = dirname(resolveAssetPath(scene.location_bibles[shot.location_id]!));
        if (variant.image_path) {
          const imgFull = resolve(locDir, variant.image_path);
          if (!existsSync(imgFull)) {
            errors.push(`Missing location variant PNG for "${shot.location_id}/${shot.location_variant}": ${imgFull}`);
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
          errors.push(`Shot "${shot.shot_id}" missing location_layers.${plane}: ${resolveAssetPath(lp)}`);
        }
      }
    }

    if (shot.cg_plate_src && !/^(https?:\/\/|data:|blob:)/i.test(shot.cg_plate_src) && !existsSync(resolveAssetPath(shot.cg_plate_src))) {
      errors.push(`Shot "${shot.shot_id}" missing cg_plate_src: ${resolveAssetPath(shot.cg_plate_src)}`);
    }

    // Characters check
    for (const ch of shot.characters) {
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
          // Dark Romance Checkpoint 2 Gate: only approved Character expressions/poses/CG plates may render.
          if (requiresBibles && slot.status !== "approved") {
            errors.push(
              `Checkpoint 2 gate failed: character "${ch.character_id}/${slotKey}" status is "${slot.status}" (must be "approved")`,
            );
          }
          if (slot.image_path) {
            const charDir = dirname(resolveAssetPath(scene.character_bibles[ch.character_id]!));
            const imgFull = resolve(charDir, slot.image_path);
            if (!existsSync(imgFull)) {
              errors.push(`Missing character plate PNG for "${ch.character_id}/${slotKey}": ${imgFull}`);
            }
          } else if (requiresBibles) {
            errors.push(
              `Character "${ch.character_id}/${slotKey}" has no generated image_path yet (placeholder rectangles forbidden)`,
            );
          }
        }
      }

      // Dark Romance mouth_flaps requires a valid mouth_anchor on speaking characters.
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
          errors.push(`Shot "${shot.shot_id}" missing lipsync_path for "${ch.character_id}": ${fullLip}`);
        }
      }
    }

    // BGM mood check
    if (shot.bgm_mood) {
      if (!audioLib) {
        errors.push(`Shot "${shot.shot_id}" references bgm_mood "${shot.bgm_mood}" but audio_library.json was not found`);
      } else if (!hasActiveAudioTag(audioLib, "bgm", shot.bgm_mood)) {
        errors.push(`Shot "${shot.shot_id}" references bgm_mood "${shot.bgm_mood}" not found in active audio_library.json tracks`);
      }
    }

    // SFX tag check
    for (const sfx of shot.sfx_cues) {
      if (!audioLib) {
        errors.push(`Shot "${shot.shot_id}" references sfx_tag "${sfx.sfx_tag}" but audio_library.json was not found`);
      } else if (!hasActiveAudioTag(audioLib, "sfx", sfx.sfx_tag)) {
        errors.push(`Shot "${shot.shot_id}" references sfx_tag "${sfx.sfx_tag}" not found in active audio_library.json tracks`);
      }
    }
  }

  // 6. Top-level artifact existence + caption config alignment + license ledger check
  if (scene.audio_master_path && !existsSync(resolveAssetPath(scene.audio_master_path))) {
    errors.push(`Missing audio_master_path: ${resolveAssetPath(scene.audio_master_path)}`);
  }

  for (const srt of scene.srt_paths) {
    if (!existsSync(resolveAssetPath(srt))) {
      errors.push(`Missing SRT track: ${resolveAssetPath(srt)}`);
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
        errors.push(`Failed to parse captions_pages_path: ${err instanceof Error ? err.message : String(err)}`);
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
