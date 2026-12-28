import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  loadStudioEnv,
  resolveRhubarbBinary,
  type LanguageCode,
  type ShowLipSyncMode,
} from "@animation-studio/core";
import { z } from "zod";
import { normalizeDialogueText } from "../tts/normalizer.js";

const execFileAsync = promisify(execFile);

export const MouthShapeSchema = z.enum(["A", "B", "C", "D", "E", "F", "G", "H", "X"]);
export type MouthShape = z.infer<typeof MouthShapeSchema>;

export const MouthCueSchema = z.strictObject({
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  value: MouthShapeSchema,
});
export type MouthCue = z.infer<typeof MouthCueSchema>;

export const RhubarbRecognizerSchema = z.enum(["pocketSphinx", "phonetic"]);
export type RhubarbRecognizer = z.infer<typeof RhubarbRecognizerSchema>;

export const LipSyncResultSchema = z.strictObject({
  schema_version: z.literal("1.0.0"),
  enabled: z.boolean(),
  mode: z.enum(["rhubarb_mouth_flaps", "mouth_flaps", "expression_swaps", "motion_comic_cuts"]),
  recognizer: RhubarbRecognizerSchema.nullable(),
  audio_hash: z.string().nullable(),
  duration_sec: z.number().nonnegative(),
  mouth_cues: z.array(MouthCueSchema),
});
export type LipSyncResult = z.infer<typeof LipSyncResultSchema>;

export type LipSyncModeInput = "rhubarb_mouth_flaps" | ShowLipSyncMode;

export function selectRhubarbRecognizer(language: LanguageCode): RhubarbRecognizer {
  return language === "en" ? "pocketSphinx" : "phonetic";
}

export interface BuildRhubarbArgsOptions {
  wavPath: string;
  outputJsonPath: string;
  language: LanguageCode;
  dialogTxtPath?: string;
  threads?: number;
}

export function buildRhubarbArgs(options: BuildRhubarbArgsOptions): string[] {
  const recognizer = selectRhubarbRecognizer(options.language);
  const args = ["-f", "json", "--recognizer", recognizer, "-o", options.outputJsonPath];
  if (recognizer === "pocketSphinx" && options.dialogTxtPath) {
    args.push("-d", options.dialogTxtPath);
  }
  if (options.threads !== undefined) {
    if (!Number.isFinite(options.threads) || options.threads < 1) {
      throw new Error(`Invalid Rhubarb threads value: ${options.threads} (must be >= 1)`);
    }
    args.push("--threads", String(Math.floor(options.threads)));
  }
  args.push(options.wavPath);
  return args;
}

export function computeDefaultLipSyncConcurrency(cpuCount: number = cpus().length): number {
  return Math.min(10, Math.max(1, Math.floor(cpuCount) - 4));
}

export type ExecFileRunner = (
  file: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string }>;

const defaultExecFileRunner: ExecFileRunner = async (file, args) => {
  const res = await execFileAsync(file, args, { maxBuffer: 8 * 1024 * 1024 });
  return { stdout: res.stdout, stderr: res.stderr };
};

export interface GenerateLipSyncOptions {
  wavPath: string;
  language: LanguageCode;
  lipSyncMode: LipSyncModeInput;
  dialogueText?: string;
  audioHash?: string;
  cacheDir?: string;
  rhubarbPath?: string;
  threads?: number;
  execFileFn?: ExecFileRunner;
}

interface RawRhubarbJson {
  metadata?: {
    duration?: number;
  };
  mouthCues?: Array<{
    start: number;
    end: number;
    value: string;
  }>;
}

export async function generateLipSync(options: GenerateLipSyncOptions): Promise<LipSyncResult> {
  if (options.lipSyncMode === "expression_swaps" || options.lipSyncMode === "motion_comic_cuts") {
    return LipSyncResultSchema.parse({
      schema_version: "1.0.0",
      enabled: false,
      mode: options.lipSyncMode,
      recognizer: null,
      audio_hash: options.audioHash ?? null,
      duration_sec: 0,
      mouth_cues: [],
    });
  }

  const cachedPath =
    options.cacheDir && options.audioHash
      ? join(options.cacheDir, options.audioHash, "lipsync.json")
      : null;

  if (cachedPath && existsSync(cachedPath)) {
    const cachedRaw = JSON.parse(readFileSync(cachedPath, "utf8")) as unknown;
    return LipSyncResultSchema.parse(cachedRaw);
  }

  loadStudioEnv();
  const recognizer = selectRhubarbRecognizer(options.language);
  const rhubarbBin = resolveRhubarbBinary({ rhubarbPath: options.rhubarbPath }).bin;
  const runExec = options.execFileFn ?? defaultExecFileRunner;

  const tempDir = mkdtempSync(join(tmpdir(), "anim-studio-rhubarb-"));
  try {
    const outputJsonPath = join(tempDir, "output.json");
    let dialogTxtPath: string | undefined;

    if (recognizer === "pocketSphinx" && options.dialogueText) {
      const normalized = normalizeDialogueText(options.dialogueText, {
        target: "rhubarb",
        language: options.language,
      });
      if (normalized.length > 0) {
        dialogTxtPath = join(tempDir, "dialog.txt");
        writeFileSync(dialogTxtPath, `${normalized}\n`, "utf8");
      }
    }

    const args = buildRhubarbArgs({
      wavPath: options.wavPath,
      outputJsonPath,
      language: options.language,
      ...(dialogTxtPath ? { dialogTxtPath } : {}),
      ...(options.threads !== undefined ? { threads: options.threads } : {}),
    });

    try {
      await runExec(rhubarbBin, args);
    } catch (error) {
      const errCode =
        error && typeof error === "object" && "code" in error ? String(error.code) : "";
      if (errCode === "ENOENT") {
        throw new Error(
          `Rhubarb Lip Sync binary ("${rhubarbBin}") was not found on PATH. Install Rhubarb Lip Sync v1.14.0 (MIT) from https://github.com/DanielSWolf/rhubarb-lip-sync/releases or set RHUBARB_PATH.`,
        );
      }
      throw new Error(
        `Rhubarb Lip Sync failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    if (!existsSync(outputJsonPath)) {
      throw new Error(`Rhubarb did not produce expected output JSON at ${outputJsonPath}`);
    }

    const raw = JSON.parse(readFileSync(outputJsonPath, "utf8")) as RawRhubarbJson;
    const result = LipSyncResultSchema.parse({
      schema_version: "1.0.0",
      enabled: true,
      mode: options.lipSyncMode,
      recognizer,
      audio_hash: options.audioHash ?? null,
      duration_sec: raw.metadata?.duration ?? 0,
      mouth_cues: raw.mouthCues ?? [],
    });

    if (cachedPath) {
      mkdirSync(join(options.cacheDir!, options.audioHash!), { recursive: true });
      writeFileSync(cachedPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
    }

    return result;
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

export interface GenerateLipSyncBatchOptions {
  concurrency?: number;
  onProgress?: (completed: number, total: number, result: LipSyncResult) => void;
}

/**
 * Runs a bounded concurrent pool of Rhubarb lip-sync workers, passing `--threads 1`
 * to each worker so multi-core CPUs stay saturated without thread oversubscription.
 * Preserves input order and reuses cached `.cache/audio/<hash>/lipsync.json` entries.
 */
export async function generateLipSyncBatch(
  items: ReadonlyArray<GenerateLipSyncOptions>,
  options?: GenerateLipSyncBatchOptions,
): Promise<LipSyncResult[]> {
  if (items.length === 0) {
    return [];
  }
  const requestedConcurrency = options?.concurrency ?? computeDefaultLipSyncConcurrency();
  const workerCount = Math.min(items.length, Math.max(1, Math.floor(requestedConcurrency)));
  const results = new Array<LipSyncResult>(items.length);
  let nextIndex = 0;
  let completed = 0;

  async function worker(): Promise<void> {
    while (true) {
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= items.length) {
        return;
      }
      const item = items[idx]!;
      const result = await generateLipSync({
        ...item,
        threads: item.threads ?? 1,
      });
      results[idx] = result;
      completed += 1;
      options?.onProgress?.(completed, items.length, result);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}
