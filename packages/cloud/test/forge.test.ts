import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  APPROVED_FORGE_EDIT_MODEL,
  APPROVED_FORGE_EDIT_REPO_ID,
  CharacterBibleSchema,
  ForgeJobSchema,
  approveBibleSlots,
  composeBibleContactSheet,
  composeContactSheet,
  createCharacterBible,
  createInitialForgeJob,
  createLocationBible,
  createSurgicalRegenJob,
  formatContactSheetSlotLabel,
  formatTierBadge,
  ingestForgeOutput,
  loadCharacterBible,
} from "../src/index.js";

const execFileAsync = promisify(execFile);
const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const FORGE_WORKER_PY = resolve(THIS_DIR, "..", "python", "kaggle_forge_worker.py");

async function writeSolidPng(filePath: string, colorHex: string, size: string): Promise<void> {
  mkdirSync(dirname(filePath), { recursive: true });
  await execFileAsync("ffmpeg", [
    "-y",
    "-f",
    "lavfi",
    "-i",
    `color=c=${colorHex}:s=${size}:d=1`,
    "-frames:v",
    "1",
    "-update",
    "1",
    filePath,
  ]);
}

async function writeTransparentRgbaPng(filePath: string, size: string): Promise<void> {
  mkdirSync(dirname(filePath), { recursive: true });
  // Create a semi-transparent RGBA cutout PNG (dark ink circle on transparent background)
  await execFileAsync("ffmpeg", [
    "-y",
    "-f",
    "lavfi",
    "-i",
    `color=c=0x000000@0.0:s=${size}:d=1,format=rgba`,
    "-vf",
    "drawbox=x=40:y=40:w=120:h=220:color=0x111111@1.0:t=fill",
    "-frames:v",
    "1",
    "-update",
    "1",
    filePath,
  ]);
}

async function probeDimensions(pngPath: string): Promise<string> {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height",
    "-of",
    "csv=p=0",
    pngPath,
  ]);
  return stdout.trim();
}

function isPngHeader(filePath: string): boolean {
  const bytes = readFileSync(filePath).subarray(0, 8);
  return bytes.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
}

describe("Dark Romance Character/Location Forge, Contact Sheet PNG, surgical regen & Python worker", () => {
  it("validates Bible schemas, rejects banned models, and enforces valid slot selectors", () => {
    const validChar = createCharacterBible({
      characterId: "seraphina",
      seriesId: "midnight_heir",
      name: "Seraphina",
      stylePrompt: "2.5D webtoon manhwa illustration, gothic chandelier lighting",
      masterSeed: 1001,
      voiceLock: { engine: "chatterbox_multilingual", voice_id: "sera_v1", speed: 0.98 },
    });
    assert.equal(Object.keys(validChar.expressions).length, 8);
    assert.equal(validChar.mouth_anchor, undefined);

    for (const badVoice of ["coqui/XTTS-v2", "Kokoro-82M"]) {
      assert.throws(() =>
        createCharacterBible({
          characterId: "bad",
          seriesId: "s1",
          name: "Bad",
          stylePrompt: "Normal style",
          masterSeed: 1,
          voiceLock: { engine: "orpheus_3b", model: badVoice, voice_id: "x", speed: 1.0 },
        }),
      );
    }

    assert.equal(
      ForgeJobSchema.safeParse({
        schema_version: "1.0.0",
        job_id: "bad_forge",
        entity_kind: "character",
        entity_id: "seraphina",
        series_id: "midnight_heir",
        style_prompt: "Gothic portrait",
        master_model: "FLUX.2 Klein 9B",
        edit_model: APPROVED_FORGE_EDIT_MODEL,
        master_seed: 1,
        canvas_width: 768,
        canvas_height: 1024,
        created_at: "2026-12-27T00:00:00.000Z",
        target_slots: [
          {
            slot_number: 1,
            slot_name: "neutral",
            prompt_hint: "neutral",
            preserve_invariants: "keep face, hair, outfit, framing",
          },
        ],
      }).success,
      false,
    );

    // rembg_model strictly defaults to birefnet-general, Qwen-Image-Edit-2511-GGUF is default edit engine
    const okForgeDefault = ForgeJobSchema.parse({
      schema_version: "1.0.0",
      job_id: "ok_forge",
      entity_kind: "character",
      entity_id: "seraphina",
      series_id: "midnight_heir",
      style_prompt: "Gothic portrait",
      master_model: "FLUX.2 Klein 4B",
      master_seed: 1,
      canvas_width: 768,
      canvas_height: 1024,
      created_at: "2026-12-27T00:00:00.000Z",
      target_slots: [
        {
          slot_number: 1,
          slot_name: "neutral",
          prompt_hint: "neutral",
          preserve_invariants: "keep bone structure, hair, outfit, framing",
        },
      ],
    });
    assert.equal(okForgeDefault.rembg_model, "birefnet-general");
    assert.equal(okForgeDefault.master_repo_id, "black-forest-labs/FLUX.2-klein-4B");
    assert.equal(okForgeDefault.edit_model, APPROVED_FORGE_EDIT_MODEL);
    assert.equal(okForgeDefault.edit_repo_id, APPROVED_FORGE_EDIT_REPO_ID);

    // Missing preserve_invariants MUST be rejected
    assert.equal(
      ForgeJobSchema.safeParse({
        ...okForgeDefault,
        target_slots: [{ slot_number: 1, slot_name: "neutral", prompt_hint: "neutral" }],
      }).success,
      false,
    );

    // ultra_detail requires BOTH detail_trigger and detail_reason
    assert.equal(
      ForgeJobSchema.safeParse({
        ...okForgeDefault,
        target_slots: [
          {
            slot_number: 1,
            slot_name: "hero",
            prompt_hint: "close up",
            preserve_invariants: "keep face",
            quality_tier: "ultra_detail",
          },
        ],
      }).success,
      false,
    );

    // >25% ultra_detail batch cap rejected on initial batch unless allow_ultra_detail_cap_override is true
    const fourSlotCapJob = {
      ...okForgeDefault,
      target_slots: [1, 2, 3, 4].map((n) => ({
        slot_number: n,
        slot_name: `s${n}`,
        prompt_hint: "expr",
        preserve_invariants: "keep face, hair, outfit",
        quality_tier: n <= 2 ? "ultra_detail" : "standard",
        ...(n <= 2
          ? {
              detail_trigger: "hero_closeup_or_thumbnail",
              detail_reason: "Testing batch cap",
            }
          : {}),
      })),
    };
    assert.equal(ForgeJobSchema.safeParse(fourSlotCapJob).success, false);
    assert.equal(
      ForgeJobSchema.safeParse({ ...fourSlotCapJob, allow_ultra_detail_cap_override: true }).success,
      true,
    );

    // Contact Sheet tier badge formatting
    assert.equal(formatTierBadge("standard"), "4-step");
    assert.equal(formatTierBadge("high"), "8-step");
    assert.equal(formatTierBadge("ultra_detail"), "HD");
    assert.equal(
      formatContactSheetSlotLabel({
        slotNumber: 4,
        slotName: "vulnerable",
        status: "pending",
        qualityTier: "high",
      }),
      "[4: vulnerable] 8-step · PENDING",
    );

    for (const goodWeight of ["birefnet-general", "u2net", "isnet-general-use"] as const) {
      assert.equal(
        ForgeJobSchema.safeParse({ ...okForgeDefault, rembg_model: goodWeight }).success,
        true,
      );
    }
    for (const badWeight of ["bria-rmbg", "briaai/RMBG-2.0", "rmbg-1.4", "rmbg-2.0", "unknown-net"]) {
      assert.equal(
        ForgeJobSchema.safeParse({ ...okForgeDefault, rembg_model: badWeight }).success,
        false,
        `expected rembg_model "${badWeight}" to fail`,
      );
    }

    assert.equal(
      CharacterBibleSchema.safeParse({
        ...validChar,
        style_prompt: "Generated with FLUX.2 Klein 9B",
      }).success,
      false,
    );

    const dir = mkdtempSync(join(tmpdir(), "anim-studio-forge-sel-"));
    try {
      const bp = join(dir, "character.json");
      createCharacterBible({
        characterId: "aria",
        seriesId: "s1",
        name: "Aria",
        stylePrompt: "Webtoon portrait",
        masterSeed: 10,
        outputPath: bp,
      });
      assert.throws(() => createSurgicalRegenJob(bp, { "0": "bad" }), /Unknown slot/);
      assert.throws(() => createSurgicalRegenJob(bp, { "#99": "bad" }), /Unknown slot/);
      assert.throws(() => createSurgicalRegenJob(bp, { nonexistent: "bad" }), /Unknown slot/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("handles special characters, transparent PNGs, non-square aspect ratios, and odd grids cleanly", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-sheet-edge-"));
    try {
      const alphaPng = join(dir, "cutout.png");
      await writeTransparentRgbaPng(alphaPng, "200x320");

      // Special characters: single quote, colon, percent, brackets
      const specialSheet = await composeContactSheet({
        title: "Aria O'Connor — Act 1: Penthouse [100%]",
        slots: [
          { slotNumber: 1, slotName: "O'Connor neutral: 100%", status: "approved", imagePath: alphaPng },
        ],
        outputPath: join(dir, "grid_1x1.png"),
        cellWidth: 320,
        cellHeight: 400,
      });
      assert.equal(isPngHeader(specialSheet.outputPath), true);
      assert.equal(await probeDimensions(specialSheet.outputPath), "320,500");

      // 4 location variants -> 2x2 grid
      const loc4Path = join(dir, "loc4", "location.json");
      createLocationBible({
        locationId: "penthouse",
        seriesId: "act1",
        name: "Act 1: Penthouse",
        stylePrompt: "Moody penthouse",
        masterSeed: 5,
        variants: ["day", "night", "rain", "storm"],
        outputPath: loc4Path,
      });
      const sheet4 = await composeBibleContactSheet(loc4Path);
      assert.equal(await probeDimensions(sheet4.outputPath), "960,684"); // 2x480, 2x(270+44)+56

      // 5 character expressions -> 2x3 grid with 1 empty trailing cell
      const char5Path = join(dir, "char5", "character.json");
      createCharacterBible({
        characterId: "v",
        seriesId: "act1",
        name: "V's Rival",
        stylePrompt: "Webtoon portrait",
        masterSeed: 9,
        customExpressions: ["neutral", "cold_smirk", "vulnerable", "shocked", "guarded"],
        outputPath: char5Path,
      });
      const sheet5 = await composeBibleContactSheet(char5Path);
      assert.equal(await probeDimensions(sheet5.outputPath), "960,944"); // 3x320, 2x(400+44)+56
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs real python kaggle_forge_worker.py (master skip, surgical regen, cutoff) and preserves approved slots on ingest", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-forge-e2e-"));
    try {
      const charDir = join(dir, "char_kael");
      const charBiblePath = join(charDir, "character.json");
      const voiceLock = { engine: "chatterbox_multilingual" as const, voice_id: "kael_v1", speed: 0.98 };
      const mouthAnchor = { x: 384, y: 520, scale: 1.0, rotation: 0 };

      createCharacterBible({
        characterId: "kael",
        seriesId: "crimson_vows",
        name: "Kael O'Connor",
        stylePrompt: "Dark romance manhwa nobleman, sharp jawline, crimson shadows",
        masterSeed: 777,
        voiceLock,
        mouthAnchor,
        outputPath: charBiblePath,
      });

      // Initial job + python mock run across 2 spawned GPUs
      const initJobPath = join(dir, "forge_init.json");
      const initOut = join(dir, "init_out");
      createInitialForgeJob(charBiblePath, { jobId: "forge_init_kael", outputPath: initJobPath });

      await execFileAsync("python3", [
        FORGE_WORKER_PY,
        "--job",
        initJobPath,
        "--output-dir",
        initOut,
        "--devices",
        "2",
        "--mock-backend",
      ]);

      const initManifest = JSON.parse(readFileSync(join(initOut, "forge_output_manifest.json"), "utf8")) as {
        master_regenerated: boolean;
        items: unknown[];
      };
      assert.equal(initManifest.master_regenerated, true);
      assert.equal(initManifest.items.length, 8);

      const ingest1 = await ingestForgeOutput({ biblePath: charBiblePath, outputDirOrZip: initOut });
      assert.equal(ingest1.updatedSlots.length, 8);
      assert.ok(ingest1.contactSheetPath && isPngHeader(ingest1.contactSheetPath));

      // Lock an existing master.png and approve 7 slots
      const masterPath = join(charDir, "master.png");
      await writeSolidPng(masterPath, "0x443355", "200x250");
      const b = loadCharacterBible(charBiblePath);
      b.master_image_path = masterPath;
      writeFileSync(charBiblePath, JSON.stringify(b, null, 2));

      approveBibleSlots(charBiblePath, [1, 2, 3, 5, 6, 7, 8]);
      const originalNeutralBytes = readFileSync(join(charDir, "expressions", "neutral.png"));

      // Surgical regen ONLY #4 using locked master_image_path -> auto-escalates to ultra_detail!
      const regenJobPath = join(dir, "forge_regen.json");
      const regenOut = join(dir, "regen_out");
      const { job: regenJob } = createSurgicalRegenJob(
        charBiblePath,
        { "#4": "make #4 softer with subtle tears" },
        { jobId: "forge_regen_kael_04", outputPath: regenJobPath },
      );
      assert.equal(regenJob.is_surgical_regen, true);
      assert.equal(regenJob.target_slots.length, 1);
      assert.equal(regenJob.target_slots[0]?.quality_tier, "ultra_detail");
      assert.equal(regenJob.target_slots[0]?.detail_trigger, "checkpoint2_regen_escalation");
      assert.equal(regenJob.target_slots[0]?.num_inference_steps, 32);

      // Zero-stub static audit & Kaggle 30 GB Host RAM single-process guard
      const forgeWorkerSrc = readFileSync(FORGE_WORKER_PY, "utf8");
      assert.match(forgeWorkerSrc, /Flux2KleinPipeline/);
      assert.match(forgeWorkerSrc, /QwenImageTransformer2DModel/);
      assert.match(forgeWorkerSrc, /GGUFQuantizationConfig/);
      assert.match(forgeWorkerSrc, /QwenImageEditPlusPipeline/);
      assert.match(forgeWorkerSrc, /select_torch_dtype/);
      assert.match(forgeWorkerSrc, /enable_slicing/);

      const { stdout: ramDryOut } = await execFileAsync("python3", [
        FORGE_WORKER_PY,
        "--job",
        initJobPath,
        "--output-dir",
        initOut,
        "--devices",
        "2",
        "--dry-run",
      ]);
      const ramDry = JSON.parse(ramDryOut) as {
        ram_guard_single_process: boolean;
        effective_devices: string[];
        multiprocessing_context: string;
      };
      assert.equal(ramDry.ram_guard_single_process, true);
      assert.deepEqual(ramDry.effective_devices, ["cuda:0"]);
      assert.equal(ramDry.multiprocessing_context, "single_process");

      await execFileAsync("python3", [
        FORGE_WORKER_PY,
        "--job",
        regenJobPath,
        "--output-dir",
        regenOut,
        "--devices",
        "2",
        "--mock-backend",
      ]);

      const regenManifest = JSON.parse(readFileSync(join(regenOut, "forge_output_manifest.json"), "utf8")) as {
        master_regenerated: boolean;
        items: Array<{ slot_name: string }>;
      };
      assert.equal(regenManifest.master_regenerated, false, "must skip regenerating existing master");
      assert.deepEqual(
        regenManifest.items.map((i) => i.slot_name),
        ["vulnerable"],
      );

      const ingest2 = await ingestForgeOutput({ biblePath: charBiblePath, outputDirOrZip: regenOut });
      assert.deepEqual(ingest2.updatedSlots, ["vulnerable"]);
      assert.equal(ingest2.preservedApprovedSlots.length, 7);
      assert.equal(readFileSync(join(charDir, "expressions", "neutral.png")).equals(originalNeutralBytes), true);

      const reloaded = loadCharacterBible(charBiblePath);
      assert.deepEqual(reloaded.mouth_anchor, mouthAnchor);
      assert.deepEqual(reloaded.voice_lock, voiceLock);
      assert.equal(reloaded.master_seed, 777);
      assert.equal(reloaded.expressions.vulnerable?.revision, 2);
      assert.equal(reloaded.expressions.neutral?.status, "approved");

      // Defense-in-depth: Python forge worker rejects tampered FLUX.2 Klein 9B, bria-rmbg, unlisted weights & bad repo_id
      const badJobPath = join(dir, "bad_forge.json");
      const tampered = JSON.parse(readFileSync(regenJobPath, "utf8")) as { master_model: string };
      tampered.master_model = "FLUX.2 Klein 9B";
      writeFileSync(badJobPath, JSON.stringify(tampered));
      await assert.rejects(() =>
        execFileAsync("python3", [FORGE_WORKER_PY, "--job", badJobPath, "--output-dir", regenOut, "--dry-run"]),
      );

      for (const badRembg of ["bria-rmbg", "briaai/RMBG-2.0", "rmbg-1.4", "unlisted-model"]) {
        const badRembgPath = join(dir, `bad_rembg_${badRembg.replace(/\W+/g, "_")}.json`);
        const base = JSON.parse(readFileSync(regenJobPath, "utf8")) as { rembg_model?: string };
        base.rembg_model = badRembg;
        writeFileSync(badRembgPath, JSON.stringify(base));
        await assert.rejects(() =>
          execFileAsync("python3", [FORGE_WORKER_PY, "--job", badRembgPath, "--output-dir", regenOut, "--dry-run"]),
        );
      }

      const badRepoPath = join(dir, "bad_forge_repo.json");
      const badRepo = JSON.parse(readFileSync(regenJobPath, "utf8")) as { master_repo_id?: string };
      badRepo.master_repo_id = "evil/unverified-flux";
      writeFileSync(badRepoPath, JSON.stringify(badRepo));
      await assert.rejects(() =>
        execFileAsync("python3", [FORGE_WORKER_PY, "--job", badRepoPath, "--output-dir", regenOut, "--dry-run"]),
      );

      // 3-tier resolve_hf_token() check on kaggle_forge_worker.py with zero leakage
      const dummySecret = "hf_test_secret_12345";
      const cleanEnv: NodeJS.ProcessEnv = { ...process.env };
      delete cleanEnv.HF_TOKEN;
      delete cleanEnv.HUGGING_FACE_HUB_TOKEN;

      const secretsFile = join(dir, "hf_token.txt");
      writeFileSync(secretsFile, `  ${dummySecret}\n`);
      const forgeSecOut = join(dir, "forge_sec_out");
      const tier3 = await execFileAsync(
        "python3",
        [
          FORGE_WORKER_PY,
          "--job",
          regenJobPath,
          "--output-dir",
          forgeSecOut,
          "--secrets-file",
          secretsFile,
          "--mock-backend",
        ],
        { env: cleanEnv },
      );
      assert.equal(tier3.stdout.includes(dummySecret), false);
      assert.equal(tier3.stderr.includes(dummySecret), false);
      const forgeManifestRaw = readFileSync(join(forgeSecOut, "forge_output_manifest.json"), "utf8");
      assert.equal(forgeManifestRaw.includes(dummySecret), false);
      assert.match(forgeManifestRaw, /birefnet-general/);
      assert.match(forgeManifestRaw, /black-forest-labs\/FLUX\.2-klein-4B/);

      const tier3Dry = await execFileAsync(
        "python3",
        [FORGE_WORKER_PY, "--job", regenJobPath, "--output-dir", forgeSecOut, "--secrets-file", secretsFile, "--dry-run"],
        { env: cleanEnv },
      );
      assert.equal(tier3Dry.stdout.includes(dummySecret), false);
      const dryMeta = JSON.parse(tier3Dry.stdout) as {
        rembg_model: string;
        hf_token_configured: boolean;
        hf_token_source: string;
      };
      assert.equal(dryMeta.rembg_model, "birefnet-general");
      assert.equal(dryMeta.hf_token_configured, true);
      assert.equal(dryMeta.hf_token_source, "secrets_file");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("hardens kaggle_forge_worker.py with aspect-preserving crop, on-disk auto-resume, and multi-pose/CG Bible slots", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-forge-hardening-"));
    try {
      // 1. Aspect-preserving crop check (no distortion: a 200x200 red square centered in 1024x1024 stays square after fitting to 768x1024)
      const { stdout: cropStdout } = await execFileAsync("python3", [
        "-c",
        `import importlib.util, json
from PIL import Image, ImageDraw
spec = importlib.util.spec_from_file_location("kfw", ${JSON.stringify(FORGE_WORKER_PY)})
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
img = Image.new("RGB", (1024, 1024), (10, 10, 14))
draw = ImageDraw.Draw(img)
draw.rectangle([412, 412, 611, 611], fill=(220, 30, 45))
fitted = mod.fit_image_aspect_preserving(img, 768, 1024, centering=(0.5, 0.5))
xs = [x for x in range(fitted.width) for y in range(fitted.height) if fitted.getpixel((x, y))[0] > 180]
ys = [y for x in range(fitted.width) for y in range(fitted.height) if fitted.getpixel((x, y))[0] > 180]
w = max(xs) - min(xs) + 1
h = max(ys) - min(ys) + 1
print(json.dumps({"size": list(fitted.size), "box_w": w, "box_h": h}))`,
      ]);
      const cropMeta = JSON.parse(cropStdout) as { size: [number, number]; box_w: number; box_h: number };
      assert.deepEqual(cropMeta.size, [768, 1024]);
      assert.ok(Math.abs(cropMeta.box_w - cropMeta.box_h) <= 2, `aspect ratio distorted: ${cropMeta.box_w}x${cropMeta.box_h}`);

      // 2. Multi-pose & CG-plate Character Bible + on-disk auto-resume + surgical regen override
      const charDir = join(dir, "char_elena");
      const charBiblePath = join(charDir, "character.json");
      const bible = createCharacterBible({
        characterId: "elena",
        seriesId: "midnight_alibi",
        name: "Elena Vance",
        stylePrompt: "Attractive cinematic manhwa heroine, obsidian hair, crimson rim lighting",
        masterSeed: 909,
        poses: {
          bust_closeup_profile: "dramatic 3/4 bust close-up glancing over shoulder",
        },
        cgPlates: {
          rooftop_confrontation: "cinematic rain-soaked rooftop face-off CG plate",
        },
        outputPath: charBiblePath,
      });
      assert.equal(Object.keys(bible.expressions).length, 8);
      assert.equal(bible.poses?.bust_closeup_profile?.slot_number, 9);
      assert.equal(bible.cg_plates?.rooftop_confrontation?.slot_number, 10);

      const initJobPath = join(dir, "init_job.json");
      const outDir = join(dir, "forge_out");
      const initJob = createInitialForgeJob(charBiblePath, { outputPath: initJobPath });
      assert.equal(initJob.target_slots.length, 10);

      // Pre-populate a valid centered transparent cutout PNG on disk for slot `neutral` to verify auto-resume skips it!
      const cachedNeutral = join(outDir, "slots", "neutral.png");
      mkdirSync(dirname(cachedNeutral), { recursive: true });
      await execFileAsync("python3", [
        "-c",
        `from PIL import Image, ImageDraw; im=Image.new('RGBA',(64,64),(0,0,0,0)); ImageDraw.Draw(im).rectangle([20,16,44,48],fill=(139,30,45,255)); im.save(${JSON.stringify(cachedNeutral)},'PNG',pnginfo=None)`,
      ]);
      const sentinelBytes = readFileSync(cachedNeutral);

      await execFileAsync("python3", [
        FORGE_WORKER_PY,
        "--job",
        initJobPath,
        "--output-dir",
        outDir,
        "--mock-backend",
      ]);

      const manifest = JSON.parse(readFileSync(join(outDir, "forge_output_manifest.json"), "utf8")) as {
        items: Array<{ slot_name: string; slot_group?: string; resumed_from_disk?: boolean }>;
      };
      assert.equal(manifest.items.length, 10);
      const neutralItem = manifest.items.find((i) => i.slot_name === "neutral");
      assert.equal(neutralItem?.resumed_from_disk, true, "existing valid PNG must auto-resume without regenerating");
      assert.equal(readFileSync(cachedNeutral).equals(sentinelBytes), true, "cached PNG bytes must stay untouched");

      const ingest = await ingestForgeOutput({ biblePath: charBiblePath, outputDirOrZip: outDir });
      assert.equal(ingest.updatedSlots.length, 10);
      assert.ok(existsSync(join(charDir, "poses", "bust_closeup_profile.png")));
      assert.ok(existsSync(join(charDir, "cg_plates", "rooftop_confrontation.png")));

      // Surgical regen on pose #9 MUST regenerate (never skip via auto-resume)
      const regenJobPath = join(dir, "regen_pose.json");
      const regenOut = join(dir, "regen_out");
      const cachedPose = join(regenOut, "slots", "bust_closeup_profile.png");
      mkdirSync(dirname(cachedPose), { recursive: true });
      await execFileAsync("python3", [
        "-c",
        `from PIL import Image, ImageDraw; im=Image.new('RGBA',(64,64),(0,0,0,0)); ImageDraw.Draw(im).rectangle([20,16,44,48],fill=(139,30,45,255)); im.save(${JSON.stringify(cachedPose)},'PNG',pnginfo=None)`,
      ]);
      const preRegenBytes = readFileSync(cachedPose);

      createSurgicalRegenJob(
        charBiblePath,
        { bust_closeup_profile: "sharpen eyelashes and crimson rim highlight" },
        { outputPath: regenJobPath },
      );
      await execFileAsync("python3", [
        FORGE_WORKER_PY,
        "--job",
        regenJobPath,
        "--output-dir",
        regenOut,
        "--mock-backend",
      ]);
      assert.equal(readFileSync(cachedPose).equals(preRegenBytes), false, "surgical regen must overwrite cached slot");

      const approved = approveBibleSlots(charBiblePath, ["neutral", "bust_closeup_profile", "rooftop_confrontation"]);
      assert.equal(approved.entity_kind === "character" && approved.poses?.bust_closeup_profile?.status, "approved");
      assert.equal(approved.entity_kind === "character" && approved.cg_plates?.rooftop_confrontation?.status, "approved");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
