"""Build the lean standalone 4-image Option A Whole-Scene Flat-Stage Test Notebook
for Google Colab Pro (A100 default / L4 / G4, pure bf16).

Writes:
  shows/_forges/lora_dataset_work/colab_package/test_option_a_whole_scene_colab.ipynb

Strictly LOCAL build only. Reuses style-leak rules from verify_captions_lint.py
without modifying any existing Forge notebook, manifest, linter, or Phase 1-5 file.
"""

from __future__ import annotations

import ast
import builtins
import json
import pprint
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from verify_captions_lint import (
    STYLE_LEAK_RES,
    STYLE_LEAK_TERMS,
    TRIGGER_PREFIX,
)

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
COLAB_PKG_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work" / "colab_package"
OUT_NB_PATH = COLAB_PKG_DIR / "test_option_a_whole_scene_colab.ipynb"

# ==============================================================================
# LOCKED TEST PARAMETERS (Option A — Unified Whole-Scene 1344x768)
# ==============================================================================
TEST_WIDTH = 1344
TEST_HEIGHT = 768
LOCKED_STEPS = 28
LOCKED_CFG = 4.0

PROMPT_OFFICE_BASE = (
    f"{TRIGGER_PREFIX}Wide establishing shot facing a bright eye-level office back wall "
    "with a warm cream wall, a simple round wall clock, a chunky dark wooden filing cabinet "
    "on the left topped with neat stacks of books, and an open wooden doorway on the right, "
    "standing directly on the straight floor line with simple dark oval shadows under their feet "
    "and filling most of the frame height are a short chunky light-skinned 18th-century officer "
    "in a simple navy coat and bicorne hat saluting stiffly in the center and a short chunky "
    "mustached civilian clerk in a white shirt and dark trousers nervously clasping his hands "
    "in the doorway."
)

PROMPT_OUTDOOR_CAMP = (
    f"{TRIGGER_PREFIX}Wide establishing shot facing a bright eye-level outdoor camp horizon "
    "with a clear pale blue sky, a simple low green grassy hill, and a chunky wooden palisade "
    "fence running straight across the back, standing directly on the ground line with simple "
    "dark oval shadows under their feet and filling most of the frame height are two short chunky "
    "soldiers in simple tunics and helmets facing each other, the left soldier pointing aggressively "
    "at a tiny wooden map sign while the right soldier looks confused with raised shoulders."
)

PROMPT_OFFICE_CI_REACT = (
    f"{TRIGGER_PREFIX}Wide establishing shot of the exact same bright eye-level office room from "
    "the reference image keeping the warm cream back wall, round wall clock, chunky dark wooden "
    "filing cabinet with stacks of books, straight floor line, and open wooden doorway locked in "
    "the exact same positions, changing only the two characters so the short chunky 18th-century "
    "officer in a navy coat and bicorne hat throws both arms up in panicked shock with wide eyes "
    "and open mouth while the short chunky mustached clerk in the doorway leans backward in alarm."
)

OPTION_A_JOBS: list[dict[str, Any]] = [
    {
        "pass": 1,
        "filename": "01_office_base_075.png",
        "label": "1) Office Base (0.75, seed=701)",
        "lora_multiplier": 0.75,
        "seed": 701,
        "width": TEST_WIDTH,
        "height": TEST_HEIGHT,
        "steps": LOCKED_STEPS,
        "guidance": LOCKED_CFG,
        "ci_filename": None,
        "prompt": PROMPT_OFFICE_BASE,
    },
    {
        "pass": 1,
        "filename": "02_outdoor_camp_075.png",
        "label": "2) Outdoor Camp (0.75, seed=702)",
        "lora_multiplier": 0.75,
        "seed": 702,
        "width": TEST_WIDTH,
        "height": TEST_HEIGHT,
        "steps": LOCKED_STEPS,
        "guidance": LOCKED_CFG,
        "ci_filename": None,
        "prompt": PROMPT_OUTDOOR_CAMP,
    },
    {
        "pass": 2,
        "filename": "03_office_base_090.png",
        "label": "3) Office Base (0.90, seed=701)",
        "lora_multiplier": 0.90,
        "seed": 701,
        "width": TEST_WIDTH,
        "height": TEST_HEIGHT,
        "steps": LOCKED_STEPS,
        "guidance": LOCKED_CFG,
        "ci_filename": None,
        "prompt": PROMPT_OFFICE_BASE,
    },
    {
        "pass": 3,
        "filename": "04_office_ci_react_080.png",
        "label": "4) Office --ci React (0.80, seed=704)",
        "lora_multiplier": 0.80,
        "seed": 704,
        "width": TEST_WIDTH,
        "height": TEST_HEIGHT,
        "steps": LOCKED_STEPS,
        "guidance": LOCKED_CFG,
        "ci_filename": "01_office_base_075.png",
        "prompt": PROMPT_OFFICE_CI_REACT,
    },
]


def lint_option_a_prompt(prompt: str, label: str) -> None:
    if not isinstance(prompt, str) or not prompt:
        raise ValueError(f"[{label}] empty prompt")
    if not prompt.startswith(TRIGGER_PREFIX):
        raise ValueError(f"[{label}] missing exact trigger prefix {TRIGGER_PREFIX!r}")
    if any(ch in prompt for ch in ("\n", "\r", "\t")):
        raise ValueError(f"[{label}] contains newline/tab")
    if "  " in prompt:
        raise ValueError(f"[{label}] contains double spaces")
    if not prompt.endswith("."):
        raise ValueError(f"[{label}] missing trailing period")
    body = prompt[len(TRIGGER_PREFIX) :]
    if "btimeline2d" in body.lower():
        raise ValueError(f"[{label}] duplicate trigger inside body")
    leaks = sorted({term for term, rx in STYLE_LEAK_RES if rx.search(body)})
    if leaks:
        raise ValueError(f"[{label}] tripped STYLE_LEAK_RES: {leaks}")


def _to_source_lines(text: str) -> list[str]:
    return (text.strip("\n") + "\n").splitlines(keepends=True)


def md_cell(cell_id: str, text: str) -> dict[str, Any]:
    return {
        "cell_type": "markdown",
        "id": cell_id,
        "metadata": {},
        "source": _to_source_lines(text),
    }


def code_cell(cell_id: str, text: str) -> dict[str, Any]:
    return {
        "cell_type": "code",
        "id": cell_id,
        "execution_count": None,
        "metadata": {},
        "outputs": [],
        "source": _to_source_lines(text),
    }


HEADER_MD = """# `BTIMELINE2D.` Option A Test — Unified Whole-Scene Flat-Stage (`4` Images, Pure `bf16`)

Standalone ~3-minute Colab Pro (**`A100` default / `L4` / `G4`**) diagnostic testing whether **`Ep 08`** (`btimeline2d_flux2_klein_4b_v1-000008.safetensors`) delivers a bright, cohesive, bold-inked flat-stage look when generating:

1. **Unified whole-scene `1344x768` frames** on bright eye-level parallel wall stages (characters filling most of the frame height with simple dark oval foot shadows — no dark stone halls, no pasted cutouts, no floating tables).
2. **Strength comparison:** `0.75` vs `0.90` on the exact same office prompt and seed (`701`).
3. **Whole-scene `--ci` reaction edit:** locking the office room from `01_office_base_075.png` while changing only poses & expressions (`0.80`, `seed=704`), previewed as a **`600 ms` `672x384` toggle GIF**.

**Outputs saved to Drive:** `MyDrive/btimeline2d_lora/outputs/btimeline2d_flux2_klein_4b_v1/option_a_test/`
- `01_office_base_075.png`, `02_outdoor_camp_075.png`, `03_office_base_090.png`, `04_office_ci_react_080.png`
- `option_a_whole_scene_test.jpg` (`2x2` labeled grid) & `option_a_scene_react.gif` (`600 ms` room-lock toggle)"""


CELL_1_CODE = r'''# ==============================================================================
# CELL 1 — Config, Pure-bf16 Hardware Check, Drive Mount & Stage Ep 08
# ==============================================================================
import hashlib
import platform
import shutil
import subprocess
import time
from pathlib import Path

# ---- Configuration ----
DRIVE_ROOT = "/content/drive/MyDrive/btimeline2d_lora"
LORA_RUN_NAME = "btimeline2d_flux2_klein_4b_v1"
EP08_FILENAME = f"{LORA_RUN_NAME}-000008.safetensors"
AUTO_DISCONNECT = True
# -----------------------

RUN_START_TIME = time.time()

# 1. Mount Google Drive
from google.colab import drive
drive.mount("/content/drive", force_remount=False)

# 2. Check GPU VRAM & native bf16 (A100 default; L4/G4 auto-supported; T4 hard-blocked)
import torch
gpu_out = subprocess.check_output(
    ["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"],
    text=True,
).strip()
GPU_NAME, mem_mib, DRIVER_VER = [x.strip() for x in gpu_out.splitlines()[0].split(",")]
VRAM_GB = float(mem_mib) / 1024.0

SYS_RAM_GB = 0.0
with open("/proc/meminfo", "r", encoding="utf-8") as f:
    for line in f:
        if line.startswith("MemTotal:"):
            SYS_RAM_GB = int(line.split()[1]) / (1024.0 * 1024.0)
            break

BF16_OK = bool(torch.cuda.is_available() and torch.cuda.is_bf16_supported())
print(f"GPU:        {GPU_NAME} ({VRAM_GB:.1f} GiB VRAM, driver {DRIVER_VER})")
print(f"System RAM: {SYS_RAM_GB:.1f} GiB | native bf16: {BF16_OK} | Python: {platform.python_version()}")

if not BF16_OK or VRAM_GB < 20.0:
    raise RuntimeError(
        f"Unsupported runtime: {GPU_NAME} ({VRAM_GB:.1f} GiB, bf16={BF16_OK}). "
        "Connect a Colab Pro A100 (default), L4 (24 GiB), or G4 (96 GiB) with native bf16."
    )

MEM_FLAGS: list[str] = []
OOM_FALLBACK_MEM_FLAGS = ["--fp8_scaled", "--fp8_text_encoder"]

# 3. Create local NVMe & Drive output directories
WORK_ROOT = Path("/content/work")
MODELS_DIR = WORK_ROOT / "models"
LORAS_DIR = WORK_ROOT / "loras"
FORGE_TMP = WORK_ROOT / "forge_tmp"
OUT_DIR = WORK_ROOT / "out"
for d in (WORK_ROOT, MODELS_DIR, LORAS_DIR, FORGE_TMP, OUT_DIR):
    d.mkdir(parents=True, exist_ok=True)

DRIVE_CKPT_DIR = Path(DRIVE_ROOT) / "outputs" / LORA_RUN_NAME / "checkpoints"
DRIVE_OUT_DIR = Path(DRIVE_ROOT) / "outputs" / LORA_RUN_NAME / "option_a_test"
DRIVE_OUT_DIR.mkdir(parents=True, exist_ok=True)

# 4. Stage Ep 08 LoRA checkpoint with SHA-256 verification
def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

src_ckpt = DRIVE_CKPT_DIR / EP08_FILENAME
if not src_ckpt.is_file():
    raise FileNotFoundError(
        f"Missing Ep 08 checkpoint: {src_ckpt}. Confirm it exists in {DRIVE_CKPT_DIR}."
    )
EP08_PATH = LORAS_DIR / EP08_FILENAME
if not EP08_PATH.is_file() or EP08_PATH.stat().st_size != src_ckpt.stat().st_size:
    print(f"Staging {EP08_FILENAME} ({src_ckpt.stat().st_size / (1024**2):.1f} MiB) -> {EP08_PATH} ...")
    shutil.copyfile(src_ckpt, EP08_PATH)
assert sha256_file(EP08_PATH) == sha256_file(src_ckpt), f"SHA-256 mismatch staging {EP08_FILENAME}!"

print("\n[CELL 1 OK] Option A test runtime staged:")
print(f"  Ep 08 LoRA:       {EP08_PATH} ({EP08_PATH.stat().st_size / (1024**2):.1f} MiB)")
print(f"  Drive output dir: {DRIVE_OUT_DIR}")
print(f"  AUTO_DISCONNECT:  {AUTO_DISCONNECT}")'''


CELL_2_CODE = r'''# ==============================================================================
# CELL 2 — Install musubi-tuner (pyproject.toml) + Double-LoRA-Merge Patch
#          + Download Base 4B, Qwen3-4B & Ungated BFL VAE
# ==============================================================================
import gc
import inspect
import os
import re
import subprocess
import sys
import tomllib
from pathlib import Path
from huggingface_hub import HfApi, hf_hub_download, snapshot_download

MUSUBI_DIR = WORK_ROOT / "musubi-tuner"
if not (MUSUBI_DIR / ".git").is_dir():
    subprocess.run(
        ["git", "clone", "--depth", "1", "https://github.com/kohya-ss/musubi-tuner.git", str(MUSUBI_DIR)],
        check=True,
    )
else:
    print(f"musubi-tuner already cloned at {MUSUBI_DIR}")

import torch
print(f"Preinstalled PyTorch: {torch.__version__} | CUDA: {torch.cuda.is_available()} | BF16: {torch.cuda.is_bf16_supported()}")

# Dynamically parse upstream pyproject.toml dependencies (excluding ONLY torch/torchvision/torchaudio)
def _norm_pkg_name(spec: str) -> str:
    return re.split(r"[=<>!~;\[ ]", spec.strip(), maxsplit=1)[0].lower().replace("_", "-")

_SKIP_PKGS = {"torch", "torchvision", "torchaudio"}
_pyproject = tomllib.loads((MUSUBI_DIR / "pyproject.toml").read_text(encoding="utf-8"))
deps = [
    _raw_spec
    for _raw_spec in _pyproject["project"]["dependencies"]
    if _norm_pkg_name(_raw_spec) not in _SKIP_PKGS
]

print(f"Installing {len(deps)} dependencies from pyproject.toml (preserving Colab CUDA torch/torchvision/torchaudio):")
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-e", str(MUSUBI_DIR), "--no-deps"], check=True)
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "--upgrade-strategy", "only-if-needed", *deps], check=True)

# Surgical idempotent fix for verified upstream double-LoRA-merge bug in flux_2_generate_image.py
_gen_py = MUSUBI_DIR / "src" / "musubi_tuner" / "flux_2_generate_image.py"
_gen_txt = _gen_py.read_text(encoding="utf-8")
_patch_marker = "# PATCHED: load_dit_model already merged LoRA"
if _patch_marker in _gen_txt:
    print("  [PATCH OK] Upstream double-LoRA-merge guard already applied.")
elif "lora_weights_list" in _gen_txt and "def process_batch_prompts(" in _gen_txt:
    _dup_target = (
        "    dit_model = load_dit_model(first_prompt_args, device, dit_weight_dtype)  # Load directly to target device if possible\n"
        "\n"
        "    if first_prompt_args.lora_weight is not None and len(first_prompt_args.lora_weight) > 0:\n"
        "        logger.info(\"Merging LoRA weights into DiT model...\")\n"
        "        merge_lora_weights("
    )
    _dup_replacement = (
        "    dit_model = load_dit_model(first_prompt_args, device, dit_weight_dtype)  # Load directly to target device if possible\n"
        "\n"
        f"    if False and first_prompt_args.lora_weight is not None and len(first_prompt_args.lora_weight) > 0:  {_patch_marker}\n"
        "        logger.info(\"Merging LoRA weights into DiT model...\")\n"
        "        merge_lora_weights("
    )
    if _dup_target in _gen_txt:
        _gen_py.write_text(_gen_txt.replace(_dup_target, _dup_replacement, 1), encoding="utf-8")
        print("  [PATCHED UPSTREAM BUG] Prevented 2x double LoRA merge in process_batch_prompts (exact 0.75/0.80/0.90 preserved).")
    else:
        print("  [PATCH WARN] Could not locate duplicate merge_lora_weights block; upstream may have fixed it.")

MUSUBI_SRC = str(MUSUBI_DIR / "src")
if MUSUBI_SRC not in sys.path:
    sys.path.insert(0, MUSUBI_SRC)

GEN_SCRIPT = MUSUBI_DIR / "src" / "musubi_tuner" / "flux_2_generate_image.py"
env = os.environ.copy()
env["PYTHONPATH"] = MUSUBI_SRC + (":" + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
res = subprocess.run([sys.executable, str(GEN_SCRIPT), "--help"], capture_output=True, text=True, env=env)
if res.returncode != 0:
    raise RuntimeError(f"flux_2_generate_image.py --help failed:\n{res.stderr}\n{res.stdout}")
gen_help = res.stdout + "\n" + res.stderr
parser_src = GEN_SCRIPT.read_text(encoding="utf-8")

def _pick_ver(h: str, cands: tuple[str, ...]) -> str:
    for c in cands:
        if re.search(rf"(?<![a-zA-Z0-9._-]){re.escape(c)}(?![a-zA-Z0-9._-])", h):
            return c
    return cands[0]

MUSUBI_CAPS = {
    "model_version_base": _pick_ver(gen_help, ("klein-base-4b", "flux.2-klein-base-4b")),
    "gen_attn_flag": "--attn_mode" if "--attn_mode" in gen_help else ("--sdpa" if "--sdpa" in gen_help else ""),
    "gen_guidance_flag": "--guidance_scale" if "--guidance_scale" in gen_help else "--embedded_cfg_scale",
    "gen_has_output_type": "--output_type" in gen_help,
    "gen_has_from_file": "--from_file" in gen_help,
    "gen_line_wh": bool(
        re.search(r"""option\s*==\s*['"]w['"]""", parser_src)
        and re.search(r"""option\s*==\s*['"]h['"]""", parser_src)
    ),
    "gen_line_seed": bool(re.search(r"""option\s*==\s*['"]d['"]""", parser_src)),
    "gen_line_steps": bool(re.search(r"""option\s*==\s*['"]s['"]""", parser_src)),
    "gen_line_guidance": bool(re.search(r"""option\s*==\s*['"]g['"]""", parser_src)),
    "gen_line_ci_flag": "--ci" if re.search(r"""option\s*==\s*['"]ci['"]""", parser_src) else "",
}

assert MUSUBI_CAPS["gen_has_from_file"], "Upstream flux_2_generate_image.py missing --from_file"
assert MUSUBI_CAPS["gen_line_wh"], "Upstream parse_prompt_line() missing w/h options"
assert MUSUBI_CAPS["gen_line_seed"], "Upstream parse_prompt_line() missing d (seed) option"
assert MUSUBI_CAPS["gen_line_steps"], "Upstream parse_prompt_line() missing s (steps) option"
assert MUSUBI_CAPS["gen_line_guidance"], "Upstream parse_prompt_line() missing g (guidance) option"
assert MUSUBI_CAPS["gen_line_ci_flag"] == "--ci", "Upstream parse_prompt_line() missing ci (control image) option"

git_rev = subprocess.check_output(["git", "-C", str(MUSUBI_DIR), "rev-parse", "--short", "HEAD"], text=True).strip()
print(f"musubi-tuner @ {git_rev} | CAPS verified.")

# ---- Download ONLY FLUX.2-klein-base-4B, Qwen3-4B & Ungated BFL VAE ----
api = HfApi()
_DL_KW = {"local_dir_use_symlinks": False} if "local_dir_use_symlinks" in inspect.signature(hf_hub_download).parameters else {}
_SNAP_KW = {"local_dir_use_symlinks": False} if "local_dir_use_symlinks" in inspect.signature(snapshot_download).parameters else {}

def find_repo_file(repo_id: str, pattern: str, exclude: tuple[str, ...] = (), root_only: bool = True) -> str:
    files = api.list_repo_files(repo_id=repo_id)
    rx = re.compile(pattern, re.IGNORECASE)
    matches = [
        f for f in files
        if (not root_only or "/" not in f)
        and not any(ex.lower() in f.lower() for ex in exclude)
        and rx.search(f)
    ]
    if not matches:
        raise FileNotFoundError(f"No file matching /{pattern}/ (exclude={exclude}) found in {repo_id}.")
    matches.sort()
    return matches[0]

BASE_REPO = "black-forest-labs/FLUX.2-klein-base-4B"
base_dit_file = find_repo_file(BASE_REPO, r"^flux.*klein.*base.*4b.*\.safetensors$", exclude=("fp8", "gguf"))
print(f"Downloading Base DiT: {BASE_REPO} / {base_dit_file}")
DIT_BASE_PATH = hf_hub_download(
    repo_id=BASE_REPO,
    filename=base_dit_file,
    local_dir=str(MODELS_DIR / "dit_base"),
    **_DL_KW,
)
print(f"  -> {DIT_BASE_PATH} ({Path(DIT_BASE_PATH).stat().st_size / (1024**3):.2f} GiB)")

TE_DIR = MODELS_DIR / "qwen3_4b"
print(f"Downloading Qwen3-4B text_encoder + tokenizer from {BASE_REPO} ...")
snapshot_download(
    repo_id=BASE_REPO,
    allow_patterns=["text_encoder/*", "tokenizer/*"],
    local_dir=str(TE_DIR),
    **_SNAP_KW,
)
te_shards = sorted((TE_DIR / "text_encoder").glob("*.safetensors"))
if not te_shards:
    raise FileNotFoundError(f"No text_encoder/*.safetensors found under {TE_DIR / 'text_encoder'}")
shard1 = [p for p in te_shards if "00001-of-" in p.name]
TEXT_ENCODER_PATH = str(shard1[0] if shard1 else te_shards[0])
print(f"  -> Found {len(te_shards)} shard(s); using --text_encoder {TEXT_ENCODER_PATH}")

def smoke_test_vae_load(vae_path: str) -> None:
    from musubi_tuner.flux_2 import flux2_utils
    sig = inspect.signature(flux2_utils.load_ae)
    print(f"  Testing load_ae{sig} on {vae_path} ...")
    ae = flux2_utils.load_ae(vae_path, dtype=torch.float32, device="cpu", disable_mmap=True)
    del ae
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    print("  [VAE SMOKE TEST PASS] load_ae() succeeded cleanly!")

VAE_PATH = None
vae_candidates = [
    ("Comfy-Org/Flux-2-Klein-4B", "split_files/vae/flux2-vae.safetensors"),
    ("Comfy-Org/MOSS-Image", "vae/flux2-vae.safetensors"),
    ("Comfy-Org/Flux-2-Dev", "split_files/vae/flux2-vae.safetensors"),
]
last_vae_err = None
for v_repo, v_file in vae_candidates:
    try:
        print(f"Trying ungated VAE: {v_repo} / {v_file}")
        cand = hf_hub_download(
            repo_id=v_repo,
            filename=v_file,
            local_dir=str(MODELS_DIR / "vae"),
            **_DL_KW,
        )
        smoke_test_vae_load(cand)
        VAE_PATH = cand
        break
    except Exception as exc:
        last_vae_err = exc
        print(f"  [VAE Candidate Failed] {v_repo}/{v_file}: {exc}")

if VAE_PATH is None:
    raise RuntimeError(f"All ungated VAE candidates failed. Last error: {last_vae_err}")

print("\n[CELL 2 OK] musubi-tuner patched & base weights ready:")
print(f"  DIT_BASE:     {DIT_BASE_PATH}")
print(f"  TEXT_ENCODER: {TEXT_ENCODER_PATH}")
print(f"  VAE:          {VAE_PATH}")'''


CELL_3_CODE = (
    r'''# ==============================================================================
# CELL 3 — Generate 4 Unified 1344x768 Frames + 2x2 Grid + 600 ms Reaction GIF
# ==============================================================================
import numpy as np
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

TRIGGER_PREFIX = '''
    + repr(TRIGGER_PREFIX)
    + r'''
STYLE_LEAK_TERMS = '''
    + pprint.pformat(STYLE_LEAK_TERMS, indent=2, width=96)
    + r'''
STYLE_LEAK_RES = [(term, re.compile(rf"\b{term}\b", flags=re.IGNORECASE)) for term in STYLE_LEAK_TERMS]
OPTION_A_JOBS = '''
    + pprint.pformat(OPTION_A_JOBS, indent=2, width=100, sort_dicts=False)
    + r'''
GRID_FILENAME = "option_a_whole_scene_test.jpg"
GIF_FILENAME = "option_a_scene_react.gif"
VERIFY_FILES: list[str] = []
PEAK_VRAM_GB = 0.0
OOM_FALLBACK_USED = False

def lint_prompt(prompt: str, label: str) -> None:
    if not isinstance(prompt, str) or not prompt:
        raise ValueError(f"[{label}] empty prompt")
    if not prompt.startswith(TRIGGER_PREFIX):
        raise ValueError(f"[{label}] missing exact prefix {TRIGGER_PREFIX!r}")
    if any(ch in prompt for ch in ("\n", "\r", "\t")):
        raise ValueError(f"[{label}] contains newline/tab")
    if "  " in prompt:
        raise ValueError(f"[{label}] contains double spaces")
    if not prompt.endswith("."):
        raise ValueError(f"[{label}] missing trailing period")
    body = prompt[len(TRIGGER_PREFIX):]
    if "btimeline2d" in body.lower():
        raise ValueError(f"[{label}] duplicate trigger inside body")
    leaks = sorted({term for term, rx in STYLE_LEAK_RES if rx.search(body)})
    if leaks:
        raise ValueError(f"[{label}] tripped STYLE_LEAK_RES: {leaks}")

# Lint ALL 4 prompts strictly BEFORE launching GPU inference
for _j in OPTION_A_JOBS:
    lint_prompt(_j["prompt"], _j["filename"])
print(f"[LINT PASS] {len(OPTION_A_JOBS)}/{len(OPTION_A_JOBS)} prompts start with {TRIGGER_PREFIX!r} | 0 STYLE_LEAK_RES hits")

def _mirror_to_drive(local_path: Path, filename: str) -> None:
    dst = DRIVE_OUT_DIR / filename
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(local_path, dst)
    if filename not in VERIFY_FILES:
        VERIFY_FILES.append(filename)

def _format_line(job: dict) -> str:
    parts = [
        job["prompt"],
        f"--w {int(job['width'])}",
        f"--h {int(job['height'])}",
        f"--d {int(job['seed'])}",
        f"--s {int(job['steps'])}",
        f"--g {float(job['guidance']):g}",
    ]
    ci_name = job.get("ci_filename")
    if ci_name:
        ci_path = OUT_DIR / ci_name
        assert ci_path.is_file(), f"[{job['filename']}] missing --ci image: {ci_path}"
        ci_str = str(ci_path)
        assert " " not in ci_str, f"[{job['filename']}] --ci path contains spaces: {ci_str!r}"
        parts.append(f"{MUSUBI_CAPS['gen_line_ci_flag']} {ci_str}")
    return " ".join(parts)

def _build_cmd(multiplier: float, steps: int, guidance: float, save_dir: Path, prompt_file: Path, mem_flags: list[str]) -> list[str]:
    cmd = [
        sys.executable,
        str(GEN_SCRIPT),
        "--model_version", MUSUBI_CAPS["model_version_base"],
        "--dit", str(DIT_BASE_PATH),
        "--vae", str(VAE_PATH),
        "--text_encoder", str(TEXT_ENCODER_PATH),
        "--lora_weight", str(EP08_PATH),
        "--lora_multiplier", str(multiplier),
        "--infer_steps", str(steps),
        "--save_path", str(save_dir),
        "--from_file", str(prompt_file),
        "--seed", "701",
    ]
    if MUSUBI_CAPS["gen_has_output_type"]:
        cmd.extend(["--output_type", "images"])
    if MUSUBI_CAPS["gen_guidance_flag"]:
        cmd.extend([MUSUBI_CAPS["gen_guidance_flag"], str(guidance)])
    if MUSUBI_CAPS["gen_attn_flag"] == "--attn_mode":
        cmd.extend(["--attn_mode", "sdpa"])
    elif MUSUBI_CAPS["gen_attn_flag"] == "--sdpa":
        cmd.append("--sdpa")
    cmd.extend(mem_flags)
    return cmd

def _run_monitored(cmd: list[str]) -> tuple[int, float, float, str]:
    peak_mib = [0.0]
    stop_evt = threading.Event()
    def _poll():
        while not stop_evt.is_set():
            try:
                out = subprocess.check_output(
                    ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                    text=True,
                ).strip().splitlines()[0]
                peak_mib[0] = max(peak_mib[0], float(out))
            except Exception:
                pass
            stop_evt.wait(0.5)
    th = threading.Thread(target=_poll, daemon=True)
    th.start()
    env = os.environ.copy()
    env["PYTHONPATH"] = str(MUSUBI_DIR / "src") + (":" + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
    t0 = time.time()
    lines: list[str] = []
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env, bufsize=1)
    for line in proc.stdout:
        print(line, end="")
        lines.append(line)
    rc = proc.wait()
    elapsed = time.time() - t0
    stop_evt.set()
    th.join(timeout=2)
    return rc, elapsed, peak_mib[0] / 1024.0, "".join(lines)

def _run_pass(pass_num: int) -> None:
    global PEAK_VRAM_GB, OOM_FALLBACK_USED
    jobs = [j for j in OPTION_A_JOBS if j["pass"] == pass_num]
    pending: list[dict] = []
    for j in jobs:
        lp = OUT_DIR / j["filename"]
        dp = DRIVE_OUT_DIR / j["filename"]
        if lp.is_file() and lp.stat().st_size > 0:
            _mirror_to_drive(lp, j["filename"])
            print(f"  [SKIP local] {j['filename']}")
            continue
        if dp.is_file() and dp.stat().st_size > 0:
            shutil.copyfile(dp, lp)
            if j["filename"] not in VERIFY_FILES:
                VERIFY_FILES.append(j["filename"])
            print(f"  [SKIP drive-cached] {j['filename']}")
            continue
        pending.append(j)
    if not pending:
        return

    mult = float(pending[0]["lora_multiplier"])
    steps = int(pending[0]["steps"])
    guidance = float(pending[0]["guidance"])
    tmp_dir = FORGE_TMP / f"option_a_pass{pass_num}"
    if tmp_dir.exists():
        shutil.rmtree(tmp_dir)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    pfile = tmp_dir / "prompts.txt"
    plines = [_format_line(j) for j in pending]
    pfile.write_text("\n".join(plines) + "\n", encoding="utf-8")

    print(f"\n[Pass {pass_num}] Ep 08 @ {mult:.2f} | {len(pending)} image(s) | {steps} steps | CFG {guidance:g} | pure bf16")
    cmd = _build_cmd(mult, steps, guidance, tmp_dir, pfile, list(MEM_FLAGS))
    rc, elapsed, peak_gb, stdout_txt = _run_monitored(cmd)

    if rc != 0 and "out of memory" in stdout_txt.lower() and not MEM_FLAGS:
        print("  [OOM RECOVERY] Retrying pass once with --fp8_scaled --fp8_text_encoder ...")
        OOM_FALLBACK_USED = True
        shutil.rmtree(tmp_dir, ignore_errors=True)
        tmp_dir.mkdir(parents=True, exist_ok=True)
        pfile.write_text("\n".join(plines) + "\n", encoding="utf-8")
        torch.cuda.empty_cache()
        cmd = _build_cmd(mult, steps, guidance, tmp_dir, pfile, OOM_FALLBACK_MEM_FLAGS)
        rc, elapsed, peak_gb, stdout_txt = _run_monitored(cmd)

    PEAK_VRAM_GB = max(PEAK_VRAM_GB, peak_gb)
    if rc != 0:
        raise RuntimeError(f"Pass {pass_num} failed (rc={rc})")

    produced = sorted(tmp_dir.glob("*.png"), key=lambda p: (p.name, p.stat().st_mtime_ns))
    if len(produced) != len(pending):
        raise RuntimeError(f"Pass {pass_num} expected {len(pending)} PNG(s), got {len(produced)}: {[p.name for p in produced]}")

    for j, src_png in zip(pending, produced):
        with Image.open(src_png) as im:
            got_wh = im.size
            arr = np.asarray(im.convert("RGB"), dtype=np.float32)
        exp_wh = (int(j["width"]), int(j["height"]))
        if got_wh != exp_wh:
            raise RuntimeError(f"[{j['filename']}] size mismatch: got {got_wh}, expected {exp_wh}")
        if not np.isfinite(arr).all() or float(arr.std()) <= 5.0:
            raise RuntimeError(f"[{j['filename']}] blank/NaN image: std={float(arr.std()):.2f}")
        dst_local = OUT_DIR / j["filename"]
        shutil.copyfile(src_png, dst_local)
        _mirror_to_drive(dst_local, j["filename"])
        print(f"  [SAVED] {j['filename']} ({got_wh[0]}x{got_wh[1]}, std={float(arr.std()):.1f})")

    shutil.rmtree(tmp_dir, ignore_errors=True)
    os.sync()
    print(f"  [Pass {pass_num} OK] {elapsed / 60.0:.2f} min | peak VRAM={peak_gb:.2f} GiB")

# Execute Pass 1 (0.75, 2 imgs) -> Pass 2 (0.90, 1 img) -> Pass 3 (0.80 --ci, 1 img)
for _p in (1, 2, 3):
    _run_pass(_p)

# Build labeled 2x2 comparison grid (option_a_whole_scene_test.jpg)
def _load_font(size: int, bold: bool = True):
    cands = (
        ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"]
        if bold
        else ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"]
    )
    for fp in cands:
        if Path(fp).is_file():
            try:
                return ImageFont.truetype(fp, size)
            except OSError:
                pass
    return ImageFont.load_default()

pad, title_h, lbl_h = 18, 72, 34
tw, th = 672, 384
cw = tw * 2 + pad * 3
ch = title_h + (lbl_h + th) * 2 + pad * 3
grid = Image.new("RGB", (cw, ch), (18, 20, 24))
draw = ImageDraw.Draw(grid)
draw.text(
    (pad, 14),
    "BTIMELINE2D. Option A - Unified Whole-Scene Flat-Stage Test (Ep 08, 28 steps, CFG 4.0, bf16)",
    fill=(245, 240, 230),
    font=_load_font(22, bold=True),
)
draw.text(
    (pad, 44),
    "Top-left vs Top-right: office & camp @ 0.75 | Bottom-left: office @ 0.90 (same seed 701) | Bottom-right: --ci room-lock react @ 0.80",
    fill=(226, 184, 108),
    font=_load_font(14, bold=False),
)

for idx, j in enumerate(OPTION_A_JOBS):
    col = idx % 2
    row = idx // 2
    x = pad + col * (tw + pad)
    y = title_h + pad + row * (lbl_h + th + pad)
    draw.text((x, y), j["label"], fill=(245, 240, 230), font=_load_font(17, bold=True))
    with Image.open(OUT_DIR / j["filename"]) as im:
        tile = im.convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
        grid.paste(tile, (x, y + lbl_h))
    draw.rectangle([x, y + lbl_h, x + tw, y + lbl_h + th], outline=(226, 184, 108), width=2)

grid_path = OUT_DIR / GRID_FILENAME
grid.save(grid_path, format="JPEG", quality=92, optimize=True)
_mirror_to_drive(grid_path, GRID_FILENAME)
print(f"[GRID SAVED] {GRID_FILENAME} ({grid.size[0]}x{grid.size[1]}, {grid_path.stat().st_size // 1024} KiB)")

# Build 600 ms 2-frame room-lock reaction GIF (01_office_base_075.png <-> 04_office_ci_react_080.png)
gif_frames = []
for fn in ("01_office_base_075.png", "04_office_ci_react_080.png"):
    with Image.open(OUT_DIR / fn) as im:
        gif_frames.append(im.convert("RGB").resize((672, 384), Image.Resampling.LANCZOS))
gif_path = OUT_DIR / GIF_FILENAME
gif_frames[0].save(
    gif_path,
    format="GIF",
    save_all=True,
    append_images=gif_frames[1:],
    duration=600,
    loop=0,
    optimize=False,
)
_mirror_to_drive(gif_path, GIF_FILENAME)
print(f"[GIF SAVED]  {GIF_FILENAME} (672x384, 600 ms toggle, {gif_path.stat().st_size // 1024} KiB)")
os.sync()

print(f"\n[CELL 3 OK] All 4 PNGs + grid + GIF ready in {(time.time() - RUN_START_TIME) / 60.0:.2f} min | peak VRAM={PEAK_VRAM_GB:.2f} GiB")'''
)


CELL_4_CODE = r'''# ==============================================================================
# CELL 4 — SHA-256 Drive Sync Verification (6/6) & Safe AUTO_DISCONNECT
# ==============================================================================
import os
import time

expected_files = [
    "01_office_base_075.png",
    "02_outdoor_camp_075.png",
    "03_office_base_090.png",
    "04_office_ci_react_080.png",
    GRID_FILENAME,
    GIF_FILENAME,
]

passed = 0
print(f"Verifying {len(expected_files)} file(s) on Drive ({DRIVE_OUT_DIR}):")
print(f"{'FILE':36s} {'SIZE (KiB)':>11s} {'STATUS'}")
print("-" * 64)
for fn in expected_files:
    lp = OUT_DIR / fn
    dp = DRIVE_OUT_DIR / fn
    if not lp.is_file() or not dp.is_file():
        print(f"{fn:36s} {'MISSING':>11s} FAIL")
        continue
    l_sz, d_sz = lp.stat().st_size, dp.stat().st_size
    l_sha, d_sha = sha256_file(lp), sha256_file(dp)
    ok = (l_sz == d_sz) and (l_sha == d_sha)
    if ok:
        passed += 1
    print(f"{fn:36s} {l_sz / 1024.0:11.1f} {'PASS ' + l_sha[:8] if ok else 'FAIL SHA'}")

print("-" * 64)
print(f"SHA-256 Verified: {passed}/{len(expected_files)} | Peak VRAM: {PEAK_VRAM_GB:.2f} GiB | OOM fallback: {OOM_FALLBACK_USED}")
print(f"Total wall time:  {(time.time() - RUN_START_TIME) / 60.0:.2f} min")

if passed != len(expected_files):
    raise RuntimeError(f"Drive SHA-256 verification FAILED ({passed}/{len(expected_files)})! Skipping AUTO_DISCONNECT.")

print("[CELL 4 OK] 6/6 SHA-256 verification PASSED on Drive.")
os.sync()
print("Flushing Drive & waiting 15 seconds before shutdown ...")
time.sleep(15)

if AUTO_DISCONNECT:
    try:
        from google.colab import drive, runtime
        drive.flush_and_unmount()
        print("Drive flushed & unmounted. Disconnecting Colab runtime to save Compute Units ...")
        runtime.unassign()
    except Exception as exc:
        print(f"[WARN] Could not auto-disconnect cleanly: {exc}")
else:
    print("AUTO_DISCONNECT=False — keeping runtime alive.")'''


def _collect_top_level_defs(tree: ast.Module) -> set[str]:
    names: set[str] = set()

    def _add_target(tgt: ast.AST) -> None:
        if isinstance(tgt, ast.Name):
            names.add(tgt.id)
        elif isinstance(tgt, (ast.Tuple, ast.List)):
            for elt in tgt.elts:
                _add_target(elt)

    def _walk_stmts(stmts: list[ast.stmt]) -> None:
        for node in stmts:
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                names.add(node.name)
            elif isinstance(node, ast.Import):
                for alias in node.names:
                    names.add(alias.asname or alias.name.split(".")[0])
            elif isinstance(node, ast.ImportFrom):
                for alias in node.names:
                    if alias.name != "*":
                        names.add(alias.asname or alias.name)
            elif isinstance(node, ast.Assign):
                for tgt in node.targets:
                    _add_target(tgt)
            elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
                names.add(node.target.id)
            elif isinstance(node, ast.For):
                _add_target(node.target)
                _walk_stmts(node.body)
                _walk_stmts(node.orelse)
            elif isinstance(node, ast.With):
                for item in node.items:
                    if item.optional_vars is not None:
                        _add_target(item.optional_vars)
                _walk_stmts(node.body)
            elif isinstance(node, ast.If):
                _walk_stmts(node.body)
                _walk_stmts(node.orelse)
            elif isinstance(node, ast.Try):
                _walk_stmts(node.body)
                for h in node.handlers:
                    if h.name:
                        names.add(h.name)
                    _walk_stmts(h.body)
                _walk_stmts(node.orelse)
                _walk_stmts(node.finalbody)

    _walk_stmts(tree.body)
    return names


def _collect_local_bindings(fn_node: ast.FunctionDef | ast.AsyncFunctionDef) -> set[str]:
    names: set[str] = set()
    args = fn_node.args
    for a in list(args.posonlyargs) + list(args.args) + list(args.kwonlyargs):
        names.add(a.arg)
    if args.vararg:
        names.add(args.vararg.arg)
    if args.kwarg:
        names.add(args.kwarg.arg)
    for node in ast.walk(fn_node):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) and node is not fn_node:
            names.add(node.name)
        elif isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
            names.add(node.id)
        elif isinstance(node, ast.ExceptHandler) and node.name:
            names.add(node.name)
        elif isinstance(node, ast.Import):
            for alias in node.names:
                names.add(alias.asname or alias.name.split(".")[0])
        elif isinstance(node, ast.ImportFrom):
            for alias in node.names:
                names.add(alias.asname or alias.name)
    return names


def _collect_loads_outside_defs(node: ast.AST, bound: set[str]) -> set[str]:
    """Collect Name(Load) references not shadowed by local/comprehension/lambda bindings."""
    undef: set[str] = set()

    def walk(n: ast.AST, scope: set[str]) -> None:
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
            inner = scope | _collect_local_bindings(n)
            for d in n.decorator_list:
                walk(d, scope)
            for d in list(n.args.defaults) + [x for x in n.args.kw_defaults if x is not None]:
                walk(d, scope)
            for stmt in n.body:
                walk(stmt, inner)
            return
        if isinstance(n, ast.Lambda):
            inner = set(scope)
            for a in list(n.args.posonlyargs) + list(n.args.args) + list(n.args.kwonlyargs):
                inner.add(a.arg)
            if n.args.vararg:
                inner.add(n.args.vararg.arg)
            if n.args.kwarg:
                inner.add(n.args.kwarg.arg)
            for d in list(n.args.defaults) + [x for x in n.args.kw_defaults if x is not None]:
                walk(d, scope)
            walk(n.body, inner)
            return
        if isinstance(n, (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
            inner = set(scope)
            for gen in n.generators:
                walk(gen.iter, inner)
                for tgt in ast.walk(gen.target):
                    if isinstance(tgt, ast.Name) and isinstance(tgt.ctx, ast.Store):
                        inner.add(tgt.id)
                for ifc in gen.ifs:
                    walk(ifc, inner)
            if isinstance(n, ast.DictComp):
                walk(n.key, inner)
                walk(n.value, inner)
            else:
                walk(n.elt, inner)
            return
        if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load):
            if n.id not in scope:
                undef.add(n.id)
            return
        for child in ast.iter_child_nodes(n):
            walk(child, scope)

    walk(node, bound)
    return undef


def validate_notebook(nb: dict[str, Any]) -> None:
    assert nb["nbformat"] == 4 and nb["nbformat_minor"] == 5, "Notebook must be nbformat 4.5"
    assert nb["metadata"]["colab"]["gpuType"] == "A100", "Notebook gpuType must be A100"
    md_cells = [c for c in nb["cells"] if c["cell_type"] == "markdown"]
    code_cells = [c for c in nb["cells"] if c["cell_type"] == "code"]
    assert len(md_cells) == 1, f"Expected 1 markdown cell, got {len(md_cells)}"
    assert len(code_cells) == 4, f"Expected 4 code cells, got {len(code_cells)}"

    known_symbols: set[str] = set(dir(builtins))
    for c in code_cells:
        src = "".join(c["source"])
        tree = ast.parse(src, filename=f"{c['id']}.py")
        bad_json = [n.id for n in ast.walk(tree) if isinstance(n, ast.Name) and n.id in ("null", "true", "false")]
        assert not bad_json, f"{c['id']} contains JSON literals in Python: {bad_json}"
        cell_defs = _collect_top_level_defs(tree)
        undef = sorted(_collect_loads_outside_defs(tree, known_symbols | cell_defs))
        assert not undef, f"{c['id']} has undefined cross-cell symbols: {undef}"
        known_symbols |= cell_defs


def main() -> int:
    for j in OPTION_A_JOBS:
        lint_option_a_prompt(j["prompt"], j["filename"])

    cells = [
        md_cell("header_md", HEADER_MD),
        code_cell("cell_01_setup", CELL_1_CODE),
        code_cell("cell_02_install_and_models", CELL_2_CODE),
        code_cell("cell_03_option_a_generate", CELL_3_CODE),
        code_cell("cell_04_verify_disconnect", CELL_4_CODE),
    ]

    nb = {
        "nbformat": 4,
        "nbformat_minor": 5,
        "metadata": {
            "accelerator": "GPU",
            "colab": {
                "provenance": [],
                "gpuType": "A100",
            },
            "kernelspec": {
                "display_name": "Python 3",
                "language": "python",
                "name": "python3",
            },
            "language_info": {
                "name": "python",
                "version": "3.11",
            },
        },
        "cells": cells,
    }

    validate_notebook(nb)

    COLAB_PKG_DIR.mkdir(parents=True, exist_ok=True)
    tmp_nb = OUT_NB_PATH.with_suffix(".ipynb.tmp")
    tmp_nb.write_text(json.dumps(nb, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp_nb.replace(OUT_NB_PATH)

    reloaded = json.loads(OUT_NB_PATH.read_text(encoding="utf-8"))
    validate_notebook(reloaded)

    print("[OPTION A TEST NOTEBOOK BUILD & VALIDATION OK]")
    print(f"  Notebook:    {OUT_NB_PATH} ({OUT_NB_PATH.stat().st_size / 1024:.1f} KiB)")
    print(f"  nbformat:    {reloaded['nbformat']}.{reloaded['nbformat_minor']} | gpuType: {reloaded['metadata']['colab']['gpuType']}")
    print("  Cells:       1 markdown + 4 Python code cells (4/4 ast.parse PASS, 0 JSON literals, 0 undefined cross-cell symbols)")
    print(f"  Prompt lint: {len(OPTION_A_JOBS)}/{len(OPTION_A_JOBS)} BTIMELINE2D. prefix | 0 STYLE_LEAK_RES hits")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
