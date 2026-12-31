import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, resolve } from "node:path";
import { CharacterBibleSchema, LocationBibleSchema } from "@animation-studio/cloud";
import type { BrandProfile } from "@animation-studio/core";
import type { SimpleMouthCue } from "../engine/motion.js";
import { getGenreFontSpecs } from "../overlays/fonts.js";
import type { EpisodeScene } from "../scene/schema.js";

const require = createRequire(import.meta.url);

export interface StagedEpisodeAssets {
  scene: EpisodeScene;
  audioSrc?: string;
  logoSrc?: string;
  watermarkSrc?: string;
  introVideoSrc?: string;
  introStingAudioSrc?: string;
  outroBgmSrc?: string;
  lipsyncByCharacter: Record<string, SimpleMouthCue[]>;
  thumbnailAssets: {
    primaryCharacterSrc?: string;
    secondaryCharacterSrc?: string;
    backgroundSrc?: string;
  };
  stagedFonts: string[];
  stagedFiles: string[];
}

export function stageGenreFontsIntoPublic(stylePack: string, publicDir: string): string[] {
  const staged: string[] = [];
  for (const spec of getGenreFontSpecs(stylePack)) {
    const srcPath = require.resolve(`${spec.packageName}/files/${spec.filename}`);
    const rel = copyIntoPublic(srcPath, publicDir, spec.publicPath);
    staged.push(rel);
  }
  return staged;
}

function safeSlug(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9_-]+/g, "_");
}

function copyIntoPublic(srcFullPath: string, publicDir: string, relTarget: string): string {
  const dest = join(publicDir, relTarget);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(srcFullPath, dest);
  return relTarget.replace(/\\/g, "/");
}

/**
 * Copies every local episode asset (master audio, watermark, Character Bible expression PNGs,
 * Location Bible variant PNGs) into Remotion's `publicDir` under clean relative POSIX paths
 * so Headless Chrome loads them via `staticFile(...)` instead of blocked `file:///` paths.
 */
export function stageEpisodePublicAssets(options: {
  scene: EpisodeScene;
  sceneDir: string;
  brandProfile: BrandProfile;
  publicDir: string;
  workspaceRoot?: string;
}): StagedEpisodeAssets {
  const scene = structuredClone(options.scene);
  const { sceneDir, brandProfile, publicDir } = options;
  const resolveFromScene = (p: string) => (p.startsWith("/") ? p : resolve(sceneDir, p));
  const stagedFiles: string[] = [];
  const copiedMap = new Map<string, string>();

  const stageOnce = (srcFullPath: string, relTarget: string): string => {
    const existing = copiedMap.get(srcFullPath);
    if (existing) return existing;
    const rel = copyIntoPublic(srcFullPath, publicDir, relTarget);
    copiedMap.set(srcFullPath, rel);
    stagedFiles.push(rel);
    return rel;
  };

  let audioSrc: string | undefined;
  if (scene.audio_master_path) {
    const audioFull = resolveFromScene(scene.audio_master_path);
    if (existsSync(audioFull)) {
      const ext = extname(audioFull) || ".wav";
      audioSrc = stageOnce(audioFull, `audio/master${ext}`);
    }
  }

  let logoSrc: string | undefined;
  const brandBase = options.workspaceRoot ?? sceneDir;
  if (brandProfile.logo_path && brandProfile.logo_path.trim()) {
    const logoCandidate = resolve(brandBase, brandProfile.logo_path);
    if (existsSync(logoCandidate)) {
      const ext = extname(logoCandidate) || ".png";
      logoSrc = stageOnce(logoCandidate, `brand/logo${ext}`);
    }
  }

  let watermarkSrc: string | undefined;
  if (brandProfile.watermark.path.trim()) {
    const wmCandidate = resolve(brandBase, brandProfile.watermark.path);
    if (existsSync(wmCandidate)) {
      const ext = extname(wmCandidate) || ".png";
      watermarkSrc = stageOnce(wmCandidate, `brand/watermark${ext}`);
    }
  }

  let introVideoSrc: string | undefined;
  if (brandProfile.intro_video_path && brandProfile.intro_video_path.trim()) {
    const cand = resolve(brandBase, brandProfile.intro_video_path);
    if (existsSync(cand)) {
      introVideoSrc = stageOnce(cand, `brand/intro${extname(cand) || ".mp4"}`);
    }
  }

  let introStingAudioSrc: string | undefined;
  if (brandProfile.intro_sting_audio_path && brandProfile.intro_sting_audio_path.trim()) {
    const cand = resolve(brandBase, brandProfile.intro_sting_audio_path);
    if (existsSync(cand)) {
      introStingAudioSrc = stageOnce(cand, `brand/intro_sting${extname(cand) || ".wav"}`);
    }
  }

  let outroBgmSrc: string | undefined;
  const outroCandidateRel =
    brandProfile.outro_bgm_path?.trim() || brandProfile.outro_sting_path?.trim() || "";
  if (outroCandidateRel) {
    const cand = resolve(brandBase, outroCandidateRel);
    if (existsSync(cand)) {
      outroBgmSrc = stageOnce(cand, `brand/outro_bgm${extname(cand) || ".wav"}`);
    }
  }

  const stagedFonts = stageGenreFontsIntoPublic(scene.style_pack, publicDir);
  for (const fontRel of stagedFonts) {
    if (!stagedFiles.includes(fontRel)) {
      stagedFiles.push(fontRel);
    }
  }

  const charBibleCache = new Map<string, ReturnType<typeof CharacterBibleSchema.parse>>();
  for (const [charId, bibleRel] of Object.entries(scene.character_bibles)) {
    const bibleFull = resolveFromScene(bibleRel);
    if (!existsSync(bibleFull)) continue;
    charBibleCache.set(charId, CharacterBibleSchema.parse(JSON.parse(readFileSync(bibleFull, "utf8"))));
  }

  const locBibleCache = new Map<string, ReturnType<typeof LocationBibleSchema.parse>>();
  for (const [locId, bibleRel] of Object.entries(scene.location_bibles)) {
    const bibleFull = resolveFromScene(bibleRel);
    if (!existsSync(bibleFull)) continue;
    locBibleCache.set(locId, LocationBibleSchema.parse(JSON.parse(readFileSync(bibleFull, "utf8"))));
  }

  const lipsyncByCharacter: Record<string, SimpleMouthCue[]> = {};
  let primaryCharacterSrc: string | undefined;
  let primaryCharacterId: string | undefined;
  let secondaryCharacterSrc: string | undefined;
  let secondaryCharacterId: string | undefined;
  let backgroundSrc: string | undefined;

  const resolveLocalImage = (rawSrc: string): string | null => {
    if (/^(https?:\/\/|data:|blob:)/i.test(rawSrc)) return null;
    const fromScene = resolveFromScene(rawSrc);
    const fromRoot = options.workspaceRoot ? resolve(options.workspaceRoot, rawSrc) : fromScene;
    return existsSync(fromScene) ? fromScene : existsSync(fromRoot) ? fromRoot : null;
  };

  for (const shot of scene.timeline) {
    // Location background + multi-plane parallax layers staging
    const locBible = locBibleCache.get(shot.location_id);
    if (locBible) {
      const locDir = dirname(resolveFromScene(scene.location_bibles[shot.location_id]!));
      const variant = locBible.variants[shot.location_variant];
      if (variant?.image_path) {
        const imgFull = resolve(locDir, variant.image_path);
        if (existsSync(imgFull)) {
          const ext = extname(imgFull) || ".png";
          const rel = stageOnce(
            imgFull,
            `locations/${safeSlug(shot.location_id)}/${safeSlug(shot.location_variant)}${ext}`,
          );
          shot.location_image_src = rel;
          backgroundSrc ??= rel;
        }
      }
      if (variant?.layer_paths) {
        const stagedLayers: { background?: string; midground?: string; foreground?: string } = {
          ...(shot.location_layers ?? {}),
        };
        for (const plane of ["background", "midground", "foreground"] as const) {
          const lp = variant.layer_paths[plane];
          if (!lp) continue;
          const fullPlane = resolve(locDir, lp);
          if (existsSync(fullPlane)) {
            const ext = extname(fullPlane) || ".png";
            const rel = stageOnce(
              fullPlane,
              `locations/${safeSlug(shot.location_id)}/${safeSlug(shot.location_variant)}_${plane}${ext}`,
            );
            stagedLayers[plane] = rel;
            if (plane === "background") {
              backgroundSrc ??= rel;
            }
          }
        }
        if (Object.keys(stagedLayers).length > 0) {
          shot.location_layers = stagedLayers;
        }
      }
    } else if (shot.location_image_src) {
      const imgFull = resolveLocalImage(shot.location_image_src);
      if (imgFull) {
        const ext = extname(imgFull) || ".png";
        const rel = stageOnce(
          imgFull,
          `locations/${safeSlug(shot.location_id)}_${safeSlug(shot.location_variant)}${ext}`,
        );
        shot.location_image_src = rel;
        backgroundSrc ??= rel;
      }
    }

    // Direct shot.location_layers overrides (if specified outside Location Bible)
    if (shot.location_layers) {
      for (const plane of ["background", "midground", "foreground"] as const) {
        const rawPlane = shot.location_layers[plane];
        if (!rawPlane) continue;
        const fullPlane = resolveLocalImage(rawPlane);
        if (fullPlane) {
          const ext = extname(fullPlane) || ".png";
          const rel = stageOnce(
            fullPlane,
            `locations/${safeSlug(shot.location_id)}_${safeSlug(shot.location_variant)}_${plane}${ext}`,
          );
          shot.location_layers[plane] = rel;
          if (plane === "background") {
            backgroundSrc ??= rel;
          }
        }
      }
    }

    // Optional full-bleed CG moment plate staging
    if (shot.cg_plate_src) {
      const cgFull = resolveLocalImage(shot.cg_plate_src);
      if (cgFull) {
        const ext = extname(cgFull) || ".png";
        const rel = stageOnce(cgFull, `cg/${safeSlug(shot.shot_id)}${ext}`);
        shot.cg_plate_src = rel;
        backgroundSrc ??= rel;
      }
    }

    // Optional Layer 4 FLF2V hero clip staging
    if (shot.flf2v_clip) {
      for (const field of ["video_src", "start_frame_src", "end_frame_src"] as const) {
        const raw = shot.flf2v_clip[field];
        if (!raw) continue;
        const full = resolveLocalImage(raw);
        if (full) {
          const ext = extname(full) || (field === "video_src" ? ".mp4" : ".png");
          shot.flf2v_clip[field] = stageOnce(full, `flf2v/${safeSlug(shot.shot_id)}_${field}${ext}`);
        }
      }
    }

    // Character expression / pose / CG plate + source dimensions + mouth_anchor + lip-sync staging
    for (const ch of shot.characters) {
      const charBible = charBibleCache.get(ch.character_id);
      if (charBible) {
        ch.source_width ??= charBible.canvas_width;
        ch.source_height ??= charBible.canvas_height;
        if (!ch.mouth_anchor && charBible.mouth_anchor) {
          ch.mouth_anchor = { ...charBible.mouth_anchor };
        }
        const slotKey = ch.plate_slot ?? ch.expression;
        const slot =
          (ch.plate_slot
            ? charBible.poses?.[ch.plate_slot] ??
              charBible.cg_plates?.[ch.plate_slot] ??
              charBible.expressions[ch.plate_slot]
            : charBible.expressions[ch.expression] ??
              charBible.poses?.[ch.expression] ??
              charBible.cg_plates?.[ch.expression]);
        if (slot?.image_path) {
          const charDir = dirname(resolveFromScene(scene.character_bibles[ch.character_id]!));
          const imgFull = resolve(charDir, slot.image_path);
          if (existsSync(imgFull)) {
            const ext = extname(imgFull) || ".png";
            const rel = stageOnce(
              imgFull,
              `characters/${safeSlug(ch.character_id)}/${safeSlug(slotKey)}${ext}`,
            );
            ch.image_src = rel;
            if (!primaryCharacterSrc) {
              primaryCharacterSrc = rel;
              primaryCharacterId = ch.character_id;
            } else if (!secondaryCharacterSrc && ch.character_id !== primaryCharacterId) {
              secondaryCharacterSrc = rel;
              secondaryCharacterId = ch.character_id;
            }
          }
        }
      } else if (ch.image_src) {
        const imgFull = resolveLocalImage(ch.image_src);
        if (imgFull) {
          const ext = extname(imgFull) || ".png";
          const rel = stageOnce(
            imgFull,
            `characters/${safeSlug(ch.character_id)}/${safeSlug(ch.plate_slot ?? ch.expression)}${ext}`,
          );
          ch.image_src = rel;
          if (!primaryCharacterSrc) {
            primaryCharacterSrc = rel;
            primaryCharacterId = ch.character_id;
          } else if (!secondaryCharacterSrc && ch.character_id !== primaryCharacterId) {
            secondaryCharacterSrc = rel;
            secondaryCharacterId = ch.character_id;
          }
        }
      }

      if (ch.mini_cycle?.sprite_sheet_src) {
        const sheetFull = resolveLocalImage(ch.mini_cycle.sprite_sheet_src);
        if (sheetFull) {
          const ext = extname(sheetFull) || ".png";
          ch.mini_cycle.sprite_sheet_src = stageOnce(
            sheetFull,
            `cycles/${safeSlug(ch.character_id)}_${safeSlug(ch.mini_cycle.kind)}${ext}`,
          );
        }
      }

      if (ch.lipsync_path && !lipsyncByCharacter[ch.character_id]) {
        const lipFull = resolveFromScene(ch.lipsync_path);
        if (existsSync(lipFull)) {
          const parsed = JSON.parse(readFileSync(lipFull, "utf8")) as {
            mouth_cues?: SimpleMouthCue[];
            mouthCues?: SimpleMouthCue[];
          };
          lipsyncByCharacter[ch.character_id] = parsed.mouth_cues ?? parsed.mouthCues ?? [];
        }
      }
    }

    // Stage optional archival_frame.image_src overlays
    if (shot.history_story_overlays) {
      for (const [oi, overlay] of shot.history_story_overlays.entries()) {
        if (overlay.kind === "archival_frame" && overlay.image_src) {
          const fullImg = resolveLocalImage(overlay.image_src);
          if (fullImg) {
            const ext = extname(fullImg) || ".png";
            overlay.image_src = stageOnce(fullImg, `archival/${safeSlug(shot.shot_id)}_${oi}${ext}`);
          }
        }
      }
    }
  }

  // Fallback for single-character scenes: allow a second distinct expression/plate as secondaryCharacterSrc
  if (!secondaryCharacterSrc && primaryCharacterSrc) {
    for (const shot of scene.timeline) {
      for (const ch of shot.characters) {
        if (ch.image_src && ch.image_src !== primaryCharacterSrc && ch.character_id !== secondaryCharacterId) {
          secondaryCharacterSrc = ch.image_src;
          break;
        }
      }
      if (secondaryCharacterSrc) break;
    }
  }

  return {
    scene,
    ...(audioSrc ? { audioSrc } : {}),
    ...(logoSrc ? { logoSrc } : {}),
    ...(watermarkSrc ? { watermarkSrc } : {}),
    ...(introVideoSrc ? { introVideoSrc } : {}),
    ...(introStingAudioSrc ? { introStingAudioSrc } : {}),
    ...(outroBgmSrc ? { outroBgmSrc } : {}),
    lipsyncByCharacter,
    thumbnailAssets: {
      ...(primaryCharacterSrc ? { primaryCharacterSrc } : {}),
      ...(secondaryCharacterSrc ? { secondaryCharacterSrc } : {}),
      ...(backgroundSrc ? { backgroundSrc } : {}),
    },
    stagedFonts,
    stagedFiles,
  };
}
