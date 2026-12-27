import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { CharacterBibleSchema, LocationBibleSchema } from "@animation-studio/cloud";
import type { BrandProfile } from "@animation-studio/core";
import type { SimpleMouthCue } from "../engine/motion.js";
import type { EpisodeScene } from "../scene/schema.js";

export interface StagedEpisodeAssets {
  scene: EpisodeScene;
  audioSrc?: string;
  watermarkSrc?: string;
  lipsyncByCharacter: Record<string, SimpleMouthCue[]>;
  thumbnailAssets: {
    primaryCharacterSrc?: string;
    secondaryCharacterSrc?: string;
    backgroundSrc?: string;
  };
  stagedFiles: string[];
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

  let watermarkSrc: string | undefined;
  const wmCandidate = resolve(options.workspaceRoot ?? sceneDir, brandProfile.watermark.path);
  if (existsSync(wmCandidate)) {
    const ext = extname(wmCandidate) || ".png";
    watermarkSrc = stageOnce(wmCandidate, `brand/watermark${ext}`);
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
    // Location background staging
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
    ...(watermarkSrc ? { watermarkSrc } : {}),
    lipsyncByCharacter,
    thumbnailAssets: {
      ...(primaryCharacterSrc ? { primaryCharacterSrc } : {}),
      ...(secondaryCharacterSrc ? { secondaryCharacterSrc } : {}),
      ...(backgroundSrc ? { backgroundSrc } : {}),
    },
    stagedFiles,
  };
}
