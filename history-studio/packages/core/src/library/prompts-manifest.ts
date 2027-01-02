import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";

export const MAX_NANO_BANANA_CONCURRENCY = 3 as const;

export const PromptItemStatusSchema = z.enum(["pending", "in_progress", "completed", "failed_429", "failed"]);
export type PromptItemStatus = z.infer<typeof PromptItemStatusSchema>;

export const PromptManifestItemSchema = z.strictObject({
  item_id: z.string().min(1),
  kind: z.enum(["hero_character", "key_prop", "expression_swap", "pose_swap"]),
  prompt: z.string().min(1),
  output_path: z.string().min(1),
  status: PromptItemStatusSchema.default("pending"),
  attempts: z.number().int().nonnegative().default(0),
  last_error: z.string().optional(),
  updated_at: z.iso.datetime().optional(),
});
export type PromptManifestItem = z.infer<typeof PromptManifestItemSchema>;

export const PromptsManifestSchema = z.strictObject({
  schema_version: z.literal("3.0.0"),
  episode_id: z.string().min(1),
  engine: z.literal("nano_banana_3").default("nano_banana_3"),
  max_concurrent_calls: z.number().int().min(1).max(MAX_NANO_BANANA_CONCURRENCY).default(MAX_NANO_BANANA_CONCURRENCY),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
  items: z.array(PromptManifestItemSchema),
});
export type PromptsManifest = z.infer<typeof PromptsManifestSchema>;

export function savePromptsManifest(filePath: string, manifest: PromptsManifest): string {
  const validated = PromptsManifestSchema.parse(manifest);
  const abs = resolve(filePath);
  mkdirSync(dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
  renameSync(tmp, abs);
  return abs;
}

export function loadPromptsManifest(filePath: string): PromptsManifest {
  const abs = resolve(filePath);
  return PromptsManifestSchema.parse(JSON.parse(readFileSync(abs, "utf8")));
}

export function getResumablePromptItems(manifest: PromptsManifest): PromptManifestItem[] {
  return manifest.items.filter((i) => i.status === "pending" || i.status === "failed_429");
}

export function isRateLimit429Error(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return /\b429\b|rate[\s_-]?limit|quota[\s_-]?exceeded|too many requests/i.test(msg);
}

/**
 * Persists `prompts.json` before issuing any call, caps concurrent Nano Banana 3 calls
 * strictly at `<= 3`, fails fast on `429` while preserving completed items on disk,
 * and allows clean resume on the next run.
 */
export async function runPromptBatchWithResume(options: {
  manifestPath: string;
  manifest: PromptsManifest;
  generatorFn: (item: PromptManifestItem) => Promise<void>;
  concurrency?: number;
}): Promise<{
  completedCount: number;
  skippedCount: number;
  abortedDueTo429: boolean;
  manifest: PromptsManifest;
}> {
  const concurrency = Math.min(MAX_NANO_BANANA_CONCURRENCY, Math.max(1, options.concurrency ?? MAX_NANO_BANANA_CONCURRENCY));
  const manifest = PromptsManifestSchema.parse(options.manifest);
  savePromptsManifest(options.manifestPath, manifest);

  const pending = getResumablePromptItems(manifest);
  const skippedCount = manifest.items.filter((i) => i.status === "completed").length;
  let completedCount = 0;
  let abortedDueTo429 = false;
  let cursor = 0;

  async function worker(): Promise<void> {
    while (!abortedDueTo429 && cursor < pending.length) {
      const idx = cursor++;
      const item = pending[idx]!;
      item.status = "in_progress";
      item.attempts += 1;
      item.updated_at = new Date().toISOString();
      manifest.updated_at = item.updated_at;
      savePromptsManifest(options.manifestPath, manifest);

      try {
        await options.generatorFn(item);
        item.status = "completed";
        delete item.last_error;
        completedCount += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        item.last_error = msg;
        if (isRateLimit429Error(err)) {
          item.status = "failed_429";
          abortedDueTo429 = true;
        } else {
          item.status = "failed";
        }
      } finally {
        item.updated_at = new Date().toISOString();
        manifest.updated_at = item.updated_at;
        savePromptsManifest(options.manifestPath, manifest);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, pending.length)) }, () => worker()));
  return { completedCount, skippedCount, abortedDueTo429, manifest };
}

export function loadOrCreatePromptsManifest(
  manifestPath: string,
  createFn: () => PromptsManifest,
): PromptsManifest {
  if (existsSync(resolve(manifestPath))) {
    return loadPromptsManifest(manifestPath);
  }
  const fresh = createFn();
  savePromptsManifest(manifestPath, fresh);
  return fresh;
}
