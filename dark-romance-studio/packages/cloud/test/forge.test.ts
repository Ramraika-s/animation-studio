import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { findWorkspaceRoot } from "@dark-romance-studio/core";
import { findMissingAudioTasks } from "../src/audio-forge/manager.js";

test("kaggle_forge_worker.py dry-run and mock-backend match studio contract", () => {
  const root = findWorkspaceRoot();
  const dir = mkdtempSync(join(tmpdir(), "forge-w-"));
  try {
    const jobPath = join(dir, "forge_job.json");
    writeFileSync(jobPath, JSON.stringify({
      job_id: "test_forge",
      category: "dark_romance",
      entity_kind: "location",
      entity_id: "loc_01",
      series_id: "s01",
      style_prompt: "clean studio background",
      master_seed: 42,
      canvas_width: 1344,
      canvas_height: 768,
      target_slots: [
        { slot_number: 1, slot_name: "day", slot_group: "variants", prompt_hint: "bright daytime" },
        { slot_number: 2, slot_name: "night", slot_group: "variants", prompt_hint: "nighttime" },
      ],
    }));
    const worker = join(root, "packages/cloud/python/kaggle_forge_worker.py");
    const dryRaw = execFileSync("python3", [worker, "--job", jobPath, "--output-dir", join(dir, "out"), "--devices", "2", "--dry-run"], { encoding: "utf8" });
    const out = JSON.parse(dryRaw);
    assert.equal(out.model, "Animagine XL 4.0");
    assert.deepEqual(out.shard_sizes, [1, 1]);
    assert.equal(out.negative_prompt, true);
  assert.equal(out.steps, 28);
  assert.equal(out.guidance_scale, 5);
  assert.equal(out.scheduler, "EulerAncestralDiscreteScheduler");

    execFileSync("python3", [worker, "--job", jobPath, "--output-dir", join(dir, "out"), "--devices", "2", "--mock-backend"]);
    assert.ok(existsSync(join(dir, "out", "forge_output_manifest.json")));
    const manifest = JSON.parse(readFileSync(join(dir, "out", "forge_output_manifest.json"), "utf8"));
    assert.equal(manifest.items.length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("resolve_dataset_model_dir transparently untars unextracted subdir to /tmp", () => {
  const root = findWorkspaceRoot();
  const dir = mkdtempSync(join(tmpdir(), "tar-helper-"));
  try {
    const py = [
      "import io, sys, tarfile",
      "from pathlib import Path",
      `sys.path.insert(0, ${JSON.stringify(join(root, "packages/cloud/python"))})`,
      "import kaggle_forge_worker as w",
      `mount = Path(${JSON.stringify(dir)}) / "input" / "demo-weights"`,
      "mount.mkdir(parents=True)",
      `(mount / "model_index.json").write_text("{}")`,
      `tar_path = mount / "unet.tar"`,
      'with tarfile.open(tar_path, "w") as tf:',
      '    data = b"ok"',
      '    info = tarfile.TarInfo("unet/config.json")',
      "    info.size = len(data)",
      "    tf.addfile(info, io.BytesIO(data))",
      `resolved = w.resolve_dataset_model_dir("demo-weights", ("unet",), input_root=Path(${JSON.stringify(dir)}) / "input", extract_root=Path(${JSON.stringify(dir)}) / "tmp_extract")`,
      `assert (resolved / "unet" / "config.json").is_file()`,
      `assert (resolved / "model_index.json").exists()`,
      'print("UNTAR_OK")',
    ].join("\n");
    const stdout = execFileSync("python3", ["-c", py], { encoding: "utf8" });
    assert.match(stdout, /UNTAR_OK/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("findMissingAudioTasks treats Audio Forge strictly as on-demand fallback", () => {
  const root = findWorkspaceRoot();
  const libPath = join(root, "assets/audio/audio_library.json");
  const missing = findMissingAudioTasks(libPath, [
    { taskId: "t1", kind: "sfx", bucket: "zzzz_nonexistent_magic_laser_bucket_99", filename: "laser.wav", prompt: "laser", durationSec: 2 },
  ]);
  assert.equal(missing.length, 1);
});
