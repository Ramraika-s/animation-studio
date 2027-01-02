import { loadStudioEnv, type StudioConfig } from "@dark-romance-studio/core";
import { z } from "zod";
import { resolveSecretsDatasetRef } from "./secrets.js";

export const KAGGLE_MCP_ENDPOINT = "https://www.kaggle.com/mcp";
export const KAGGLE_T4_X2_MACHINE_SHAPE = "NvidiaTeslaT4" as const;

export const KAGGLE_VOXCPM2_DATASET = "shivamramraika/voxcpm2-weights" as const;
export const KAGGLE_MAYA2_DATASET = "shivamramraika/maya2-native-weights" as const;
export const KAGGLE_FORGE_DATASET = "shivamramraika/animagine-xl-4-weights" as const;

export function toKaggleSlug(input: string): string {
  const slug = input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!slug) throw new Error(`Cannot derive a valid Kaggle slug from "${input}"`);
  return slug;
}

export const KernelMetadataSchema = z.strictObject({
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]*\/[a-z0-9]+(?:-[a-z0-9]+)*$/, "Kernel id must be <user>/<slug>"),
  title: z.string().min(1),
  code_file: z.string().min(1),
  language: z.literal("python"),
  kernel_type: z.literal("script"),
  is_private: z.boolean().default(true),
  enable_gpu: z.literal(true),
  enable_tpu: z.literal(false),
  machine_shape: z.literal(KAGGLE_T4_X2_MACHINE_SHAPE),
  enable_internet: z.boolean().default(false),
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
  weightDatasets?: string[];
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
  for (const w of options.weightDatasets ?? []) {
    if (!sources.includes(w)) sources.push(w);
  }
  const hasWeights = (options.weightDatasets?.length ?? 0) > 0;
  const shouldAttachSecrets = options.attachSecretsDataset ?? !hasWeights;
  if (shouldAttachSecrets) {
    const owner = options.kaggleUsername ?? options.kernelSlug.split("/")[0];
    const secretsRef = resolveSecretsDatasetRef({
      ...(owner ? { username: owner } : {}),
      ...(options.config ? { config: options.config } : {}),
      ...(options.secretsDatasetSlug ? { secretsDatasetSlug: options.secretsDatasetSlug } : {}),
      ...(options.secretsDatasetRef ? { secretsDatasetRef: options.secretsDatasetRef } : {}),
    });
    if (!sources.includes(secretsRef)) sources.push(secretsRef);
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
    enable_internet: options.enableInternet ?? !hasWeights,
    dataset_sources: sources,
    competition_sources: [],
    kernel_sources: [],
    model_sources: options.modelSources ?? [],
  });
}

export function shardItemsAcrossGpus<T>(items: ReadonlyArray<T>, gpuCount: number = 2): T[][] {
  const safeCount = Math.max(1, Math.floor(gpuCount));
  const shards: T[][] = Array.from({ length: safeCount }, () => []);
  items.forEach((item, idx) => {
    shards[idx % safeCount]!.push(item);
  });
  return shards.filter((s) => s.length > 0);
}
