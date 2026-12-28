import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DialogueJobSchema } from "@animation-studio/audio";
import { z } from "zod";
import { AudioForgeJobSchema } from "../audio-forge/schema.js";
import { ForgeJobSchema } from "../forge/schema.js";

export const NotebookCellSchema = z.strictObject({
  cell_type: z.enum(["markdown", "code"]),
  metadata: z.record(z.string(), z.unknown()).default({}),
  source: z.array(z.string()),
  execution_count: z.null().optional(),
  outputs: z.array(z.unknown()).optional(),
});

export const NbformatV4Schema = z.strictObject({
  nbformat: z.literal(4),
  nbformat_minor: z.number().int().min(0).max(5),
  metadata: z.strictObject({
    kernelspec: z.strictObject({
      display_name: z.string(),
      language: z.string(),
      name: z.string(),
    }),
    language_info: z.strictObject({
      name: z.string(),
    }),
    accelerator: z.literal("GPU"),
    colab: z.strictObject({
      name: z.string(),
      provenance: z.array(z.unknown()),
      gpuType: z.string(),
    }),
  }),
  cells: z.array(NotebookCellSchema).min(1),
});
export type NbformatV4 = z.infer<typeof NbformatV4Schema>;

function toSourceLines(text: string): string[] {
  const lines = text.split("\n");
  return lines.map((line, idx) => (idx < lines.length - 1 ? `${line}\n` : line));
}

function makeMarkdownCell(text: string) {
  return { cell_type: "markdown" as const, metadata: {}, source: toSourceLines(text) };
}

function makeCodeCell(text: string) {
  return {
    cell_type: "code" as const,
    metadata: {},
    execution_count: null,
    outputs: [],
    source: toSourceLines(text),
  };
}

function makeHfTokenSetupCell() {
  return makeCodeCell(
    `# Configure Hugging Face read-only token securely (NEVER embedded in notebook)\n` +
      `import getpass, os\n` +
      `_hf_token = (os.environ.get("HF_TOKEN") or os.environ.get("HUGGING_FACE_HUB_TOKEN") or "").strip()\n` +
      `if not _hf_token:\n` +
      `    try:\n` +
      `        from google.colab import userdata\n` +
      `        _hf_token = (userdata.get("HF_TOKEN") or "").strip()\n` +
      `    except Exception:\n` +
      `        _hf_token = ""\n` +
      `if not _hf_token:\n` +
      `    try:\n` +
      `        _hf_token = getpass.getpass("Enter HF_TOKEN (read-only): ").strip()\n` +
      `    except Exception:\n` +
      `        _hf_token = ""\n` +
      `if _hf_token:\n` +
      `    os.environ["HF_TOKEN"] = _hf_token\n` +
      `    os.environ["HUGGING_FACE_HUB_TOKEN"] = _hf_token\n` +
      `    print("HF_TOKEN configured in environment (redacted).")\n` +
      `else:\n` +
      `    print("No HF_TOKEN set (OK for ungated models; required for Orpheus 3B / Indic-Speak).")\n` +
      `del _hf_token`,
  );
}

function serializeNotebookSafely(notebook: NbformatV4): string {
  const serialized = `${JSON.stringify(notebook, null, 2)}\n`;
  const candidateSecrets = [
    process.env.HF_TOKEN?.trim() || "",
    process.env.HUGGING_FACE_HUB_TOKEN?.trim() || "",
    process.env.KAGGLE_API_TOKEN?.trim() || "",
  ].filter(Boolean);
  for (const secret of candidateSecrets) {
    if (serialized.includes(secret)) {
      throw new Error(
        "Refusing to write Colab notebook: detected raw secret token inside generated .ipynb content.",
      );
    }
  }
  return serialized;
}

function resolveWorkerScript(filename: string): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, "..", "..", "python", filename);
}

function buildNotebookEnvelope(name: string, cells: Array<ReturnType<typeof makeMarkdownCell> | ReturnType<typeof makeCodeCell>>): NbformatV4 {
  return NbformatV4Schema.parse({
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      kernelspec: {
        display_name: "Python 3",
        language: "python",
        name: "python3",
      },
      language_info: {
        name: "python",
      },
      accelerator: "GPU",
      colab: {
        name,
        provenance: [],
        gpuType: "T4",
      },
    },
    cells,
  });
}

export function generateColabTtsNotebook(
  jobPath: string,
  outPath: string,
  options?: { maxWallClockSec?: number; enableAlignment?: boolean },
): NbformatV4 {
  const rawJob = JSON.parse(readFileSync(resolve(jobPath), "utf8")) as unknown;
  const job = DialogueJobSchema.parse(rawJob);
  const workerCode = readFileSync(resolveWorkerScript("kaggle_tts_worker.py"), "utf8");
  const maxWallClock = options?.maxWallClockSec ?? 5400;
  const alignFlag = options?.enableAlignment ? " --align" : "";
  const notebookName = `colab_tts_${job.job_id}.ipynb`;

  const notebook = buildNotebookEnvelope(notebookName, [
    makeMarkdownCell(
      `# Animation Studio — Colab TTS Fallback (\`${job.job_id}\`)\n\n` +
        `Runs **${job.pending_lines}** uncached dialogue line(s) for \`${job.episode_id}\` ` +
        `(\`${job.category}\` / \`${job.language}\`) using the locked commercial-safe voice stack ` +
        `(VoxCPM2 / Maya 2 Native / Dia 1.6B / Orpheus 3B / Indic Parler-TTS).\n\n` +
        `> **Kaggle GPU Tier Note:** If running on Kaggle Web GUI instead of Colab, select **\`GPU T4 x2\`** (` +
        `1× weekly quota clock — P100 retired Sept 15, 2026; shard heavy single-model batches across \`cuda:0\` + \`cuda:1\`; run multi-model proofs sequentially under 30 GiB host RAM).\n\n` +
        `Click **Runtime → Change runtime type → T4 GPU**, then **Runtime → Run all**.`,
    ),
    makeCodeCell(
      `# 1. Verify GPU availability & pin preinstalled torch CUDA ABI\n` +
        `!nvidia-smi\n` +
        `import importlib.metadata, os, pathlib\n` +
        `os.environ["HF_HOME"] = "/tmp/hf_cache"\n` +
        `os.environ["USE_TF"] = "0"\n` +
        `os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"\n` +
        `pins = []\n` +
        `for pkg in ("torch", "torchaudio", "torchvision"):\n` +
        `    try:\n` +
        `        pins.append(f"{pkg}=={importlib.metadata.version(pkg)}")\n` +
        `    except importlib.metadata.PackageNotFoundError:\n` +
        `        pass\n` +
        `pathlib.Path("/tmp/torch_constraints.txt").write_text("\\n".join(pins) + "\\n", encoding="utf-8")\n` +
        `print("Pinned:", ", ".join(pins))`,
    ),
    makeCodeCell(
      `# 2. Install commercial-safe runtime dependencies (ABI-pinned)\n` +
        `!pip install -q -c /tmp/torch_constraints.txt transformers accelerate soundfile snac faster-whisper parler-tts huggingface_hub`,
    ),
    makeHfTokenSetupCell(),
    makeCodeCell(
      `# 3. Write dialogue_job.json and commercial-safe TTS worker\n` +
        `from pathlib import Path\n` +
        `JOB_JSON = ${JSON.stringify(JSON.stringify(job, null, 2))}\n` +
        `WORKER_PY = ${JSON.stringify(workerCode)}\n` +
        `Path("dialogue_job.json").write_text(JOB_JSON, encoding="utf-8")\n` +
        `Path("kaggle_tts_worker.py").write_text(WORKER_PY, encoding="utf-8")\n` +
        `print("Prepared dialogue_job.json and kaggle_tts_worker.py")`,
    ),
    makeCodeCell(
      `# 4. Run TTS worker (auto-adapts to single T4 GPU on Colab)\n` +
        `!python3 kaggle_tts_worker.py --job dialogue_job.json --output-dir tts_output --compute-backend colab_fallback --max-wall-clock-sec ${maxWallClock}${alignFlag}`,
    ),
    makeCodeCell(
      `# 5. Zip outputs + output_manifest.json and trigger 1-click download\n` +
        `import shutil\n` +
        `zip_path = shutil.make_archive("tts_output_${job.job_id}", "zip", "tts_output")\n` +
        `print("Packaged:", zip_path)\n` +
        `try:\n` +
        `    from google.colab import files\n` +
        `    files.download(zip_path)\n` +
        `except ImportError:\n` +
        `    print("Download manually from:", zip_path)`,
    ),
  ]);

  const fullOut = resolve(outPath);
  mkdirSync(dirname(fullOut), { recursive: true });
  writeFileSync(fullOut, serializeNotebookSafely(notebook), "utf8");
  return notebook;
}

export function generateColabForgeNotebook(
  forgeJobPath: string,
  outPath: string,
  options?: { maxWallClockSec?: number },
): NbformatV4 {
  const rawJob = JSON.parse(readFileSync(resolve(forgeJobPath), "utf8")) as unknown;
  const parsedJob = ForgeJobSchema.parse(rawJob);
  // Strip any local machine absolute path before embedding into the portable Colab notebook.
  const sanitizedMaster = parsedJob.master_image_path
    ? parsedJob.master_image_path.replace(/\\/g, "/").match(/^(\/|[a-zA-Z]:\/)/)
      ? parsedJob.master_image_path.replace(/\\/g, "/").split("/").pop() ?? null
      : parsedJob.master_image_path
    : null;
  const job = {
    ...parsedJob,
    master_image_path: sanitizedMaster,
  };
  const workerCode = readFileSync(resolveWorkerScript("kaggle_forge_worker.py"), "utf8");
  const maxWallClock = options?.maxWallClockSec ?? 5400;
  const notebookName = `colab_forge_${job.job_id}.ipynb`;

  const notebook = buildNotebookEnvelope(notebookName, [
    makeMarkdownCell(
      `# Animation Studio — Colab Dark Romance Forge Fallback (\`${job.job_id}\`)\n\n` +
        `Entity: **${job.entity_kind} / \`${job.entity_id}\`** (series \`${job.series_id}\`)\n` +
        `Slots: **${job.target_slots.map((s) => `#${s.slot_number} ${s.slot_name}`).join(", ")}**\n` +
        `Models: \`${job.master_model}\` (Apache-2.0) + \`${job.edit_model}\` (Apache-2.0)` +
        `${job.entity_kind === "character" ? " + `rembg` (MIT)" : ""}.\n\n` +
        `Click **Runtime → Change runtime type → T4 GPU**, then **Runtime → Run all**.`,
    ),
    makeCodeCell(
      `# 1. Verify GPU availability\n!nvidia-smi`,
    ),
    makeCodeCell(
      `# 2. Install commercial-safe Forge dependencies\n` +
        `!pip install -q torch diffusers transformers accelerate gguf peft pillow rembg huggingface_hub safetensors`,
    ),
    makeHfTokenSetupCell(),
    makeCodeCell(
      `# 3. Write forge_job.json and commercial-safe Forge worker\n` +
        `from pathlib import Path\n` +
        `JOB_JSON = ${JSON.stringify(JSON.stringify(job, null, 2))}\n` +
        `WORKER_PY = ${JSON.stringify(workerCode)}\n` +
        `Path("forge_job.json").write_text(JOB_JSON, encoding="utf-8")\n` +
        `Path("kaggle_forge_worker.py").write_text(WORKER_PY, encoding="utf-8")\n` +
        `print("Prepared forge_job.json and kaggle_forge_worker.py")`,
    ),
    makeCodeCell(
      `# 4. Run Forge worker (single T4 GPU with CPU offload)\n` +
        `!python3 kaggle_forge_worker.py --job forge_job.json --output-dir forge_output --compute-backend colab_fallback --max-wall-clock-sec ${maxWallClock}`,
    ),
    makeCodeCell(
      `# 5. Zip outputs + forge_output_manifest.json and trigger 1-click download\n` +
        `import shutil\n` +
        `zip_path = shutil.make_archive("forge_output_${job.job_id}", "zip", "forge_output")\n` +
        `print("Packaged:", zip_path)\n` +
        `try:\n` +
        `    from google.colab import files\n` +
        `    files.download(zip_path)\n` +
        `except ImportError:\n` +
        `    print("Download manually from:", zip_path)`,
    ),
  ]);

  const fullOut = resolve(outPath);
  mkdirSync(dirname(fullOut), { recursive: true });
  writeFileSync(fullOut, serializeNotebookSafely(notebook), "utf8");
  return notebook;
}

export function generateColabAudioForgeNotebook(
  audioForgeJobPath: string,
  outPath: string,
  options?: { maxWallClockSec?: number },
): NbformatV4 {
  const rawJob = JSON.parse(readFileSync(resolve(audioForgeJobPath), "utf8")) as unknown;
  const job = AudioForgeJobSchema.parse(rawJob);
  const workerCode = readFileSync(resolveWorkerScript("kaggle_audio_forge_worker.py"), "utf8");
  const maxWallClock = options?.maxWallClockSec ?? 5400;
  const notebookName = `colab_audio_forge_${job.job_id}.ipynb`;

  const notebook = buildNotebookEnvelope(notebookName, [
    makeMarkdownCell(
      `# Animation Studio — Colab Audio Forge Fallback (\`${job.job_id}\`)\n\n` +
        `Generates **${job.tasks.length}** reusable commercial-safe audio asset(s) using ` +
        `\`OpenMOSS-Team/MOSS-SoundEffect-v2.0\` (Apache-2.0, SFX) and/or ` +
        `\`ACE-Step/acestep-v15-xl-turbo-diffusers\` (MIT, BGM).\n\n` +
        `Click **Runtime → Change runtime type → T4 GPU**, then **Runtime → Run all**.`,
    ),
    makeCodeCell(
      `# 1. Verify GPU availability\n!nvidia-smi`,
    ),
    makeCodeCell(
      `# 2. Install commercial-safe Audio Forge dependencies\n` +
        `!pip install -q torch torchaudio diffusers transformers accelerate soundfile huggingface_hub`,
    ),
    makeHfTokenSetupCell(),
    makeCodeCell(
      `# 3. Write audio_forge_job.json and commercial-safe Audio Forge worker\n` +
        `import os\n` +
        `from pathlib import Path\n` +
        `os.environ["TORCHDYNAMO_DISABLE"] = "1"\n` +
        `JOB_JSON = ${JSON.stringify(JSON.stringify(job, null, 2))}\n` +
        `WORKER_PY = ${JSON.stringify(workerCode)}\n` +
        `Path("audio_forge_job.json").write_text(JOB_JSON, encoding="utf-8")\n` +
        `Path("kaggle_audio_forge_worker.py").write_text(WORKER_PY, encoding="utf-8")\n` +
        `print("Prepared audio_forge_job.json and kaggle_audio_forge_worker.py")`,
    ),
    makeCodeCell(
      `# 4. Run Audio Forge worker (single T4 GPU fallback)\n` +
        `!TORCHDYNAMO_DISABLE=1 python3 kaggle_audio_forge_worker.py --job audio_forge_job.json --output-dir audio_forge_output --compute-backend colab_fallback --max-wall-clock-sec ${maxWallClock}`,
    ),
    makeCodeCell(
      `# 5. Zip outputs + audio_forge_manifest.json and trigger 1-click download\n` +
        `import shutil\n` +
        `zip_path = shutil.make_archive("audio_forge_output_${job.job_id}", "zip", "audio_forge_output")\n` +
        `print("Packaged:", zip_path)\n` +
        `try:\n` +
        `    from google.colab import files\n` +
        `    files.download(zip_path)\n` +
        `except ImportError:\n` +
        `    print("Download manually from:", zip_path)`,
    ),
  ]);

  const fullOut = resolve(outPath);
  mkdirSync(dirname(fullOut), { recursive: true });
  writeFileSync(fullOut, serializeNotebookSafely(notebook), "utf8");
  return notebook;
}
