import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { detectHfToken, detectKaggleCredentials, loadStudioEnv } from "../config/env.js";
import { findWorkspaceRoot, formatZodIssues } from "../config/loader.js";
import { generateStudioConfigJsonSchema, StudioConfigSchema } from "../config/schema.js";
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

const REQUIRED_FFMPEG_FILTERS = ["loudnorm", "sidechaincompress", "ebur128", "drawtext", "overlay", "xstack"] as const;
const WORKSPACE_PACKAGES = ["core", "audio", "cloud", "renderer"] as const;
const PYTHON_WORKERS = [
  "packages/audio/python/align_worker.py",
  "packages/cloud/python/kaggle_tts_worker.py",
  "packages/cloud/python/kaggle_forge_worker.py",
  "packages/cloud/python/kaggle_audio_forge_worker.py",
] as const;
const EXPECTED_REMOTION_VERSION = "4.0.551";

function runCmd(bin: string, args: string[], cwd?: string): { ok: boolean; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(bin, args, {
      cwd,
      timeout: 8000,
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

function parseYamlFrontmatter(content: string): Record<string, string> | null {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return null;
  const map: Record<string, string> = {};
  for (const line of match[1]!.split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (kv) map[kv[1]!] = kv[2]!.trim().replace(/^["']|["']$/g, "");
  }
  return map;
}

function collectDisallowedHits(value: unknown, prefix: string, hits: string[]): void {
  if (typeof value === "string") {
    if (isBannedModelName(value)) hits.push(`${prefix || "<root>"}:${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => collectDisallowedHits(item, `${prefix}[${i}]`, hits));
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      collectDisallowedHits(v, prefix ? `${prefix}.${k}` : k, hits);
    }
  }
}

export function runDoctor(options: RunDoctorOptions = {}): DoctorReport {
  const root = options.workspaceRoot ?? findWorkspaceRoot();
  const env = options.env ?? process.env;
  loadStudioEnv(root, options.env ? { env, force: true } : undefined);

  const checks: DoctorCheckResult[] = [];
  let totalBytes = 0;

  // Runtimes & builds
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  checks.push({
    id: "runtime.node",
    section: "Runtime & Builds",
    status: nodeMajor >= 22 ? "PASS" : "FAIL",
    summary: `Node.js v${process.versions.node}`,
  });

  const pyRes = runCmd("python3", ["-c", "import PIL, numpy; print('ok')"]);
  checks.push({
    id: "runtime.python_imaging",
    section: "Runtime & Builds",
    status: pyRes.ok ? "PASS" : "FAIL",
    summary: pyRes.ok ? "python3 with Pillow + numpy ready" : "python3 missing Pillow or numpy",
  });

  const missingBuilds = WORKSPACE_PACKAGES.filter((p) => !existsSync(join(root, "packages", p, "dist", "index.js")));
  checks.push({
    id: "builds.workspaces",
    section: "Runtime & Builds",
    status: missingBuilds.length === 0 ? "PASS" : "FAIL",
    summary:
      missingBuilds.length === 0
        ? "All 4 workspace builds present (core, audio, cloud, renderer)"
        : `Missing dist/index.js for: ${missingBuilds.join(", ")}`,
    ...(missingBuilds.length > 0 ? { hint: "Run: npm run build" } : {}),
  });

  // FFmpeg
  const ffRes = runCmd("ffmpeg", ["-version"]);
  const fpRes = runCmd("ffprobe", ["-version"]);
  checks.push({
    id: "media.ffmpeg",
    section: "FFmpeg",
    status: ffRes.ok && fpRes.ok ? "PASS" : "FAIL",
    summary: ffRes.ok && fpRes.ok ? ffRes.stdout.split("\n")[0] ?? "ffmpeg ready" : "ffmpeg/ffprobe missing",
  });
  if (ffRes.ok) {
    const filters = runCmd("ffmpeg", ["-hide_banner", "-filters"]).stdout;
    const missing = REQUIRED_FFMPEG_FILTERS.filter((f) => !new RegExp(`\\s${f}\\s`).test(filters));
    checks.push({
      id: "media.ffmpeg_filters",
      section: "FFmpeg",
      status: missing.length === 0 ? "PASS" : "FAIL",
      summary: missing.length === 0 ? "All required FFmpeg filters present" : `Missing filters: ${missing.join(", ")}`,
    });
  }

  // Remotion pin check
  const pkgPaths = [join(root, "package.json"), ...WORKSPACE_PACKAGES.map((p) => join(root, "packages", p, "package.json"))];
  const mismatches: string[] = [];
  let pinCount = 0;
  for (const pp of pkgPaths) {
    if (!existsSync(pp)) continue;
    const pkg = JSON.parse(readFileSync(pp, "utf8")) as { name?: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    for (const [dep, ver] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
      if (dep === "remotion" || dep.startsWith("@remotion/")) {
        pinCount += 1;
        if (ver !== EXPECTED_REMOTION_VERSION) mismatches.push(`${pkg.name}: ${dep}@${ver}`);
      }
    }
  }
  checks.push({
    id: "remotion.versions",
    section: "Remotion",
    status: pinCount > 0 && mismatches.length === 0 ? "PASS" : "FAIL",
    summary: mismatches.length === 0 ? `All ${pinCount} remotion packages pinned to ${EXPECTED_REMOTION_VERSION}` : `Mismatch: ${mismatches.join("; ")}`,
  });

  // Kaggle API credentials & HF token
  const creds = detectKaggleCredentials({ env, ...(options.homeDir ? { homeDir: options.homeDir } : {}) });
  checks.push({
    id: "cloud.kaggle_auth",
    section: "Cloud",
    status: creds.hasValidCredentials ? "PASS" : "WARN",
    summary: creds.hasValidCredentials
      ? `Kaggle auth ready (mode: ${creds.mode})`
      : "No Kaggle credentials found (set KAGGLE_API_TOKEN=KGAT_... or ~/.kaggle/kaggle.json)",
  });

  const hf = detectHfToken(env);
  checks.push({
    id: "cloud.hf_token",
    section: "Cloud",
    status: hf.validPrefix ? "PASS" : "WARN",
    summary: hf.validPrefix ? "HF_TOKEN configured (hf_***)" : "HF_TOKEN not set (optional for offline Kaggle datasets)",
  });

  // Python workers compile
  const existingWorkers = PYTHON_WORKERS.filter((rel) => existsSync(join(root, rel)));
  const pyCompile = existingWorkers.length > 0 ? runCmd("python3", ["-m", "py_compile", ...existingWorkers.map((r) => join(root, r))]) : { ok: false, stderr: "No workers found" };
  checks.push({
    id: "python.workers",
    section: "Python Workers",
    status: existingWorkers.length === PYTHON_WORKERS.length && pyCompile.ok ? "PASS" : "FAIL",
    summary:
      existingWorkers.length === PYTHON_WORKERS.length && pyCompile.ok
        ? `All ${PYTHON_WORKERS.length} Python workers compile cleanly`
        : pyCompile.stderr || `Missing ${PYTHON_WORKERS.length - existingWorkers.length} worker(s)`,
  });

  // studio_config.json + schema sync
  const cfgPath = join(root, "studio_config.json");
  const schemaPath = join(root, "studio_config.schema.json");
  if (!existsSync(cfgPath)) {
    checks.push({ id: "config.studio_config", section: "Config & Rules", status: "FAIL", summary: "studio_config.json missing" });
  } else {
    try {
      const raw = JSON.parse(readFileSync(cfgPath, "utf8")) as unknown;
      const parsed = StudioConfigSchema.safeParse(raw);
      if (!parsed.success) {
        checks.push({ id: "config.studio_config", section: "Config & Rules", status: "FAIL", summary: formatZodIssues(parsed.error.issues) });
      } else {
        const expected = `${JSON.stringify(generateStudioConfigJsonSchema(), null, 2)}\n`;
        const inSync = existsSync(schemaPath) && readFileSync(schemaPath, "utf8") === expected;
        checks.push({
          id: "config.studio_config",
          section: "Config & Rules",
          status: inSync ? "PASS" : "FAIL",
          summary: inSync ? "studio_config.json valid and schema in sync" : "studio_config.schema.json out of sync (run npm run generate:schema)",
        });
      }
      const hits: string[] = [];
      collectDisallowedHits(raw, "", hits);
      checks.push({
        id: "config.license_safety",
        section: "Config & Rules",
        status: hits.length === 0 ? "PASS" : "FAIL",
        summary: hits.length === 0 ? "Zero banned models in studio_config.json" : `Disallowed: ${hits.join(", ")}`,
      });
    } catch (err) {
      checks.push({ id: "config.studio_config", section: "Config & Rules", status: "FAIL", summary: String(err) });
    }
  }

  // GEMINI.md & .agents/rules/ budgets
  const geminiPath = join(root, "GEMINI.md");
  if (existsSync(geminiPath)) {
    const txt = readFileSync(geminiPath, "utf8");
    const bytes = Buffer.byteLength(txt, "utf8");
    const lines = countLines(txt);
    const hasFm = /^---\r?\n/.test(txt);
    totalBytes += bytes;
    checks.push({
      id: "agents.gemini_md",
      section: "Config & Rules",
      status: lines < 150 && bytes < 10240 && !hasFm ? "PASS" : "FAIL",
      summary: `GEMINI.md: ${lines} lines, ${bytes} bytes`,
    });
  } else {
    checks.push({ id: "agents.gemini_md", section: "Config & Rules", status: "FAIL", summary: "GEMINI.md missing" });
  }

  const rulesDir = join(root, ".agents", "rules");
  if (existsSync(rulesDir)) {
    const issues: string[] = [];
    let count = 0;
    for (const entry of readdirSync(rulesDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        issues.push(`nested dir ${entry.name}`);
        continue;
      }
      if (!entry.name.endsWith(".md")) continue;
      count += 1;
      const full = join(rulesDir, entry.name);
      const bytes = statSync(full).size;
      totalBytes += bytes;
      if (bytes >= 12288) issues.push(`${entry.name} >= 12KB`);
      const fm = parseYamlFrontmatter(readFileSync(full, "utf8"));
      if (!fm || fm.trigger !== "model_decision") issues.push(`${entry.name} missing trigger: model_decision`);
    }
    checks.push({
      id: "agents.rules",
      section: "Config & Rules",
      status: issues.length === 0 ? "PASS" : "FAIL",
      summary: issues.length === 0 ? `${count} flat rules within budget` : issues.join("; "),
    });
  }

  const pass_count = checks.filter((c) => c.status === "PASS").length;
  const warn_count = checks.filter((c) => c.status === "WARN").length;
  const fail_count = checks.filter((c) => c.status === "FAIL").length;
  return {
    ok: fail_count === 0,
    workspace_root: root,
    pass_count,
    warn_count,
    fail_count,
    estimated_customization_tokens: Math.ceil(totalBytes / 4),
    checks,
  };
}

export function formatDoctorReport(report: DoctorReport): string {
  const lines = [`dark-romance-studio doctor — ${report.ok ? "OK" : "FAILED"} (${report.pass_count} PASS, ${report.warn_count} WARN, ${report.fail_count} FAIL)`];
  for (const c of report.checks) {
    lines.push(`  [${c.status}] ${c.id}: ${c.summary}`);
    if (c.hint) lines.push(`         hint: ${c.hint}`);
  }
  return lines.join("\n");
}
