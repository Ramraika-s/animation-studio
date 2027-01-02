import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findWorkspaceRoot } from "@dark-romance-studio/core";
import type { AudioTrackKind, AudioTrackSidecar } from "./schema.js";

export const FREESOUND_CC0_FILTER = 'license:"Creative Commons 0"';

export interface FreesoundSearchResult {
  id: number;
  name: string;
  username: string;
  license: string;
  duration: number;
  url: string;
  previews?: {
    "preview-hq-mp3"?: string;
    "preview-lq-mp3"?: string;
  };
  tags?: string[];
}

interface FreesoundApiResponse {
  count: number;
  results: FreesoundSearchResult[];
}

function readEnvValue(key: string, env: NodeJS.ProcessEnv): string | undefined {
  if (env[key] && env[key]!.trim().length > 0) {
    return env[key]!.trim();
  }
  try {
    const envPath = join(findWorkspaceRoot(), ".env");
    if (!existsSync(envPath)) {
      return undefined;
    }
    const content = readFileSync(envPath, "utf8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx === -1) continue;
      const k = trimmed.slice(0, idx).trim();
      if (k === key) {
        return trimmed
          .slice(idx + 1)
          .trim()
          .replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function buildFreesoundSearchUrl(options: {
  query: string;
  limit?: number;
  apiKey: string;
}): string {
  const params = new URLSearchParams({
    query: options.query,
    filter: FREESOUND_CC0_FILTER,
    page_size: String(Math.min(Math.max(options.limit ?? 5, 1), 30)),
    fields: "id,name,username,license,duration,url,previews,tags",
    token: options.apiKey,
  });
  return `https://freesound.org/apiv2/search/text/?${params.toString()}`;
}

export interface FetchFreesoundCc0Options {
  query: string;
  kind?: AudioTrackKind;
  bucket?: string;
  limit?: number;
  download?: boolean;
  audioRoot?: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}

export interface FetchFreesoundCc0Output {
  results: FreesoundSearchResult[];
  downloadedFiles: string[];
}

function safeSlug(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
}

export async function fetchFreesoundCc0(
  options: FetchFreesoundCc0Options,
): Promise<FetchFreesoundCc0Output> {
  const apiKey = readEnvValue("FREESOUND_API_KEY", options.env ?? process.env);
  if (!apiKey) {
    throw new Error(
      'FREESOUND_API_KEY is not set. Create a free API key at https://freesound.org/apiv2/apply/ and add FREESOUND_API_KEY="<your-key>" to your local .env (gitignored).',
    );
  }

  const url = buildFreesoundSearchUrl({
    query: options.query,
    ...(options.limit !== undefined ? { limit: options.limit } : {}),
    apiKey,
  });

  const doFetch = options.fetchFn ?? fetch;
  const response = await doFetch(url);
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Freesound API returned HTTP ${response.status}: ${body}`);
  }

  const payload = (await response.json()) as FreesoundApiResponse;
  // Double-enforce CC0-only filter defensively client-side.
  const cc0Results = payload.results.filter((item) =>
    item.license.toLowerCase().includes("creative commons 0"),
  );

  const downloadedFiles: string[] = [];
  if (options.download && cc0Results.length > 0) {
    const kind = options.kind ?? "sfx";
    const bucket = options.bucket ?? "general";
    const audioRoot = options.audioRoot ?? join(findWorkspaceRoot(), "assets", "audio");
    const targetDir = join(audioRoot, kind, bucket);
    mkdirSync(targetDir, { recursive: true });

    for (const item of cc0Results) {
      const previewUrl = item.previews?.["preview-hq-mp3"] ?? item.previews?.["preview-lq-mp3"];
      if (!previewUrl) continue;
      const dlResp = await doFetch(previewUrl);
      if (!dlResp.ok) continue;

      const filename = `${safeSlug(item.name) || "sound"}_${item.id}.mp3`;
      const outPath = join(targetDir, filename);
      writeFileSync(outPath, Buffer.from(await dlResp.arrayBuffer()));

      const sidecar: AudioTrackSidecar = {
        license: "CC0-1.0",
        author: item.username,
        source_url: item.url,
        tags: [kind, bucket, ...(item.tags ?? []).slice(0, 8)],
        notes: `Fetched from Freesound (CC0-1.0): ${item.name}`,
      };
      writeFileSync(`${outPath}.meta.json`, `${JSON.stringify(sidecar, null, 2)}\n`, "utf8");
      downloadedFiles.push(outPath);
    }
  }

  return { results: cc0Results, downloadedFiles };
}
