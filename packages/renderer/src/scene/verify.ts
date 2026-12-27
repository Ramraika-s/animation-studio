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
export const MAX_SHORT_DURATION_SECONDS = 60;

export interface VerifySceneOptions {
  baseDir?: string;
  config?: StudioConfig;
  audioLibraryPath?: string;
  minFramingShiftsPerMinute?: number;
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

export function verifyScene(
  sceneInput: unknown,
  options?: VerifySceneOptions,
): VerifySceneResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const minShiftsPerMin = options?.minFramingShiftsPerMinute ?? MIN_FRAMING_SHIFTS_PER_MINUTE;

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

  const requiresBibles = scene.style_pack === "webtoon_2_5d_drama";
  for (const shot of scene.timeline) {
    // Location check
    const locBible = loadedLocBibles.get(shot.location_id);
    if (requiresBibles && !locBible) {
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
        if (variant.image_path) {
          const locDir = dirname(resolveAssetPath(scene.location_bibles[shot.location_id]!));
          const imgFull = resolve(locDir, variant.image_path);
          if (!existsSync(imgFull)) {
            errors.push(`Missing location variant PNG for "${shot.location_id}/${shot.location_variant}": ${imgFull}`);
          }
        } else if (requiresBibles) {
          errors.push(
            `Location "${shot.location_id}/${shot.location_variant}" has no generated image_path yet`,
          );
        }
      }
    }

    // Characters check
    for (const ch of shot.characters) {
      const charBible = loadedCharBibles.get(ch.character_id);
      if (requiresBibles && !charBible) {
        errors.push(
          `Shot "${shot.shot_id}" references character "${ch.character_id}" with no Character Bible registered in scene.character_bibles`,
        );
      } else if (charBible) {
        const expr = charBible.expressions[ch.expression];
        if (!expr) {
          errors.push(
            `Shot "${shot.shot_id}" references unknown expression "${ch.expression}" for character "${ch.character_id}"`,
          );
        } else {
          // Dark Romance Checkpoint 2 Gate: only approved Character expressions may render.
          if (requiresBibles && expr.status !== "approved") {
            errors.push(
              `Checkpoint 2 gate failed: character "${ch.character_id}/${ch.expression}" status is "${expr.status}" (must be "approved")`,
            );
          }
          if (expr.image_path) {
            const charDir = dirname(resolveAssetPath(scene.character_bibles[ch.character_id]!));
            const imgFull = resolve(charDir, expr.image_path);
            if (!existsSync(imgFull)) {
              errors.push(`Missing expression PNG for "${ch.character_id}/${ch.expression}": ${imgFull}`);
            }
          } else if (requiresBibles) {
            errors.push(
              `Character "${ch.character_id}/${ch.expression}" has no generated image_path yet`,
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
