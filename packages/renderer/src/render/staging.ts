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
  let secondaryCharacterSrc: string | undefined;
  let backgroundSrc: string | undefined;

  for (const shot of scene.timeline) {
    // Location background staging (Location Bible variant OR direct shot.location_image_src)
    const locBible = locBibleCache.get(shot.location_id);
    if (locBible) {
      const variant = locBible.variants[shot.location_variant];
      if (variant?.image_path) {
        const locDir = dirname(resolveFromScene(scene.location_bibles[shot.location_id]!));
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
    } else if (shot.location_image_src) {
      const rawSrc = shot.location_image_src;
      if (!/^(https?:\/\/|data:|blob:)/i.test(rawSrc)) {
        const fromScene = resolveFromScene(rawSrc);
        const fromRoot = options.workspaceRoot ? resolve(options.workspaceRoot, rawSrc) : fromScene;
        const imgFull = existsSync(fromScene) ? fromScene : existsSync(fromRoot) ? fromRoot : null;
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
    }

    // Character expression + mouth_anchor + lip-sync staging
    for (const ch of shot.characters) {
      const charBible = charBibleCache.get(ch.character_id);
      if (charBible) {
        if (!ch.mouth_anchor && charBible.mouth_anchor) {
          ch.mouth_anchor = { ...charBible.mouth_anchor };
        }
        const expr = charBible.expressions[ch.expression];
        if (expr?.image_path) {
          const charDir = dirname(resolveFromScene(scene.character_bibles[ch.character_id]!));
          const imgFull = resolve(charDir, expr.image_path);
          if (existsSync(imgFull)) {
            const ext = extname(imgFull) || ".png";
            const rel = stageOnce(
              imgFull,
              `characters/${safeSlug(ch.character_id)}/${safeSlug(ch.expression)}${ext}`,
            );
            ch.image_src = rel;
            if (!primaryCharacterSrc) {
              primaryCharacterSrc = rel;
            } else if (!secondaryCharacterSrc && rel !== primaryCharacterSrc) {
              secondaryCharacterSrc = rel;
            }
          }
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
