import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { CategoryIdSchema, ComputeModeSchema, LanguageCodeSchema } from "../config/schema.js";
import { formatZodIssues } from "../config/loader.js";
import { SafeSlugSchema } from "../bibles/paths.js";

export const PIPELINE_STAGES = [
  "idea",
  "checkpoint1_script_pending",
  "checkpoint1_approved",
  "checkpoint2_assets_pending",
  "checkpoint2_approved",
  "audio_ready",
  "scene_verified",
  "checkpoint3_preview_pending",
  "rendered",
] as const;

export const PipelineStageSchema = z.enum(PIPELINE_STAGES);
export type PipelineStage = z.infer<typeof PipelineStageSchema>;

const ALLOWED_FORWARD_TRANSITIONS: Record<PipelineStage, readonly PipelineStage[]> = {
  idea: ["checkpoint1_script_pending"],
  checkpoint1_script_pending: ["checkpoint1_approved"],
  // Checkpoint 2 is mandatory for Dark Romance / 2.5D forged assets, optional for vector/comic genres.
  checkpoint1_approved: ["checkpoint2_assets_pending", "audio_ready"],
  checkpoint2_assets_pending: ["checkpoint2_approved"],
  checkpoint2_approved: ["audio_ready"],
  audio_ready: ["scene_verified"],
  scene_verified: ["checkpoint3_preview_pending"],
  checkpoint3_preview_pending: ["rendered"],
  rendered: [],
};

export const PipelineStateHistoryEntrySchema = z.strictObject({
  from: PipelineStageSchema.nullable(),
  to: PipelineStageSchema,
  at: z.iso.datetime(),
  note: z.string().min(1).optional(),
});

export const PipelineStateSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  episode_id: SafeSlugSchema,
  category: CategoryIdSchema,
  series_id: SafeSlugSchema.optional(),
  season: z.number().int().positive().optional(),
  episode_number: z.number().int().positive().optional(),
  stage: PipelineStageSchema,
  language: LanguageCodeSchema,
  is_language_override: z.boolean().default(false),
  compute_mode: ComputeModeSchema,
  artifacts: z.record(z.string().min(1), z.string().min(1)).default({}),
  history: z.array(PipelineStateHistoryEntrySchema).default([]),
  updated_at: z.iso.datetime(),
});
export type PipelineState = z.infer<typeof PipelineStateSchema>;

export function canTransitionStage(from: PipelineStage, to: PipelineStage): boolean {
  if (from === to) {
    return true;
  }
  const fromIdx = PIPELINE_STAGES.indexOf(from);
  const toIdx = PIPELINE_STAGES.indexOf(to);
  // Allow clean rollbacks to any earlier stage (e.g., script tweaks or re-running audio).
  if (toIdx < fromIdx) {
    return true;
  }
  return ALLOWED_FORWARD_TRANSITIONS[from].includes(to);
}

export function createPipelineState(options: {
  episodeId: string;
  category: string;
  language: z.infer<typeof LanguageCodeSchema>;
  isLanguageOverride?: boolean;
  computeMode: z.infer<typeof ComputeModeSchema>;
  seriesId?: string;
  season?: number;
  episodeNumber?: number;
  now?: Date;
}): PipelineState {
  const ts = (options.now ?? new Date()).toISOString();
  return PipelineStateSchema.parse({
    schema_version: "1.0.0",
    episode_id: options.episodeId,
    category: options.category,
    ...(options.seriesId ? { series_id: options.seriesId } : {}),
    ...(options.season !== undefined ? { season: options.season } : {}),
    ...(options.episodeNumber !== undefined ? { episode_number: options.episodeNumber } : {}),
    stage: "idea",
    language: options.language,
    is_language_override: options.isLanguageOverride ?? false,
    compute_mode: options.computeMode,
    artifacts: {},
    history: [{ from: null, to: "idea", at: ts }],
    updated_at: ts,
  });
}

export function transitionPipelineStage(
  state: PipelineState,
  nextStage: PipelineStage,
  options: {
    artifacts?: Record<string, string>;
    note?: string;
    requireCheckpoint2?: boolean;
    now?: Date;
  } = {},
): PipelineState {
  if (
    options.requireCheckpoint2 &&
    state.stage === "checkpoint1_approved" &&
    nextStage === "audio_ready"
  ) {
    throw new Error(
      `Invalid pipeline transition "${state.stage}" -> "${nextStage}": Checkpoint 2 (Asset Contact Sheet approval) is required before audio/episode generation.`,
    );
  }
  if (!canTransitionStage(state.stage, nextStage)) {
    throw new Error(
      `Invalid pipeline transition "${state.stage}" -> "${nextStage}". Do not bypass mandatory human approval checkpoints.`,
    );
  }

  const ts = (options.now ?? new Date()).toISOString();
  const next = structuredClone(state);
  const from = state.stage;
  next.stage = nextStage;
  if (options.artifacts) {
    next.artifacts = { ...next.artifacts, ...options.artifacts };
  }
  next.history.push({
    from,
    to: nextStage,
    at: ts,
    ...(options.note ? { note: options.note } : {}),
  });
  next.updated_at = ts;

  return PipelineStateSchema.parse(next);
}

export function loadPipelineState(filePath: string): PipelineState {
  const absPath = resolve(filePath);
  const raw = readFileSync(absPath, "utf8");
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `Failed to parse pipeline state JSON at ${absPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const result = PipelineStateSchema.safeParse(parsedJson);
  if (!result.success) {
    throw new Error(
      `Invalid pipeline state at ${absPath}:\n${formatZodIssues(result.error.issues)}`,
    );
  }
  return result.data;
}

export function savePipelineState(filePath: string, state: PipelineState): void {
  const validated = PipelineStateSchema.parse(state);
  const absPath = resolve(filePath);
  mkdirSync(dirname(absPath), { recursive: true });
  const tmpPath = `${absPath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmpPath, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
  renameSync(tmpPath, absPath);
}
