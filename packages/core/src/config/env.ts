import { accessSync, constants as fsConstants, existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { findWorkspaceRoot } from "./loader.js";

const loadedEnvPaths = new Set<string>();

function safeFindWorkspaceRoot(): string | null {
  try {
    return findWorkspaceRoot();
  } catch {
    return null;
  }
}

function isRelativeFilePath(value: string): boolean {
  if (isAbsolute(value)) {
    return false;
  }
  return value.startsWith(".") || value.includes("/") || value.includes("\\");
}

function stripOptionalQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      const inner = trimmed.slice(1, -1);
      if (first === '"') {
        return inner
          .replace(/\\n/g, "\n")
          .replace(/\\r/g, "\r")
          .replace(/\\t/g, "\t")
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, "\\");
      }
      return inner;
    }
  }
  // Strip trailing inline comments for unquoted values (whitespace + #).
  const commentIdx = trimmed.search(/\s+#/);
  return commentIdx >= 0 ? trimmed.slice(0, commentIdx).trim() : trimmed;
}

export function parseEnvContent(content: string): Record<string, string> {
  const parsed: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const withoutExport = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eqIdx = withoutExport.indexOf("=");
    if (eqIdx <= 0) {
      continue;
    }
    const key = withoutExport.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }
    const value = stripOptionalQuotes(withoutExport.slice(eqIdx + 1));
    parsed[key] = value;
  }
  return parsed;
}

export interface LoadStudioEnvOptions {
  force?: boolean;
  env?: NodeJS.ProcessEnv;
}

export interface LoadStudioEnvResult {
  loaded: boolean;
  envPath: string | null;
  workspaceRoot: string | null;
}

export function loadStudioEnv(
  repoRoot?: string,
  options: LoadStudioEnvOptions = {},
): LoadStudioEnvResult {
  const workspaceRoot = repoRoot ? resolve(repoRoot) : safeFindWorkspaceRoot();
  const targetEnv = options.env ?? process.env;
  const isProcessEnv = targetEnv === process.env;

  let loaded = false;
  let envPath: string | null = null;

  if (workspaceRoot) {
    const candidate = join(workspaceRoot, ".env");
    if (existsSync(candidate)) {
      envPath = candidate;
      const alreadyLoaded = isProcessEnv && !options.force && loadedEnvPaths.has(candidate);
      if (!alreadyLoaded) {
        if (isProcessEnv && typeof process.loadEnvFile === "function") {
          try {
            process.loadEnvFile(candidate);
            loaded = true;
          } catch {
            const parsed = parseEnvContent(readFileSync(candidate, "utf8"));
            for (const [key, value] of Object.entries(parsed)) {
              if (targetEnv[key] === undefined) {
                targetEnv[key] = value;
              }
            }
            loaded = true;
          }
        } else {
          const parsed = parseEnvContent(readFileSync(candidate, "utf8"));
          for (const [key, value] of Object.entries(parsed)) {
            if (targetEnv[key] === undefined) {
              targetEnv[key] = value;
            }
          }
          loaded = true;
        }
        if (isProcessEnv) {
          loadedEnvPaths.add(candidate);
        }
      }
    }

    for (const key of ["RHUBARB_PATH", "LLAMA_SERVER_PATH", "ORPHEUS_GGUF_PATH", "LOCAL_TTS_PYTHON"] as const) {
      if (targetEnv[key] && isRelativeFilePath(targetEnv[key])) {
        targetEnv[key] = resolve(workspaceRoot, targetEnv[key]);
      }
    }
  }

  return { loaded, envPath, workspaceRoot };
}

export interface ResolveRhubarbBinaryResult {
  bin: string;
  source: "option" | "env" | "path";
}

export function resolveRhubarbBinary(options: {
  rhubarbPath?: string;
  workspaceRoot?: string;
  env?: NodeJS.ProcessEnv;
} = {}): ResolveRhubarbBinaryResult {
  const env = options.env ?? process.env;
  const workspaceRoot = options.workspaceRoot ? resolve(options.workspaceRoot) : safeFindWorkspaceRoot();

  const candidate = options.rhubarbPath?.trim()
    ? { value: options.rhubarbPath.trim(), source: "option" as const }
    : env.RHUBARB_PATH?.trim()
      ? { value: env.RHUBARB_PATH.trim(), source: "env" as const }
      : null;

  if (!candidate) {
    return { bin: "rhubarb", source: "path" };
  }

  if (workspaceRoot && isRelativeFilePath(candidate.value)) {
    return { bin: resolve(workspaceRoot, candidate.value), source: candidate.source };
  }

  return { bin: candidate.value, source: candidate.source };
}

function isExecutableFile(filePath: string): boolean {
  if (!existsSync(filePath)) {
    return false;
  }
  try {
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function findExecutableOnPath(
  binaryName: string,
  pathEnv: string = process.env.PATH ?? "",
): string | null {
  for (const dir of pathEnv.split(delimiter)) {
    const trimmed = dir.trim();
    if (!trimmed) continue;
    const candidate = join(trimmed, binaryName);
    if (isExecutableFile(candidate)) {
      return candidate;
    }
  }
  return null;
}

export interface ResolveLlamaServerBinaryResult {
  bin: string;
  source: "option" | "env" | "repo_build" | "repo_root" | "path";
  exists: boolean;
}

export function resolveLlamaServerBinary(
  repoRootOrOptions?:
    | string
    | {
        llamaServerPath?: string;
        workspaceRoot?: string;
        env?: NodeJS.ProcessEnv;
      },
): ResolveLlamaServerBinaryResult {
  const options =
    typeof repoRootOrOptions === "string"
      ? { workspaceRoot: repoRootOrOptions }
      : (repoRootOrOptions ?? {});
  const env = options.env ?? process.env;
  const workspaceRoot = options.workspaceRoot
    ? resolve(options.workspaceRoot)
    : safeFindWorkspaceRoot();

  const explicit = options.llamaServerPath?.trim();
  if (explicit) {
    const resolvedBin =
      workspaceRoot && isRelativeFilePath(explicit) ? resolve(workspaceRoot, explicit) : explicit;
    return { bin: resolvedBin, source: "option", exists: existsSync(resolvedBin) };
  }

  const fromEnv = env.LLAMA_SERVER_PATH?.trim();
  if (fromEnv) {
    const resolvedBin =
      workspaceRoot && isRelativeFilePath(fromEnv) ? resolve(workspaceRoot, fromEnv) : fromEnv;
    return { bin: resolvedBin, source: "env", exists: existsSync(resolvedBin) };
  }

  if (workspaceRoot) {
    const repoBuild = join(workspaceRoot, "llama.cpp", "build", "bin", "llama-server");
    if (existsSync(repoBuild)) {
      return { bin: repoBuild, source: "repo_build", exists: true };
    }
    const repoRootBin = join(workspaceRoot, "llama.cpp", "llama-server");
    if (existsSync(repoRootBin)) {
      return { bin: repoRootBin, source: "repo_root", exists: true };
    }
  }

  const onPath = findExecutableOnPath("llama-server", env.PATH);
  return {
    bin: onPath ?? "llama-server",
    source: "path",
    exists: Boolean(onPath),
  };
}

export interface ResolveUvBinaryResult {
  bin: string;
  source: "option" | "env" | "path" | "home_local" | "home_cargo" | "system";
  exists: boolean;
}

export function resolveUvBinary(
  options: {
    uvPath?: string;
    env?: NodeJS.ProcessEnv;
    homeDir?: string;
  } = {},
): ResolveUvBinaryResult {
  const env = options.env ?? process.env;
  const home = options.homeDir ?? homedir();

  const explicit = options.uvPath?.trim();
  if (explicit) {
    return { bin: explicit, source: "option", exists: isExecutableFile(explicit) };
  }

  const fromEnv = (env.UV_PATH ?? env.UV_BIN ?? "").trim();
  if (fromEnv) {
    return { bin: fromEnv, source: "env", exists: isExecutableFile(fromEnv) };
  }

  const onPath = findExecutableOnPath("uv", env.PATH);
  if (onPath) {
    return { bin: onPath, source: "path", exists: true };
  }

  const fallbacks: Array<{ path: string; source: ResolveUvBinaryResult["source"] }> = [
    { path: join(home, ".local", "bin", "uv"), source: "home_local" },
    { path: join(home, ".cargo", "bin", "uv"), source: "home_cargo" },
    { path: "/usr/local/bin/uv", source: "system" },
    { path: "/usr/bin/uv", source: "system" },
  ];
  for (const fb of fallbacks) {
    if (isExecutableFile(fb.path)) {
      return { bin: fb.path, source: fb.source, exists: true };
    }
  }

  return { bin: "uv", source: "path", exists: false };
}

export interface HfTokenStatus {
  present: boolean;
  validPrefix: boolean;
  source: "HF_TOKEN" | "HUGGING_FACE_HUB_TOKEN" | "none";
  redacted: "hf_***" | "***" | null;
}

export function detectHfToken(env: NodeJS.ProcessEnv = process.env): HfTokenStatus {
  const hfRaw = env.HF_TOKEN?.trim() ?? "";
  const hubRaw = env.HUGGING_FACE_HUB_TOKEN?.trim() ?? "";
  const source: HfTokenStatus["source"] = hfRaw
    ? "HF_TOKEN"
    : hubRaw
      ? "HUGGING_FACE_HUB_TOKEN"
      : "none";
  const token = hfRaw || hubRaw;
  const present = token.length > 0;
  const validPrefix = /^hf_\S+/.test(token);
  const redacted: HfTokenStatus["redacted"] = validPrefix
    ? "hf_***"
    : present
      ? "***"
      : null;

  return {
    present,
    validPrefix,
    source,
    redacted,
  };
}

export interface KaggleCredentialStatus {
  hasApiToken: boolean;
  hasValidKgatToken: boolean;
  hasUsername: boolean;
  hasLegacyKeyPair: boolean;
  hasKaggleJson: boolean;
  hasValidCredentials: boolean;
  mode: "api_token" | "legacy_env" | "kaggle_json" | "none";
}

export function detectKaggleCredentials(options: {
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
} = {}): KaggleCredentialStatus {
  const env = options.env ?? process.env;
  const home = options.homeDir ?? homedir();
  const token = env.KAGGLE_API_TOKEN?.trim() ?? "";
  const username = env.KAGGLE_USERNAME?.trim() ?? "";
  const legacyKey = env.KAGGLE_KEY?.trim() ?? "";

  const hasApiToken = token.length > 0;
  const hasValidKgatToken = /^KGAT_\S+/.test(token);
  const hasUsername = username.length > 0;
  const hasLegacyKeyPair = hasUsername && legacyKey.length > 0;
  const hasKaggleJson = existsSync(join(home, ".kaggle", "kaggle.json"));

  const hasValidCredentials =
    (hasValidKgatToken && hasUsername) || hasLegacyKeyPair || hasKaggleJson;

  const mode: KaggleCredentialStatus["mode"] =
    hasValidKgatToken && hasUsername
      ? "api_token"
      : hasLegacyKeyPair
        ? "legacy_env"
        : hasKaggleJson
          ? "kaggle_json"
          : "none";

  return {
    hasApiToken,
    hasValidKgatToken,
    hasUsername,
    hasLegacyKeyPair,
    hasKaggleJson,
    hasValidCredentials,
    mode,
  };
}
