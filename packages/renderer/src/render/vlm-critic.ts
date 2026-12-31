import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { delimiter, dirname, resolve } from "node:path";
import {
  findWorkspaceRoot,
  loadStudioConfig,
  resolveLlamaServerBinary,
  type LocalVlmConfig,
} from "@animation-studio/core";
import { z } from "zod";

export const VlmDefectSeveritySchema = z.enum(["critical", "major", "minor"]);
export type VlmDefectSeverity = z.infer<typeof VlmDefectSeveritySchema>;

export const VlmDefectSchema = z.strictObject({
  severity: VlmDefectSeveritySchema,
  area: z.string().min(1),
  description: z.string().min(1),
  fix_hint: z.string().min(1),
});
export type VlmDefect = z.infer<typeof VlmDefectSchema>;

export const VlmCritiqueSchema = z.strictObject({
  pass: z.boolean(),
  score: z.number().min(0).max(10),
  defects: z.array(VlmDefectSchema),
});
export type VlmCritique = z.infer<typeof VlmCritiqueSchema>;

export const VLM_CRITIQUE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["pass", "score", "defects"],
  properties: {
    pass: { type: "boolean" },
    score: { type: "number", minimum: 0, maximum: 10 },
    defects: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["severity", "area", "description", "fix_hint"],
        properties: {
          severity: { type: "string", enum: ["critical", "major", "minor"] },
          area: { type: "string" },
          description: { type: "string" },
          fix_hint: { type: "string" },
        },
      },
    },
  },
} as const;

export class VlmCritiqueParseError extends Error {
  public readonly rawContent: string;

  constructor(message: string, rawContent: string) {
    super(message);
    this.name = "VlmCritiqueParseError";
    this.rawContent = rawContent;
  }
}

export function extractJsonObjectString(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new VlmCritiqueParseError(
      `VLM response does not contain a JSON object: ${candidate.slice(0, 240)}`,
      raw,
    );
  }
  return candidate.slice(firstBrace, lastBrace + 1);
}

/**
 * Extracts and validates structured JSON critique output from `llama-server`.
 * Throws `VlmCritiqueParseError` with diagnostics if malformed or schema-invalid.
 */
export function parseVlmCritiqueResponse(raw: string): VlmCritique {
  const jsonText = extractJsonObjectString(raw);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(jsonText);
  } catch (err) {
    throw new VlmCritiqueParseError(
      `VLM returned malformed JSON (${err instanceof Error ? err.message : String(err)}): ${jsonText.slice(0, 240)}`,
      raw,
    );
  }

  const validated = VlmCritiqueSchema.safeParse(parsedJson);
  if (!validated.success) {
    const details = validated.error.issues
      .map((i) => `${i.path.join(".") || "<root>"}: ${i.message}`)
      .join("; ");
    throw new VlmCritiqueParseError(
      `VLM JSON failed Zod validation (${details}): ${jsonText.slice(0, 240)}`,
      raw,
    );
  }
  return validated.data;
}

export function encodePngAsDataUrl(imagePath: string): string {
  const buf = readFileSync(resolve(imagePath));
  return `data:image/png;base64,${buf.toString("base64")}`;
}

export interface BuildVlmPayloadOptions {
  imagePaths: ReadonlyArray<string>;
  category?: string;
  aspect?: string;
  contextNotes?: string;
  maxTokens?: number;
}

export function buildVlmCritiquePayload(options: BuildVlmPayloadOptions): Record<string, unknown> {
  if (options.imagePaths.length === 0) {
    throw new Error("buildVlmCritiquePayload requires at least one image path");
  }
  const category = options.category ?? "history";
  const aspect = options.aspect ?? "16:9";
  const rubric = [
    `You are a strict 2D animation Visual QA critic reviewing ${aspect} contact-sheet/strip imagery for category "${category}".`,
    "When viewing a 3-frame contact strip (START, MID, END), evaluate each tile inside its own 2px dark frame border independently — adjacent tiles are separate timestamps, NOT clipped elements.",
    "Important map cinematography rule: intentional regional camera pan/zoom across a world map (where distant continents or oceans move past the frame edges) is NORMAL cinematography, NOT a framing defect. Reserve major/critical framing defects strictly for clipped text/captions, clipped HUD widgets (compass rose, title/distance badges, watermarks), broken geometry, blank tiles, or unreadable/overlapping labels.",
    "Inspect carefully for:",
    "1. HUD & safe zones (clipped titles, cut-off distance/year badges, clipped compass rose, clipped watermarks, or elements colliding with tile edges).",
    "2. Text/caption legibility & WCAG contrast (overlapping text, illegible badges, crushed words).",
    "3. Map & visual logic (clean coastlines, readable pins/routes, no route crossing unintended landmass).",
    "4. Visual clutter or blank/broken tiles.",
    "5. Alignment with the category quality bar (e.g. warm vintage parchment atlas for history).",
    "MANDATORY ART CRAFT, ANATOMY & ANTI-AI-SLOP GATE:",
    "Immediately set \"pass\": false (with severity \"critical\" or \"major\") if you detect ANY of:",
    "- Missing legs/limbs on standing characters, or detached beards/hats/props floating off hands or torsos.",
    "- Crude programmer-art geometric SVG blobs, capsule torsos, or fake 2-polygon wall maps (real d3-geo Natural Earth atlas maps with real country coastlines are VALID).",
    "- Glossy 3D Pixar/airbrushed plastic 'AI slop' textures or white cutout halos around transparent sprites.",
    "If all HUD widgets, badges, compass rose, routes, and labels sit cleanly inside safe margins with clear legibility, solid craft/anatomy, and no major/critical defects, set \"pass\": true and \"score\" >= 8.",
    options.contextNotes ? `Additional context: ${options.contextNotes}` : "",
    "Respond ONLY with valid JSON matching the schema: {\"pass\": boolean, \"score\": number (0..10), \"defects\": [{\"severity\": \"critical\"|\"major\"|\"minor\", \"area\": string, \"description\": string, \"fix_hint\": string}]}.",
  ]
    .filter(Boolean)
    .join("\n");

  const userContent: Array<Record<string, unknown>> = [
    { type: "text", text: rubric },
    ...options.imagePaths.map((p) => ({
      type: "image_url",
      image_url: { url: encodePngAsDataUrl(p) },
    })),
  ];

  return {
    model: "local-vlm",
    temperature: 0.1,
    max_tokens: options.maxTokens ?? 512,
    messages: [
      {
        role: "system",
        content:
          "You are a concise, precise visual QA critic. Output strictly JSON conforming to the provided schema.",
      },
      {
        role: "user",
        content: userContent,
      },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "vlm_critique",
        strict: true,
        schema: VLM_CRITIQUE_JSON_SCHEMA,
      },
    },
  };
}

export interface SpawnedProcessLike {
  pid?: number;
  exitCode: number | null;
  killed: boolean;
  kill: (signal?: NodeJS.Signals | number) => boolean;
  once: (event: string, listener: (...args: unknown[]) => void) => unknown;
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<{ ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<unknown> }>;

export interface RunLocalVlmCritiqueOptions {
  imagePaths: ReadonlyArray<string>;
  category?: string;
  aspect?: string;
  contextNotes?: string;
  workspaceRoot?: string;
  vlmConfig?: Partial<LocalVlmConfig>;
  host?: string;
  port?: number;
  baseUrl?: string;
  ctxSize?: number;
  startupTimeoutMs?: number;
  requestTimeoutMs?: number;
  pollIntervalMs?: number;
  maxTokens?: number;
  fetchFn?: FetchLike;
  spawnFn?: (
    command: string,
    args: string[],
    options: { env: NodeJS.ProcessEnv; stdio: ["ignore", "pipe", "pipe"] },
  ) => SpawnedProcessLike;
}

export interface RunLocalVlmCritiqueResult {
  critique: VlmCritique;
  rawContent: string;
  serverWasReused: boolean;
  baseUrl: string;
  elapsedMs: number;
}

async function checkServerHealth(
  baseUrl: string,
  fetchFn: FetchLike,
  timeoutMs = 2000,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${baseUrl}/health`, {
      method: "GET",
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function waitForChildExit(child: SpawnedProcessLike, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null) return true;
  return await new Promise<boolean>((resolvePromise) => {
    const timer = setTimeout(() => resolvePromise(false), timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolvePromise(true);
    });
  });
}

async function stopSpawnedServer(child: SpawnedProcessLike): Promise<void> {
  if (child.exitCode !== null) return;
  try {
    child.kill("SIGTERM");
  } catch {
    return;
  }
  const exitedGracefully = await waitForChildExit(child, 5000);
  if (!exitedGracefully && child.exitCode === null) {
    try {
      child.kill("SIGKILL");
    } catch {
      return;
    }
    await waitForChildExit(child, 3000);
  }
}

export function buildLlamaServerArgs(options: {
  modelPath: string;
  mmprojPath: string;
  host: string;
  port: number;
  reasoningBudget: number;
  ctxSize: number;
}): string[] {
  return [
    "-m",
    options.modelPath,
    "--mmproj",
    options.mmprojPath,
    "--host",
    options.host,
    "--port",
    String(options.port),
    "--reasoning-budget",
    String(options.reasoningBudget),
    "--ctx-size",
    String(options.ctxSize),
    "--no-warmup",
  ];
}

/**
 * On-demand local `llama-server` VLM critic client + lifecycle manager.
 * - Reuses an already-healthy server on `baseUrl` without stopping it.
 * - Otherwise lazily spawns `llama.cpp/build/bin/llama-server` with `LD_LIBRARY_PATH`
 *   pointing at `dirname(serverBinary)` + `--mmproj` + `--reasoning-budget 0`.
 * - Always terminates any process it spawned inside `try / finally`.
 */
export async function runLocalVlmCritique(
  options: RunLocalVlmCritiqueOptions,
): Promise<RunLocalVlmCritiqueResult> {
  const startMs = Date.now();
  const fetchFn: FetchLike =
    options.fetchFn ?? ((url, init) => fetch(url, init) as ReturnType<FetchLike>);
  const spawnFn =
    options.spawnFn ??
    ((cmd, args, opts) => spawn(cmd, args, opts) as unknown as SpawnedProcessLike);

  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 8089;
  const baseUrl = (options.baseUrl ?? `http://${host}:${port}`).replace(/\/+$/, "");
  const startupTimeoutMs = options.startupTimeoutMs ?? 120_000;
  const requestTimeoutMs = options.requestTimeoutMs ?? 180_000;
  const pollIntervalMs = options.pollIntervalMs ?? 500;

  let spawnedChild: SpawnedProcessLike | null = null;
  let serverWasReused = false;
  let childExitedEarly: number | null = null;

  try {
    const alreadyHealthy = await checkServerHealth(baseUrl, fetchFn);
    if (alreadyHealthy) {
      serverWasReused = true;
    } else {
      const workspaceRoot = options.workspaceRoot
        ? resolve(options.workspaceRoot)
        : findWorkspaceRoot();
      const studioCfg = loadStudioConfig();
      const cfg: LocalVlmConfig = {
        ...studioCfg.global.local_vlm,
        ...(options.vlmConfig ?? {}),
      };

      const resolvedBin = resolveLlamaServerBinary({
        llamaServerPath: cfg.server_binary,
        workspaceRoot,
      });
      const serverBin = resolvedBin.bin;
      const modelPath = resolve(workspaceRoot, cfg.model_path);
      const mmprojPath = resolve(workspaceRoot, cfg.mmproj_path);

      if (!existsSync(serverBin)) {
        throw new Error(`llama-server binary not found: ${serverBin}`);
      }
      if (!existsSync(modelPath)) {
        throw new Error(`Local VLM model GGUF not found: ${modelPath}`);
      }
      if (!existsSync(mmprojPath)) {
        throw new Error(`Local VLM mmproj GGUF not found: ${mmprojPath}`);
      }

      const binDir = dirname(resolve(serverBin));
      const existingLd = process.env.LD_LIBRARY_PATH ?? "";
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        LD_LIBRARY_PATH: existingLd ? `${binDir}${delimiter}${existingLd}` : binDir,
      };
      const args = buildLlamaServerArgs({
        modelPath,
        mmprojPath,
        host,
        port,
        reasoningBudget: cfg.reasoning_budget,
        ctxSize: options.ctxSize ?? 8192,
      });

      spawnedChild = spawnFn(serverBin, args, {
        env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      spawnedChild.once("exit", (code) => {
        childExitedEarly = typeof code === "number" ? code : -1;
      });

      const deadline = Date.now() + startupTimeoutMs;
      let ready = false;
      while (Date.now() < deadline) {
        if (childExitedEarly !== null || spawnedChild.exitCode !== null) {
          throw new Error(
            `llama-server exited prematurely during startup (code=${childExitedEarly ?? spawnedChild.exitCode})`,
          );
        }
        if (await checkServerHealth(baseUrl, fetchFn, 2000)) {
          ready = true;
          break;
        }
        await new Promise((r) => setTimeout(r, pollIntervalMs));
      }
      if (!ready) {
        throw new Error(
          `Timed out waiting for llama-server /health at ${baseUrl} after ${startupTimeoutMs}ms`,
        );
      }
    }

    const payload = buildVlmCritiquePayload({
      imagePaths: options.imagePaths,
      ...(options.category ? { category: options.category } : {}),
      ...(options.aspect ? { aspect: options.aspect } : {}),
      ...(options.contextNotes ? { contextNotes: options.contextNotes } : {}),
      ...(options.maxTokens !== undefined ? { maxTokens: options.maxTokens } : {}),
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
    let responseJson: unknown;
    try {
      const res = await fetchFn(`${baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        throw new Error(
          `llama-server /v1/chat/completions failed with HTTP ${res.status}: ${errBody.slice(0, 300)}`,
        );
      }
      responseJson = await res.json();
    } finally {
      clearTimeout(timer);
    }

    const rawContent =
      (
        responseJson as {
          choices?: Array<{ message?: { content?: string } }>;
        }
      )?.choices?.[0]?.message?.content ?? "";
    const critique = parseVlmCritiqueResponse(rawContent);

    return {
      critique,
      rawContent,
      serverWasReused,
      baseUrl,
      elapsedMs: Date.now() - startMs,
    };
  } finally {
    if (spawnedChild) {
      await stopSpawnedServer(spawnedChild as ChildProcess & SpawnedProcessLike);
    }
  }
}
