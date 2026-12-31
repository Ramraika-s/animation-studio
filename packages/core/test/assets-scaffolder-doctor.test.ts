import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import {
  detectHfToken,
  loadStudioConfig,
  loadStudioEnv,
  resolveLlamaServerBinary,
  resolveRhubarbBinary,
  resolveUvBinary,
  runStudioDoctor,
  scaffoldNewCategory,
  syncAssetsIndex,
} from "../src/index.js";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

describe("syncAssetsIndex", () => {
  it("indexes shared assets, real audio_library status/bucket schema, and ONLY approved character/location slots", () => {
    const tmp = mkdtempSync(join(tmpdir(), "studio-assets-"));
    try {
      mkdirSync(join(tmp, "assets", "shared", "comedy"), { recursive: true });
      writeFileSync(join(tmp, "assets", "shared", "comedy", "chai_cup.svg"), "<svg/>", "utf8");
      writeFileSync(join(tmp, "assets", "shared", ".gitkeep"), "", "utf8");

      mkdirSync(join(tmp, "assets", "audio"), { recursive: true });
      writeFileSync(
        join(tmp, "assets", "audio", "audio_library.json"),
        JSON.stringify({
          schema_version: "1.0.0",
          updated_at: "2026-12-27T00:00:00.000Z",
          tracks: [
            { kind: "bgm", status: "active", bucket: "mystery", mood_tags: ["tense", "noir"] },
            { kind: "bgm", status: "removed", bucket: "deleted_bucket", mood_tags: ["deleted_mood"] },
            { kind: "sfx", status: "active", bucket: "impacts", tags: ["door_slam"] },
          ],
        }),
        "utf8",
      );

      const charDir = join(tmp, "shows", "dark_romance", "series", "s1", "cast", "aria");
      mkdirSync(charDir, { recursive: true });
      writeFileSync(
        join(charDir, "character.json"),
        JSON.stringify({
          character_id: "aria",
          series_id: "s1",
          name: "Aria",
          mouth_anchor: { x: 100, y: 200, scale: 1, rotation: 0 },
          expressions: {
            neutral: { status: "approved" },
            cold_smirk: { status: "approved" },
            vulnerable: { status: "pending" },
            furious: { status: "needs_regen" },
          },
        }),
        "utf8",
      );

      // Completely unapproved character MUST be excluded
      const pendingCharDir = join(tmp, "shows", "dark_romance", "series", "s1", "cast", "draft_char");
      mkdirSync(pendingCharDir, { recursive: true });
      writeFileSync(
        join(pendingCharDir, "character.json"),
        JSON.stringify({
          character_id: "draft_char",
          series_id: "s1",
          name: "Draft Char",
          expressions: {
            neutral: { status: "pending" },
            furious: { status: "needs_regen" },
          },
        }),
        "utf8",
      );

      const locDir = join(tmp, "shows", "dark_romance", "series", "s1", "locations", "penthouse");
      mkdirSync(locDir, { recursive: true });
      writeFileSync(
        join(locDir, "location.json"),
        JSON.stringify({
          location_id: "penthouse",
          series_id: "s1",
          name: "Penthouse",
          variants: {
            day: { status: "approved" },
            night: { status: "pending" },
          },
        }),
        "utf8",
      );

      // Completely unapproved location MUST be excluded
      const pendingLocDir = join(tmp, "shows", "dark_romance", "series", "s1", "locations", "draft_loc");
      mkdirSync(pendingLocDir, { recursive: true });
      writeFileSync(
        join(pendingLocDir, "location.json"),
        JSON.stringify({
          location_id: "draft_loc",
          series_id: "s1",
          name: "Draft Location",
          variants: {
            day: { status: "pending" },
          },
        }),
        "utf8",
      );

      const { index, outputPath } = syncAssetsIndex({ workspaceRoot: tmp });
      assert.equal(existsSync(outputPath), true);
      assert.equal(index.shared_assets.length, 1);
      assert.equal(index.shared_assets[0]?.path, "assets/shared/comedy/chai_cup.svg");
      assert.equal(index.shared_assets[0]?.category_folder, "comedy");

      assert.equal(index.audio_summary.bgm_count, 1);
      assert.equal(index.audio_summary.sfx_count, 1);
      assert.deepEqual(index.audio_summary.bgm_moods, ["mystery", "noir", "tense"]);
      assert.deepEqual(index.audio_summary.sfx_tags, ["door_slam", "impacts"]);

      assert.equal(index.approved_characters.length, 1);
      assert.equal(index.approved_characters[0]?.character_id, "aria");
      assert.deepEqual(index.approved_characters[0]?.approved_expressions, ["cold_smirk", "neutral"]);
      assert.equal(index.approved_characters[0]?.pending_expression_count, 2);
      assert.equal(index.approved_characters[0]?.has_mouth_anchor, true);

      assert.equal(index.approved_locations.length, 1);
      assert.equal(index.approved_locations[0]?.location_id, "penthouse");
      assert.deepEqual(index.approved_locations[0]?.approved_variants, ["day"]);
      assert.equal(index.approved_locations[0]?.pending_variant_count, 1);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("scaffoldNewCategory (add:category)", () => {
  it("supports --dry-run without mutating files and writes atomically on a temp workspace", () => {
    const tmp = mkdtempSync(join(tmpdir(), "studio-scaffold-"));
    try {
      cpSync(join(REPO_ROOT, "studio_config.json"), join(tmp, "studio_config.json"));
      const before = readFileSync(join(tmp, "studio_config.json"), "utf8");

      const dry = scaffoldNewCategory({
        categoryId: "horror",
        stylePack: "ink_noir_horror",
        activeLanguage: "hi",
        workspaceRoot: tmp,
        dryRun: true,
      });
      assert.equal(dry.dryRun, true);
      assert.equal(readFileSync(join(tmp, "studio_config.json"), "utf8"), before);
      assert.equal(existsSync(dry.rulePath), false);
      assert.equal(existsSync(dry.stylePackPath), false);

      const real = scaffoldNewCategory({
        categoryId: "horror",
        stylePack: "ink_noir_horror",
        activeLanguage: "hi",
        workspaceRoot: tmp,
      });
      assert.equal(real.dryRun, false);
      assert.equal(existsSync(real.rulePath), true);
      assert.equal(existsSync(real.stylePackPath), true);

      const updated = loadStudioConfig(join(tmp, "studio_config.json"));
      assert.ok(updated.categories.horror);
      assert.equal(updated.categories.horror.active_language, "hi");
      assert.equal(updated.categories.horror.style_pack, "ink_noir_horror");
      assert.equal(updated.categories.horror.language_presets.en.burn_captions_16x9, false);
      assert.equal(updated.categories.horror.language_presets.en.burn_captions_9x16, false);
      assert.equal(updated.categories.horror.language_presets.hi.burn_captions_16x9, false);
      assert.equal(updated.categories.horror.language_presets.hinglish.burn_captions_16x9, false);
      assert.equal(updated.categories.horror.language_presets.hi.export_srt, true);
      assert.equal(updated.categories.horror.format_presets.shorts.max_duration_seconds, 120);

      const ruleText = readFileSync(real.rulePath, "utf8");
      assert.match(ruleText, /^---\ntrigger: model_decision\n/);
      assert.ok(Buffer.byteLength(ruleText, "utf8") < 12288);

      const packText = readFileSync(real.stylePackPath, "utf8");
      assert.match(packText, /registerStylePack/);
      assert.match(packText, /layout\.canvasWidth/);
      assert.doesNotMatch(packText, /layout\.width\b/);

      const afterValid = readFileSync(join(tmp, "studio_config.json"), "utf8");

      // Rejects duplicate, invalid, prototype keys, and bad lang/style without mutating studio_config.json
      assert.throws(() =>
        scaffoldNewCategory({ categoryId: "horror", workspaceRoot: tmp }),
      );
      for (const badId of ["Bad-Name", "constructor", "prototype", "__proto__"]) {
        assert.throws(() =>
          scaffoldNewCategory({ categoryId: badId, workspaceRoot: tmp }),
        );
      }
      assert.throws(() =>
        scaffoldNewCategory({
          categoryId: "sci_fi",
          activeLanguage: "fr" as "en",
          workspaceRoot: tmp,
        }),
      );
      assert.throws(() =>
        scaffoldNewCategory({
          categoryId: "sci_fi",
          stylePack: "Bad-Style!",
          workspaceRoot: tmp,
        }),
      );
      assert.equal(readFileSync(join(tmp, "studio_config.json"), "utf8"), afterValid);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("Antigravity rules & skills structural validator", () => {
  it("keeps GEMINI.md, flat rules, and all 5 skills inside discovery limits with negative triggers", () => {
    const gemini = readFileSync(join(REPO_ROOT, "GEMINI.md"), "utf8");
    assert.equal(/^---\r?\n/.test(gemini), false, "GEMINI.md must not have YAML frontmatter");
    assert.ok(gemini.split(/\r?\n/).length < 150, "GEMINI.md must be < 150 lines");
    assert.ok(Buffer.byteLength(gemini, "utf8") < 10240, "GEMINI.md must be < 10 KB");

    const rulesDir = join(REPO_ROOT, ".agents", "rules");
    for (const entry of readdirSync(rulesDir, { withFileTypes: true })) {
      assert.equal(entry.isDirectory(), false, `.agents/rules must be flat: ${entry.name}`);
      if (!entry.name.endsWith(".md")) continue;
      const content = readFileSync(join(rulesDir, entry.name), "utf8");
      assert.ok(Buffer.byteLength(content, "utf8") < 12288, `${entry.name} must be < 12 KB`);
      assert.match(content, /^---\r?\ntrigger: model_decision\r?\ndescription: .+/);
    }

    const expectedSkills = [
      "add-category",
      "forge-character",
      "forge-location",
      "produce-episode",
      "sync-audio-library",
    ];
    const skillsDir = join(REPO_ROOT, ".agents", "skills");
    const actualDirs = readdirSync(skillsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
    assert.deepEqual(actualDirs, expectedSkills);

    for (const skill of expectedSkills) {
      const content = readFileSync(join(skillsDir, skill, "SKILL.md"), "utf8");
      assert.ok(content.split(/\r?\n/).length < 300, `${skill}/SKILL.md must be < 300 lines`);
      assert.match(content, new RegExp(`^---\\r?\\nname: ${skill}\\r?\\n`));
      assert.match(content, /Do NOT use/i, `${skill}/SKILL.md must state negative triggers`);
    }
  });
});

function createDoctorFixtureWorkspace(): string {
  const tmp = mkdtempSync(join(tmpdir(), "studio-doctor-"));
  cpSync(join(REPO_ROOT, "studio_config.json"), join(tmp, "studio_config.json"));
  cpSync(join(REPO_ROOT, "studio_config.schema.json"), join(tmp, "studio_config.schema.json"));
  cpSync(join(REPO_ROOT, "GEMINI.md"), join(tmp, "GEMINI.md"));
  cpSync(join(REPO_ROOT, ".agents"), join(tmp, ".agents"), { recursive: true });
  cpSync(join(REPO_ROOT, "package.json"), join(tmp, "package.json"));

  for (const pkg of ["core", "audio", "cloud", "renderer"]) {
    mkdirSync(join(tmp, "packages", pkg, "dist"), { recursive: true });
    cpSync(join(REPO_ROOT, "packages", pkg, "package.json"), join(tmp, "packages", pkg, "package.json"));
    writeFileSync(join(tmp, "packages", pkg, "dist", "index.js"), "export {};\n", "utf8");
  }
  mkdirSync(join(tmp, "packages", "audio", "python"), { recursive: true });
  mkdirSync(join(tmp, "packages", "cloud", "python"), { recursive: true });
  writeFileSync(join(tmp, "packages", "audio", "python", "tts_worker.py"), "x = 1\n", "utf8");
  writeFileSync(join(tmp, "packages", "cloud", "python", "kaggle_tts_worker.py"), "x = 1\n", "utf8");
  writeFileSync(join(tmp, "packages", "cloud", "python", "kaggle_forge_worker.py"), "x = 1\n", "utf8");
  writeFileSync(join(tmp, "packages", "cloud", "python", "kaggle_audio_forge_worker.py"), "x = 1\n", "utf8");
  writeFileSync(join(tmp, "packages", "cloud", "python", "kaggle_voice_audition.py"), "x = 1\n", "utf8");
  return tmp;
}

function getCurrentUtcWeekStart(): string {
  const now = new Date();
  const utc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = utc.getUTCDay();
  utc.setUTCDate(utc.getUTCDate() + (day === 0 ? -6 : 1 - day));
  return utc.toISOString().slice(0, 10);
}

describe("runStudioDoctor", () => {
  it("reports healthy repo prerequisites with zero failures", () => {
    const report = runStudioDoctor({ workspaceRoot: REPO_ROOT });
    assert.equal(report.ok, true, JSON.stringify(report.checks.filter((c) => c.status === "FAIL")));
    assert.equal(report.fail_count, 0);
    assert.ok(report.estimated_customization_tokens < 28_000);
    assert.ok(report.checks.some((c) => c.id === "config.license_safety" && c.status === "PASS"));
    assert.ok(report.checks.some((c) => c.id === "antigravity.skills" && c.status === "PASS"));
    assert.ok(report.checks.some((c) => c.id === "hygiene.exiftool" && c.status === "PASS"));
    assert.ok(report.checks.some((c) => c.id === "hygiene.image_scrubber" && c.status === "PASS"));
    assert.ok(report.checks.some((c) => c.id === "vlm.local_models" && c.status === "PASS"));
  });

  it("FAILs when Kokoro-82M or XTTS-v2 is injected into studio_config.json", () => {
    const tmp = createDoctorFixtureWorkspace();
    try {
      const cfg = JSON.parse(readFileSync(join(tmp, "studio_config.json"), "utf8")) as {
        voice_routing: { local: { hi: { model: string } }; kaggle: { en: { model: string } } };
      };
      cfg.voice_routing.local.hi.model = "Kokoro-82M";
      cfg.voice_routing.kaggle.en.model = "XTTS-v2";
      writeFileSync(join(tmp, "studio_config.json"), JSON.stringify(cfg, null, 2), "utf8");

      const report = runStudioDoctor({ workspaceRoot: tmp });
      assert.equal(report.ok, false);
      const lic = report.checks.find((c) => c.id === "config.license_safety");
      assert.equal(lic?.status, "FAIL");
      assert.match(lic?.summary ?? "", /Kokoro-82M/i);
      assert.match(lic?.summary ?? "", /XTTS-v2/i);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("FAILs when a Remotion package version mismatches 4.0.551", () => {
    const tmp = createDoctorFixtureWorkspace();
    try {
      const pkgPath = join(tmp, "packages", "audio", "package.json");
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as {
        dependencies: Record<string, string>;
      };
      pkg.dependencies["@remotion/captions"] = "4.0.550";
      writeFileSync(pkgPath, JSON.stringify(pkg, null, 2), "utf8");

      const report = runStudioDoctor({ workspaceRoot: tmp });
      assert.equal(report.ok, false);
      const rem = report.checks.find((c) => c.id === "remotion.versions");
      assert.equal(rem?.status, "FAIL");
      assert.match(rem?.summary ?? "", /4\.0\.550/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("FAILs on bloated/frontmattered GEMINI.md and nested .agents/rules subfolders", () => {
    const tmp = createDoctorFixtureWorkspace();
    try {
      writeFileSync(
        join(tmp, "GEMINI.md"),
        "---\ntitle: invalid\n---\n" + "line\n".repeat(105),
        "utf8",
      );
      mkdirSync(join(tmp, ".agents", "rules", "nested"), { recursive: true });

      const report = runStudioDoctor({ workspaceRoot: tmp });
      assert.equal(report.ok, false);
      assert.equal(report.checks.find((c) => c.id === "antigravity.gemini_md")?.status, "FAIL");
      assert.equal(report.checks.find((c) => c.id === "antigravity.rules")?.status, "FAIL");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("WARNs (not FAILs) on >= 80% real-format kaggle_quota.json and FAILs on corrupt state", () => {
    const tmp = createDoctorFixtureWorkspace();
    try {
      const quotaDir = join(tmp, ".cache", "cloud");
      mkdirSync(quotaDir, { recursive: true });
      const quotaPath = join(quotaDir, "kaggle_quota.json");
      writeFileSync(
        quotaPath,
        JSON.stringify({
          schema_version: "1.0.0",
          week_start_iso: getCurrentUtcWeekStart(),
          used_gpu_seconds: 24.5 * 3600,
          synced_remaining_gpu_seconds: null,
          last_synced_at: null,
          history: [],
        }),
        "utf8",
      );

      const overReport = runStudioDoctor({ workspaceRoot: tmp });
      const quotaCheck = overReport.checks.find((c) => c.id === "cloud.kaggle_quota");
      assert.equal(quotaCheck?.status, "WARN");
      assert.match(quotaCheck?.hint ?? "", /colab_fallback/);
      assert.match(quotaCheck?.hint ?? "", /local/);

      writeFileSync(quotaPath, "{not-valid-json", "utf8");
      const corruptReport = runStudioDoctor({ workspaceRoot: tmp });
      assert.equal(corruptReport.checks.find((c) => c.id === "cloud.kaggle_quota")?.status, "FAIL");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("loadStudioEnv, repo-local .tools/ Rhubarb & Kaggle KGAT token support", () => {
  it("loads .env without overriding existing shell vars and resolves relative RHUBARB_PATH", () => {
    const tmp = mkdtempSync(join(tmpdir(), "studio-env-"));
    try {
      writeFileSync(
        join(tmp, ".env"),
        [
          "# comment line",
          "RHUBARB_PATH=.tools/rhubarb/rhubarb",
          "KAGGLE_USERNAME=from_dotenv",
          'CUSTOM_QUOTED="hello world"',
          "export ALREADY_SET=from_dotenv",
        ].join("\n"),
        "utf8",
      );

      const env: NodeJS.ProcessEnv = { ALREADY_SET: "from_shell" };
      const res = loadStudioEnv(tmp, { env, force: true });
      assert.equal(res.loaded, true);
      assert.equal(env.ALREADY_SET, "from_shell");
      assert.equal(env.KAGGLE_USERNAME, "from_dotenv");
      assert.equal(env.CUSTOM_QUOTED, "hello world");
      assert.equal(env.RHUBARB_PATH, join(tmp, ".tools", "rhubarb", "rhubarb"));

      assert.deepEqual(resolveRhubarbBinary({ workspaceRoot: tmp, env: {} }), {
        bin: "rhubarb",
        source: "path",
      });
      assert.deepEqual(
        resolveRhubarbBinary({ workspaceRoot: tmp, env: { RHUBARB_PATH: ".tools/rhubarb/rhubarb" } }),
        { bin: join(tmp, ".tools", "rhubarb", "rhubarb"), source: "env" },
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("reports PASS for relative .tools/rhubarb and KGAT_ token + username without leaking secret", () => {
    const tmp = createDoctorFixtureWorkspace();
    const fakeHome = mkdtempSync(join(tmpdir(), "studio-home-"));
    const secretToken = "KGAT_super_secret_do_not_leak_999";
    const badToken = "BAD_raw_secret_must_not_leak_123";
    const hfSecret = "hf_super_secret_do_not_leak_777";
    const badHfSecret = "raw_invalid_hf_secret_555";
    try {
      assert.deepEqual(detectHfToken({}), {
        present: false,
        validPrefix: false,
        source: "none",
        redacted: null,
      });
      assert.deepEqual(detectHfToken({ HF_TOKEN: hfSecret }), {
        present: true,
        validPrefix: true,
        source: "HF_TOKEN",
        redacted: "hf_***",
      });
      assert.deepEqual(detectHfToken({ HUGGING_FACE_HUB_TOKEN: hfSecret }), {
        present: true,
        validPrefix: true,
        source: "HUGGING_FACE_HUB_TOKEN",
        redacted: "hf_***",
      });
      assert.deepEqual(detectHfToken({ HF_TOKEN: badHfSecret }), {
        present: true,
        validPrefix: false,
        source: "HF_TOKEN",
        redacted: "***",
      });

      const rhubarbBin = join(tmp, ".tools", "rhubarb", "rhubarb");
      mkdirSync(join(tmp, ".tools", "rhubarb"), { recursive: true });
      writeFileSync(
        rhubarbBin,
        '#!/usr/bin/env sh\necho "Rhubarb Lip Sync version 1.14.0"\n',
        "utf8",
      );
      chmodSync(rhubarbBin, 0o755);

      writeFileSync(
        join(tmp, ".env"),
        [
          "RHUBARB_PATH=.tools/rhubarb/rhubarb",
          `KAGGLE_API_TOKEN=${secretToken}`,
          "KAGGLE_USERNAME=demo_user",
          `HF_TOKEN=${hfSecret}`,
        ].join("\n"),
        "utf8",
      );

      const passReport = runStudioDoctor({ workspaceRoot: tmp, env: {}, homeDir: fakeHome });
      assert.equal(passReport.ok, true);
      assert.equal(passReport.checks.find((c) => c.id === "tools.rhubarb")?.status, "PASS");
      assert.equal(passReport.checks.find((c) => c.id === "cloud.kaggle_cli")?.status, "PASS");
      assert.equal(passReport.checks.find((c) => c.id === "env.hf_token")?.status, "PASS");
      const serialized = JSON.stringify(passReport);
      assert.equal(serialized.includes(secretToken), false, "KAGGLE_API_TOKEN leaked in doctor JSON!");
      assert.equal(serialized.includes(hfSecret), false, "HF_TOKEN leaked in doctor JSON!");
      assert.match(serialized, /hf_\*\*\*/);

      // Invalid token prefixes -> WARN, actionable Orpheus hint, and no leakage
      writeFileSync(
        join(tmp, ".env"),
        `KAGGLE_API_TOKEN=${badToken}\nKAGGLE_USERNAME=demo_user\nHF_TOKEN=${badHfSecret}\n`,
        "utf8",
      );
      const warnReport = runStudioDoctor({ workspaceRoot: tmp, env: {}, homeDir: fakeHome });
      assert.equal(warnReport.checks.find((c) => c.id === "cloud.kaggle_cli")?.status, "WARN");
      const hfWarn = warnReport.checks.find((c) => c.id === "env.hf_token");
      assert.equal(hfWarn?.status, "WARN");
      assert.match(hfWarn?.hint ?? "", /canopylabs\/orpheus-3b-0\.1-ft/);
      const warnSerialized = JSON.stringify(warnReport);
      assert.equal(warnSerialized.includes(badToken), false, "Invalid token leaked in doctor JSON!");
      assert.equal(warnSerialized.includes(badHfSecret), false, "Invalid HF_TOKEN leaked in doctor JSON!");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
      rmSync(fakeHome, { recursive: true, force: true });
    }
  });

  it("gitignores .tools/, .env, llama.cpp/, and .models/ while keeping .env.example tracked", () => {
    const ignoredTools = execFileSync(
      "git",
      ["check-ignore", "-q", ".tools/rhubarb/rhubarb"],
      { cwd: REPO_ROOT },
    );
    assert.ok(ignoredTools !== null);
    execFileSync("git", ["check-ignore", "-q", ".env"], { cwd: REPO_ROOT });
    const llamaIgnored = execFileSync(
      "git",
      ["check-ignore", "-v", "llama.cpp/build/bin/llama-server"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    assert.match(llamaIgnored, /llama\.cpp\//);
    const modelsIgnored = execFileSync(
      "git",
      ["check-ignore", "-v", ".models/orpheus-3b-0.1-ft-Q8_0.gguf"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    assert.match(modelsIgnored, /\.models\//);
    assert.throws(() => execFileSync("git", ["check-ignore", "-q", ".env.example"], { cwd: REPO_ROOT }));
  });

  it("resolves real compiled llama.cpp binary and checks resolveUvBinary precedence", () => {
    const llama = resolveLlamaServerBinary(REPO_ROOT);
    assert.equal(llama.exists, true, "expected repo-local llama.cpp/build/bin/llama-server");
    assert.equal(llama.source, "repo_build");
    assert.match(llama.bin, /llama\.cpp\/build\/bin\/llama-server$/);

    const tmp = mkdtempSync(join(tmpdir(), "studio-uv-res-"));
    try {
      const fakeUv = join(tmp, "uv");
      writeFileSync(fakeUv, "#!/usr/bin/env sh\necho 'uv 0.9.9'\n", "utf8");
      chmodSync(fakeUv, 0o755);

      const fromOpt = resolveUvBinary({ uvPath: fakeUv, env: {} });
      assert.equal(fromOpt.source, "option");
      assert.equal(fromOpt.exists, true);

      const fromEnv = resolveUvBinary({ env: { UV_PATH: fakeUv } });
      assert.equal(fromEnv.source, "env");
      assert.equal(fromEnv.exists, true);

      const fromPath = resolveUvBinary({ env: { PATH: tmp }, homeDir: join(tmp, "empty_home") });
      assert.equal(fromPath.source, "path");
      assert.equal(fromPath.exists, true);
      assert.equal(fromPath.bin, fakeUv);

      const missing = resolveUvBinary({ env: { PATH: "" }, homeDir: join(tmp, "empty_home") });
      assert.equal(missing.exists, false);

      // Doctor reports PASS for tools.llama_cpp on real repo and PASS/WARN for tools.uv
      const realDoctor = runStudioDoctor({ workspaceRoot: REPO_ROOT });
      assert.equal(realDoctor.checks.find((c) => c.id === "tools.llama_cpp")?.status, "PASS");
      assert.ok(["PASS", "WARN"].includes(realDoctor.checks.find((c) => c.id === "tools.uv")?.status ?? ""));

      // Doctor reports PASS for tools.uv when fakeUv is on PATH
      const fx = createDoctorFixtureWorkspace();
      try {
        const uvDoctor = runStudioDoctor({ workspaceRoot: fx, env: { PATH: `${tmp}:${process.env.PATH ?? ""}` } });
        assert.equal(uvDoctor.checks.find((c) => c.id === "tools.uv")?.status, "PASS");
      } finally {
        rmSync(fx, { recursive: true, force: true });
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
