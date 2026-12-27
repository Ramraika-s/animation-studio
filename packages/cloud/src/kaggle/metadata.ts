import {
  DEFAULT_SECRETS_DATASET_SLUG,
  loadStudioEnv,
  type StudioConfig,
} from "@animation-studio/core";
import { z } from "zod";
import { resolveSecretsDatasetRef } from "./secrets.js";

export const KAGGLE_MCP_ENDPOINT = "https://www.kaggle.com/mcp";
export const KAGGLE_T4_X2_MACHINE_SHAPE = "NvidiaTeslaT4" as const;

export function toKaggleSlug(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) {
    throw new Error(`Cannot derive a valid Kaggle slug from "${input}"`);
  }
  return slug;
}

export const KernelMetadataSchema = z.strictObject({
  id: z
    .string()
    .regex(
      /^[a-z0-9][a-z0-9_-]*\/[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Kernel id must be <lowercase-username>/<lowercase-hyphenated-slug>",
    ),
  title: z.string().min(1),
  code_file: z.string().min(1),
  language: z.literal("python"),
  kernel_type: z.literal("script"),
  is_private: z.boolean().default(true),
  enable_gpu: z.literal(true),
  enable_tpu: z.literal(false),
  machine_shape: z.literal(KAGGLE_T4_X2_MACHINE_SHAPE),
  enable_internet: z.boolean().default(true),
  dataset_sources: z.array(z.string().min(1)).default([]),
  competition_sources: z.array(z.string().min(1)).default([]),
  kernel_sources: z.array(z.string().min(1)).default([]),
  model_sources: z.array(z.string().min(1)).default([]),
});
export type KernelMetadata = z.infer<typeof KernelMetadataSchema>;

export interface BuildKernelMetadataOptions {
  kernelSlug: string;
  title: string;
  codeFile: string;
  datasetSources?: string[];
  modelSources?: string[];
  isPrivate?: boolean;
  enableInternet?: boolean;
  config?: StudioConfig;
  secretsDatasetSlug?: string;
  secretsDatasetRef?: string;
  kaggleUsername?: string;
  attachSecretsDataset?: boolean;
}

export function buildKernelMetadata(options: BuildKernelMetadataOptions): KernelMetadata {
  loadStudioEnv();
  const sources = [...(options.datasetSources ?? [])];
  if (options.attachSecretsDataset !== false) {
    const owner = options.kaggleUsername ?? options.kernelSlug.split("/")[0];
    const secretsRef = resolveSecretsDatasetRef({
      ...(owner ? { username: owner } : {}),
      ...(options.config ? { config: options.config } : {}),
      ...(options.secretsDatasetSlug ? { secretsDatasetSlug: options.secretsDatasetSlug } : {}),
      ...(options.secretsDatasetRef ? { secretsDatasetRef: options.secretsDatasetRef } : {}),
    });
    if (!sources.includes(secretsRef)) {
      sources.push(secretsRef);
    }
  }
  return KernelMetadataSchema.parse({
    id: options.kernelSlug,
    title: options.title,
    code_file: options.codeFile,
    language: "python",
    kernel_type: "script",
    is_private: options.isPrivate ?? true,
    enable_gpu: true,
    enable_tpu: false,
    machine_shape: KAGGLE_T4_X2_MACHINE_SHAPE,
    enable_internet: options.enableInternet ?? true,
    dataset_sources: sources,
    competition_sources: [],
    kernel_sources: [],
    model_sources: options.modelSources ?? [],
  });
}

export const KaggleMcpJobSpecSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  mcp_server_url: z.literal(KAGGLE_MCP_ENDPOINT),
  job_id: z.string().min(1),
  kind: z.enum(["tts", "forge", "audio_forge"]),
  dataset_slug: z.string().min(1),
  dataset_dir: z.string().min(1),
  secrets_dataset_slug: z.string().min(1).optional(),
  kernel_slug: z.string().min(1),
  kernel_metadata: KernelMetadataSchema,
  max_wall_clock_sec: z.number().int().positive(),
  projected_gpu_seconds: z.number().nonnegative(),
  output_manifest_name: z.enum([
    "output_manifest.json",
    "forge_output_manifest.json",
    "audio_forge_manifest.json",
  ]),
  operations: z.array(
    z.strictObject({
      step: z.enum(["upload_dataset", "push_kernel", "poll_kernel_status", "download_kernel_output"]),
      description: z.string().min(1),
      parameters: z.record(z.string(), z.unknown()),
    }),
  ),
});
export type KaggleMcpJobSpec = z.infer<typeof KaggleMcpJobSpecSchema>;

export function buildKaggleMcpJobSpec(options: {
  jobId: string;
  kind: "tts" | "forge" | "audio_forge";
  datasetSlug: string;
  datasetDir: string;
  kernelMetadata: KernelMetadata;
  maxWallClockSec?: number;
  projectedGpuSeconds?: number;
  config?: StudioConfig;
  secretsDatasetSlug?: string;
  secretsDatasetRef?: string;
  attachSecretsDataset?: boolean;
}): KaggleMcpJobSpec {
  loadStudioEnv();
  const maxWallClockSec = options.maxWallClockSec ?? 5400;
  const projectedGpuSeconds = options.projectedGpuSeconds ?? maxWallClockSec;
  const outputManifestName =
    options.kind === "tts"
      ? "output_manifest.json"
      : options.kind === "audio_forge"
        ? "audio_forge_manifest.json"
        : "forge_output_manifest.json";

  const sources = [...options.kernelMetadata.dataset_sources];
  let attachedSecretsRef: string | undefined;
  if (options.attachSecretsDataset !== false) {
    const owner = options.kernelMetadata.id.split("/")[0];
    const slug =
      options.secretsDatasetSlug ??
      options.config?.global.kaggle?.secrets_dataset_slug ??
      DEFAULT_SECRETS_DATASET_SLUG;
    const secretsRef = resolveSecretsDatasetRef({
      ...(owner ? { username: owner } : {}),
      ...(options.config ? { config: options.config } : {}),
      secretsDatasetSlug: slug,
      ...(options.secretsDatasetRef ? { secretsDatasetRef: options.secretsDatasetRef } : {}),
    });
    attachedSecretsRef = secretsRef;
    if (!sources.includes(secretsRef)) {
      sources.push(secretsRef);
    }
  }
  const kernelMetadata: KernelMetadata = KernelMetadataSchema.parse({
    ...options.kernelMetadata,
    dataset_sources: sources,
  });

  return KaggleMcpJobSpecSchema.parse({
    schema_version: "1.0.0",
    mcp_server_url: KAGGLE_MCP_ENDPOINT,
    job_id: options.jobId,
    kind: options.kind,
    dataset_slug: options.datasetSlug,
    dataset_dir: options.datasetDir,
    ...(attachedSecretsRef ? { secrets_dataset_slug: attachedSecretsRef } : {}),
    kernel_slug: kernelMetadata.id,
    kernel_metadata: kernelMetadata,
    max_wall_clock_sec: maxWallClockSec,
    projected_gpu_seconds: projectedGpuSeconds,
    output_manifest_name: outputManifestName,
    operations: [
      {
        step: "upload_dataset",
        description: `Upload/version private Kaggle dataset ${options.datasetSlug} containing job payload.`,
        parameters: {
          dataset_slug: options.datasetSlug,
          directory: options.datasetDir,
          is_private: true,
        },
      },
      {
        step: "push_kernel",
        description: `Push split-GPU T4 x 2 kernel ${kernelMetadata.id} with ${maxWallClockSec}s cutoff.`,
        parameters: {
          kernel_slug: kernelMetadata.id,
          machine_shape: KAGGLE_T4_X2_MACHINE_SHAPE,
          enable_gpu: true,
          max_wall_clock_sec: maxWallClockSec,
          dataset_sources: kernelMetadata.dataset_sources,
        },
      },
      {
        step: "poll_kernel_status",
        description: `Poll kernel ${kernelMetadata.id} until complete/error or timeout.`,
        parameters: {
          kernel_slug: kernelMetadata.id,
          timeout_sec: maxWallClockSec + 120,
        },
      },
      {
        step: "download_kernel_output",
        description: `Download generated assets and ${outputManifestName}.`,
        parameters: {
          kernel_slug: kernelMetadata.id,
          expected_manifest: outputManifestName,
        },
      },
    ],
  });
}

/**
 * Balanced round-robin sharding across available CUDA devices (2 GPUs on Kaggle T4 x 2,
 * degrading cleanly to 1 shard on single-GPU Colab).
 */
export function shardItemsAcrossGpus<T>(items: ReadonlyArray<T>, gpuCount: number = 2): T[][] {
  const safeCount = Math.max(1, Math.floor(gpuCount));
  const shards: T[][] = Array.from({ length: safeCount }, () => []);
  items.forEach((item, idx) => {
    shards[idx % safeCount]!.push(item);
  });
  return shards.filter((s) => s.length > 0);
}
