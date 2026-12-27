import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findWorkspaceRoot, type AllowedCommercialLicense, type LanguageCode } from "@animation-studio/core";
import { z } from "zod";
import type { ResolvedVoiceLine } from "./router.js";

export interface LineCacheKeyInput {
  character_id: string;
  model: string;
  voice_id: string;
  emotion_tag: string | null;
  language: LanguageCode;
  text: string;
  speed: number;
  custom_audio_sha256?: string;
}

export function computeDialogueLineHash(input: LineCacheKeyInput): string {
  const canonical = JSON.stringify({
    character_id: input.character_id,
    model: input.model,
    voice_id: input.voice_id,
    emotion_tag: input.emotion_tag ?? "",
    language: input.language,
    text: input.text,
    speed: Number(input.speed.toFixed(3)),
    ...(input.custom_audio_sha256 ? { custom_audio_sha256: input.custom_audio_sha256 } : {}),
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

export function computeHashForResolvedLine(line: ResolvedVoiceLine): string {
  let customAudioSha256: string | undefined;
  if (line.customAudioPath) {
    if (existsSync(line.customAudioPath)) {
      const bytes = readFileSync(line.customAudioPath);
      customAudioSha256 = createHash("sha256").update(bytes).digest("hex");
    } else {
      customAudioSha256 = `path:${line.customAudioPath}`;
    }
  }
  return computeDialogueLineHash({
    character_id: line.characterId,
    model: line.model,
    voice_id: line.voiceId,
    emotion_tag: line.emotionTag,
    language: line.language,
    text: line.ttsText,
    speed: line.speed,
    ...(customAudioSha256 ? { custom_audio_sha256: customAudioSha256 } : {}),
  });
}

export const CachedAudioMetaSchema = z.strictObject({
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  line_id: z.string().min(1),
  character_id: z.string().min(1),
  engine: z.string().min(1),
  model: z.string().min(1),
  voice_id: z.string().min(1),
  emotion_tag: z.string().nullable(),
  language: z.enum(["en", "hi", "hinglish"]),
  text: z.string(),
  speed: z.number().positive(),
  license: z.enum([
    "Apache-2.0",
    "MIT",
    "CC0-1.0",
    "Public-Domain",
    "YouTube-Audio-Library",
    "Original-Work",
    "Royalty-Free-Commercial",
    "Indic-Open-Model-1.0",
    "SIL-OFL-1.1",
  ]),
  source: z.enum(["human_drop_in", "character_bible_lock", "studio_config_routing"]),
  original_path: z.string().optional(),
  created_at: z.iso.datetime(),
});
export type CachedAudioMeta = z.infer<typeof CachedAudioMetaSchema>;

export interface CacheEntryPaths {
  dir: string;
  wavPath: string;
  metaPath: string;
  lipsyncPath: string;
}

export interface HashedResolvedLine {
  hash: string;
  line: ResolvedVoiceLine;
  paths: CacheEntryPaths;
}

export interface PartitionedLines {
  cached: HashedResolvedLine[];
  dirty: HashedResolvedLine[];
}

export function isValidWavBuffer(buffer: Buffer): boolean {
  if (buffer.length < 12) {
    return false;
  }
  return (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WAVE"
  );
}

export class AudioLineCache {
  readonly cacheRoot: string;

  constructor(cacheRoot?: string) {
    this.cacheRoot = cacheRoot ?? join(findWorkspaceRoot(), ".cache", "audio");
  }

  getEntryPaths(hash: string): CacheEntryPaths {
    const dir = join(this.cacheRoot, hash);
    return {
      dir,
      wavPath: join(dir, "audio.wav"),
      metaPath: join(dir, "meta.json"),
      lipsyncPath: join(dir, "lipsync.json"),
    };
  }

  has(hash: string): boolean {
    const paths = this.getEntryPaths(hash);
    return existsSync(paths.wavPath) && existsSync(paths.metaPath);
  }

  get(hash: string): { paths: CacheEntryPaths; meta: CachedAudioMeta } | null {
    const paths = this.getEntryPaths(hash);
    if (!existsSync(paths.wavPath) || !existsSync(paths.metaPath)) {
      return null;
    }
    const raw = JSON.parse(readFileSync(paths.metaPath, "utf8")) as unknown;
    const meta = CachedAudioMetaSchema.parse(raw);
    return { paths, meta };
  }

  put(
    hash: string,
    wavData: Buffer | string,
    metaInput: Omit<CachedAudioMeta, "hash" | "created_at"> & { created_at?: string },
  ): CacheEntryPaths {
    const paths = this.getEntryPaths(hash);
    mkdirSync(paths.dir, { recursive: true });

    if (typeof wavData === "string") {
      if (!existsSync(wavData)) {
        throw new Error(`WAV source file does not exist: ${wavData}`);
      }
      const header = readFileSync(wavData).subarray(0, 12);
      if (!isValidWavBuffer(header)) {
        throw new Error(`File is not a valid RIFF/WAVE audio file: ${wavData}`);
      }
      copyFileSync(wavData, paths.wavPath);
    } else {
      if (!isValidWavBuffer(wavData)) {
        throw new Error("Provided audio buffer is not a valid RIFF/WAVE buffer");
      }
      writeFileSync(paths.wavPath, wavData);
    }

    const meta = CachedAudioMetaSchema.parse({
      hash,
      created_at: metaInput.created_at ?? new Date().toISOString(),
      ...metaInput,
    });
    writeFileSync(paths.metaPath, `${JSON.stringify(meta, null, 2)}\n`, "utf8");
    return paths;
  }

  ingestHumanVoiceDropIn(
    line: ResolvedVoiceLine,
    sourceWavPath?: string,
  ): { hash: string; paths: CacheEntryPaths; license: AllowedCommercialLicense } {
    const wavPath = sourceWavPath ?? line.customAudioPath;
    if (!wavPath) {
      throw new Error(`Line "${line.lineId}" does not specify a custom_audio_path`);
    }
    if (!existsSync(wavPath)) {
      throw new Error(`Human voice drop-in WAV not found: ${wavPath}`);
    }
    const hash = computeHashForResolvedLine(line);
    const paths = this.put(hash, wavPath, {
      line_id: line.lineId,
      character_id: line.characterId,
      engine: "human_voice",
      model: line.model,
      voice_id: line.voiceId,
      emotion_tag: line.emotionTag,
      language: line.language,
      text: line.subtitleText,
      speed: line.speed,
      license: "Original-Work",
      source: "human_drop_in",
      original_path: wavPath,
    });
    return { hash, paths, license: "Original-Work" };
  }

  partitionLines(resolvedLines: ReadonlyArray<ResolvedVoiceLine>): PartitionedLines {
    const cached: HashedResolvedLine[] = [];
    const dirty: HashedResolvedLine[] = [];

    for (const line of resolvedLines) {
      const hash = computeHashForResolvedLine(line);
      const paths = this.getEntryPaths(hash);
      const item: HashedResolvedLine = { hash, line, paths };
      if (this.has(hash)) {
        cached.push(item);
      } else {
        dirty.push(item);
      }
    }

    return { cached, dirty };
  }
}
