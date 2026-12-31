"""Build the standalone Google Colab Pro (A100 + High-RAM) Pose-Engine Head-to-Head Notebook
comparing Fixed-Prompt FLUX.2-klein Base --ci (Ep 08 @ 0.95) vs Qwen/Qwen-Image-Edit-2511
on the chunky Seed 202 Field Marshal (6 poses x 2 engines = 12 images total).

Writes:
  shows/_forges/lora_dataset_work/colab_package/bench_pose_engines_colab_a100.ipynb

Strictly LOCAL build only. Reuses verified musubi-tuner v0.3.6 patterns from
build_colab_forge_notebook.py and style-leak rules from verify_captions_lint.py.
"""

from __future__ import annotations

import ast
import json
import pprint
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from verify_captions_lint import STYLE_LEAK_RES, STYLE_LEAK_TERMS, TRIGGER_PREFIX

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
OUT_NB_PATH = (
    WORKSPACE_ROOT
    / "shows"
    / "_forges"
    / "lora_dataset_work"
    / "colab_package"
    / "bench_pose_engines_colab_a100.ipynb"
)

FLUX_IDENTITY_ANCHOR = (
    "short stocky light-skinned 18th-century field marshal from the reference image "
    "keeping his exact silver-grey sideburns, curled dark mustache, navy bicorne hat "
    "with gold trim and red feather plume, double-breasted navy coat with gold epaulets, "
    "and diagonal crimson sash"
)

QWEN_PRESERVE_CORE = (
    "Preserve the exact 2D bold-inked chibi art style, short chunky proportions, curled dark mustache, "
    "silver-grey sideburns, navy bicorne hat with gold trim and small red feather plume, "
    "double-breasted navy uniform coat with ornate gold epaulets, diagonal crimson sash, "
    "brass belt buckle, cream breeches, and tall dark leather boots from the reference image. "
)

POSE_BENCH_SPECS: list[dict[str, Any]] = [
    {
        "pose_id": "pointing_command",
        "label": "1. pointing_command",
        "bg_hex": "#F2EDE4",
        "bg_phrase": "flat solid warm cream background",
        "width": 1024,
        "height": 1024,
        "seed": 411,
        "flux_prompt": (
            f"{TRIGGER_PREFIX}Full-body three-quarter front view of the same {FLUX_IDENTITY_ANCHOR}, "
            "leaning slightly forward and pointing decisively outward with his right arm, "
            "mouth open shouting an order with determined furrowed brows, "
            "on a flat solid warm cream background."
        ),
        "qwen_prompt": (
            f"{QWEN_PRESERVE_CORE}"
            "Change ONLY the pose and expression: full-body three-quarter front view leaning slightly "
            "forward and pointing decisively outward with his right arm, mouth open shouting a command "
            "with determined furrowed brows. Place him cleanly centered with generous margins on a "
            "dead-flat solid #F2EDE4 warm cream background with zero floor shadow, zero props, and zero text."
        ),
    },
    {
        "pose_id": "shocked_bust",
        "label": "2. shocked_bust",
        "bg_hex": "#DDE2E5",
        "bg_phrase": "flat solid light cool grey background",
        "width": 1024,
        "height": 1024,
        "seed": 412,
        "flux_prompt": (
            f"{TRIGGER_PREFIX}Medium close-up bust shot front view of the same {FLUX_IDENTITY_ANCHOR}, "
            "with wide shocked eyes, raised eyebrows, open mouth, and both gloved hands lifted near his chest in alarm, "
            "on a flat solid light cool grey background."
        ),
        "qwen_prompt": (
            f"{QWEN_PRESERVE_CORE}"
            "Change ONLY the framing, pose, and expression: medium close-up bust shot front view "
            "from the chest up with wide shocked eyes, raised eyebrows, stunned open mouth, and both "
            "gloved hands lifted near his chest in alarm. Place him cleanly centered on a "
            "dead-flat solid #DDE2E5 light cool grey background with zero floor shadow, zero props, and zero text."
        ),
    },
    {
        "pose_id": "angry_fists",
        "label": "3. angry_fists",
        "bg_hex": "#F2EDE4",
        "bg_phrase": "flat solid warm cream background",
        "width": 1024,
        "height": 1024,
        "seed": 413,
        "flux_prompt": (
            f"{TRIGGER_PREFIX}Full-body front view of the same {FLUX_IDENTITY_ANCHOR}, "
            "standing firmly with both fists clenched tightly at his sides, furrowed brows, and an outraged scowl, "
            "on a flat solid warm cream background."
        ),
        "qwen_prompt": (
            f"{QWEN_PRESERVE_CORE}"
            "Change ONLY the pose and expression: full-body front view standing firmly with both gloved "
            "fists clenched tightly at his sides, deeply furrowed angry brows, and an outraged scowl. "
            "Place him cleanly centered with generous margins on a dead-flat solid #F2EDE4 warm cream "
            "background with zero floor shadow, zero props, and zero text."
        ),
    },
    {
        "pose_id": "talking_scroll",
        "label": "4. talking_scroll",
        "bg_hex": "#F2EDE4",
        "bg_phrase": "flat solid warm cream background",
        "width": 1024,
        "height": 1024,
        "seed": 414,
        "flux_prompt": (
            f"{TRIGGER_PREFIX}Full-body three-quarter front view of the same {FLUX_IDENTITY_ANCHOR}, "
            "holding an unrolled parchment scroll in his left hand and gesturing thoughtfully with his right hand "
            "while speaking, on a flat solid warm cream background."
        ),
        "qwen_prompt": (
            f"{QWEN_PRESERVE_CORE}"
            "Change ONLY the pose, prop, and expression: full-body three-quarter front view holding "
            "a simple unrolled blank parchment scroll in his left hand and gesturing thoughtfully with "
            "his right hand while speaking calmly. Place him cleanly centered with generous margins on a "
            "dead-flat solid #F2EDE4 warm cream background with zero floor shadow and zero readable text."
        ),
    },
    {
        "pose_id": "slam_up",
        "label": "5. slam_up (F1)",
        "bg_hex": "#F2EDE4",
        "bg_phrase": "flat solid warm cream background",
        "width": 1024,
        "height": 1024,
        "seed": 415,
        "flux_prompt": (
            f"{TRIGGER_PREFIX}Full-body three-quarter front view of the same {FLUX_IDENTITY_ANCHOR}, "
            "standing planted with both gloved fists raised high overhead about to slam down, angry brows, "
            "on a flat solid warm cream background."
        ),
        "qwen_prompt": (
            f"{QWEN_PRESERVE_CORE}"
            "Change ONLY the pose and expression: full-body three-quarter front view standing planted "
            "with feet shoulder-width apart and both gloved fists raised high overhead about to slam down, "
            "angry furrowed brows and tense mouth. Place him cleanly centered with generous margins on a "
            "dead-flat solid #F2EDE4 warm cream background with zero floor shadow, zero props, and zero text."
        ),
    },
    {
        "pose_id": "slam_down",
        "label": "6. slam_down (F2)",
        "bg_hex": "#F2EDE4",
        "bg_phrase": "flat solid warm cream background",
        "width": 1024,
        "height": 1024,
        "seed": 416,
        "flux_prompt": (
            f"{TRIGGER_PREFIX}Full-body three-quarter front view of the same {FLUX_IDENTITY_ANCHOR}, "
            "standing planted in the exact same spot with both gloved fists slammed sharply downward "
            "in front of his waist, gritted teeth and angry brows, on a flat solid warm cream background."
        ),
        "qwen_prompt": (
            f"{QWEN_PRESERVE_CORE}"
            "Change ONLY the pose and expression: full-body three-quarter front view standing planted "
            "with feet shoulder-width apart and both gloved fists slammed sharply downward in front of his waist, "
            "shoulders hunched forward, gritted teeth and angry furrowed brows. Place him cleanly centered with "
            "generous margins on a dead-flat solid #F2EDE4 warm cream background with zero floor shadow, "
            "zero props, and zero text."
        ),
    },
]


def lint_flux_prompts() -> int:
    for spec in POSE_BENCH_SPECS:
        p = spec["flux_prompt"]
        pid = spec["pose_id"]
        if not p.startswith(TRIGGER_PREFIX):
            raise ValueError(f"[{pid}] missing prefix {TRIGGER_PREFIX!r}")
        if any(ch in p for ch in ("\n", "\r", "\t")) or "  " in p:
            raise ValueError(f"[{pid}] whitespace hygiene failure")
        if not p.endswith("."):
            raise ValueError(f"[{pid}] missing trailing period")
        if FLUX_IDENTITY_ANCHOR not in p:
            raise ValueError(f"[{pid}] missing verbatim identity anchor")
        if "sage" in p.lower() or "#8fa89b" in p.lower():
            raise ValueError(f"[{pid}] must NOT reference sage-grey backdrop")
        if f"on a {spec['bg_phrase']}." not in p:
            raise ValueError(f"[{pid}] missing expected backdrop phrase {spec['bg_phrase']!r}")
        body = p[len(TRIGGER_PREFIX):]
        leaks = sorted({term for term, rx in STYLE_LEAK_RES if rx.search(body)})
        if leaks:
            raise ValueError(f"[{pid}] tripped STYLE_LEAK_RES: {leaks}")
    return len(POSE_BENCH_SPECS)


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


HEADER_MD = """# `BTIMELINE2D.` Pose-Engine Head-to-Head (`Seed 202` Field Marshal) — Google Colab Pro (`A100` + `High-RAM`)

Lean **12-image** apples-to-apples showdown (~10 min) anchored to our chunky **`master_seed_202.png`** Field Marshal:

- **Col 1 — Fixed-Prompt `FLUX.2-klein Base --ci`:** `Ep 08 @ 0.95`, `28` steps, `CFG 4.0`, pure `bf16` (all 5 identity anchors repeated verbatim + `#F2EDE4` warm cream / `#DDE2E5` cool grey only — zero `#8FA89B` sage-grey).
- **Col 2 — `Qwen/Qwen-Image-Edit-2511`:** `Apache-2.0`, `QwenImageEditPlusPipeline`, `bfloat16`, `true_cfg_scale=4.0`, `guidance_scale=1.0`, `num_inference_steps=40`, `negative_prompt=" "`.
- **Outputs (auto-mirrored & SHA-256 verified on Drive):** `bench_pose_engines_seed202.jpg` (`6×3` grid with `Seed 202` Master Ref column), `bench_slam_flux_2frame.gif`, `bench_slam_qwen_2frame.gif`, `pose_bench_summary.json`, and all 12 full-res `1024×1024` RGB PNGs."""


CELL_1_CODE = r'''# ==============================================================================
# CELL 1 — Config, Hardware Check, Drive Mount & Stage Seed 202 + Ep 08
# ==============================================================================
import hashlib
import os
import platform
import shutil
import subprocess
import time
from pathlib import Path
from PIL import Image

# ---- User Configuration ----
DRIVE_ROOT = "/content/drive/MyDrive/btimeline2d_lora"
LORA_RUN_NAME = "btimeline2d_flux2_klein_4b_v1"
MASTER_REF_DRIVE_PATH = (
    f"{DRIVE_ROOT}/outputs/{LORA_RUN_NAME}/forge_benchmark_v1/"
    "library/history/characters/field_marshal_bench/candidates/master_seed_202.png"
)
FLUX_LORA_MULT = 0.95
FLUX_STEPS = 28
FLUX_CFG = 4.0
QWEN_STEPS = 40
QWEN_TRUE_CFG = 4.0
AUTO_DISCONNECT = True
# ----------------------------

RUN_START_TIME = time.time()

# 1. Mount Google Drive
from google.colab import drive
drive.mount("/content/drive", force_remount=False)

# 2. Check GPU VRAM, native bf16 & system RAM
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
        "Connect a Colab Pro A100-80GB (recommended) or A100-40GB / L4-24GB with native bf16."
    )

QWEN_USE_CPU_OFFLOAD = bool(VRAM_GB < 60.0)
MEM_FLAGS: list[str] = []
OOM_FALLBACK_MEM_FLAGS = ["--fp8_scaled", "--fp8_text_encoder"]
print(f"Qwen mode:  {'CPU offload (VRAM < 60 GiB)' if QWEN_USE_CPU_OFFLOAD else 'pure GPU-resident bfloat16'}")

# 3. Create local NVMe & Drive output directories
WORK_ROOT = Path("/content/work")
MODELS_DIR = WORK_ROOT / "models"
LORAS_DIR = WORK_ROOT / "loras"
FLUX_TMP = WORK_ROOT / "flux_tmp"
OUT_DIR = WORK_ROOT / "out"
for d in (WORK_ROOT, MODELS_DIR, LORAS_DIR, FLUX_TMP, OUT_DIR / "flux", OUT_DIR / "qwen"):
    d.mkdir(parents=True, exist_ok=True)

DRIVE_CKPT_DIR = Path(DRIVE_ROOT) / "outputs" / LORA_RUN_NAME / "checkpoints"
DRIVE_OUT_DIR = Path(DRIVE_ROOT) / "outputs" / LORA_RUN_NAME / "pose_bench_v1"
(DRIVE_OUT_DIR / "flux").mkdir(parents=True, exist_ok=True)
(DRIVE_OUT_DIR / "qwen").mkdir(parents=True, exist_ok=True)

def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

# 4. Stage Seed 202 master reference (no spaces in local path; verify 1024x1024 RGB)
master_src = Path(MASTER_REF_DRIVE_PATH)
if not master_src.is_file():
    raise FileNotFoundError(
        f"Missing Seed 202 reference image: {master_src}. "
        "Confirm forge_benchmark_v1 outputs exist on Google Drive."
    )
MASTER_REF_LOCAL = WORK_ROOT / "master_seed_202.png"
assert " " not in str(MASTER_REF_LOCAL), f"Space in path breaks --ci: {MASTER_REF_LOCAL}"
shutil.copyfile(master_src, MASTER_REF_LOCAL)
assert sha256_file(MASTER_REF_LOCAL) == sha256_file(master_src), "SHA-256 mismatch staging master_seed_202.png!"
with Image.open(MASTER_REF_LOCAL) as _im:
    assert _im.size == (1024, 1024) and _im.mode == "RGB", f"Unexpected master_seed_202.png: size={_im.size}, mode={_im.mode}"
shutil.copyfile(MASTER_REF_LOCAL, OUT_DIR / "master_seed_202.png")
shutil.copyfile(MASTER_REF_LOCAL, DRIVE_OUT_DIR / "master_seed_202.png")

# 5. Stage Ep 08 LoRA checkpoint
EP08_NAME = f"{LORA_RUN_NAME}-000008.safetensors"
ep08_src = DRIVE_CKPT_DIR / EP08_NAME
if not ep08_src.is_file():
    raise FileNotFoundError(f"Missing checkpoint {ep08_src}.")
EP08_PATH = LORAS_DIR / EP08_NAME
if not EP08_PATH.is_file() or EP08_PATH.stat().st_size != ep08_src.stat().st_size:
    print(f"Staging {EP08_NAME} ({ep08_src.stat().st_size / (1024**2):.1f} MiB) -> {EP08_PATH} ...")
    shutil.copyfile(ep08_src, EP08_PATH)
assert sha256_file(EP08_PATH) == sha256_file(ep08_src), f"SHA-256 mismatch staging {EP08_NAME}!"

print("\n[CELL 1 OK] Staged cleanly:")
print(f"  MASTER_REF:    {MASTER_REF_LOCAL} (1024x1024 RGB)")
print(f"  EP08_PATH:     {EP08_PATH} ({EP08_PATH.stat().st_size / (1024**2):.1f} MiB)")
print(f"  Drive out dir: {DRIVE_OUT_DIR}")'''


CELL_2_CODE = r'''# ==============================================================================
# CELL 2 — Install musubi-tuner (pyproject.toml) + Patch Double-LoRA-Merge Bug
# ==============================================================================
# NOTE: Do NOT import diffusers in Cells 1-3 so Cell 4 can cleanly upgrade if needed.
import os
import re
import subprocess
import sys
import tomllib
from pathlib import Path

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

def _norm_pkg_name(spec: str) -> str:
    return re.split(r"[=<>!~;\[ ]", spec.strip(), maxsplit=1)[0].lower().replace("_", "-")

_SKIP_PKGS = {"torch", "torchvision", "torchaudio"}
_pyproject = tomllib.loads((MUSUBI_DIR / "pyproject.toml").read_text(encoding="utf-8"))
deps = [s for s in _pyproject["project"]["dependencies"] if _norm_pkg_name(s) not in _SKIP_PKGS]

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
        print("  [PATCHED UPSTREAM BUG] Prevented 2x double LoRA merge in process_batch_prompts (exact 0.95 preserved).")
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

git_rev = subprocess.check_output(["git", "-C", str(MUSUBI_DIR), "rev-parse", "--short", "HEAD"], text=True).strip()
print(f"\n[CELL 2 OK] musubi-tuner @ {git_rev}")
for k, v in MUSUBI_CAPS.items():
    print(f"  {k}: {v}")

assert MUSUBI_CAPS["gen_has_from_file"], "Missing --from_file"
assert MUSUBI_CAPS["gen_line_wh"], "Missing w/h in parse_prompt_line()"
assert MUSUBI_CAPS["gen_line_seed"], "Missing d (seed) in parse_prompt_line()"
assert MUSUBI_CAPS["gen_line_steps"], "Missing s (steps) in parse_prompt_line()"
assert MUSUBI_CAPS["gen_line_guidance"], "Missing g (guidance) in parse_prompt_line()"
assert MUSUBI_CAPS["gen_line_ci_flag"] == "--ci", "Missing ci in parse_prompt_line()"'''


CELL_3_CODE = (
    r'''# ==============================================================================
# CELL 3 — Col 1: Fixed-Prompt FLUX.2-klein Base --ci (Ep 08 @ 0.95, 6 Poses)
# ==============================================================================
import gc
import inspect
import numpy as np
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from PIL import Image
from huggingface_hub import HfApi, hf_hub_download, snapshot_download

TRIGGER_PREFIX = '''
    + repr(TRIGGER_PREFIX)
    + r'''
STYLE_LEAK_TERMS = '''
    + pprint.pformat(STYLE_LEAK_TERMS, indent=2, width=96)
    + r'''
STYLE_LEAK_RES = [(term, re.compile(rf"\b{term}\b", flags=re.IGNORECASE)) for term in STYLE_LEAK_TERMS]

POSE_BENCH_SPECS = '''
    + pprint.pformat(POSE_BENCH_SPECS, indent=2, width=100, sort_dicts=False)
    + r'''

def lint_flux_prompt(prompt: str, pose_id: str) -> None:
    if not prompt.startswith(TRIGGER_PREFIX):
        raise ValueError(f"[{pose_id}] prompt missing exact {TRIGGER_PREFIX!r}")
    if any(ch in prompt for ch in ("\n", "\r", "\t")) or "  " in prompt:
        raise ValueError(f"[{pose_id}] whitespace hygiene failure")
    if not prompt.endswith("."):
        raise ValueError(f"[{pose_id}] prompt must end with a period")
    body = prompt[len(TRIGGER_PREFIX):]
    leaks = sorted({term for term, rx in STYLE_LEAK_RES if rx.search(body)})
    if leaks:
        raise ValueError(f"[{pose_id}] prompt tripped STYLE_LEAK_RES: {leaks}")

# Lint ALL 6 FLUX prompts before downloading or running GPU inference
for _spec in POSE_BENCH_SPECS:
    lint_flux_prompt(_spec["flux_prompt"], _spec["pose_id"])
print(f"[LINT PASS] {len(POSE_BENCH_SPECS)}/6 FLUX prompts passed BTIMELINE2D. lint (0 leaks, 0 sage-grey)")

# 1. Download ONLY Base DiT, Qwen3-4B & ungated BFL VAE (skips distilled DiT)
api = HfApi()
_DL_KW = {"local_dir_use_symlinks": False} if "local_dir_use_symlinks" in inspect.signature(hf_hub_download).parameters else {}
_SNAP_KW = {"local_dir_use_symlinks": False} if "local_dir_use_symlinks" in inspect.signature(snapshot_download).parameters else {}

def _find_repo_file(repo_id: str, pattern: str, exclude: tuple[str, ...] = ()) -> str:
    rx = re.compile(pattern, re.IGNORECASE)
    matches = sorted(
        f for f in api.list_repo_files(repo_id=repo_id)
        if "/" not in f and not any(ex.lower() in f.lower() for ex in exclude) and rx.search(f)
    )
    if not matches:
        raise FileNotFoundError(f"No file matching /{pattern}/ in {repo_id}")
    return matches[0]

BASE_REPO = "black-forest-labs/FLUX.2-klein-base-4B"
base_dit_file = _find_repo_file(BASE_REPO, r"^flux.*klein.*base.*4b.*\.safetensors$", exclude=("fp8", "gguf"))
print(f"Downloading Base DiT: {BASE_REPO} / {base_dit_file}")
DIT_BASE_PATH = hf_hub_download(repo_id=BASE_REPO, filename=base_dit_file, local_dir=str(MODELS_DIR / "dit_base"), **_DL_KW)

TE_DIR = MODELS_DIR / "qwen3_4b"
print(f"Downloading Qwen3-4B text_encoder + tokenizer from {BASE_REPO} ...")
snapshot_download(repo_id=BASE_REPO, allow_patterns=["text_encoder/*", "tokenizer/*"], local_dir=str(TE_DIR), **_SNAP_KW)
te_shards = sorted((TE_DIR / "text_encoder").glob("*.safetensors"))
shard1 = [p for p in te_shards if "00001-of-" in p.name]
TEXT_ENCODER_PATH = str(shard1[0] if shard1 else te_shards[0])

def _smoke_test_vae(vae_path: str) -> None:
    from musubi_tuner.flux_2 import flux2_utils
    ae = flux2_utils.load_ae(vae_path, dtype=torch.float32, device="cpu", disable_mmap=True)
    del ae
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()

VAE_PATH = None
last_err = None
for v_repo, v_file in [
    ("Comfy-Org/Flux-2-Klein-4B", "split_files/vae/flux2-vae.safetensors"),
    ("Comfy-Org/MOSS-Image", "vae/flux2-vae.safetensors"),
    ("Comfy-Org/Flux-2-Dev", "split_files/vae/flux2-vae.safetensors"),
]:
    try:
        print(f"Trying ungated VAE: {v_repo} / {v_file}")
        cand = hf_hub_download(repo_id=v_repo, filename=v_file, local_dir=str(MODELS_DIR / "vae"), **_DL_KW)
        _smoke_test_vae(cand)
        VAE_PATH = cand
        print("  [VAE SMOKE TEST PASS]")
        break
    except Exception as exc:
        last_err = exc
        print(f"  [VAE Candidate Failed] {exc}")
if VAE_PATH is None:
    raise RuntimeError(f"All ungated VAE candidates failed: {last_err}")

# 2. Run ALL 6 poses in ONE --from_file batch
FLUX_OOM_FALLBACK_USED = False
FLUX_NATIVE_SIZES: dict[str, list[int]] = {}

def _build_flux_cmd(prompt_file: Path, save_dir: Path, mem_flags: list[str]) -> list[str]:
    cmd = [
        sys.executable,
        str(GEN_SCRIPT),
        "--model_version", MUSUBI_CAPS["model_version_base"],
        "--dit", str(DIT_BASE_PATH),
        "--vae", str(VAE_PATH),
        "--text_encoder", str(TEXT_ENCODER_PATH),
        "--lora_weight", str(EP08_PATH),
        "--lora_multiplier", str(FLUX_LORA_MULT),
        "--infer_steps", str(FLUX_STEPS),
        "--save_path", str(save_dir),
        "--from_file", str(prompt_file),
        "--seed", "411",
    ]
    if MUSUBI_CAPS["gen_has_output_type"]:
        cmd.extend(["--output_type", "images"])
    if MUSUBI_CAPS["gen_guidance_flag"]:
        cmd.extend([MUSUBI_CAPS["gen_guidance_flag"], str(FLUX_CFG)])
    if MUSUBI_CAPS["gen_attn_flag"] == "--attn_mode":
        cmd.extend(["--attn_mode", "sdpa"])
    elif MUSUBI_CAPS["gen_attn_flag"] == "--sdpa":
        cmd.append("--sdpa")
    cmd.extend(mem_flags)
    return cmd

def _run_flux_with_vram_monitor(cmd: list[str]) -> tuple[int, float, float, str]:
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
    buf: list[str] = []
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env, bufsize=1)
    for line in proc.stdout:
        print(line, end="")
        buf.append(line)
    rc = proc.wait()
    elapsed = time.time() - t0
    stop_evt.set()
    th.join(timeout=2)
    return rc, elapsed, peak_mib[0] / 1024.0, "".join(buf)

if FLUX_TMP.exists():
    shutil.rmtree(FLUX_TMP)
FLUX_TMP.mkdir(parents=True, exist_ok=True)
pfile = FLUX_TMP / "prompts.txt"
plines = [
    f"{s['flux_prompt']} --w {s['width']} --h {s['height']} --d {s['seed']} --s {FLUX_STEPS} --g {FLUX_CFG:g} --ci {MASTER_REF_LOCAL}"
    for s in POSE_BENCH_SPECS
]
pfile.write_text("\n".join(plines) + "\n", encoding="utf-8")

print(f"\n[COL 1 FLUX] Running 6 poses via --from_file (Ep08 @ {FLUX_LORA_MULT}, {FLUX_STEPS} steps, CFG {FLUX_CFG}, pure bf16) ...")
rc, FLUX_ELAPSED_SEC, FLUX_PEAK_VRAM_GB, out_txt = _run_flux_with_vram_monitor(_build_flux_cmd(pfile, FLUX_TMP, MEM_FLAGS))
if rc != 0 and "out of memory" in out_txt.lower():
    print("[COL 1 OOM RECOVERY] Retrying once with --fp8_scaled --fp8_text_encoder ...")
    FLUX_OOM_FALLBACK_USED = True
    shutil.rmtree(FLUX_TMP, ignore_errors=True)
    FLUX_TMP.mkdir(parents=True, exist_ok=True)
    pfile.write_text("\n".join(plines) + "\n", encoding="utf-8")
    torch.cuda.empty_cache()
    rc, FLUX_ELAPSED_SEC, FLUX_PEAK_VRAM_GB, out_txt = _run_flux_with_vram_monitor(_build_flux_cmd(pfile, FLUX_TMP, OOM_FALLBACK_MEM_FLAGS))
if rc != 0:
    raise RuntimeError(f"FLUX batch failed (rc={rc})")

produced = sorted(FLUX_TMP.glob("*.png"), key=lambda p: (p.name, p.stat().st_mtime_ns))
assert len(produced) == len(POSE_BENCH_SPECS), f"Expected 6 FLUX PNGs, got {len(produced)}: {[p.name for p in produced]}"

for spec, src_png in zip(POSE_BENCH_SPECS, produced):
    pid = spec["pose_id"]
    with Image.open(src_png) as im:
        FLUX_NATIVE_SIZES[pid] = list(im.size)
        arr = np.asarray(im.convert("RGB"), dtype=np.float32)
        assert im.size == (1024, 1024), f"FLUX {pid} wrong size: {im.size}"
        assert np.isfinite(arr).all() and float(arr.std()) > 5.0, f"FLUX {pid} blank/NaN (std={float(arr.std()):.2f})"
    dst_local = OUT_DIR / "flux" / f"{pid}.png"
    shutil.copyfile(src_png, dst_local)
    shutil.copyfile(src_png, DRIVE_OUT_DIR / "flux" / f"{pid}.png")

FLUX_SEC_PER_IMG = FLUX_ELAPSED_SEC / len(POSE_BENCH_SPECS)

# 3. Clean FLUX models & temp files before loading Qwen-Image-Edit-2511
shutil.rmtree(FLUX_TMP, ignore_errors=True)
shutil.rmtree(MODELS_DIR, ignore_errors=True)
gc.collect()
torch.cuda.empty_cache()
os.sync()

print(f"\n[CELL 3 OK] Col 1 FLUX complete: {FLUX_ELAPSED_SEC:.1f}s total ({FLUX_SEC_PER_IMG:.1f}s/img) | peak VRAM={FLUX_PEAK_VRAM_GB:.2f} GiB | freed /content/work/models/")'''
)


CELL_4_CODE = r'''# ==============================================================================
# CELL 4 — Col 2: Qwen/Qwen-Image-Edit-2511 (6 Poses) + Grid & 2-Frame GIFs
# ==============================================================================
import gc
import json
import numpy as np
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

# 1. Check QwenImageEditPlusPipeline in a subprocess so diffusers is NOT cached prematurely
_chk = subprocess.run(
    [sys.executable, "-c", "from diffusers import QwenImageEditPlusPipeline"],
    capture_output=True,
    text=True,
)
if _chk.returncode != 0:
    print("Installing latest diffusers + transformers + accelerate for QwenImageEditPlusPipeline ...")
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "git+https://github.com/huggingface/diffusers"], check=True)
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-U", "transformers", "accelerate"], check=True)
else:
    print("diffusers already includes QwenImageEditPlusPipeline (no upgrade needed).")

import torch
from diffusers import QwenImageEditPlusPipeline

print(f"Loading Qwen/Qwen-Image-Edit-2511 (bfloat16, cpu_offload={QWEN_USE_CPU_OFFLOAD}) ...")
t_load0 = time.time()
torch.cuda.empty_cache()
torch.cuda.reset_peak_memory_stats()

pipeline = QwenImageEditPlusPipeline.from_pretrained(
    "Qwen/Qwen-Image-Edit-2511",
    torch_dtype=torch.bfloat16,
)
pipeline.set_progress_bar_config(disable=None)

QWEN_ACTUAL_CPU_OFFLOAD = QWEN_USE_CPU_OFFLOAD
if not QWEN_USE_CPU_OFFLOAD:
    try:
        pipeline.to("cuda")
        print("  -> Loaded fully GPU-resident on CUDA.")
    except torch.cuda.OutOfMemoryError:
        print("  -> GPU-resident OOM; falling back cleanly to enable_model_cpu_offload().")
        torch.cuda.empty_cache()
        QWEN_ACTUAL_CPU_OFFLOAD = True
        pipeline.enable_model_cpu_offload()
else:
    pipeline.enable_model_cpu_offload()
    print("  -> Enabled model CPU offload for VRAM safety.")

qwen_load_sec = time.time() - t_load0
print(f"  -> Pipeline ready in {qwen_load_sec:.1f}s")

# 2. Run all 6 poses with live nvidia-smi peak VRAM monitor
master_pil = Image.open(MASTER_REF_LOCAL).convert("RGB")
QWEN_NATIVE_SIZES: dict[str, list[int]] = {}
QWEN_PER_IMG_SEC: dict[str, float] = {}

peak_mib = [0.0]
stop_evt = threading.Event()
def _poll_vram():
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

vram_th = threading.Thread(target=_poll_vram, daemon=True)
vram_th.start()

t_qwen0 = time.time()
try:
    for spec in POSE_BENCH_SPECS:
        pid = spec["pose_id"]
        seed = int(spec["seed"])
        print(f"\n[COL 2 QWEN] Generating {pid} (seed={seed}, steps={QWEN_STEPS}, true_cfg={QWEN_TRUE_CFG}) ...")
        tp0 = time.time()
        gen = torch.Generator(device="cpu").manual_seed(seed)
        with torch.inference_mode():
            out_img = pipeline(
                image=[master_pil],
                prompt=spec["qwen_prompt"],
                generator=gen,
                true_cfg_scale=QWEN_TRUE_CFG,
                negative_prompt=" ",
                num_inference_steps=QWEN_STEPS,
                guidance_scale=1.0,
                num_images_per_prompt=1,
            ).images[0].convert("RGB")
        dt = time.time() - tp0
        QWEN_PER_IMG_SEC[pid] = round(dt, 2)
        QWEN_NATIVE_SIZES[pid] = list(out_img.size)
        if out_img.size != (1024, 1024):
            print(f"  -> Native size {out_img.size}; resizing with LANCZOS to (1024, 1024)")
            out_img = out_img.resize((1024, 1024), Image.Resampling.LANCZOS)
        arr = np.asarray(out_img, dtype=np.float32)
        assert np.isfinite(arr).all() and float(arr.std()) > 5.0, f"Qwen {pid} blank/NaN (std={float(arr.std()):.2f})"
        dst_local = OUT_DIR / "qwen" / f"{pid}.png"
        out_img.save(dst_local, format="PNG")
        shutil.copyfile(dst_local, DRIVE_OUT_DIR / "qwen" / f"{pid}.png")
        os.sync()
        print(f"  -> Saved {pid}.png (native={QWEN_NATIVE_SIZES[pid]}, {dt:.1f}s)")
finally:
    stop_evt.set()
    vram_th.join(timeout=2)

QWEN_ELAPSED_SEC = time.time() - t_qwen0
QWEN_SEC_PER_IMG = QWEN_ELAPSED_SEC / len(POSE_BENCH_SPECS)
QWEN_PEAK_VRAM_GB = max(peak_mib[0] / 1024.0, torch.cuda.max_memory_reserved() / (1024.0 ** 3))

# Free Qwen cleanly
del pipeline
gc.collect()
torch.cuda.empty_cache()

# 3. Build 6x3 comparison contact sheet: [Master Ref (Seed 202) | FLUX Base Ep08@0.95 | Qwen-Image-Edit-2511]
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

tile_w, tile_h = 400, 400
row_lbl_w = 230
top_hdr_h = 74
col_hdr_h = 48
pad = 12
col_headers = [
    "Master Ref (Seed 202)",
    f"FLUX Base Ep08@{FLUX_LORA_MULT:.2f} ({FLUX_SEC_PER_IMG:.1f}s/img)",
    f"Qwen-Image-Edit-2511 ({QWEN_SEC_PER_IMG:.1f}s/img)",
]
cw = row_lbl_w + len(col_headers) * (tile_w + pad) + pad
ch = top_hdr_h + col_hdr_h + len(POSE_BENCH_SPECS) * (tile_h + pad) + pad
canvas = Image.new("RGB", (cw, ch), (15, 17, 22))
draw = ImageDraw.Draw(canvas)
f_title = _load_font(24, bold=True)
f_sub_hdr = _load_font(15, bold=False)
f_col = _load_font(17, bold=True)
f_row = _load_font(16, bold=True)
f_sub = _load_font(13, bold=False)

draw.text((16, 12), "Pose-Engine Head-to-Head — Seed 202 Field Marshal (6 Poses, 1024x1024)", fill=(242, 245, 250), font=f_title)
draw.text(
    (16, 44),
    f"GPU: {GPU_NAME} ({VRAM_GB:.1f} GiB) | FLUX peak VRAM: {FLUX_PEAK_VRAM_GB:.2f} GiB ({FLUX_STEPS}s, CFG {FLUX_CFG}) | "
    f"Qwen peak VRAM: {QWEN_PEAK_VRAM_GB:.2f} GiB ({QWEN_STEPS}s, tCFG {QWEN_TRUE_CFG}, cpu_offload={QWEN_ACTUAL_CPU_OFFLOAD})",
    fill=(170, 185, 208),
    font=f_sub_hdr,
)

for c, chdr in enumerate(col_headers):
    cx = row_lbl_w + pad + c * (tile_w + pad)
    draw.rectangle([cx, top_hdr_h, cx + tile_w, top_hdr_h + col_hdr_h - 4], fill=(38, 46, 62))
    draw.text((cx + 12, top_hdr_h + 12), chdr, fill=(255, 255, 255), font=f_col)

for r, spec in enumerate(POSE_BENCH_SPECS):
    pid = spec["pose_id"]
    ry = top_hdr_h + col_hdr_h + r * (tile_h + pad)
    draw.rectangle([pad, ry, row_lbl_w - 8, ry + tile_h], fill=(24, 28, 36))
    draw.text((pad + 10, ry + 16), spec["label"], fill=(235, 240, 248), font=f_row)
    draw.text((pad + 10, ry + 44), f"{spec['bg_hex']} | seed {spec['seed']}", fill=(155, 170, 192), font=f_sub)
    draw.text((pad + 10, ry + 68), f"Qwen {QWEN_PER_IMG_SEC[pid]:.1f}s", fill=(155, 170, 192), font=f_sub)
    row_paths = [
        MASTER_REF_LOCAL,
        OUT_DIR / "flux" / f"{pid}.png",
        OUT_DIR / "qwen" / f"{pid}.png",
    ]
    for c, img_p in enumerate(row_paths):
        cx = row_lbl_w + pad + c * (tile_w + pad)
        with Image.open(img_p) as im:
            rgb = im.convert("RGB")
            rgb.thumbnail((tile_w, tile_h), Image.Resampling.LANCZOS)
            canvas.paste(rgb, (cx + (tile_w - rgb.width) // 2, ry + (tile_h - rgb.height) // 2))

GRID_PATH = OUT_DIR / "bench_pose_engines_seed202.jpg"
canvas.save(GRID_PATH, format="JPEG", quality=92, optimize=True)
shutil.copyfile(GRID_PATH, DRIVE_OUT_DIR / GRID_PATH.name)

# 4. Build 2-frame slam_up <-> slam_down GIFs (250 ms = 4 fps beat bounce, 512x512)
def _make_2frame_gif(up_path: Path, down_path: Path, out_path: Path) -> None:
    frames = []
    for fp in (up_path, down_path):
        with Image.open(fp) as im:
            rgb = im.convert("RGB").resize((512, 512), Image.Resampling.LANCZOS)
            frames.append(rgb)
    frames[0].save(out_path, format="GIF", save_all=True, append_images=frames[1:], duration=250, loop=0, optimize=False)
    shutil.copyfile(out_path, DRIVE_OUT_DIR / out_path.name)

FLUX_GIF = OUT_DIR / "bench_slam_flux_2frame.gif"
QWEN_GIF = OUT_DIR / "bench_slam_qwen_2frame.gif"
_make_2frame_gif(OUT_DIR / "flux" / "slam_up.png", OUT_DIR / "flux" / "slam_down.png", FLUX_GIF)
_make_2frame_gif(OUT_DIR / "qwen" / "slam_up.png", OUT_DIR / "qwen" / "slam_down.png", QWEN_GIF)

# 5. Write & mirror pose_bench_summary.json
SUMMARY_PATH = OUT_DIR / "pose_bench_summary.json"
summary = {
    "gpu_name": GPU_NAME,
    "vram_gb": round(VRAM_GB, 2),
    "sys_ram_gb": round(SYS_RAM_GB, 2),
    "master_ref_drive_path": MASTER_REF_DRIVE_PATH,
    "lora_run_name": LORA_RUN_NAME,
    "flux": {
        "model": "FLUX.2-klein-base-4B + Ep 08 LoRA",
        "lora_multiplier": FLUX_LORA_MULT,
        "steps": FLUX_STEPS,
        "guidance_scale": FLUX_CFG,
        "oom_fallback_used": FLUX_OOM_FALLBACK_USED,
        "total_sec": round(FLUX_ELAPSED_SEC, 2),
        "sec_per_img": round(FLUX_SEC_PER_IMG, 2),
        "peak_vram_gb": round(FLUX_PEAK_VRAM_GB, 2),
        "native_sizes": FLUX_NATIVE_SIZES,
    },
    "qwen": {
        "model": "Qwen/Qwen-Image-Edit-2511",
        "pipeline": "QwenImageEditPlusPipeline",
        "steps": QWEN_STEPS,
        "true_cfg_scale": QWEN_TRUE_CFG,
        "guidance_scale": 1.0,
        "negative_prompt": " ",
        "cpu_offload": QWEN_ACTUAL_CPU_OFFLOAD,
        "load_sec": round(qwen_load_sec, 2),
        "total_sec": round(QWEN_ELAPSED_SEC, 2),
        "sec_per_img": round(QWEN_SEC_PER_IMG, 2),
        "per_img_sec": QWEN_PER_IMG_SEC,
        "peak_vram_gb": round(QWEN_PEAK_VRAM_GB, 2),
        "native_sizes": QWEN_NATIVE_SIZES,
    },
    "total_wall_minutes": round((time.time() - RUN_START_TIME) / 60.0, 2),
    "outputs": {
        "grid": str(DRIVE_OUT_DIR / GRID_PATH.name),
        "flux_gif": str(DRIVE_OUT_DIR / FLUX_GIF.name),
        "qwen_gif": str(DRIVE_OUT_DIR / QWEN_GIF.name),
        "summary": str(DRIVE_OUT_DIR / SUMMARY_PATH.name),
    },
    "poses": POSE_BENCH_SPECS,
}
SUMMARY_PATH.write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
shutil.copyfile(SUMMARY_PATH, DRIVE_OUT_DIR / SUMMARY_PATH.name)
os.sync()

print(f"\n[CELL 4 OK] Qwen complete in {QWEN_ELAPSED_SEC:.1f}s ({QWEN_SEC_PER_IMG:.1f}s/img) | peak VRAM={QWEN_PEAK_VRAM_GB:.2f} GiB")
print(f"  Grid: {DRIVE_OUT_DIR / GRID_PATH.name}")
print(f"  GIFs: {DRIVE_OUT_DIR / FLUX_GIF.name} | {DRIVE_OUT_DIR / QWEN_GIF.name}")'''


CELL_5_CODE = r'''# ==============================================================================
# CELL 5 — SHA-256 Drive Sync Verification & Safe AUTO_DISCONNECT
# ==============================================================================
import os
import time

verify_rels = [
    "master_seed_202.png",
    "bench_pose_engines_seed202.jpg",
    "bench_slam_flux_2frame.gif",
    "bench_slam_qwen_2frame.gif",
    "pose_bench_summary.json",
]
for _s in POSE_BENCH_SPECS:
    verify_rels.append(f"flux/{_s['pose_id']}.png")
    verify_rels.append(f"qwen/{_s['pose_id']}.png")

all_ok = True
print(f"{'FILE':40s} {'SIZE (KiB)':>11s} {'STATUS'}")
print("-" * 70)
for rel in verify_rels:
    lp = OUT_DIR / rel
    dp = DRIVE_OUT_DIR / rel
    if not lp.is_file() or not dp.is_file():
        print(f"{rel:40s} {'MISSING':>11s} FAIL")
        all_ok = False
        continue
    l_sz, d_sz = lp.stat().st_size, dp.stat().st_size
    l_sha, d_sha = sha256_file(lp), sha256_file(dp)
    ok = (l_sz == d_sz) and (l_sha == d_sha)
    if not ok:
        all_ok = False
    print(f"{rel:40s} {l_sz / 1024.0:11.1f} {'PASS ' + l_sha[:8] if ok else 'FAIL SHA'}")

print("-" * 70)
print(f"{'ENGINE':32s} {'TOTAL (s)':>10s} {'SEC/IMG':>10s} {'PEAK VRAM':>12s}")
print(f"{'FLUX Base Ep08@' + f'{FLUX_LORA_MULT:.2f}':32s} {FLUX_ELAPSED_SEC:10.1f} {FLUX_SEC_PER_IMG:10.1f} {FLUX_PEAK_VRAM_GB:10.2f} GiB")
print(f"{'Qwen-Image-Edit-2511':32s} {QWEN_ELAPSED_SEC:10.1f} {QWEN_SEC_PER_IMG:10.1f} {QWEN_PEAK_VRAM_GB:10.2f} GiB")
print("-" * 70)
print(f"Total wall time: {(time.time() - RUN_START_TIME) / 60.0:.2f} min")
print(f"Drive folder:    {DRIVE_OUT_DIR}")

if not all_ok:
    raise RuntimeError("Drive SHA-256 verification FAILED! Skipping AUTO_DISCONNECT.")

print("[CELL 5 OK] 100% SHA-256 verification PASSED on Drive (17/17 files).")
os.sync()
print("Flushing Drive & waiting 15 seconds before shutdown check ...")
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


def validate_cell_syntax(cell_id: str, lines: list[str]) -> None:
    cleaned = [("\n" if ln.lstrip().startswith(("%", "!")) else ln) for ln in lines]
    tree = ast.parse("".join(cleaned), filename=f"{cell_id}.py")
    bad_json = [n.id for n in ast.walk(tree) if isinstance(n, ast.Name) and n.id in ("null", "true", "false")]
    assert not bad_json, f"{cell_id} has JSON literals in Python: {bad_json}"


def main() -> int:
    n_flux = lint_flux_prompts()

    cells = [
        md_cell("header_md", HEADER_MD),
        code_cell("cell_01_setup", CELL_1_CODE),
        code_cell("cell_02_install", CELL_2_CODE),
        code_cell("cell_03_flux_col1", CELL_3_CODE),
        code_cell("cell_04_qwen_col2", CELL_4_CODE),
        code_cell("cell_05_verify_disconnect", CELL_5_CODE),
    ]

    nb = {
        "nbformat": 4,
        "nbformat_minor": 5,
        "metadata": {
            "accelerator": "GPU",
            "colab": {
                "provenance": [],
                "gpuType": "A100",
                "machine_shape": "hm",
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

    OUT_NB_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = OUT_NB_PATH.with_suffix(".ipynb.tmp")
    tmp_path.write_text(json.dumps(nb, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp_path.replace(OUT_NB_PATH)

    loaded = json.loads(OUT_NB_PATH.read_text(encoding="utf-8"))
    assert loaded["nbformat"] == 4 and loaded["nbformat_minor"] == 5
    code_cells = [c for c in loaded["cells"] if c["cell_type"] == "code"]
    assert len(code_cells) == 5
    for c in code_cells:
        validate_cell_syntax(c["id"], c["source"])

    print("[POSE BENCH NOTEBOOK BUILD OK]")
    print(f"  Path:        {OUT_NB_PATH} ({OUT_NB_PATH.stat().st_size / 1024:.1f} KiB)")
    print(f"  nbformat:    {loaded['nbformat']}.{loaded['nbformat_minor']}")
    print(f"  Cells:       1 markdown + {len(code_cells)} Python code cells (5/5 ast.parse PASS, 0 JSON literals)")
    print(f"  FLUX lint:   {n_flux}/{n_flux} BTIMELINE2D. prefix | 0 style leaks | 0 sage-grey | 5/5 identity anchors")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
