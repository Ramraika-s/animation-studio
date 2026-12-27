import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import {
  findWorkspaceRoot,
  type QuotaExceededChoice,
  type StudioConfig,
} from "@animation-studio/core";
import { z } from "zod";

export const QuotaHistoryEntrySchema = z.strictObject({
  job_id: z.string().min(1),
  kind: z.enum(["tts", "forge", "audio_forge", "sync"]),
  gpu_seconds: z.number().nonnegative(),
  recorded_at: z.iso.datetime(),
});
export type QuotaHistoryEntry = z.infer<typeof QuotaHistoryEntrySchema>;

export const KaggleQuotaStateSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  week_start_iso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  used_gpu_seconds: z.number().nonnegative(),
  synced_remaining_gpu_seconds: z.number().nonnegative().nullable(),
  last_synced_at: z.iso.datetime().nullable(),
  history: z.array(QuotaHistoryEntrySchema),
});
export type KaggleQuotaState = z.infer<typeof KaggleQuotaStateSchema>;

export interface QuotaGateEvaluation {
  allowed: boolean;
  status: "ALLOWED" | "QUOTA_EXCEEDED_USER_CHOICE_REQUIRED";
  action: "proceed_kaggle" | "prompt_user";
  choices: readonly QuotaExceededChoice[];
  currentUsedSeconds: number;
  projectedUsedSeconds: number;
  weeklyLimitHours: number;
  maxAllowedPercent: number;
  currentPercent: number;
  projectedPercent: number;
  message: string;
}

/**
 * Returns the UTC Monday (YYYY-MM-DD) for the week containing `date`.
 */
export function getUtcWeekStartIso(date: Date = new Date()): string {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utc.getUTCDay(); // 0 = Sun, 1 = Mon, ...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + diffToMonday);
  return utc.toISOString().slice(0, 10);
}

export class KaggleQuotaGatekeeper {
  readonly statePath: string;
  private readonly nowFn: () => Date;

  constructor(options?: { statePath?: string; nowFn?: () => Date }) {
    this.statePath =
      options?.statePath ?? join(findWorkspaceRoot(), ".cache", "cloud", "kaggle_quota.json");
    this.nowFn = options?.nowFn ?? (() => new Date());
  }

  private emptyState(weekStartIso: string): KaggleQuotaState {
    return {
      schema_version: "1.0.0",
      week_start_iso: weekStartIso,
      used_gpu_seconds: 0,
      synced_remaining_gpu_seconds: null,
      last_synced_at: null,
      history: [],
    };
  }

  loadState(): KaggleQuotaState {
    const currentWeek = getUtcWeekStartIso(this.nowFn());
    if (!existsSync(this.statePath)) {
      return this.emptyState(currentWeek);
    }
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(this.statePath, "utf8")) as unknown;
    } catch (error) {
      throw new Error(
        `Corrupt Kaggle quota state at ${this.statePath} — refusing Kaggle push (fail-closed). Repair the file or call syncFromKaggleRemaining() to recover (JSON error: ${error instanceof Error ? error.message : String(error)}).`,
      );
    }
    const result = KaggleQuotaStateSchema.safeParse(raw);
    if (!result.success) {
      const details = result.error.issues.map((i) => `${i.path.join(".") || "<root>"}: ${i.message}`).join("; ");
      throw new Error(
        `Corrupt Kaggle quota state at ${this.statePath} — refusing Kaggle push (fail-closed). Repair the file or call syncFromKaggleRemaining() to recover (${details}).`,
      );
    }
    const parsed = result.data;
    if (parsed.week_start_iso !== currentWeek) {
      return this.emptyState(currentWeek);
    }
    return parsed;
  }

  saveState(state: KaggleQuotaState): void {
    const validated = KaggleQuotaStateSchema.parse(state);
    mkdirSync(dirname(this.statePath), { recursive: true });
    writeFileSync(this.statePath, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
  }

  recordUsage(input: {
    job_id: string;
    kind: "tts" | "forge" | "audio_forge";
    gpu_seconds: number;
  }): KaggleQuotaState {
    if (!Number.isFinite(input.gpu_seconds) || input.gpu_seconds < 0) {
      throw new Error(`gpu_seconds must be a non-negative finite number, got ${input.gpu_seconds}`);
    }
    const state = this.loadState();
    const nowIso = this.nowFn().toISOString();
    const nextUsed = Number((state.used_gpu_seconds + input.gpu_seconds).toFixed(2));
    const nextRemaining =
      state.synced_remaining_gpu_seconds !== null
        ? Math.max(0, Number((state.synced_remaining_gpu_seconds - input.gpu_seconds).toFixed(2)))
        : null;

    const updated: KaggleQuotaState = {
      ...state,
      used_gpu_seconds: nextUsed,
      synced_remaining_gpu_seconds: nextRemaining,
      history: [
        ...state.history,
        {
          job_id: input.job_id,
          kind: input.kind,
          gpu_seconds: Number(input.gpu_seconds.toFixed(2)),
          recorded_at: nowIso,
        },
      ],
    };
    this.saveState(updated);
    return updated;
  }

  syncFromKaggleRemaining(input: {
    remainingGpuSeconds: number;
    weeklyLimitHours: number;
  }): KaggleQuotaState {
    if (!Number.isFinite(input.remainingGpuSeconds) || input.remainingGpuSeconds < 0) {
      throw new Error(`remainingGpuSeconds must be non-negative, got ${input.remainingGpuSeconds}`);
    }
    if (!Number.isFinite(input.weeklyLimitHours) || input.weeklyLimitHours <= 0) {
      throw new Error(`weeklyLimitHours must be positive, got ${input.weeklyLimitHours}`);
    }
    const limitSeconds = input.weeklyLimitHours * 3600;
    const derivedUsed = Math.max(0, Number((limitSeconds - input.remainingGpuSeconds).toFixed(2)));
    const currentWeek = getUtcWeekStartIso(this.nowFn());
    let state: KaggleQuotaState;
    try {
      state = this.loadState();
    } catch {
      // Authoritative remaining quota sync from Kaggle explicitly recovers corrupt local state.
      state = this.emptyState(currentWeek);
    }
    const nowIso = this.nowFn().toISOString();

    const updated: KaggleQuotaState = {
      ...state,
      used_gpu_seconds: derivedUsed,
      synced_remaining_gpu_seconds: Number(input.remainingGpuSeconds.toFixed(2)),
      last_synced_at: nowIso,
      history: [
        ...state.history,
        {
          job_id: `sync_${nowIso}`,
          kind: "sync",
          gpu_seconds: derivedUsed,
          recorded_at: nowIso,
        },
      ],
    };
    this.saveState(updated);
    return updated;
  }

  evaluateBeforePush(
    config: StudioConfig,
    projectedGpuSeconds: number = 0,
  ): QuotaGateEvaluation {
    if (!Number.isFinite(projectedGpuSeconds) || projectedGpuSeconds < 0) {
      throw new Error(`projectedGpuSeconds must be non-negative, got ${projectedGpuSeconds}`);
    }
    const guard = config.global.kaggle_quota_guard;
    const limitSeconds = guard.weekly_gpu_hours_limit * 3600;
    const state = this.loadState();

    const currentUsedSeconds = state.used_gpu_seconds;
    const projectedUsedSeconds = Number((currentUsedSeconds + projectedGpuSeconds).toFixed(2));
    const currentPercent = Number(((currentUsedSeconds / limitSeconds) * 100).toFixed(2));
    const projectedPercent = Number(((projectedUsedSeconds / limitSeconds) * 100).toFixed(2));

    // Hard rule: refuse push whenever current OR projected usage >= max_weekly_quota_percent (80%).
    const exceeded =
      currentPercent >= guard.max_weekly_quota_percent ||
      projectedPercent >= guard.max_weekly_quota_percent;

    if (exceeded) {
      return {
        allowed: false,
        status: "QUOTA_EXCEEDED_USER_CHOICE_REQUIRED",
        action: "prompt_user",
        choices: [...guard.quota_exceeded_choices],
        currentUsedSeconds,
        projectedUsedSeconds,
        weeklyLimitHours: guard.weekly_gpu_hours_limit,
        maxAllowedPercent: guard.max_weekly_quota_percent,
        currentPercent,
        projectedPercent,
        message:
          `Kaggle weekly GPU quota guard triggered: current ${currentPercent}% ` +
          `(projected ${projectedPercent}%) meets/exceeds the ${guard.max_weekly_quota_percent}% ` +
          `limit (${guard.weekly_gpu_hours_limit}h/week). STOP and ask the user whether to proceed ` +
          `via "colab_fallback" (Google Colab) or "local" (local laptop compute).`,
      };
    }

    return {
      allowed: true,
      status: "ALLOWED",
      action: "proceed_kaggle",
      choices: [],
      currentUsedSeconds,
      projectedUsedSeconds,
      weeklyLimitHours: guard.weekly_gpu_hours_limit,
      maxAllowedPercent: guard.max_weekly_quota_percent,
      currentPercent,
      projectedPercent,
      message:
        `Kaggle quota OK: current ${currentPercent}%, projected ${projectedPercent}% ` +
        `(under ${guard.max_weekly_quota_percent}% guard).`,
    };
  }
}

export async function promptUserOnQuotaExceeded(
  evaluation: QuotaGateEvaluation,
  askFn?: (question: string) => Promise<string>,
): Promise<QuotaExceededChoice> {
  if (evaluation.status !== "QUOTA_EXCEEDED_USER_CHOICE_REQUIRED") {
    throw new Error("promptUserOnQuotaExceeded called when quota was not exceeded");
  }

  const question =
    `${evaluation.message}\n` +
    `Choose compute fallback [colab_fallback / local]: `;

  let rawAnswer: string;
  if (askFn) {
    rawAnswer = await askFn(question);
  } else {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      rawAnswer = await rl.question(question);
    } finally {
      rl.close();
    }
  }

  const normalized = rawAnswer.trim().toLowerCase();
  if (normalized === "colab" || normalized === "colab_fallback" || normalized === "google colab") {
    return "colab_fallback";
  }
  if (normalized === "local" || normalized === "laptop") {
    return "local";
  }
  throw new Error(
    `Invalid choice "${rawAnswer.trim()}". Expected one of: ${evaluation.choices.join(", ")}.`,
  );
}
