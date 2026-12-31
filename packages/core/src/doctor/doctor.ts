import { execFileSync } from "node:child_process";
import { accessSync, constants as fsConstants, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import {
  detectHfToken,
  detectKaggleCredentials,
  loadStudioEnv,
  resolveLlamaServerBinary,
  resolveRhubarbBinary,
  resolveUvBinary,
} from "../config/env.js";
import { findWorkspaceRoot, formatZodIssues } from "../config/loader.js";
import {
  DEFAULT_LOCAL_VLM_CONFIG,
  generateStudioConfigJsonSchema,
  StudioConfigSchema,
  type LocalVlmConfig,
} from "../config/schema.js";
import { isBannedModelName } from "../licenses/schema.js";

export type DoctorStatus = "PASS" | "WARN" | "FAIL";

export interface DoctorCheckResult {
  id: string;
  section: string;
  status: DoctorStatus;
  summary: string;
  hint?: string;
}

export interface DoctorReport {
  ok: boolean;
  workspace_root: string;
  pass_count: number;
  warn_count: number;
  fail_count: number;
  estimated_customization_tokens: number;
  checks: DoctorCheckResult[];
}

export interface RunDoctorOptions {
  workspaceRoot?: string;
  ensureBrowser?: boolean;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
}

const REQUIRED_FFMPEG_FILTERS = [
  "loudnorm",
  "sidechaincompress",
  "ebur128",
  "drawtext",
  "overlay",
  "xstack",
] as const;

const WORKSPACE_PACKAGES = ["core", "audio", "cloud", "renderer"] as const;

const PYTHON_WORKERS = [
  "packages/audio/python/tts_worker.py",
  "packages/cloud/python/kaggle_tts_worker.py",
  "packages/cloud/python/kaggle_forge_worker.py",
  "packages/cloud/python/kaggle_audio_forge_worker.py",
  "packages/cloud/python/kaggle_voice_audition.py",
] as const;

const EXPECTED_REMOTION_VERSION = "4.0.551";

function runCmd(
  bin: string,
  args: string[],
  options: { cwd?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv } = {},
): { ok: boolean; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(bin, args, {
      cwd: options.cwd,
      timeout: options.timeoutMs ?? 8000,
      env: options.env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, stdout: stdout.trim(), stderr: "" };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: String(e.stdout ?? "").trim(),
      stderr: String(e.stderr ?? e.message ?? "").trim(),
    };
  }
}

function countLines(content: string): number {
  return content.length === 0 ? 0 : content.replace(/\r?\n$/, "").split(/\r?\n/).length;
}

function getUtcWeekStartIso(date: Date = new Date()): string {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utc.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + diffToMonday);
  return utc.toISOString().slice(0, 10);
}

function collectDisallowedModelHits(value: unknown, pathPrefix: string, hits: string[]): void {
  if (typeof value === "string") {
    if (/kokoro/i.test(value) || isBannedModelName(value)) {
      hits.push(`${pathPrefix || "<root>"}:${value}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => {
      collectDisallowedModelHits(item, `${pathPrefix}[${idx}]`, hits);
    });
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const nextPath = pathPrefix ? `${pathPrefix}.${k}` : k;
      collectDisallowedModelHits(v, nextPath, hits);
    }
  }
}

function parseYamlFrontmatter(content: string): Record<string, string> | null {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return null;
  const map: Record<string, string> = {};
  for (const line of match[1]!.split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (kv) {
      map[kv[1]!] = kv[2]!.trim().replace(/^["']|["']$/g, "");
    }
  }
  return map;
}

function checkRuntimesAndBuilds(root: string, checks: DoctorCheckResult[]): void {
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  checks.push({
    id: "runtime.node",
    section: "Runtime & Builds",
    status: nodeMajor >= 22 ? "PASS" : "FAIL",
    summary: `Node.js v${process.versions.node}`,
    ...(nodeMajor < 22 ? { hint: "Upgrade to Node.js >= 22.0.0." } : {}),
  });

  const npmRes = runCmd("npm", ["--version"]);
  checks.push({
    id: "runtime.npm",
    section: "Runtime & Builds",
    status: npmRes.ok ? "PASS" : "FAIL",
    summary: npmRes.ok ? `npm ${npmRes.stdout}` : "npm not found on PATH",
  });

  const pyRes = runCmd("python3", ["--version"]);
  checks.push({
    id: "runtime.python3",
    section: "Runtime & Builds",
    status: pyRes.ok ? "PASS" : "FAIL",
    summary: pyRes.ok ? pyRes.stdout : "python3 not found on PATH",
  });

  const missingBuilds = WORKSPACE_PACKAGES.filter(
    (pkg) => !existsSync(join(root, "packages", pkg, "dist", "index.js")),
  );
  checks.push({
    id: "builds.workspaces",
    section: "Runtime & Builds",
    status: missingBuilds.length === 0 ? "PASS" : "FAIL",
    summary:
      missingBuilds.length === 0
        ? `All ${WORKSPACE_PACKAGES.length} workspace builds present (core, audio, cloud, renderer)`
        : `Missing dist/index.js for: ${missingBuilds.join(", ")}`,
    ...(missingBuilds.length > 0 ? { hint: "Run: npm run build" } : {}),
  });
}

function checkFfmpegAndVaapi(checks: DoctorCheckResult[]): void {
  const ffmpegRes = runCmd("ffmpeg", ["-version"]);
  const ffprobeRes = runCmd("ffprobe", ["-version"]);
  checks.push({
    id: "media.ffmpeg",
    section: "FFmpeg & Hardware",
    status: ffmpegRes.ok && ffprobeRes.ok ? "PASS" : "FAIL",
    summary:
      ffmpegRes.ok && ffprobeRes.ok
        ? ffmpegRes.stdout.split("\n")[0] ?? "ffmpeg & ffprobe available"
        : "ffmpeg or ffprobe missing on PATH",
    ...(!ffmpegRes.ok || !ffprobeRes.ok
      ? { hint: "Install FFmpeg on Fedora: sudo dnf install ffmpeg" }
      : {}),
  });

  if (ffmpegRes.ok) {
    const filtersRes = runCmd("ffmpeg", ["-hide_banner", "-filters"]);
    const missingFilters = REQUIRED_FFMPEG_FILTERS.filter(
      (f) => !new RegExp(`\\s${f}\\s`).test(filtersRes.stdout),
    );
    checks.push({
      id: "media.ffmpeg_filters",
      section: "FFmpeg & Hardware",
      status: filtersRes.ok && missingFilters.length === 0 ? "PASS" : "FAIL",
      summary:
        missingFilters.length === 0
          ? `All ${REQUIRED_FFMPEG_FILTERS.length} required FFmpeg filters present`
          : `Missing FFmpeg filters: ${missingFilters.join(", ")}`,
      ...(missingFilters.length > 0
        ? { hint: "Ensure full ffmpeg build with libfreetype (drawtext) and libavfilter." }
        : {}),
    });
  }

  const vaapiPath = "/dev/dri/renderD128";
  const hasVaapi = existsSync(vaapiPath);
  checks.push({
    id: "media.vaapi",
    section: "FFmpeg & Hardware",
    status: hasVaapi ? "PASS" : "WARN",
    summary: hasVaapi
      ? `VA-API render node available (${vaapiPath})`
      : `VA-API device ${vaapiPath} not accessible`,
    ...(!hasVaapi
      ? { hint: "Default libx264 rendering works fine; check /dev/dri permissions to use --vaapi." }
      : {}),
  });
}

function findRemotionBrowser(root: string, homeDir?: string): string | null {
  const candidates = [
    join(root, "node_modules", ".remotion", "chrome-headless-shell"),
    join(root, "packages", "renderer", "node_modules", ".remotion", "chrome-headless-shell"),
    ...(homeDir ? [join(homeDir, ".cache", "remotion", "chrome-headless-shell")] : []),
  ];
  for (const c of candidates) {
    if (existsSync(c)) {
      return c;
    }
  }
  return null;
}

function checkRemotionStack(
  root: string,
  ensureBrowser: boolean,
  checks: DoctorCheckResult[],
  envHomeDir?: string,
): void {
  const pkgPaths = [
    join(root, "package.json"),
    ...WORKSPACE_PACKAGES.map((p) => join(root, "packages", p, "package.json")),
  ];
  const mismatches: string[] = [];
  let seenCount = 0;

  for (const pkgPath of pkgPaths) {
    if (!existsSync(pkgPath)) continue;
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
      name?: string;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
    for (const [dep, ver] of Object.entries(allDeps)) {
      if (dep === "remotion" || dep.startsWith("@remotion/")) {
        seenCount++;
        if (ver !== EXPECTED_REMOTION_VERSION) {
          mismatches.push(`${pkg.name ?? pkgPath}: ${dep}@${ver} (expected ${EXPECTED_REMOTION_VERSION})`);
        }
      }
    }
  }

  checks.push({
    id: "remotion.versions",
    section: "Remotion Stack",
    status: seenCount > 0 && mismatches.length === 0 ? "PASS" : "FAIL",
    summary:
      mismatches.length === 0 && seenCount > 0
        ? `All ${seenCount} remotion/@remotion/* declarations pinned to ${EXPECTED_REMOTION_VERSION}`
        : mismatches.length > 0
          ? `Version mismatch detected: ${mismatches.join("; ")}`
          : "No remotion packages declared",
    ...(mismatches.length > 0
      ? { hint: `Pin all remotion/@remotion/* deps strictly to "${EXPECTED_REMOTION_VERSION}" (no ^ or ~).` }
      : {}),
  });

  if (ensureBrowser) {
    const ensureRes = runCmd("npx", ["remotion", "browser", "ensure"], {
      cwd: root,
      timeoutMs: 120_000,
    });
    if (!ensureRes.ok) {
      checks.push({
        id: "remotion.browser",
        section: "Remotion Stack",
        status: "WARN",
        summary: "Failed to ensure Remotion pinned Chrome Headless Shell",
        hint: `Run manually with network access: npx remotion browser ensure`,
      });
      return;
    }
  }

  const browserPath = findRemotionBrowser(root, envHomeDir);
  checks.push({
    id: "remotion.browser",
    section: "Remotion Stack",
    status: browserPath ? "PASS" : "WARN",
    summary: browserPath
      ? `Remotion Chrome Headless Shell cached (${browserPath})`
      : "Remotion pinned Chrome Headless Shell not cached yet",
    ...(!browserPath
      ? { hint: "Run before Checkpoint 3 / rendering: npx remotion browser ensure (or npm run doctor -- --ensure-browser)" }
      : {}),
  });
}

function checkLipSyncAndCloud(
  root: string,
  checks: DoctorCheckResult[],
  maxWeeklyPercent: number,
  weeklyGpuHoursLimit: number,
  env: NodeJS.ProcessEnv,
  homeDir?: string,
): void {
  const resolvedRhubarb = resolveRhubarbBinary({ workspaceRoot: root, env });
  if (resolvedRhubarb.source !== "path") {
    if (!existsSync(resolvedRhubarb.bin)) {
      checks.push({
        id: "tools.rhubarb",
        section: "Lip-Sync & Cloud",
        status: "WARN",
        summary: `RHUBARB_PATH points to missing binary (${resolvedRhubarb.bin})`,
        hint: "Place Rhubarb Lip Sync v1.14.0 at .tools/rhubarb/rhubarb (or update RHUBARB_PATH in .env).",
      });
    } else {
      let executable = true;
      try {
        accessSync(resolvedRhubarb.bin, fsConstants.X_OK);
      } catch {
        executable = false;
      }
      if (!executable) {
        checks.push({
          id: "tools.rhubarb",
          section: "Lip-Sync & Cloud",
          status: "WARN",
          summary: `RHUBARB_PATH binary is not executable (${resolvedRhubarb.bin})`,
          hint: `Make it executable: chmod +x ${resolvedRhubarb.bin}`,
        });
      } else {
        const rhubarbRes = runCmd(resolvedRhubarb.bin, ["--version"]);
        checks.push({
          id: "tools.rhubarb",
          section: "Lip-Sync & Cloud",
          status: rhubarbRes.ok ? "PASS" : "WARN",
          summary: rhubarbRes.ok
            ? `Rhubarb Lip Sync available via RHUBARB_PATH (${rhubarbRes.stdout.split("\n")[0]})`
            : `RHUBARB_PATH failed --version (${resolvedRhubarb.bin})`,
          ...(!rhubarbRes.ok
            ? {
                hint: "Verify the Rhubarb Lip Sync v1.14.0 binary and permissions at RHUBARB_PATH.",
              }
            : {}),
        });
      }
    }
  } else {
    const rhubarbRes = runCmd("rhubarb", ["--version"]);
    checks.push({
      id: "tools.rhubarb",
      section: "Lip-Sync & Cloud",
      status: rhubarbRes.ok ? "PASS" : "WARN",
      summary: rhubarbRes.ok
        ? `Rhubarb Lip Sync available on PATH (${rhubarbRes.stdout.split("\n")[0]})`
        : "rhubarb CLI not found via RHUBARB_PATH or PATH (optional until mouth-flap lip-sync)",
      ...(!rhubarbRes.ok
        ? {
            hint: "Install Rhubarb Lip Sync v1.14.0 (MIT) into .tools/rhubarb/rhubarb and set RHUBARB_PATH=.tools/rhubarb/rhubarb in .env (https://github.com/DanielSWolf/rhubarb-lip-sync/releases).",
          }
        : {}),
    });
  }

  const resolvedLlama = resolveLlamaServerBinary({ workspaceRoot: root, env });
  if (!resolvedLlama.exists) {
    checks.push({
      id: "tools.llama_cpp",
      section: "Lip-Sync & Cloud",
      status: "WARN",
      summary: `llama-server binary not found (checked LLAMA_SERVER_PATH, llama.cpp/build/bin, llama.cpp/, PATH)`,
      hint: "Build llama.cpp (e.g., cmake -B llama.cpp/build -S llama.cpp && cmake --build llama.cpp/build) or set LLAMA_SERVER_PATH in .env.",
    });
  } else {
    let llamaExec = true;
    try {
      accessSync(resolvedLlama.bin, fsConstants.X_OK);
    } catch {
      llamaExec = false;
    }
    if (!llamaExec) {
      checks.push({
        id: "tools.llama_cpp",
        section: "Lip-Sync & Cloud",
        status: "WARN",
        summary: `llama-server binary is not executable (${resolvedLlama.bin})`,
        hint: `Make it executable: chmod +x ${resolvedLlama.bin}`,
      });
    } else {
      const binDir = dirname(resolve(resolvedLlama.bin));
      const existingLd = env.LD_LIBRARY_PATH ?? "";
      const llamaEnv: NodeJS.ProcessEnv = {
        ...env,
        LD_LIBRARY_PATH: existingLd ? `${binDir}${delimiter}${existingLd}` : binDir,
      };
      const llamaRes = runCmd(resolvedLlama.bin, ["--version"], { env: llamaEnv });
      const versionLine = (llamaRes.stdout || llamaRes.stderr).split("\n")[0]?.trim() ?? "";
      checks.push({
        id: "tools.llama_cpp",
        section: "Lip-Sync & Cloud",
        status: llamaRes.ok ? "PASS" : "WARN",
        summary: llamaRes.ok
          ? `llama.cpp llama-server available (${versionLine || "ok"} at ${resolvedLlama.bin})`
          : `llama-server found (${resolvedLlama.bin}) but failed --version: ${versionLine || "unknown error"}`,
        ...(!llamaRes.ok
          ? {
              hint: `Ensure shared libraries (libllama*.so, libggml*.so) exist next to ${resolvedLlama.bin} or rebuild llama.cpp.`,
            }
          : {}),
      });
    }
  }

  const resolvedUv = resolveUvBinary({ env, homeDir });
  if (!resolvedUv.exists) {
    checks.push({
      id: "tools.uv",
      section: "Lip-Sync & Cloud",
      status: "WARN",
      summary: "uv package manager not found (needed for lazy on-demand Python 3.12 local TTS .venv)",
      hint: "Install uv: curl -LsSf https://astral.sh/uv/install.sh | sh",
    });
  } else {
    const uvRes = runCmd(resolvedUv.bin, ["--version"], { env });
    checks.push({
      id: "tools.uv",
      section: "Lip-Sync & Cloud",
      status: uvRes.ok ? "PASS" : "WARN",
      summary: uvRes.ok
        ? `uv available (${uvRes.stdout.split("\n")[0]} at ${resolvedUv.bin})`
        : `uv found (${resolvedUv.bin}) but failed --version`,
      ...(!uvRes.ok
        ? { hint: "Reinstall uv: curl -LsSf https://astral.sh/uv/install.sh | sh" }
        : {}),
    });
  }

  const kaggleRes = runCmd("kaggle", ["--version"]);
  const creds = detectKaggleCredentials({ env, homeDir });

  if (creds.hasValidKgatToken && creds.hasUsername) {
    checks.push({
      id: "cloud.kaggle_cli",
      section: "Lip-Sync & Cloud",
      status: "PASS",
      summary: kaggleRes.ok
        ? `Kaggle API token (KGAT_***) & username configured + Kaggle CLI (${kaggleRes.stdout})`
        : "Kaggle API token (KGAT_***) & username configured for Kaggle MCP/API (kaggle CLI not installed globally; optional)",
    });
  } else if (creds.hasApiToken && (!creds.hasValidKgatToken || !creds.hasUsername)) {
    const reasons: string[] = [];
    if (!creds.hasValidKgatToken) reasons.push("KAGGLE_API_TOKEN must start with KGAT_");
    if (!creds.hasUsername) reasons.push("KAGGLE_USERNAME is missing");
    checks.push({
      id: "cloud.kaggle_cli",
      section: "Lip-Sync & Cloud",
      status: "WARN",
      summary: `Kaggle API token configuration incomplete (${reasons.join("; ")})`,
      hint: "Set both KAGGLE_API_TOKEN=KGAT_... and KAGGLE_USERNAME=... in root .env (never commit .env).",
    });
  } else if (kaggleRes.ok && (creds.hasKaggleJson || creds.hasLegacyKeyPair)) {
    checks.push({
      id: "cloud.kaggle_cli",
      section: "Lip-Sync & Cloud",
      status: "PASS",
      summary: `Kaggle CLI & credentials ready (${kaggleRes.stdout})`,
    });
  } else {
    checks.push({
      id: "cloud.kaggle_cli",
      section: "Lip-Sync & Cloud",
      status: "WARN",
      summary: kaggleRes.ok
        ? `Kaggle CLI installed (${kaggleRes.stdout}), credentials missing`
        : "kaggle CLI not installed and no credentials configured (optional; Kaggle MCP supported)",
      hint: "Set KAGGLE_API_TOKEN=KGAT_... and KAGGLE_USERNAME=... in root .env, place ~/.kaggle/kaggle.json, or configure Kaggle MCP (https://www.kaggle.com/mcp).",
    });
  }

  const hf = detectHfToken(env);
  if (hf.validPrefix) {
    checks.push({
      id: "env.hf_token",
      section: "Lip-Sync & Cloud",
      status: "PASS",
      summary: "Hugging Face token configured (hf_***) for gated models (Orpheus 3B, Indic-Speak)",
    });
  } else if (hf.present) {
    checks.push({
      id: "env.hf_token",
      section: "Lip-Sync & Cloud",
      status: "WARN",
      summary: "HF_TOKEN is set but missing required 'hf_' prefix (redacted)",
      hint: "Create a free Read-only token at https://huggingface.co/settings/tokens (must start with hf_), set HF_TOKEN=hf_... in root .env, and accept gated license on canopylabs/orpheus-3b-0.1-ft.",
    });
  } else {
    checks.push({
      id: "env.hf_token",
      section: "Lip-Sync & Cloud",
      status: "WARN",
      summary: "HF_TOKEN not configured (optional for ungated models; required for gated Orpheus 3B / Indic-Speak)",
      hint: "Create a free Read-only token at https://huggingface.co/settings/tokens, set HF_TOKEN=hf_... in root .env, and accept gated repo license on canopylabs/orpheus-3b-0.1-ft.",
    });
  }

  const quotaPath = join(root, ".cache", "cloud", "kaggle_quota.json");
  if (!existsSync(quotaPath)) {
    checks.push({
      id: "cloud.kaggle_quota",
      section: "Lip-Sync & Cloud",
      status: "PASS",
      summary: `No Kaggle GPU usage recorded yet (guard limit: ${maxWeeklyPercent}%)`,
    });
  } else {
    try {
      const state = JSON.parse(readFileSync(quotaPath, "utf8")) as {
        schema_version?: unknown;
        week_start_iso?: unknown;
        used_gpu_seconds?: unknown;
        history?: unknown;
      };
      if (
        state.schema_version !== "1.0.0" ||
        typeof state.week_start_iso !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(state.week_start_iso) ||
        typeof state.used_gpu_seconds !== "number" ||
        !Number.isFinite(state.used_gpu_seconds) ||
        state.used_gpu_seconds < 0 ||
        !Array.isArray(state.history)
      ) {
        throw new Error("Invalid fields in kaggle_quota.json (expected schema_version, week_start_iso, used_gpu_seconds, history)");
      }
      const currentWeek = getUtcWeekStartIso();
      const effectiveUsedSec = state.week_start_iso === currentWeek ? state.used_gpu_seconds : 0;
      const pct = (effectiveUsedSec / (weeklyGpuHoursLimit * 3600)) * 100;
      const over = pct >= maxWeeklyPercent;
      checks.push({
        id: "cloud.kaggle_quota",
        section: "Lip-Sync & Cloud",
        status: over ? "WARN" : "PASS",
        summary: `Kaggle weekly GPU usage: ${pct.toFixed(1)}% (guard limit: ${maxWeeklyPercent}% of ${weeklyGpuHoursLimit}h/week)`,
        ...(over
          ? {
              hint: "Weekly quota guard triggered (>= 80%). STOP and ask user to choose Google Colab (colab_fallback) or Local compute (local).",
            }
          : {}),
      });
    } catch (error) {
      checks.push({
        id: "cloud.kaggle_quota",
        section: "Lip-Sync & Cloud",
        status: "FAIL",
        summary: `Corrupt Kaggle quota state at .cache/cloud/kaggle_quota.json: ${error instanceof Error ? error.message : String(error)}`,
        hint: "Sync or rebuild .cache/cloud/kaggle_quota.json from Kaggle account quota before pushing cloud jobs.",
      });
    }
  }
}

function checkCleanExportHygiene(checks: DoctorCheckResult[]): void {
  const exifRes = runCmd("exiftool", ["-ver"]);
  checks.push({
    id: "hygiene.exiftool",
    section: "Clean-Export Hygiene",
    status: exifRes.ok ? "PASS" : "WARN",
    summary: exifRes.ok
      ? `exiftool ${exifRes.stdout} available for Clean-Export leak checks`
      : "exiftool not found on PATH (verify:exports falls back to binary/ffprobe checks)",
    ...(!exifRes.ok
      ? { hint: "Install exiftool on Fedora: sudo dnf install perl-Image-ExifTool" }
      : {}),
  });

  const pilRes = runCmd("python3", ["-c", "import PIL; print(PIL.__version__)"]);
  const magickRes = runCmd("magick", ["-version"]);
  const magickLine = magickRes.stdout.split("\n")[0]?.trim() ?? "";

  if (pilRes.ok || magickRes.ok) {
    const parts: string[] = [];
    if (pilRes.ok) parts.push(`Pillow ${pilRes.stdout}`);
    if (magickRes.ok) parts.push(magickLine || "ImageMagick");
    checks.push({
      id: "hygiene.image_scrubber",
      section: "Clean-Export Hygiene",
      status: "PASS",
      summary: `PNG raw-pixel scrubber ready (${parts.join(" + ")})`,
    });
  } else {
    checks.push({
      id: "hygiene.image_scrubber",
      section: "Clean-Export Hygiene",
      status: "FAIL",
      summary: "Neither Python Pillow nor ImageMagick (magick) is available for PNG scrubbing",
      hint: "Install python3-pillow or ImageMagick (sudo dnf install python3-pillow ImageMagick).",
    });
  }
}

function checkLocalVlmModels(
  root: string,
  checks: DoctorCheckResult[],
  localVlm: LocalVlmConfig,
  env: NodeJS.ProcessEnv,
): void {
  const resolvedLlama = resolveLlamaServerBinary({ workspaceRoot: root, env });
  const modelFull = resolve(root, localVlm.model_path);
  const mmprojFull = resolve(root, localVlm.mmproj_path);
  const hasModel = existsSync(modelFull);
  const hasMmproj = existsSync(mmprojFull);

  if (resolvedLlama.exists && hasModel && hasMmproj) {
    checks.push({
      id: "vlm.local_models",
      section: "Lip-Sync & Cloud",
      status: "PASS",
      summary: `Local llama.cpp VLM critic ready (${localVlm.model_path} + ${localVlm.mmproj_path}, reasoning_budget: ${localVlm.reasoning_budget})`,
    });
  } else {
    const missing: string[] = [];
    if (!resolvedLlama.exists) missing.push("llama-server");
    if (!hasModel) missing.push(localVlm.model_path);
    if (!hasMmproj) missing.push(localVlm.mmproj_path);
    checks.push({
      id: "vlm.local_models",
      section: "Lip-Sync & Cloud",
      status: "WARN",
      summary: `Local llama.cpp VLM critic incomplete (missing: ${missing.join(", ")})`,
      hint: `Ensure llama-server and weights exist at ${localVlm.model_path} and ${localVlm.mmproj_path} (on-demand llama.cpp only).`,
    });
  }
}

function checkPythonWorkers(root: string, checks: DoctorCheckResult[]): void {
  const existing = PYTHON_WORKERS.filter((rel) => existsSync(join(root, rel)));
  const compileRes = runCmd("python3", [
    "-m",
    "py_compile",
    ...existing.map((rel) => join(root, rel)),
  ]);
  checks.push({
    id: "python.workers",
    section: "Python Workers",
    status: existing.length === PYTHON_WORKERS.length && compileRes.ok ? "PASS" : "FAIL",
    summary:
      existing.length === PYTHON_WORKERS.length && compileRes.ok
        ? `All ${PYTHON_WORKERS.length} Python workers compile cleanly`
        : compileRes.stderr || `Missing workers: ${PYTHON_WORKERS.length - existing.length}`,
  });
}

function checkControlPlaneAndCustomizations(
  root: string,
  checks: DoctorCheckResult[],
): {
  maxWeeklyPercent: number;
  weeklyGpuHoursLimit: number;
  estimatedTokens: number;
  localVlm: LocalVlmConfig;
} {
  let maxWeeklyPercent = 80;
  let weeklyGpuHoursLimit = 30;
  let localVlm: LocalVlmConfig = { ...DEFAULT_LOCAL_VLM_CONFIG };
  let totalBytes = 0;

  // 1. studio_config.json + schema sync + banned models / Kokoro check
  const configPath = join(root, "studio_config.json");
  const schemaPath = join(root, "studio_config.schema.json");
  try {
    const rawText = readFileSync(configPath, "utf8");
    const rawJson = JSON.parse(rawText) as unknown;
    const parsed = StudioConfigSchema.safeParse(rawJson);
    if (!parsed.success) {
      checks.push({
        id: "config.studio_config",
        section: "Control Plane & Rules",
        status: "FAIL",
        summary: `studio_config.json invalid:\n${formatZodIssues(parsed.error.issues)}`,
      });
    } else {
      maxWeeklyPercent = parsed.data.global.kaggle_quota_guard.max_weekly_quota_percent;
      weeklyGpuHoursLimit = parsed.data.global.kaggle_quota_guard.weekly_gpu_hours_limit;
      localVlm = parsed.data.global.local_vlm;
      const schemaOnDisk = existsSync(schemaPath) ? readFileSync(schemaPath, "utf8") : "";
      const expectedSchema = `${JSON.stringify(generateStudioConfigJsonSchema(), null, 2)}\n`;
      const schemaInSync = schemaOnDisk === expectedSchema;
      checks.push({
        id: "config.studio_config",
        section: "Control Plane & Rules",
        status: schemaInSync ? "PASS" : "FAIL",
        summary: schemaInSync
          ? `studio_config.json valid (${Object.keys(parsed.data.categories).length} categories) and schema in sync`
          : "studio_config.schema.json is out of date with Zod schema",
        ...(!schemaInSync ? { hint: "Run: npm run generate:schema" } : {}),
      });
    }

    // Run license safety check unconditionally even when StudioConfigSchema fails
    const disallowedHits: string[] = [];
    collectDisallowedModelHits(rawJson, "", disallowedHits);
    if (disallowedHits.length === 0 && (/kokoro/i.test(rawText) || isBannedModelName(rawText))) {
      disallowedHits.push("raw_config_text");
    }
    checks.push({
      id: "config.license_safety",
      section: "Control Plane & Rules",
      status: disallowedHits.length === 0 ? "PASS" : "FAIL",
      summary:
        disallowedHits.length === 0
          ? "Zero banned models or Kokoro-82M references in studio_config.json"
          : `Disallowed model references detected: ${disallowedHits.join(", ")}`,
    });
  } catch (error) {
    checks.push({
      id: "config.studio_config",
      section: "Control Plane & Rules",
      status: "FAIL",
      summary: `Failed reading studio_config.json: ${error instanceof Error ? error.message : String(error)}`,
    });
  }

  // 2. GEMINI.md budget check
  const geminiPath = join(root, "GEMINI.md");
  if (!existsSync(geminiPath)) {
    checks.push({
      id: "antigravity.gemini_md",
      section: "Control Plane & Rules",
      status: "FAIL",
      summary: "GEMINI.md missing at workspace root",
    });
  } else {
    const content = readFileSync(geminiPath, "utf8");
    const bytes = Buffer.byteLength(content, "utf8");
    const lines = countLines(content);
    const hasFrontmatter = /^---\r?\n/.test(content);
    totalBytes += bytes;
    const ok = lines < 150 && bytes < 10240 && !hasFrontmatter;
    checks.push({
      id: "antigravity.gemini_md",
      section: "Control Plane & Rules",
      status: ok ? "PASS" : "FAIL",
      summary: `GEMINI.md: ${lines} lines, ${bytes} bytes${hasFrontmatter ? " (unexpected YAML frontmatter)" : ""}`,
      ...(!ok ? { hint: "Keep GEMINI.md plain Markdown (no frontmatter), < 150 lines, and < 10 KB." } : {}),
    });
  }

  // 3. .agents/rules/ flat check
  const rulesDir = join(root, ".agents", "rules");
  if (!existsSync(rulesDir)) {
    checks.push({
      id: "antigravity.rules",
      section: "Control Plane & Rules",
      status: "FAIL",
      summary: ".agents/rules/ directory missing",
    });
  } else {
    const entries = readdirSync(rulesDir, { withFileTypes: true });
    const ruleIssues: string[] = [];
    let ruleCount = 0;
    for (const entry of entries) {
      if (entry.isDirectory()) {
        ruleIssues.push(`nested subfolder "${entry.name}" not allowed`);
        continue;
      }
      if (!entry.name.endsWith(".md")) continue;
      ruleCount++;
      const fullPath = join(rulesDir, entry.name);
      const content = readFileSync(fullPath, "utf8");
      const bytes = statSync(fullPath).size;
      totalBytes += bytes;
      if (bytes >= 12288) {
        ruleIssues.push(`${entry.name} is ${bytes} bytes (>= 12288)`);
      }
      const fm = parseYamlFrontmatter(content);
      if (!fm) {
        ruleIssues.push(`${entry.name} missing YAML frontmatter`);
      } else {
        if (fm.trigger !== "model_decision") {
          ruleIssues.push(`${entry.name} trigger is "${fm.trigger ?? ""}" (expected model_decision)`);
        }
        if (!fm.description || fm.description.length < 10) {
          ruleIssues.push(`${entry.name} missing meaningful description`);
        }
      }
    }
    checks.push({
      id: "antigravity.rules",
      section: "Control Plane & Rules",
      status: ruleCount > 0 && ruleIssues.length === 0 ? "PASS" : "FAIL",
      summary:
        ruleIssues.length === 0
          ? `${ruleCount} flat rule files valid (< 12 KB each, trigger: model_decision)`
          : ruleIssues.join("; "),
    });
  }

  // 4. .agents/skills/*/SKILL.md check
  const skillsDir = join(root, ".agents", "skills");
  if (!existsSync(skillsDir)) {
    checks.push({
      id: "antigravity.skills",
      section: "Control Plane & Rules",
      status: "FAIL",
      summary: ".agents/skills/ directory missing",
    });
  } else {
    const entries = readdirSync(skillsDir, { withFileTypes: true }).filter((e) => e.isDirectory());
    const skillIssues: string[] = [];
    for (const entry of entries) {
      const skillPath = join(skillsDir, entry.name, "SKILL.md");
      if (!existsSync(skillPath)) {
        skillIssues.push(`${entry.name}/ missing SKILL.md`);
        continue;
      }
      const content = readFileSync(skillPath, "utf8");
      const lines = countLines(content);
      const bytes = Buffer.byteLength(content, "utf8");
      totalBytes += bytes;
      if (lines >= 300) {
        skillIssues.push(`${entry.name}/SKILL.md is ${lines} lines (>= 300)`);
      }
      const fm = parseYamlFrontmatter(content);
      if (!fm) {
        skillIssues.push(`${entry.name}/SKILL.md missing YAML frontmatter`);
      } else {
        if (fm.name !== entry.name) {
          skillIssues.push(`${entry.name}/SKILL.md name "${fm.name ?? ""}" != folder name`);
        }
        if (!fm.description || fm.description.length < 20) {
          skillIssues.push(`${entry.name}/SKILL.md description too short`);
        }
      }
    }
    checks.push({
      id: "antigravity.skills",
      section: "Control Plane & Rules",
      status: entries.length > 0 && skillIssues.length === 0 ? "PASS" : "FAIL",
      summary:
        entries.length === 0
          ? "No skill folders found in .agents/skills/"
          : skillIssues.length === 0
            ? `${entries.length} modular skills valid (< 300 lines each)`
            : skillIssues.join("; "),
    });
  }

  const estimatedTokens = Math.ceil(totalBytes / 4);
  checks.push({
    id: "antigravity.token_budget",
    section: "Control Plane & Rules",
    status: estimatedTokens < 28_000 ? "PASS" : "FAIL",
    summary: `Estimated total rules+skills+charter size: ${totalBytes} bytes (~${estimatedTokens} / 28,000 tokens)`,
  });

  return { maxWeeklyPercent, weeklyGpuHoursLimit, estimatedTokens, localVlm };
}

export function runStudioDoctor(options: RunDoctorOptions = {}): DoctorReport {
  const workspaceRoot = resolve(options.workspaceRoot ?? findWorkspaceRoot());
  const env: NodeJS.ProcessEnv = options.env ? { ...options.env } : process.env;
  if (options.env) {
    loadStudioEnv(workspaceRoot, { env, force: true });
  } else {
    loadStudioEnv(workspaceRoot);
  }
  const checks: DoctorCheckResult[] = [];

  checkRuntimesAndBuilds(workspaceRoot, checks);
  checkFfmpegAndVaapi(checks);
  checkRemotionStack(workspaceRoot, options.ensureBrowser === true, checks, options.homeDir);
  const { maxWeeklyPercent, weeklyGpuHoursLimit, estimatedTokens, localVlm } =
    checkControlPlaneAndCustomizations(workspaceRoot, checks);
  checkCleanExportHygiene(checks);
  checkLipSyncAndCloud(
    workspaceRoot,
    checks,
    maxWeeklyPercent,
    weeklyGpuHoursLimit,
    env,
    options.homeDir,
  );
  checkLocalVlmModels(workspaceRoot, checks, localVlm, env);
  checkPythonWorkers(workspaceRoot, checks);

  const passCount = checks.filter((c) => c.status === "PASS").length;
  const warnCount = checks.filter((c) => c.status === "WARN").length;
  const failCount = checks.filter((c) => c.status === "FAIL").length;

  return {
    ok: failCount === 0,
    workspace_root: workspaceRoot,
    pass_count: passCount,
    warn_count: warnCount,
    fail_count: failCount,
    estimated_customization_tokens: estimatedTokens,
    checks,
  };
}
