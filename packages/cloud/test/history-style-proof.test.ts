import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "..", "..", "..");
const WORKER_PY = resolve(REPO_ROOT, "packages", "cloud", "python", "kaggle_history_style_proof.py");
const NOTEBOOK_PATH = resolve(
  REPO_ROOT,
  "shows",
  "_forges",
  "history_style_proof_v2",
  "kaggle_history_style_proof_v2.ipynb",
);

describe("Proof v2 Dual-GPU Kaggle History Style-A Stress Test (FLUX.2-klein-base-4B, 24 assets)", () => {
  it("validates nbformat v4 structure, Python AST, numpy/scipy pins, subprocess Cell 2 check, and CFG hardening", () => {
    assert.equal(existsSync(NOTEBOOK_PATH), true, `Missing Proof v2 notebook: ${NOTEBOOK_PATH}`);
    const raw = readFileSync(NOTEBOOK_PATH, "utf8");
    const workerRaw = readFileSync(WORKER_PY, "utf8");
    const nb = JSON.parse(raw) as {
      nbformat: number;
      nbformat_minor: number;
      cells: Array<{ cell_type: string; source: string[] }>;
    };
    assert.equal(nb.nbformat, 4);
    assert.equal(nb.nbformat_minor, 5);
    assert.ok(nb.cells.length >= 6);

    // Pure Python AST parse on every code cell
    execFileSync(
      "python3",
      [
        "-c",
        [
          "import ast, json, sys",
          "nb = json.loads(open(sys.argv[1], encoding='utf-8').read())",
          "code_cells = [c for c in nb['cells'] if c['cell_type'] == 'code']",
          "assert len(code_cells) >= 5",
          "for i, c in enumerate(code_cells):",
          "    ast.parse(''.join(c['source']), filename=f'cell_{i}')",
          "print('AST_OK', len(code_cells))",
        ].join("\n"),
        NOTEBOOK_PATH,
      ],
      { encoding: "utf8" },
    );

    // Cell 1 constraints pin numpy & scipy alongside torch stack
    const allCode = nb.cells
      .filter((c) => c.cell_type === "code")
      .map((c) => c.source.join(""))
      .join("\n");
    assert.match(workerRaw, /"torch",\s*"torchaudio",\s*"torchvision",\s*"numpy",\s*"scipy"/);
    assert.match(allCode, /"numpy"/);
    assert.match(allCode, /"scipy"/);
    assert.match(allCode, /\/tmp\/torch_constraints\.txt/);

    // Cell 3 verifies Flux2KleinPipeline inside a fresh Python subprocess (never in live kernel)
    const codeCells = nb.cells
      .filter((c) => c.cell_type === "code")
      .map((c) => c.source.join(""));
    const verifyCell = codeCells.find((src) => src.includes("diffusers>=0.37.0"));
    assert.ok(verifyCell, "Missing diffusers install/verify code cell");
    assert.match(verifyCell, /subprocess\.run\(\[sys\.executable,\s*"-c"/);
    assert.match(verifyCell, /Flux2KleinPipeline/);
    assert.match(verifyCell, /git\+https:\/\/github\.com\/huggingface\/diffusers\.git/);
    assert.doesNotMatch(verifyCell, /^\s*from\s+diffusers\s+import/m);
    assert.doesNotMatch(verifyCell, /^\s*import\s+diffusers\b/m);

    // Undistilled FLUX.2-klein-base-4B, 35 steps, guidance_scale=4.0, no Recipe B duplicate
    assert.match(workerRaw, /black-forest-labs\/FLUX\.2-klein-base-4B/);
    assert.match(workerRaw, /Apache-2\.0/);
    assert.match(workerRaw, /DEFAULT_NUM_INFERENCE_STEPS\s*=\s*35/);
    assert.match(workerRaw, /DEFAULT_GUIDANCE_SCALE\s*=\s*4\.0/);
    assert.doesNotMatch(workerRaw, /recipe_b|RECIPE_STYLES|Recipe B/);

    // 3-phase T4 x2 VRAM/RAM guards + negative_prompt_embeds assert + multi-core CPU Phase C
    assert.match(workerRaw, /transformer=None/);
    assert.match(workerRaw, /text_encoder=None/);
    assert.match(workerRaw, /tokenizer=None/);
    assert.match(workerRaw, /assert "negative_prompt_embeds" in call_params/);
    assert.match(workerRaw, /intra_op_num_threads/);
    assert.match(workerRaw, /ThreadPoolExecutor/);
    assert.match(workerRaw, /\[Phase C\] \[\{ci\}\/\{total_cutouts\}\] Cutting out/);
    assert.match(workerRaw, /U2NET_HOME/);
    assert.match(workerRaw, /\/tmp\/u2net/);
    assert.match(workerRaw, /\/tmp\/raw_rgb/);
    assert.match(workerRaw, /#8FA89B/);
    assert.match(workerRaw, /defringe_backdrop_spill/);
    assert.match(workerRaw, /is_image_corrupt_or_nan/);
    assert.match(workerRaw, /float32/);
    assert.match(workerRaw, /bfloat16/);
    assert.match(raw, /CUDA_VISIBLE_DEVICES/);
    assert.match(raw, /mp\.get_context\(\\"spawn\\"\)|mp\.get_context\("spawn"\)/);
    assert.match(raw, /\/tmp\/hf_cache/);

    // Zero banned models or embedded secrets
    assert.doesNotMatch(raw, /FLUX\.2 Klein 9B|bria-rmbg|XTTS-v2|Chatterbox|hf_[A-Za-z0-9]{20,}/);
    // Zero automatic blur/smoothing filter on generated images
    assert.doesNotMatch(workerRaw, /GaussianBlur|ImageFilter\.SMOOTH|median_filter/);
  });

  it("enforces strict per-kind positive prompt isolation and per-kind CFG NEGATIVE_PROMPTS", () => {
    const checkOut = execFileSync(
      "python3",
      [
        "-c",
        [
          "import importlib.util, json, re, sys",
          "spec = importlib.util.spec_from_file_location('proof_v2', sys.argv[1])",
          "mod = importlib.util.module_from_spec(spec)",
          "spec.loader.exec_module(mod)",
          "assert len(mod.ASSET_SPECS) == 24",
          "assert set(mod.NEGATIVE_PROMPTS.keys()) == {'character', 'prop', 'mascot', 'background'}",
          "assert 'human legs' in mod.NEGATIVE_PROMPTS['prop']",
          "assert 'human legs' not in mod.NEGATIVE_PROMPTS['mascot']",
          "assert 'person' not in mod.NEGATIVE_PROMPTS['mascot']",
          "assert 'drawn map lines on blank board' in mod.NEGATIVE_PROMPTS['background']",
          "assert 'tall realistic adult proportions' in mod.NEGATIVE_PROMPTS['character']",
          "prop_banned = re.compile(r'\\b(character|characters|figure|figures|head|heads|leg|legs|boot|boots|foot|feet|shoe|shoes|person|people|human|humans|text|letter|letters|word|words|crowd|arm|arms|hand|hands|face|faces|eye|eyes)\\b', re.I)",
          "bg_banned = re.compile(r'\\b(person|people|character|characters|figure|figures|head|heads|leg|legs|boot|boots|human|humans|crowd|soldier|sailor|silhouette|statue|text|letter|letters|word|words)\\b', re.I)",
          "for a in mod.ASSET_SPECS:",
          "    p = mod.build_prompt(a)",
          "    if a['kind'] == 'prop':",
          "        m = prop_banned.findall(p)",
          "        assert not m, f\"{a['id']} leaked prop-banned tokens: {m}\"",
          "    elif a['kind'] == 'background':",
          "        m = bg_banned.findall(p)",
          "        assert not m, f\"{a['id']} leaked bg-banned tokens: {m}\"",
          "print('ISOLATION_OK')",
        ].join("\n"),
        WORKER_PY,
      ],
      { encoding: "utf8" },
    );
    assert.match(checkOut, /ISOLATION_OK/);
  });

  it("runs --dry-run and 24-asset --mock-backend producing 27 clean scrubbed PNGs, 3 sheets, reports & zip", () => {
    const dryJson = JSON.parse(
      execFileSync("python3", [WORKER_PY, "--output-dir", "/tmp/unused", "--dry-run"], {
        encoding: "utf8",
      }),
    ) as {
      model_repo_id: string;
      license: string;
      num_inference_steps: number;
      guidance_scale: number;
      gpu_counts: Record<string, number>;
      total_assets: number;
      cutout_assets: number;
      negative_kinds: string[];
      chroma_backdrop_hex: string;
      u2net_home: string;
    };
    assert.equal(dryJson.model_repo_id, "black-forest-labs/FLUX.2-klein-base-4B");
    assert.equal(dryJson.license, "Apache-2.0");
    assert.equal(dryJson.num_inference_steps, 35);
    assert.equal(dryJson.guidance_scale, 4.0);
    assert.equal(dryJson.gpu_counts["cuda:0"], 12);
    assert.equal(dryJson.gpu_counts["cuda:1"], 12);
    assert.equal(dryJson.total_assets, 24);
    assert.equal(dryJson.cutout_assets, 20);
    assert.deepEqual(dryJson.negative_kinds, ["background", "character", "mascot", "prop"]);
    assert.equal(dryJson.chroma_backdrop_hex, "#8FA89B");
    assert.equal(dryJson.u2net_home, "/tmp/u2net");

    const dir = mkdtempSync(join(tmpdir(), "anim-studio-proof-v2-mock-"));
    try {
      const outDir = join(dir, "out");
      const embedsDir = join(dir, "embeds");
      const rawRgbDir = join(dir, "raw_rgb");
      const zipPath = join(dir, "history_style_proof_v2_outputs.zip");
      const stdout = execFileSync(
        "python3",
        [
          WORKER_PY,
          "--output-dir",
          outDir,
          "--embeds-dir",
          embedsDir,
          "--raw-rgb-dir",
          rawRgbDir,
          "--zip-out",
          zipPath,
          "--mock-backend",
        ],
        { encoding: "utf8" },
      );

      assert.match(stdout, /\[Phase C\] \[1\/20\] Cutting out/);
      assert.match(stdout, /\[Phase C\] \[20\/20\] Cutting out/);
      assert.equal(existsSync(zipPath), true);
      assert.equal(existsSync(join(outDir, "gpu0_males_and_naval_sheet.png")), true);
      assert.equal(existsSync(join(outDir, "gpu1_females_and_world_sheet.png")), true);
      assert.equal(existsSync(join(outDir, "all_24_overview_sheet.png")), true);
      assert.equal(existsSync(join(outDir, "edge_clip_report.json")), true);
      assert.equal(existsSync(join(outDir, "licenses.json")), true);
      assert.equal(existsSync(join(rawRgbDir, "01_male_admiral_neutral.png")), true);
      assert.equal(existsSync(join(rawRgbDir, "13_female_queen_neutral.png")), true);
      assert.equal(existsSync(join(embedsDir, "pos_01_male_admiral_neutral.json")), true);
      assert.equal(existsSync(join(embedsDir, "neg_character.json")), true);
      assert.equal(existsSync(join(embedsDir, "neg_prop.json")), true);
      assert.equal(existsSync(join(embedsDir, "neg_mascot.json")), true);
      assert.equal(existsSync(join(embedsDir, "neg_background.json")), true);

      const manifest = JSON.parse(readFileSync(join(outDir, "proof_manifest.json"), "utf8")) as {
        total_assets: number;
        model_repo_id: string;
        num_inference_steps: number;
        guidance_scale: number;
        chroma_backdrop_hex: string;
      };
      assert.equal(manifest.total_assets, 24);
      assert.equal(manifest.model_repo_id, "black-forest-labs/FLUX.2-klein-base-4B");
      assert.equal(manifest.num_inference_steps, 35);
      assert.equal(manifest.guidance_scale, 4.0);
      assert.equal(manifest.chroma_backdrop_hex, "#8FA89B");

      // Confirm ZERO PNG metadata chunks across 24 assets + 3 contact sheets = 27 PNGs
      const chunkCheck = execFileSync(
        "python3",
        [
          "-c",
          [
            "import pathlib, struct, sys",
            "bad = {'tEXt', 'iTXt', 'zTXt', 'eXIf', 'caBX'}",
            "root = pathlib.Path(sys.argv[1])",
            "pngs = sorted(root.rglob('*.png'))",
            "assert len(pngs) == 27, len(pngs)",
            "leaks = []",
            "for p in pngs:",
            "    buf = p.read_bytes()",
            "    off = 8",
            "    while off + 12 <= len(buf):",
            "        ln = struct.unpack('>I', buf[off:off+4])[0]",
            "        tp = buf[off+4:off+8].decode('ascii')",
            "        if tp in bad: leaks.append((str(p), tp))",
            "        off += 12 + ln",
            "        if tp == 'IEND': break",
            "assert not leaks, leaks",
            "print('CLEAN', len(pngs))",
          ].join("\n"),
          outDir,
        ],
        { encoding: "utf8" },
      );
      assert.match(chunkCheck, /CLEAN 27/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
