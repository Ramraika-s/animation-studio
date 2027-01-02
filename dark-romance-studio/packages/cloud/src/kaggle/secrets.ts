import { execFile } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  DEFAULT_SECRETS_DATASET_REF,
  DEFAULT_SECRETS_DATASET_SLUG,
  detectHfToken,
  loadStudioEnv,
  type StudioConfig,
} from "@dark-romance-studio/core";
import { z } from "zod";
import type { KaggleExecFileFn } from "./runner.js";

const execFileAsync = promisify(execFile);

export { DEFAULT_SECRETS_DATASET_REF, DEFAULT_SECRETS_DATASET_SLUG };
export const HF_TOKEN_DATASET_FILENAME = "hf_token.txt";
export const KAGGLE_MCP_SECRETS_ENDPOINT = "https://www.kaggle.com/mcp";

const defaultExecFile: KaggleExecFileFn = async (file, args, options) => {
  const res = await execFileAsync(file, args, options);
  return { stdout: res.stdout, stderr: res.stderr };
};

export const KaggleDatasetMetadataSchema = z.strictObject({
  title: z.string().min(1),
  id: z
    .string()
    .regex(
      /^[a-z0-9][a-z0-9_-]*\/[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Dataset id must be <lowercase-username>/<lowercase-hyphenated-slug>",
    ),
  licenses: z.array(z.strictObject({ name: z.string().min(1) })).min(1),
});
export type KaggleDatasetMetadata = z.infer<typeof KaggleDatasetMetadataSchema>;

export const SecretsDatasetMcpSpecSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  mcp_server_url: z.literal(KAGGLE_MCP_SECRETS_ENDPOINT),
  dataset_slug: z.string().min(1),
  is_private: z.literal(true),
  expected_filename: z.literal(HF_TOKEN_DATASET_FILENAME),
  note: z.string().min(1),
});
export type SecretsDatasetMcpSpec = z.infer<typeof SecretsDatasetMcpSpecSchema>;

export function assertNoPublicDatasetFlags(args: ReadonlyArray<string>): void {
  for (const arg of args) {
    if (arg === "--public" || arg === "-u") {
      throw new Error(
        `Refusing insecure Kaggle dataset flag "${arg}": secrets datasets must ALWAYS be strictly private.`,
      );
    }
  }
}

export function resolveSecretsDatasetRef(options: {
  username?: string;
  config?: StudioConfig;
  secretsDatasetSlug?: string;
  secretsDatasetRef?: string;
  env?: NodeJS.ProcessEnv;
} = {}): string {
  const env = options.env ?? process.env;
  const slug = (
    options.secretsDatasetSlug ??
    options.config?.global.kaggle?.secrets_dataset_slug ??
    DEFAULT_SECRETS_DATASET_SLUG
  )
    .trim()
    .toLowerCase();

  const explicitRef = options.secretsDatasetRef?.trim().toLowerCase();
  const rawUser = (options.username ?? env.KAGGLE_USERNAME ?? "").trim().toLowerCase();
  const ref = explicitRef
    ? explicitRef
    : rawUser
      ? `${rawUser}/${slug}`
      : (options.config?.global.kaggle?.secrets_dataset_ref ?? DEFAULT_SECRETS_DATASET_REF)
          .trim()
          .toLowerCase();

  if (!/^[a-z0-9][a-z0-9_-]*\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(ref)) {
    throw new Error(
      `Invalid Kaggle secrets dataset ref "${ref}". Expected <lowercase-username>/<lowercase-hyphenated-slug>.`,
    );
  }
  return ref;
}

export function buildPrivateSecretsDatasetMetadata(
  username: string,
  slug: string = DEFAULT_SECRETS_DATASET_SLUG,
): KaggleDatasetMetadata {
  const ref = resolveSecretsDatasetRef({ username, secretsDatasetSlug: slug });
  return KaggleDatasetMetadataSchema.parse({
    title: "dark-romance-studio Secrets",
    id: ref,
    licenses: [{ name: "other" }],
  });
}

export function buildSecretsDatasetMcpSpec(options: {
  username?: string;
  secretsDatasetSlug?: string;
  secretsDatasetRef?: string;
  config?: StudioConfig;
}): SecretsDatasetMcpSpec {
  const ref = resolveSecretsDatasetRef({
    ...(options.username ? { username: options.username } : {}),
    ...(options.secretsDatasetSlug ? { secretsDatasetSlug: options.secretsDatasetSlug } : {}),
    ...(options.secretsDatasetRef ? { secretsDatasetRef: options.secretsDatasetRef } : {}),
    ...(options.config ? { config: options.config } : {}),
  });
  return SecretsDatasetMcpSpecSchema.parse({
    schema_version: "1.0.0",
    mcp_server_url: KAGGLE_MCP_SECRETS_ENDPOINT,
    dataset_slug: ref,
    is_private: true,
    expected_filename: HF_TOKEN_DATASET_FILENAME,
    note: "Sync HF_TOKEN into this strictly private Kaggle dataset (never pass --public / -u). Raw token values are never stored in specs or manifests.",
  });
}

function redactSecret(text: string, rawToken: string): string {
  if (!rawToken) return text;
  return text.split(rawToken).join("hf_***");
}

export interface SyncHfTokenOptions {
  repoRoot?: string;
  env?: NodeJS.ProcessEnv;
  username?: string;
  config?: StudioConfig;
  secretsDatasetSlug?: string;
  createNew?: boolean;
  versionMessage?: string;
  kagglePath?: string;
  timeoutMs?: number;
  execFileFn?: KaggleExecFileFn;
  /** Optional hook called while the private staging dir exists (before finally cleanup). */
  onStagedDir?: (stagingDir: string) => void;
}

export interface SyncHfTokenResult {
  datasetSlug: string;
  action: "created" | "versioned";
  isPrivate: true;
  stagedCleaned: true;
  stdout: string;
  stderr: string;
}

/**
 * Stages `HF_TOKEN` from loaded `.env` into a private temporary directory (`0o700` dir,
 * `0o600` `hf_token.txt` & `dataset-metadata.json`), pushes/versions it as a strictly
 * private Kaggle dataset (`<username>/dark-romance-studio-secrets`), NEVER passes `--public`
 * or `-u`, redacts any echoed secret, and wipes the temp directory in `finally`.
 */
export async function syncHfTokenToPrivateKaggleDataset(
  options: SyncHfTokenOptions = {},
): Promise<SyncHfTokenResult> {
  const env = options.env ?? process.env;
  loadStudioEnv(options.repoRoot, options.env ? { env, force: true } : undefined);

  const hfStatus = detectHfToken(env);
  if (!hfStatus.present || !hfStatus.validPrefix) {
    throw new Error(
      hfStatus.present
        ? "Cannot sync HF_TOKEN to Kaggle: token is missing the required 'hf_' prefix (redacted). Create a free Read-only token at https://huggingface.co/settings/tokens."
        : "Cannot sync HF_TOKEN to Kaggle: HF_TOKEN is not set in environment or .env. Create a free Read-only token at https://huggingface.co/settings/tokens.",
    );
  }

  const rawToken = (env.HF_TOKEN?.trim() || env.HUGGING_FACE_HUB_TOKEN?.trim() || "");
  const slug =
    options.secretsDatasetSlug ??
    options.config?.global.kaggle?.secrets_dataset_slug ??
    DEFAULT_SECRETS_DATASET_SLUG;
  const datasetSlug = resolveSecretsDatasetRef({
    ...(options.username ? { username: options.username } : {}),
    ...(options.config ? { config: options.config } : {}),
    secretsDatasetSlug: slug,
    env,
  });
  const [owner, resolvedSlug] = datasetSlug.split("/");
  const metadata = buildPrivateSecretsDatasetMetadata(owner!, resolvedSlug!);

  const bin = options.kagglePath ?? env.KAGGLE_BIN ?? "kaggle";
  const timeout = options.timeoutMs ?? 120_000;
  const run = options.execFileFn ?? defaultExecFile;
  const versionMsg =
    options.versionMessage ?? "Update private dark-romance-studio HF_TOKEN secret";

  const stagingDir = mkdtempSync(join(tmpdir(), "dark-romance-studio-hf-secret-"));
  let stagedCleaned = false;
  try {
    chmodSync(stagingDir, 0o700);
    const tokenPath = join(stagingDir, HF_TOKEN_DATASET_FILENAME);
    const metaPath = join(stagingDir, "dataset-metadata.json");
    writeFileSync(tokenPath, `${rawToken}\n`, { encoding: "utf8", mode: 0o600 });
    chmodSync(tokenPath, 0o600);
    writeFileSync(metaPath, `${JSON.stringify(metadata, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
    chmodSync(metaPath, 0o600);

    if (options.onStagedDir) {
      options.onStagedDir(stagingDir);
    }

    const createArgs = ["datasets", "create", "-p", stagingDir, "--dir-mode", "zip"];
    const versionArgs = [
      "datasets",
      "version",
      "-p",
      stagingDir,
      "-m",
      versionMsg,
      "--dir-mode",
      "zip",
    ];
    assertNoPublicDatasetFlags(createArgs);
    assertNoPublicDatasetFlags(versionArgs);

    let action: "created" | "versioned";
    let res: { stdout: string; stderr: string };

    if (options.createNew === true) {
      res = await run(bin, createArgs, { timeout, maxBuffer: 4 * 1024 * 1024 });
      action = "created";
    } else if (options.createNew === false) {
      res = await run(bin, versionArgs, { timeout, maxBuffer: 4 * 1024 * 1024 });
      action = "versioned";
    } else {
      try {
        res = await run(bin, versionArgs, { timeout, maxBuffer: 4 * 1024 * 1024 });
        action = "versioned";
      } catch (err) {
        const msg = redactSecret(
          err instanceof Error ? err.message : String(err),
          rawToken,
        );
        const notFound = /404|not found|does not exist|no dataset/i.test(msg);
        if (!notFound) {
          throw new Error(`Kaggle secrets dataset version failed: ${msg}`);
        }
        res = await run(bin, createArgs, { timeout, maxBuffer: 4 * 1024 * 1024 });
        action = "created";
      }
    }

    return {
      datasetSlug,
      action,
      isPrivate: true,
      stagedCleaned: true,
      stdout: redactSecret(res.stdout, rawToken),
      stderr: redactSecret(res.stderr, rawToken),
    };
  } catch (error) {
    const safeMsg = redactSecret(
      error instanceof Error ? error.message : String(error),
      rawToken,
    );
    throw new Error(safeMsg);
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
    stagedCleaned = true;
    void stagedCleaned;
  }
}
