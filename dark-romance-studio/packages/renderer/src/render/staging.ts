import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join, resolve } from "node:path";
import { CharacterBibleSchema, LocationBibleSchema } from "@dark-romance-studio/cloud";
import type { BrandProfile } from "@dark-romance-studio/core";
import type { SpeechInterval } from "../engine/motion.js";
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
  speechIntervalsByCharacter: Record<string, SpeechInterval[]>;
  thumbnailAssets: {
    primaryCharacterSrc?: string;
    secondaryCharacterSrc?: string;
    backgroundSrc?: string;
  };
  stagedFonts: string[];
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

export function stageGenreFontsIntoPublic(stylePack: string, publicDir: string): string[] {
  const staged: string[] = [];
  for (const spec of getGenreFontSpecs(stylePack)) {
    const srcPath = require.resolve(`${spec.packageName}/files/${spec.filename}`);
    staged.push(copyIntoPublic(srcPath, publicDir, spec.publicPath));
  }
  return staged;
}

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
    if (existsSync(audioFull)) audioSrc = stageOnce(audioFull, `audio/master${extname(audioFull) || ".wav"}`);
  }
  const brandBase = options.workspaceRoot ?? sceneDir;
  let logoSrc: string | undefined;
  if (brandProfile.logo_path.trim()) {
    const p = resolve(brandBase, brandProfile.logo_path);
    if (existsSync(p)) logoSrc = stageOnce(p, `brand/logo${extname(p) || ".png"}`);
  }
  let watermarkSrc: string | undefined;
  if (brandProfile.watermark.path.trim()) {
    const p = resolve(brandBase, brandProfile.watermark.path);
    if (existsSync(p)) watermarkSrc = stageOnce(p, `brand/watermark${extname(p) || ".png"}`);
  }
  const stagedFonts = stageGenreFontsIntoPublic(scene.style_pack, publicDir);
  for (const f of stagedFonts) if (!stagedFiles.includes(f)) stagedFiles.push(f);

  const charCache = new Map<string, ReturnType<typeof CharacterBibleSchema.parse>>();
  for (const [id, rel] of Object.entries(scene.character_bibles)) {
    const full = resolveFromScene(rel);
    if (existsSync(full)) charCache.set(id, CharacterBibleSchema.parse(JSON.parse(readFileSync(full, "utf8"))));
  }
  const locCache = new Map<string, ReturnType<typeof LocationBibleSchema.parse>>();
  for (const [id, rel] of Object.entries(scene.location_bibles)) {
    const full = resolveFromScene(rel);
    if (existsSync(full)) locCache.set(id, LocationBibleSchema.parse(JSON.parse(readFileSync(full, "utf8"))));
  }

  const speechIntervalsByCharacter: Record<string, SpeechInterval[]> = {};
  let primaryCharacterSrc: string | undefined;
  let secondaryCharacterSrc: string | undefined;
  let backgroundSrc: string | undefined;

  for (const shot of scene.timeline) {
    const locBible = locCache.get(shot.location_id);
    if (locBible) {
      const locDir = dirname(resolveFromScene(scene.location_bibles[shot.location_id]!));
      const variant = locBible.variants[shot.location_variant];
      if (variant?.image_path) {
        const p = resolve(locDir, variant.image_path);
        if (existsSync(p)) {
          const rel = stageOnce(p, `locations/${safeSlug(shot.location_id)}_${safeSlug(shot.location_variant)}${extname(p) || ".png"}`);
          shot.location_image_src = rel;
          backgroundSrc ??= rel;
        }
      }
    }
    for (const ch of shot.characters) {
      if (ch.speech_intervals && ch.speech_intervals.length > 0) {
        speechIntervalsByCharacter[ch.character_id] = [
          ...(speechIntervalsByCharacter[ch.character_id] ?? []),
          ...ch.speech_intervals,
        ];
      } else if (ch.speech_intervals_path) {
        const full = resolveFromScene(ch.speech_intervals_path);
        if (existsSync(full)) {
          const parsed = JSON.parse(readFileSync(full, "utf8")) as { intervals?: SpeechInterval[] };
          speechIntervalsByCharacter[ch.character_id] = parsed.intervals ?? [];
        }
      }
      const cb = charCache.get(ch.character_id);
      if (cb) {
        ch.source_width ??= cb.canvas_width;
        ch.source_height ??= cb.canvas_height;
        const slot = cb.expressions[ch.plate_slot ?? ch.expression] ?? cb.poses?.[ch.plate_slot ?? ch.expression];
        if (slot?.image_path) {
          const p = resolve(dirname(resolveFromScene(scene.character_bibles[ch.character_id]!)), slot.image_path);
          if (existsSync(p)) {
            const rel = stageOnce(p, `characters/${safeSlug(ch.character_id)}_${safeSlug(ch.plate_slot ?? ch.expression)}${extname(p) || ".png"}`);
            ch.image_src = rel;
            if (!primaryCharacterSrc) primaryCharacterSrc = rel;
            else if (!secondaryCharacterSrc && rel !== primaryCharacterSrc) secondaryCharacterSrc = rel;
          }
        }
      }
    }
  }

  return {
    scene,
    ...(audioSrc ? { audioSrc } : {}),
    ...(logoSrc ? { logoSrc } : {}),
    ...(watermarkSrc ? { watermarkSrc } : {}),
    speechIntervalsByCharacter,
    thumbnailAssets: {
      ...(primaryCharacterSrc ? { primaryCharacterSrc } : {}),
      ...(secondaryCharacterSrc ? { secondaryCharacterSrc } : {}),
      ...(backgroundSrc ? { backgroundSrc } : {}),
    },
    stagedFonts,
    stagedFiles,
  };
}
