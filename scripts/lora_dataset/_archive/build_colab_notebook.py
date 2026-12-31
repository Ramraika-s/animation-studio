"""Generate the Google Colab Pro (A100/G4 + High-RAM) training notebook for FLUX.2-klein-base-4B.

Writes:
  shows/_forges/lora_dataset_work/colab_package/train_btimeline2d_colab_a100.ipynb

Validates:
  - nbformat 4.5 JSON structure
  - ast.parse() on every Python code cell (ignoring %/! Jupyter magics)
  - All 8 Cell 7 validation prompts start with "BTIMELINE2D. " and have 0 STYLE_LEAK_RES hits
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

from verify_captions_lint import STYLE_LEAK_RES, TRIGGER_PREFIX

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
OUT_NB_PATH = (
    WORKSPACE_ROOT
    / "shows"
    / "_forges"
    / "lora_dataset_work"
    / "colab_package"
    / "train_btimeline2d_colab_a100.ipynb"
)

VALIDATION_PROMPTS: list[dict[str, Any]] = [
    {
        "id": "p01_apothecary_cream",
        "label": "P1: Apothecary (#F2EDE4)",
        "height": 1024,
        "width": 1024,
        "control_image": None,
        "prompt": (
            "BTIMELINE2D. Full-body front view of a medieval apothecary standing upright in a brown belted tunic "
            "and worn leather apron, holding a tied bundle of dried green herbs in one hand and a small leather "
            "satchel across the shoulder, on a flat solid warm cream background."
        ),
    },
    {
        "id": "p02_roman_messenger_sage",
        "label": "P2: Roman Messenger (#8FA89B)",
        "height": 1024,
        "width": 1024,
        "control_image": None,
        "prompt": (
            "BTIMELINE2D. Full-body dynamic three-quarter front view of a Roman messenger sprinting forward "
            "mid-stride in a cream tunic, red cape, and laced leather sandals, clutching a rolled parchment scroll "
            "in one raised hand, on a flat solid sage-grey background."
        ),
    },
    {
        "id": "p03_astronomer_bust_grey",
        "label": "P3: Astronomer Bust (#DDE2E5)",
        "height": 1024,
        "width": 1024,
        "control_image": None,
        "prompt": (
            "BTIMELINE2D. Medium close-up bust front view of a startled Victorian astronomer with round spectacles, "
            "wild grey hair, and a dark tweed coat, holding a brass spyglass with wide shocked eyes and open mouth, "
            "on a flat solid light cool grey background."
        ),
    },
    {
        "id": "p04_catapult_prop_cream",
        "label": "P4: Catapult Prop (#F2EDE4)",
        "height": 1024,
        "width": 1024,
        "control_image": None,
        "prompt": (
            "BTIMELINE2D. Isolated wooden medieval catapult angled in three-quarter view with timber frame, "
            "twisted rope rigging, wooden throwing arm, stone sling cup, and four iron-rimmed wheels, "
            "on a flat solid warm cream background."
        ),
    },
    {
        "id": "p05_roman_forum_env",
        "label": "P5: Roman Forum (1344x768)",
        "height": 768,
        "width": 1344,
        "control_image": None,
        "prompt": (
            "BTIMELINE2D. Wide establishing shot of a dusk cobblestone Roman forum courtyard with weathered pale "
            "marble columns, arched stone colonnade, terracotta rooftops, warm glowing hanging oil lamps, and a "
            "quiet twilight sky, with no people present."
        ),
    },
    {
        "id": "p06_merchants_scene",
        "label": "P6: Two Merchants (1344x768)",
        "height": 768,
        "width": 1344,
        "control_image": None,
        "prompt": (
            "BTIMELINE2D. Wide establishing shot of two medieval merchants in brown and muted green tunics gesturing "
            "in lively conversation beside a wooden awning market stall filled with terracotta clay jars and woven "
            "baskets in a cobblestone town square."
        ),
    },
    {
        "id": "p07_astronaut_ood_cream",
        "label": "P7: 1960s Astronaut (#F2EDE4)",
        "height": 1024,
        "width": 1024,
        "control_image": None,
        "prompt": (
            "BTIMELINE2D. Full-body front view of a 1960s astronaut standing upright in a bulky white spacesuit "
            "with chest control pack, dark gloves, and heavy boots, holding a round tinted visor helmet tucked "
            "under one arm, on a flat solid warm cream background."
        ),
    },
    {
        "id": "p08_naval_captain_ref_edit",
        "label": "P8: Captain Ref Edit (#F2EDE4)",
        "height": 1024,
        "width": 1024,
        "control_image": "/content/work/dataset/base_row_8/gemini_bbc13d7d17b2f321__r1_c08.png",
        "prompt": (
            "BTIMELINE2D. Full-body front view of the same light-skinned naval captain from the reference image "
            "with grey side hair, brown mustache, navy peaked cap with gold badge, and double-breasted navy jacket "
            "with gold buttons, seated on a wooden shipping crate and waving happily with one raised hand, "
            "on a flat solid warm cream background."
        ),
    },
]


def lint_validation_prompts() -> None:
    for item in VALIDATION_PROMPTS:
        p = item["prompt"]
        assert p.startswith(TRIGGER_PREFIX), f"{item['id']} missing trigger prefix"
        body = p[len(TRIGGER_PREFIX) :]
        leaks = [term for term, rx in STYLE_LEAK_RES if rx.search(body)]
        assert not leaks, f"{item['id']} contains forbidden style-leak term(s): {leaks}"
        assert "\n" not in p and "\r" not in p, f"{item['id']} has newline"
        assert p.endswith("."), f"{item['id']} missing trailing period"


def _to_source_lines(text: str) -> list[str]:
    stripped = text.strip("\n") + "\n"
    return stripped.splitlines(keepends=True)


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


HEADER_MD = """# `BTIMELINE2D.` LoRA Training — `FLUX.2-klein-base-4B` (Google Colab Pro A100 / G4 + High-RAM)

Zero-compromise **pure native `bf16`** LoRA training notebook using **`kohya-ss/musubi-tuner`** on the locked **400-pair** (`584` weighted samples/epoch) `BTIMELINE2D.` dataset.

- **Precision:** Pure unquantized `bf16` DiT (ZERO FP8) + full-precision `adamw`
- **Architecture:** `FLUX.2-klein-base-4B` (`network_dim=32`, `network_alpha=16`, `flux2_shift`)
- **Schedule:** Effective batch size `4` (`146` steps/epoch × `16` epochs = **`2,336` steps**), checkpoints every `2` epochs (`8` LoRAs: ep `2..16`)
- **Safety:** Strict `>= 38 GB` VRAM guard, SHA-256 verified unpack & live Google Drive checkpoint sync, dual-model 8-prompt validation grids (`Base 50-step` + `Distilled 4-step`), safe `AUTO_DISCONNECT`."""


CELL_1_CODE = r'''# ==============================================================================
# CELL 1 — Strict Hardware Guard, Google Drive Mount & Dataset Unpack
# ==============================================================================
import hashlib
import json
import os
import platform
import shutil
import subprocess
import time
import zipfile
from pathlib import Path

# ---- User Configuration ----
DRIVE_ROOT = "/content/drive/MyDrive/btimeline2d_lora"
DATASET_ZIP = f"{DRIVE_ROOT}/btimeline2d_flux2_klein_4b_dataset_v1.zip"
RUN_NAME = "btimeline2d_flux2_klein_4b_v1"
AUTO_DISCONNECT = True
STRICT_HIGH_VRAM_GUARD = True
OPTIONAL_HF_TOKEN = ""   # Only needed if VAE fallback to gated FLUX.2-dev is triggered
RESUME_STATE_DIR = ""    # Optional path to saved state dir for crash resume
# ----------------------------

RUN_START_TIME = time.time()

# 1. Mount Google Drive
from google.colab import drive
drive.mount("/content/drive", force_remount=False)

# 2. Verify GPU VRAM & System RAM
def query_gpu_info():
    out = subprocess.check_output(
        ["nvidia-smi", "--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"],
        text=True,
    ).strip()
    first = out.splitlines()[0]
    name, mem_mib, driver = [x.strip() for x in first.split(",")]
    return name, float(mem_mib) / 1024.0, driver

def query_sys_ram_gb():
    with open("/proc/meminfo", "r", encoding="utf-8") as f:
        for line in f:
            if line.startswith("MemTotal:"):
                kb = int(line.split()[1])
                return kb / (1024.0 * 1024.0)
    return 0.0

GPU_NAME, VRAM_GB, DRIVER_VER = query_gpu_info()
SYS_RAM_GB = query_sys_ram_gb()
disk_free_gb = shutil.disk_usage("/content").free / (1024 ** 3)

print(f"GPU:        {GPU_NAME} ({VRAM_GB:.1f} GiB VRAM, driver {DRIVER_VER})")
print(f"System RAM: {SYS_RAM_GB:.1f} GiB | Local /content free: {disk_free_gb:.1f} GiB")
print(f"Python:     {platform.python_version()}")

if STRICT_HIGH_VRAM_GUARD and VRAM_GB < 38.0:
    raise RuntimeError(
        f"ZERO-COMPROMISE VRAM GUARD TRIPPED: Detected {GPU_NAME} with {VRAM_GB:.1f} GiB VRAM (< 38 GiB). "
        "Reconnect a Colab Pro A100 (40/80GB) or G4 (96GB) High-RAM runtime instead of degrading to FP8."
    )

# Auto-select batch profile keeping effective batch size == 4 identically
if VRAM_GB >= 70.0:
    BATCH_SIZE = 4
    GRAD_ACCUM = 1
    USE_GRAD_CHECKPOINTING = False
    PROFILE_LABEL = "High-VRAM (70GB+): bs=4, ga=1, gc=off"
else:
    BATCH_SIZE = 2
    GRAD_ACCUM = 2
    USE_GRAD_CHECKPOINTING = True
    PROFILE_LABEL = "A100-40GB (38-69GB): bs=2, ga=2, gc=on"

print(f"Batch Profile: {PROFILE_LABEL}  (effective batch = {BATCH_SIZE * GRAD_ACCUM})")
assert BATCH_SIZE * GRAD_ACCUM == 4

# 3. Create local NVMe & Drive output directories
WORK_ROOT = Path("/content/work")
DATASET_DIR = WORK_ROOT / "dataset"
CACHE_DIR = WORK_ROOT / "cache"
MODELS_DIR = WORK_ROOT / "models"
OUTPUT_DIR = WORK_ROOT / "output"
SAMPLES_DIR = WORK_ROOT / "samples"
DRIVE_OUT_DIR = Path(DRIVE_ROOT) / "outputs" / RUN_NAME
DRIVE_CKPT_DIR = DRIVE_OUT_DIR / "checkpoints"
DRIVE_SAMPLES_DIR = DRIVE_OUT_DIR / "samples"

for d in (WORK_ROOT, CACHE_DIR, MODELS_DIR, OUTPUT_DIR, SAMPLES_DIR, DRIVE_OUT_DIR, DRIVE_CKPT_DIR, DRIVE_SAMPLES_DIR):
    d.mkdir(parents=True, exist_ok=True)

# 4. Unpack dataset zip to fast local NVMe
zip_path = Path(DATASET_ZIP)
if not zip_path.is_file():
    raise FileNotFoundError(
        f"Dataset archive not found at {zip_path}. Upload btimeline2d_flux2_klein_4b_dataset_v1.zip to {DRIVE_ROOT}/ first."
    )

if DATASET_DIR.exists():
    shutil.rmtree(DATASET_DIR)
DATASET_DIR.mkdir(parents=True, exist_ok=True)

print(f"Unpacking {zip_path} ({zip_path.stat().st_size / (1024**2):.2f} MiB) -> {DATASET_DIR} ...")
with zipfile.ZipFile(zip_path, "r") as zf:
    zf.extractall(DATASET_DIR)

# 5. Verify all 400 PNG + 400 TXT SHA-256 hashes against manifest.json
def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

MANIFEST = json.loads((DATASET_DIR / "manifest.json").read_text(encoding="utf-8"))
assert MANIFEST["total_unique_pairs"] == 400, f"Unexpected pair count: {MANIFEST['total_unique_pairs']}"
assert len(MANIFEST["files"]) == 400

bad_hashes = []
for rec in MANIFEST["files"]:
    for rel_key, sha_key in (("png_relpath", "png_sha256"), ("txt_relpath", "txt_sha256")):
        fp = DATASET_DIR / rec[rel_key]
        if not fp.is_file() or sha256_file(fp) != rec[sha_key]:
            bad_hashes.append(rec[rel_key])

if bad_hashes:
    raise RuntimeError(f"SHA-256 verification failed on {len(bad_hashes)} files: {bad_hashes[:10]}")

REF_CROP_PATH = str(DATASET_DIR / MANIFEST["reference_crop"])
assert Path(REF_CROP_PATH).is_file(), f"Missing reference crop: {REF_CROP_PATH}"

EXPECTED_TOTAL_PAIRS = MANIFEST["total_unique_pairs"]
EXPECTED_WEIGHTED_SAMPLES = MANIFEST["effective_weighted_samples_per_epoch"]
TRAIN_EPOCHS = int(MANIFEST.get("train_epochs", 16))
STEPS_PER_EPOCH = EXPECTED_WEIGHTED_SAMPLES // (BATCH_SIZE * GRAD_ACCUM)
TOTAL_TRAIN_STEPS = STEPS_PER_EPOCH * TRAIN_EPOCHS

print(f"[CELL 1 OK] Verified 400/400 PNG + 400/400 TXT SHA-256 hashes.")
print(f"  Weighted samples/epoch: {EXPECTED_WEIGHTED_SAMPLES} | Steps/epoch: {STEPS_PER_EPOCH} | Total ({TRAIN_EPOCHS} ep): {TOTAL_TRAIN_STEPS}")
print(f"  Ref crop: {REF_CROP_PATH}")
print(f"  Drive output dir: {DRIVE_OUT_DIR}")'''


CELL_2_CODE = r'''# ==============================================================================
# CELL 2 — Install kohya-ss/musubi-tuner & Introspect Verified CLI Flags
# ==============================================================================
import os
import re
import subprocess
import sys
import tomllib
from pathlib import Path

MUSUBI_DIR = Path("/content/work/musubi-tuner")
if not (MUSUBI_DIR / ".git").is_dir():
    subprocess.run(
        ["git", "clone", "--depth", "1", "https://github.com/kohya-ss/musubi-tuner.git", str(MUSUBI_DIR)],
        check=True,
    )
else:
    print(f"musubi-tuner already cloned at {MUSUBI_DIR}")

# Record Colab's preinstalled CUDA PyTorch version so we don't accidentally downgrade it
import torch
print(f"Preinstalled PyTorch: {torch.__version__} | CUDA available: {torch.cuda.is_available()} | BF16: {torch.cuda.is_bf16_supported()}")
assert torch.cuda.is_available() and torch.cuda.is_bf16_supported(), "CUDA + BF16 support required!"

# Dynamically parse upstream pyproject.toml dependencies (excluding ONLY torch/torchvision/torchaudio)
def _norm_pkg_name(spec: str) -> str:
    return re.split(r"[=<>!~;\[ ]", spec.strip(), maxsplit=1)[0].lower().replace("_", "-")

_SKIP_PKGS = {"torch", "torchvision", "torchaudio"}
_pyproject = tomllib.loads((MUSUBI_DIR / "pyproject.toml").read_text(encoding="utf-8"))
deps = []
_seen_pkgs = set()
for _raw_spec in _pyproject["project"]["dependencies"]:
    _pkg = _norm_pkg_name(_raw_spec)
    if _pkg in _SKIP_PKGS:
        continue
    deps.append(_raw_spec)
    _seen_pkgs.add(_pkg)
for _extra_pkg in ("bitsandbytes", "tensorboard"):
    if _extra_pkg not in _seen_pkgs:
        deps.append(_extra_pkg)

print(f"Installing {len(deps)} dependencies from pyproject.toml (preserving preinstalled CUDA torch/torchvision/torchaudio):")
for _d in deps:
    print(f"  - {_d}")
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-e", str(MUSUBI_DIR), "--no-deps"], check=True)
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "--upgrade-strategy", "only-if-needed", *deps], check=True)

# Surgical idempotent fix for verified upstream double-LoRA-merge bug in flux_2_generate_image.py
# (load_dit_model already merges LoRA inside load_flow_model / lycoris branch; process_batch_prompts merges a 2nd time!)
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
        print("  [PATCHED UPSTREAM BUG] Prevented 2x double LoRA merge in process_batch_prompts (exact 1.0x merge preserved).")
    else:
        print("  [PATCH WARN] Could not locate exact duplicate merge_lora_weights block; upstream may have fixed it.")

# Add src/ to sys.path so load_ae() smoke test works cleanly in Cell 3
MUSUBI_SRC = str(MUSUBI_DIR / "src")
if MUSUBI_SRC not in sys.path:
    sys.path.insert(0, MUSUBI_SRC)

# Run --help checks on all 4 FLUX.2 scripts & capture verified CLI capabilities
SCRIPTS_DIR = MUSUBI_DIR / "src" / "musubi_tuner"
SCRIPT_PATHS = {
    "cache_latents": SCRIPTS_DIR / "flux_2_cache_latents.py",
    "cache_te": SCRIPTS_DIR / "flux_2_cache_text_encoder_outputs.py",
    "train": SCRIPTS_DIR / "flux_2_train_network.py",
    "gen": SCRIPTS_DIR / "flux_2_generate_image.py",
}

HELP_TEXTS = {}
env = os.environ.copy()
env["PYTHONPATH"] = MUSUBI_SRC + (":" + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
for key, sp in SCRIPT_PATHS.items():
    assert sp.is_file(), f"Missing expected musubi-tuner script: {sp}"
    res = subprocess.run([sys.executable, str(sp), "--help"], capture_output=True, text=True, env=env)
    if res.returncode != 0:
        raise RuntimeError(f"--help failed for {sp.name}:\n{res.stderr}\n{res.stdout}")
    HELP_TEXTS[key] = res.stdout + "\n" + res.stderr
    print(f"  [CLI OK] {sp.name}")

def _pick_model_version(help_str: str, candidates: tuple[str, ...]) -> str:
    for cand in candidates:
        if re.search(rf"(?<![a-zA-Z0-9._-]){re.escape(cand)}(?![a-zA-Z0-9._-])", help_str):
            return cand
    return candidates[0]

train_help = HELP_TEXTS["train"]
gen_help = HELP_TEXTS["gen"]

# Inspect flux_2_generate_image.py source (+ any imported prompt-line helper module)
gen_src = SCRIPT_PATHS["gen"].read_text(encoding="utf-8")
parser_src = gen_src
for mod_match in re.findall(r"from\s+(musubi_tuner\.[a-zA-Z0-9_.]+)\s+import\s+[^\n]*prompt", gen_src):
    mod_file = MUSUBI_DIR / "src" / Path(*mod_match.split(".")).with_suffix(".py")
    if mod_file.is_file():
        parser_src += "\n" + mod_file.read_text(encoding="utf-8")
for mod_match in re.findall(r"import\s+(musubi_tuner\.[a-zA-Z0-9_.]+)", gen_src):
    if "prompt" in mod_match or "generate" in mod_match:
        mod_file = MUSUBI_DIR / "src" / Path(*mod_match.split(".")).with_suffix(".py")
        if mod_file.is_file():
            parser_src += "\n" + mod_file.read_text(encoding="utf-8")

# Narrow down to prompt-line / from_file parsing section when looking for inline --ci / --control_image_path
def _detect_line_ci_flag(src: str) -> str:
    sections = []
    for kw in ("def parse_prompt_line", "def process_prompt", "from_file", "split(\"--"):
        idx = src.find(kw)
        if idx != -1:
            sections.append(src[max(0, idx - 200) : idx + 2500])
    hay = "\n".join(sections) if sections else ""
    if re.search(r"""option\s*==\s*['"]ci['"]|['"]--ci['"]|startswith\(\s*['"]--ci""", hay):
        return "--ci"
    if re.search(r"""(?<!add_argument\()(?<!parser\.add_argument\()['"]--control_image_path['"]""", hay):
        if "parse_prompt_line" in hay or "prompt_dict" in hay:
            return "--control_image_path"
    return ""

MUSUBI_CAPS = {
    "model_version_base": _pick_model_version(train_help, ("klein-base-4b", "flux.2-klein-base-4b")),
    "model_version_distilled": _pick_model_version(gen_help, ("klein-4b", "flux.2-klein-4b")),
    "has_caption_dropout_cli": "--caption_dropout_rate" in train_help,
    "has_save_last_n_epochs_state": "--save_last_n_epochs_state" in train_help,
    "has_save_state": "--save_state" in train_help,
    "has_resume": "--resume" in train_help,
    "has_weighting_scheme": "--weighting_scheme" in train_help,
    "train_attn_flag": "--sdpa" if "--sdpa" in train_help else ("--attn_mode" if "--attn_mode" in train_help else ""),
    "gen_attn_flag": "--sdpa" if "--sdpa" in gen_help else ("--attn_mode" if "--attn_mode" in gen_help else ""),
    "gen_guidance_flag": (
        "--guidance_scale"
        if "--guidance_scale" in gen_help
        else ("--embedded_cfg_scale" if "--embedded_cfg_scale" in gen_help else "")
    ),
    "gen_has_output_type": "--output_type" in gen_help,
    "gen_has_control_image": "--control_image_path" in gen_help,
    "gen_has_from_file": "--from_file" in gen_help,
    "gen_line_wh": bool(
        re.search(r"""option\s*==\s*['"]w['"]""", parser_src)
        and re.search(r"""option\s*==\s*['"]h['"]""", parser_src)
    ) or ("--w" in gen_help and "--h" in gen_help),
    "gen_line_seed": bool(re.search(r"""option\s*==\s*['"]d['"]""", parser_src)) or ("--d " in gen_help),
    "gen_line_steps": bool(re.search(r"""option\s*==\s*['"]s['"]""", parser_src)) or ("--s " in gen_help),
    "gen_line_guidance": bool(re.search(r"""option\s*==\s*['"]g['"]""", parser_src)) or ("--g " in gen_help),
    "gen_line_ci_flag": _detect_line_ci_flag(parser_src),
}

# Print git commit & capabilities
git_rev = subprocess.check_output(["git", "-C", str(MUSUBI_DIR), "rev-parse", "--short", "HEAD"], text=True).strip()
print(f"\n[CELL 2 OK] musubi-tuner @ {git_rev}")
for k, v in MUSUBI_CAPS.items():
    print(f"  {k}: {v}")
assert MUSUBI_CAPS["gen_has_control_image"], "Expected --control_image_path in flux_2_generate_image.py!"'''


CELL_3_CODE = r'''# ==============================================================================
# CELL 3 — Download Ungated Apache 2.0 Weights to Local NVMe + VAE load_ae() Test
# ==============================================================================
import gc
import inspect
import re
from pathlib import Path
from huggingface_hub import HfApi, hf_hub_download, snapshot_download

MODELS_DIR = Path("/content/work/models")
MODELS_DIR.mkdir(parents=True, exist_ok=True)
api = HfApi()

# Optional HF token (only used if gated VAE fallback is needed)
HF_TOKEN = OPTIONAL_HF_TOKEN.strip() if OPTIONAL_HF_TOKEN else ""
if not HF_TOKEN:
    try:
        from google.colab import userdata
        HF_TOKEN = (userdata.get("HF_TOKEN") or "").strip()
    except Exception:
        HF_TOKEN = ""

def find_repo_file(repo_id: str, pattern: str, exclude: tuple[str, ...] = (), root_only: bool = True) -> str:
    files = api.list_repo_files(repo_id=repo_id)
    rx = re.compile(pattern, re.IGNORECASE)
    matches = []
    for f in files:
        if root_only and "/" in f:
            continue
        low = f.lower()
        if any(ex.lower() in low for ex in exclude):
            continue
        if rx.search(f):
            matches.append(f)
    if not matches:
        raise FileNotFoundError(
            f"No file matching /{pattern}/ (exclude={exclude}) found in {repo_id}. "
            f"Safetensors present: {[x for x in files if x.endswith('.safetensors')][:20]}"
        )
    matches.sort()
    return matches[0]

# 1. Base DiT: black-forest-labs/FLUX.2-klein-base-4B
_DL_KW = {"local_dir_use_symlinks": False} if "local_dir_use_symlinks" in inspect.signature(hf_hub_download).parameters else {}
_SNAP_KW = {"local_dir_use_symlinks": False} if "local_dir_use_symlinks" in inspect.signature(snapshot_download).parameters else {}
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

# 2. Distilled DiT (for Cell 7 4-step parity grid): black-forest-labs/FLUX.2-klein-4B
DISTILLED_REPO = "black-forest-labs/FLUX.2-klein-4B"
distilled_dit_file = find_repo_file(DISTILLED_REPO, r"^flux.*klein.*4b.*\.safetensors$", exclude=("base", "fp8", "gguf"))
print(f"Downloading Distilled DiT: {DISTILLED_REPO} / {distilled_dit_file}")
DIT_DISTILLED_PATH = hf_hub_download(
    repo_id=DISTILLED_REPO,
    filename=distilled_dit_file,
    local_dir=str(MODELS_DIR / "dit_distilled"),
    **_DL_KW,
)
print(f"  -> {DIT_DISTILLED_PATH} ({Path(DIT_DISTILLED_PATH).stat().st_size / (1024**3):.2f} GiB)")

# 3. Qwen3-4B Text Encoder (+ tokenizer/configs) from Base repo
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
    raise FileNotFoundError(f"No text_encoder/*.safetensors downloaded under {TE_DIR / 'text_encoder'}")
shard1 = [p for p in te_shards if "00001-of-" in p.name]
TEXT_ENCODER_PATH = str(shard1[0] if shard1 else te_shards[0])
print(f"  -> Found {len(te_shards)} shard(s); using --text_encoder {TEXT_ENCODER_PATH}")

# 4. BFL-format FLUX.2 VAE + immediate load_ae() smoke test
def smoke_test_vae_load(vae_path: str) -> None:
    import torch
    from musubi_tuner.flux_2 import flux2_utils
    load_fn = getattr(flux2_utils, "load_ae", None)
    if load_fn is None:
        raise AttributeError("musubi_tuner.flux_2.flux2_utils.load_ae not found!")
    sig = inspect.signature(load_fn)
    print(f"  Testing load_ae{sig} on {vae_path} ...")
    # Exact verified upstream signature: load_ae(ckpt_path, dtype, device, disable_mmap=False)
    ae = load_fn(vae_path, dtype=torch.float32, device="cpu", disable_mmap=True)
    del ae
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    print("  [VAE SMOKE TEST PASS] load_ae() succeeded cleanly!")

VAE_PATH = None
vae_candidates = [
    ("Comfy-Org/Flux-2-Klein-4B", "split_files/vae/flux2-vae.safetensors", None),
    ("Comfy-Org/MOSS-Image", "vae/flux2-vae.safetensors", None),
    ("Comfy-Org/Flux-2-Dev", "split_files/vae/flux2-vae.safetensors", None),
]
last_vae_err = None
for v_repo, v_file, v_tok in vae_candidates:
    try:
        print(f"Trying ungated VAE: {v_repo} / {v_file}")
        cand_path = hf_hub_download(
            repo_id=v_repo,
            filename=v_file,
            local_dir=str(MODELS_DIR / "vae"),
            token=v_tok,
            **_DL_KW,
        )
        smoke_test_vae_load(cand_path)
        VAE_PATH = cand_path
        break
    except Exception as exc:
        last_vae_err = exc
        print(f"  [VAE Candidate Failed] {v_repo}/{v_file}: {exc}")

if VAE_PATH is None:
    if HF_TOKEN:
        print("Falling back to gated black-forest-labs/FLUX.2-dev / ae.safetensors using HF token ...")
        cand_path = hf_hub_download(
            repo_id="black-forest-labs/FLUX.2-dev",
            filename="ae.safetensors",
            local_dir=str(MODELS_DIR / "vae_bfl"),
            token=HF_TOKEN,
            **_DL_KW,
        )
        smoke_test_vae_load(cand_path)
        VAE_PATH = cand_path
    else:
        raise RuntimeError(
            f"All ungated VAE candidates failed (last error: {last_vae_err}). "
            "Set OPTIONAL_HF_TOKEN in Cell 1 (or Colab Secret HF_TOKEN) with accepted access to "
            "black-forest-labs/FLUX.2-dev and re-run Cell 3."
        )

print("\n[CELL 3 OK] All weights downloaded & verified on local NVMe:")
print(f"  DIT_BASE:      {DIT_BASE_PATH}")
print(f"  DIT_DISTILLED: {DIT_DISTILLED_PATH}")
print(f"  TEXT_ENCODER:  {TEXT_ENCODER_PATH}")
print(f"  VAE:           {VAE_PATH}")'''


CELL_4_CODE = r'''# ==============================================================================
# CELL 4 — Write Active dataset_config.toml & Run Two-Stage Disk Pre-Caching
# ==============================================================================
import gc
import os
import subprocess
import sys
import torch
from pathlib import Path

DATASET_CONFIG_PATH = Path("/content/work/dataset_config.toml")
CACHE_DIR = Path("/content/work/cache")
REPEAT_ORDER = [
    ("env_2x2_painted", 4),
    ("grid_3x2_framing", 3),
    ("grid_4x2_isolated", 2),
    ("base_row_8", 1),
    ("dynamic_pairs_14", 1),
]

# ConfigSanitizer uses a strict voluptuous.Schema — only emit verified upstream keys (no caption_dropout_rate).
toml_lines = [
    "[general]",
    "resolution = [1024, 1024]",
    'caption_extension = ".txt"',
    f"batch_size = {BATCH_SIZE}",
    "enable_bucket = true",
    "bucket_no_upscale = true",
    "",
]
for folder, repeats in REPEAT_ORDER:
    (CACHE_DIR / folder).mkdir(parents=True, exist_ok=True)
    toml_lines.extend([
        "[[datasets]]",
        f'image_directory = "/content/work/dataset/{folder}"',
        f'cache_directory = "/content/work/cache/{folder}"',
        f"num_repeats = {repeats}",
        "",
    ])

DATASET_CONFIG_PATH.write_text("\n".join(toml_lines), encoding="utf-8")
print(f"Wrote active {DATASET_CONFIG_PATH} (batch_size={BATCH_SIZE}):")
print(DATASET_CONFIG_PATH.read_text(encoding="utf-8"))

env = os.environ.copy()
env["PYTHONPATH"] = str(MUSUBI_DIR / "src") + (":" + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")

# Stage 1: Cache VAE Latents (snapshot before/after — suffix-agnostic verification)
pre_files = set(CACHE_DIR.rglob("*.safetensors"))
print(f"\n--- Caching VAE Latents (flux_2_cache_latents.py) [pre-existing cache files: {len(pre_files)}] ---")
cmd_lat = [
    sys.executable,
    str(SCRIPT_PATHS["cache_latents"]),
    "--dataset_config", str(DATASET_CONFIG_PATH),
    "--vae", str(VAE_PATH),
    "--model_version", MUSUBI_CAPS["model_version_base"],
]
subprocess.run(cmd_lat, check=True, env=env)

lat_files = set(CACHE_DIR.rglob("*.safetensors"))
print(f"Latent cache snapshot: {len(lat_files)} file(s)")
if len(lat_files) != 400:
    sample_names = [p.name for p in sorted(lat_files)[:10]]
    raise RuntimeError(
        f"Expected exactly 400 latent cache files after flux_2_cache_latents.py, got {len(lat_files)}. "
        f"Sample filenames: {sample_names}"
    )

gc.collect()
torch.cuda.empty_cache()

# Stage 2: Cache Qwen3-4B Text Encoder Outputs
print("\n--- Caching Text Encoder Outputs (flux_2_cache_text_encoder_outputs.py) ---")
cmd_te = [
    sys.executable,
    str(SCRIPT_PATHS["cache_te"]),
    "--dataset_config", str(DATASET_CONFIG_PATH),
    "--text_encoder", str(TEXT_ENCODER_PATH),
    "--model_version", MUSUBI_CAPS["model_version_base"],
    "--batch_size", "16",
]
subprocess.run(cmd_te, check=True, env=env)

gc.collect()
torch.cuda.empty_cache()

# Suffix-agnostic delta check: new TE files == all_files - lat_files
all_files = set(CACHE_DIR.rglob("*.safetensors"))
new_te_files = all_files - lat_files

print(f"\nCache counts (suffix-agnostic): latent={len(lat_files)} | new_te={len(new_te_files)} | total={len(all_files)}")
if len(new_te_files) != 400 or len(all_files) != 800:
    sample_te = [p.name for p in sorted(new_te_files)[:10]]
    raise RuntimeError(
        f"Expected 400 new TE cache files (800 total), got new_te={len(new_te_files)}, total={len(all_files)}. "
        f"Sample TE filenames: {sample_te}"
    )

print("[CELL 4 OK] Pre-caching complete (400 latents + 400 Qwen3-4B TE caches verified suffix-agnostically on local NVMe).")'''


CELL_5_CODE = r'''# ==============================================================================
# CELL 5 — 10-Step Preflight Smoke Test (Pure bf16, Zero-NaN / Speed / VRAM Gate)
# ==============================================================================
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

SMOKE_DIR = Path("/content/work/smoke_out")
if SMOKE_DIR.exists():
    shutil.rmtree(SMOKE_DIR)
SMOKE_DIR.mkdir(parents=True, exist_ok=True)

def build_train_cmd(output_dir: Path, max_steps: int | None, grad_ckpt: bool, resume_dir: str = "") -> list[str]:
    cmd = [
        "accelerate", "launch",
        "--num_cpu_threads_per_process", "2",
        "--mixed_precision", "bf16",
        str(SCRIPT_PATHS["train"]),
        "--model_version", MUSUBI_CAPS["model_version_base"],
        "--dit", str(DIT_BASE_PATH),
        "--vae", str(VAE_PATH),
        "--text_encoder", str(TEXT_ENCODER_PATH),
        "--dataset_config", str(DATASET_CONFIG_PATH),
        "--network_module", "networks.lora_flux_2",
        "--network_dim", "32",
        "--network_alpha", "16",
        "--mixed_precision", "bf16",
        "--optimizer_type", "adamw",
        "--learning_rate", "1e-4",
        "--lr_scheduler", "cosine",
        "--lr_warmup_steps", "100" if max_steps is None else "2",
        "--max_grad_norm", "1.0",
        "--timestep_sampling", "flux2_shift",
        "--gradient_accumulation_steps", str(GRAD_ACCUM),
        "--output_dir", str(output_dir),
        "--output_name", RUN_NAME,
        "--seed", "42",
    ]
    if MUSUBI_CAPS["has_weighting_scheme"]:
        cmd.extend(["--weighting_scheme", "none"])
    if MUSUBI_CAPS["train_attn_flag"] == "--sdpa":
        cmd.append("--sdpa")
    elif MUSUBI_CAPS["train_attn_flag"] == "--attn_mode":
        cmd.extend(["--attn_mode", "sdpa"])
    if MUSUBI_CAPS["has_caption_dropout_cli"]:
        cmd.extend(["--caption_dropout_rate", "0.05"])
    if grad_ckpt:
        cmd.append("--gradient_checkpointing")

    if max_steps is not None:
        cmd.extend(["--max_train_steps", str(max_steps)])
    else:
        cmd.extend(["--max_train_epochs", str(TRAIN_EPOCHS), "--save_every_n_epochs", "2"])
        if MUSUBI_CAPS["has_save_state"]:
            cmd.append("--save_state")
        if MUSUBI_CAPS["has_save_last_n_epochs_state"]:
            cmd.extend(["--save_last_n_epochs_state", "2"])
        if resume_dir and MUSUBI_CAPS["has_resume"]:
            cmd.extend(["--resume", resume_dir])
    return cmd

def run_smoke(grad_ckpt: bool):
    peak_mib = [0.0]
    stop_mon = threading.Event()
    def monitor_vram():
        while not stop_mon.is_set():
            try:
                out = subprocess.check_output(
                    ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                    text=True,
                ).strip().splitlines()[0]
                peak_mib[0] = max(peak_mib[0], float(out))
            except Exception:
                pass
            stop_mon.wait(0.5)

    mon = threading.Thread(target=monitor_vram, daemon=True)
    mon.start()
    env = os.environ.copy()
    env["PYTHONPATH"] = str(MUSUBI_DIR / "src") + (":" + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
    cmd = build_train_cmd(SMOKE_DIR, max_steps=10, grad_ckpt=grad_ckpt)
    print(f"Running 10-step pure-bf16 smoke test (gradient_checkpointing={grad_ckpt}) ...")
    t0 = time.time()
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env, bufsize=1)
    lines = []
    for line in proc.stdout:
        print(line, end="")
        lines.append(line)
    rc = proc.wait()
    elapsed = time.time() - t0
    stop_mon.set()
    mon.join(timeout=2)
    return rc, "".join(lines), elapsed, peak_mib[0] / 1024.0

smoke_rc, smoke_log, smoke_elapsed, smoke_peak_gb = run_smoke(USE_GRAD_CHECKPOINTING)
if smoke_rc != 0 and not USE_GRAD_CHECKPOINTING and "out of memory" in smoke_log.lower():
    print("\n[SMOKE] OOM without gradient_checkpointing on 70GB+ GPU — retrying with --gradient_checkpointing ON ...")
    USE_GRAD_CHECKPOINTING = True
    shutil.rmtree(SMOKE_DIR, ignore_errors=True)
    SMOKE_DIR.mkdir(parents=True, exist_ok=True)
    smoke_rc, smoke_log, smoke_elapsed, smoke_peak_gb = run_smoke(True)

if smoke_rc != 0:
    raise RuntimeError(f"10-step smoke test FAILED (rc={smoke_rc}). Check logs above before launching full run.")

# Parse loss values and guard against NaN/Inf
loss_matches = re.findall(r"(?:avr_loss|loss)[=:\s]+([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|nan|inf|-inf)", smoke_log, re.IGNORECASE)
bad_losses = [x for x in loss_matches if x.lower() in ("nan", "inf", "-inf")]
if bad_losses:
    raise RuntimeError(f"NaN/Inf loss detected in smoke test: {bad_losses}")

# Estimate pure steady-state sec/step (prefer tqdm s/it or it/s if present)
s_per_it = re.findall(r"(\d+\.\d+)\s*s/it", smoke_log)
it_per_s = re.findall(r"(\d+\.\d+)\s*it/s", smoke_log)
if s_per_it:
    SEC_PER_STEP = float(s_per_it[-1])
elif it_per_s:
    SEC_PER_STEP = 1.0 / max(1e-6, float(it_per_s[-1]))
else:
    SEC_PER_STEP = max(0.1, smoke_elapsed / 10.0)

EST_TRAIN_MIN = (SEC_PER_STEP * TOTAL_TRAIN_STEPS) / 60.0
print(f"\n[CELL 5 OK] 10-step smoke test PASSED!")
print(f"  Zero NaN/Inf losses (parsed {len(loss_matches)} loss samples)")
print(f"  gradient_checkpointing: {USE_GRAD_CHECKPOINTING}")
print(f"  Peak VRAM:              {smoke_peak_gb:.2f} / {VRAM_GB:.1f} GiB")
print(f"  Measured speed:         {SEC_PER_STEP:.2f} sec/step")
print(f"  Est. {TRAIN_EPOCHS} epochs ({TOTAL_TRAIN_STEPS} steps): {EST_TRAIN_MIN:.1f} min ({EST_TRAIN_MIN / 60.0:.2f} hr)")

# Clean up temporary smoke output dir
shutil.rmtree(SMOKE_DIR, ignore_errors=True)'''


CELL_6_CODE = r'''# ==============================================================================
# CELL 6 — Full Pure-bf16 Training Run (16 Epochs) + Live Drive Sync Watcher
# ==============================================================================
import hashlib
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

def sync_checkpoint_to_drive(src: Path, dst_dir: Path) -> bool:
    dst = dst_dir / src.name
    src_sha = _sha256(src)
    if dst.is_file() and dst.stat().st_size == src.stat().st_size and _sha256(dst) == src_sha:
        return False
    tmp = dst_dir / f".{src.name}.tmp"
    shutil.copyfile(src, tmp)
    tmp.replace(dst)
    dst_sha = _sha256(dst)
    if dst_sha != src_sha:
        raise RuntimeError(f"Drive SHA-256 mismatch while syncing {src.name}!")
    print(f"\n[DRIVE SYNC] {src.name} ({src.stat().st_size / (1024**2):.1f} MiB) verified sha256={src_sha[:12]}...")
    return True

def prune_local_states(out_dir: Path, keep: int = 2) -> None:
    state_dirs = sorted(
        (p for p in out_dir.iterdir() if p.is_dir() and "-state" in p.name),
        key=lambda p: p.stat().st_mtime,
    )
    for old in state_dirs[:-keep]:
        shutil.rmtree(old, ignore_errors=True)

stop_watcher = threading.Event()
synced_sizes: dict[str, int] = {}

def watcher_loop():
    while not stop_watcher.is_set():
        try:
            for p in sorted(OUTPUT_DIR.glob("*.safetensors")):
                s1 = p.stat().st_size
                if s1 == 0:
                    continue
                if synced_sizes.get(p.name) == s1:
                    continue
                time.sleep(2.0)
                if not p.is_file() or p.stat().st_size != s1:
                    continue
                sync_checkpoint_to_drive(p, DRIVE_CKPT_DIR)
                synced_sizes[p.name] = s1
            if not MUSUBI_CAPS["has_save_last_n_epochs_state"]:
                prune_local_states(OUTPUT_DIR, keep=2)
        except Exception as exc:
            print(f"\n[WATCHER WARN] {exc}")
        stop_watcher.wait(15.0)

watcher_thread = threading.Thread(target=watcher_loop, daemon=True)
watcher_thread.start()

train_cmd = build_train_cmd(
    OUTPUT_DIR,
    max_steps=None,
    grad_ckpt=USE_GRAD_CHECKPOINTING,
    resume_dir=RESUME_STATE_DIR.strip(),
)
print("Launching full pure-bf16 training command:")
print(" ", " ".join(train_cmd))

TRAIN_T0 = time.time()
env = os.environ.copy()
env["PYTHONPATH"] = str(MUSUBI_DIR / "src") + (":" + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
proc = subprocess.Popen(train_cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env, bufsize=1)
train_log_path = OUTPUT_DIR / "train_log.txt"
with open(train_log_path, "w", encoding="utf-8") as lf:
    for line in proc.stdout:
        print(line, end="")
        lf.write(line)
train_rc = proc.wait()
TRAIN_ELAPSED_SEC = time.time() - TRAIN_T0

# Stop watcher & perform final synchronous sweep of all .safetensors checkpoints
stop_watcher.set()
watcher_thread.join(timeout=10)

if train_rc != 0:
    raise RuntimeError(f"Training exited with rc={train_rc}. Check {train_log_path} and Drive checkpoints synced so far.")

final_ckpts = sorted(OUTPUT_DIR.glob("*.safetensors"))
for ck in final_ckpts:
    sync_checkpoint_to_drive(ck, DRIVE_CKPT_DIR)
shutil.copyfile(train_log_path, DRIVE_OUT_DIR / "train_log.txt")
os.sync()

print(f"\n[CELL 6 OK] Training complete in {TRAIN_ELAPSED_SEC / 60.0:.2f} min ({len(final_ckpts)} checkpoints synced to Drive):")
for ck in final_ckpts:
    print(f"  - {ck.name} ({ck.stat().st_size / (1024**2):.1f} MiB)")'''


CELL_7_CODE = (
    r'''# ==============================================================================
# CELL 7 — Dual-Model 8-Prompt Checkpoint Audition Grids (Base 50-Step & Distilled 4-Step)
# ==============================================================================
import gc
import json
import os
import re
import shutil
import subprocess
import sys
import time
import torch
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

VALIDATION_PROMPTS = '''
    + pprint.pformat(VALIDATION_PROMPTS, indent=2, width=100, sort_dicts=False)
    + r'''

def discover_epoch_checkpoints(ckpt_dir: Path, run_name: str, final_epoch: int) -> list[tuple[str, Path | None]]:
    """Map intermediate <RUN_NAME>-000002.safetensors.. and final <RUN_NAME>.safetensors cleanly."""
    found: dict[int, Path] = {}
    rx = re.compile(rf"^{re.escape(run_name)}-(\d+)\.safetensors$")
    for p in sorted(ckpt_dir.glob("*.safetensors")):
        m = rx.match(p.name)
        if m:
            found[int(m.group(1))] = p
        elif p.name == f"{run_name}.safetensors":
            found[final_epoch] = p
    cols: list[tuple[str, Path | None]] = [("No-LoRA", None)]
    for ep in sorted(found):
        cols.append((f"Ep {ep:02d}", found[ep]))
    return cols

CHECKPOINT_COLS = discover_epoch_checkpoints(OUTPUT_DIR, RUN_NAME, TRAIN_EPOCHS)
print("Audition columns:", [(lbl, p.name if p else None) for lbl, p in CHECKPOINT_COLS])
assert len(CHECKPOINT_COLS) >= 2, "Expected at least No-LoRA + trained checkpoint(s)!"

def _base_gen_cmd(model_version: str, dit_path: str, infer_steps: int, guidance: float, lora_path: Path | None, save_dir: Path) -> list[str]:
    cmd = [
        sys.executable,
        str(SCRIPT_PATHS["gen"]),
        "--model_version", model_version,
        "--dit", str(dit_path),
        "--vae", str(VAE_PATH),
        "--text_encoder", str(TEXT_ENCODER_PATH),
        "--infer_steps", str(infer_steps),
        "--save_path", str(save_dir),
        "--seed", "42",
    ]
    if MUSUBI_CAPS["gen_has_output_type"]:
        cmd.extend(["--output_type", "images"])
    if MUSUBI_CAPS["gen_guidance_flag"]:
        cmd.extend([MUSUBI_CAPS["gen_guidance_flag"], str(guidance)])
    if MUSUBI_CAPS["gen_attn_flag"] == "--sdpa":
        cmd.append("--sdpa")
    elif MUSUBI_CAPS["gen_attn_flag"] == "--attn_mode":
        cmd.extend(["--attn_mode", "sdpa"])
    if lora_path is not None:
        cmd.extend(["--lora_weight", str(lora_path), "--lora_multiplier", "1.0"])
    return cmd

def _mirror_sample(src_png: Path, model_tag: str, prompt_id: str, col_slug: str) -> None:
    dst_sample = DRIVE_SAMPLES_DIR / model_tag / f"{prompt_id}__{col_slug}.png"
    dst_sample.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src_png, dst_sample)

def run_gen_grid(model_tag: str, model_version: str, dit_path: str, infer_steps: int, guidance: float) -> tuple[Path, list[Path]]:
    """Outer loop over CHECKPOINT_COLS to minimize cold model reloads using --from_file batching."""
    out_root = SAMPLES_DIR / model_tag
    out_root.mkdir(parents=True, exist_ok=True)
    env = os.environ.copy()
    env["PYTHONPATH"] = str(MUSUBI_DIR / "src") + (":" + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")

    use_batch = bool(MUSUBI_CAPS.get("gen_has_from_file") and MUSUBI_CAPS.get("gen_line_wh"))
    ci_flag = MUSUBI_CAPS.get("gen_line_ci_flag", "")
    print(f"\n=== [{model_tag}] mode={'--from_file batch' if use_batch else 'per-prompt fallback'} | inline_ci_flag={ci_flag or 'NONE'} | steps={infer_steps} | guidance={guidance} ===")

    generated_paths: list[Path] = []
    # Map (prompt_id, col_slug) -> canonical PNG path
    sample_map: dict[tuple[str, str], Path] = {}

    for col_label, lora_path in CHECKPOINT_COLS:
        col_slug = col_label.lower().replace(" ", "_").replace("-", "_")
        col_dir = out_root / col_slug
        col_dir.mkdir(parents=True, exist_ok=True)

        missing_prompts = []
        for p_item in VALIDATION_PROMPTS:
            canon = col_dir / f"{p_item['id']}.png"
            if canon.is_file() and canon.stat().st_size > 0:
                sample_map[(p_item["id"], col_slug)] = canon
                generated_paths.append(canon)
            else:
                missing_prompts.append(p_item)

        if not missing_prompts:
            print(f"  [{model_tag}] {col_label}: all {len(VALIDATION_PROMPTS)} samples cached (skipping)")
            continue

        if use_batch:
            batch_prompts = [p for p in missing_prompts if (not p.get("control_image")) or bool(ci_flag)]
            single_prompts = [p for p in missing_prompts if p.get("control_image") and not ci_flag]
        else:
            batch_prompts = []
            single_prompts = missing_prompts

        # 1) Batched --from_file call (loads models ONCE for all prompts in batch_prompts)
        if batch_prompts:
            batch_tmp_dir = col_dir / "_batch_tmp"
            if batch_tmp_dir.exists():
                shutil.rmtree(batch_tmp_dir)
            batch_tmp_dir.mkdir(parents=True, exist_ok=True)

            prompt_file = col_dir / f"prompts_{col_slug}.txt"
            plines = []
            for p_item in batch_prompts:
                parts = [p_item["prompt"], f"--w {p_item['width']}", f"--h {p_item['height']}"]
                if MUSUBI_CAPS.get("gen_line_seed"):
                    parts.append("--d 42")
                if MUSUBI_CAPS.get("gen_line_steps"):
                    parts.append(f"--s {infer_steps}")
                if MUSUBI_CAPS.get("gen_line_guidance"):
                    parts.append(f"--g {guidance}")
                if p_item.get("control_image") and ci_flag:
                    parts.append(f"{ci_flag} {p_item['control_image']}")
                plines.append(" ".join(parts))
            prompt_file.write_text("\n".join(plines) + "\n", encoding="utf-8")

            cmd = _base_gen_cmd(model_version, dit_path, infer_steps, guidance, lora_path, batch_tmp_dir)
            cmd.extend(["--from_file", str(prompt_file)])
            print(f"  [{model_tag}] {col_label}: batch generating {len(batch_prompts)} prompt(s) via --from_file ...")
            subprocess.run(cmd, check=True, env=env)

            # Upstream get_time_flag() uses millisecond precision (%Y%m%d-%H%M%S-%f[:-3]); sort by (name, mtime_ns)
            produced = sorted(batch_tmp_dir.glob("*.png"), key=lambda p: (p.name, p.stat().st_mtime_ns))
            if len(produced) != len(batch_prompts):
                raise RuntimeError(
                    f"[{model_tag}] {col_label}: expected {len(batch_prompts)} PNGs from --from_file, "
                    f"got {len(produced)}: {[p.name for p in produced]}"
                )
            for p_item, src_png in zip(batch_prompts, produced):
                with Image.open(src_png) as _im:
                    _got_wh = _im.size
                _exp_wh = (int(p_item["width"]), int(p_item["height"]))
                if _got_wh != _exp_wh:
                    raise RuntimeError(
                        f"[{model_tag}] {col_label}: output size mismatch for {p_item['id']} ({src_png.name}): "
                        f"got {_got_wh}, expected {_exp_wh}"
                    )
                canon = col_dir / f"{p_item['id']}.png"
                shutil.copyfile(src_png, canon)
                _mirror_sample(canon, model_tag, p_item["id"], col_slug)
                sample_map[(p_item["id"], col_slug)] = canon
                generated_paths.append(canon)
            shutil.rmtree(batch_tmp_dir, ignore_errors=True)

        # 2) Individual calls (e.g. Prompt 8 control image if inline ci flag unsupported, or no --from_file fallback)
        for p_item in single_prompts:
            single_tmp_dir = col_dir / f"_tmp_{p_item['id']}"
            if single_tmp_dir.exists():
                shutil.rmtree(single_tmp_dir)
            single_tmp_dir.mkdir(parents=True, exist_ok=True)
            # NOTE: flux_2_generate_image.py --image_size is HEIGHT first, WIDTH second!
            cmd = _base_gen_cmd(model_version, dit_path, infer_steps, guidance, lora_path, single_tmp_dir)
            cmd.extend([
                "--prompt", p_item["prompt"],
                "--image_size", str(p_item["height"]), str(p_item["width"]),
            ])
            if p_item.get("control_image"):
                cmd.extend(["--control_image_path", str(p_item["control_image"])])
            print(f"  [{model_tag}] {col_label}: {p_item['id']} ({p_item['height']}x{p_item['width']} HxW, steps={infer_steps}) ...")
            subprocess.run(cmd, check=True, env=env)
            produced = sorted(single_tmp_dir.glob("*.png"))
            if not produced:
                raise RuntimeError(f"No PNG produced in {single_tmp_dir}")
            canon = col_dir / f"{p_item['id']}.png"
            shutil.copyfile(produced[0], canon)
            _mirror_sample(canon, model_tag, p_item["id"], col_slug)
            sample_map[(p_item["id"], col_slug)] = canon
            generated_paths.append(canon)
            shutil.rmtree(single_tmp_dir, ignore_errors=True)

        gc.collect()
        torch.cuda.empty_cache()

    # Assemble matrix[row][col] from canonical sample paths
    grid_matrix: list[list[Path]] = []
    for p_item in VALIDATION_PROMPTS:
        row_paths: list[Path] = []
        for col_label, _ in CHECKPOINT_COLS:
            col_slug = col_label.lower().replace(" ", "_").replace("-", "_")
            row_paths.append(sample_map[(p_item["id"], col_slug)])
        grid_matrix.append(row_paths)

    # Stitch labeled high-res contact sheet
    tile_w, tile_h = 340, 340
    row_lbl_w = 240
    col_hdr_h = 46
    top_hdr_h = 68
    pad = 10
    n_rows = len(VALIDATION_PROMPTS)
    n_cols = len(CHECKPOINT_COLS)
    cw = row_lbl_w + n_cols * (tile_w + pad) + pad
    ch = top_hdr_h + col_hdr_h + n_rows * (tile_h + pad) + pad

    canvas = Image.new("RGB", (cw, ch), (15, 17, 22))
    draw = ImageDraw.Draw(canvas)
    try:
        f_title = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 28)
        f_hdr = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 20)
        f_row = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 16)
    except OSError:
        f_title = f_hdr = f_row = ImageFont.load_default()

    draw.text(
        (16, 16),
        f"BTIMELINE2D. Checkpoint Audition — {model_tag} ({infer_steps} steps, guidance={guidance}, seed=42)",
        fill=(242, 245, 250),
        font=f_title,
    )
    for c, (col_label, _) in enumerate(CHECKPOINT_COLS):
        cx = row_lbl_w + pad + c * (tile_w + pad)
        draw.rectangle([cx, top_hdr_h, cx + tile_w, top_hdr_h + col_hdr_h - 4], fill=(38, 46, 62))
        draw.text((cx + 12, top_hdr_h + 10), col_label, fill=(255, 255, 255), font=f_hdr)

    for r, p_item in enumerate(VALIDATION_PROMPTS):
        ry = top_hdr_h + col_hdr_h + r * (tile_h + pad)
        draw.rectangle([pad, ry, row_lbl_w - 8, ry + tile_h], fill=(24, 28, 36))
        draw.text((pad + 10, ry + 14), p_item["label"], fill=(235, 240, 248), font=f_row)
        draw.text((pad + 10, ry + 42), f"{p_item['width']}x{p_item['height']}", fill=(155, 170, 192), font=f_row)
        if p_item.get("control_image"):
            draw.text((pad + 10, ry + 68), "Ref: r1_c08", fill=(250, 204, 21), font=f_row)
        for c, img_p in enumerate(grid_matrix[r]):
            cx = row_lbl_w + pad + c * (tile_w + pad)
            with Image.open(img_p) as im:
                rgb = im.convert("RGB")
                rgb.thumbnail((tile_w, tile_h), Image.Resampling.LANCZOS)
                ox = cx + (tile_w - rgb.width) // 2
                oy = ry + (tile_h - rgb.height) // 2
                canvas.paste(rgb, (ox, oy))

    grid_path = OUTPUT_DIR / f"grid_{model_tag}.jpg"
    tmp = grid_path.with_suffix(".jpg.tmp")
    canvas.save(tmp, format="JPEG", quality=92, optimize=True)
    tmp.replace(grid_path)
    shutil.copyfile(grid_path, DRIVE_OUT_DIR / grid_path.name)
    os.sync()
    print(f"[GRID OK] {grid_path} ({canvas.size[0]}x{canvas.size[1]}px, {grid_path.stat().st_size // 1024} KB) — synced to Drive")
    return grid_path, generated_paths

# 1. Distilled 4-step parity grid FIRST (fast ~3 min audit synced straight to Drive)
GRID_DISTILLED_PATH, _ = run_gen_grid(
    model_tag="distilled_4step",
    model_version=MUSUBI_CAPS["model_version_distilled"],
    dit_path=DIT_DISTILLED_PATH,
    infer_steps=4,
    guidance=1.0,
)

# 2. Base 50-step grid SECOND
GRID_BASE_PATH, _ = run_gen_grid(
    model_tag="base_50step",
    model_version=MUSUBI_CAPS["model_version_base"],
    dit_path=DIT_BASE_PATH,
    infer_steps=50,
    guidance=4.0,
)

# Write training_summary.json and sync to Drive
SUMMARY_JSON_PATH = OUTPUT_DIR / "training_summary.json"
training_summary = {
    "run_name": RUN_NAME,
    "trigger": "BTIMELINE2D.",
    "gpu_name": GPU_NAME,
    "vram_gb": round(VRAM_GB, 2),
    "sys_ram_gb": round(SYS_RAM_GB, 2),
    "batch_size": BATCH_SIZE,
    "grad_accum": GRAD_ACCUM,
    "effective_batch_size": BATCH_SIZE * GRAD_ACCUM,
    "gradient_checkpointing": USE_GRAD_CHECKPOINTING,
    "mixed_precision": "bf16",
    "optimizer": "adamw",
    "network_dim": 32,
    "network_alpha": 16,
    "learning_rate": 1e-4,
    "lr_scheduler": "cosine",
    "lr_warmup_steps": 100,
    "timestep_sampling": "flux2_shift",
    "train_epochs": TRAIN_EPOCHS,
    "steps_per_epoch": STEPS_PER_EPOCH,
    "total_train_steps": TOTAL_TRAIN_STEPS,
    "train_elapsed_seconds": round(TRAIN_ELAPSED_SEC, 2),
    "total_wall_seconds": round(time.time() - RUN_START_TIME, 2),
    "musubi_caps": MUSUBI_CAPS,
    "checkpoints": [
        {"label": lbl, "filename": p.name, "size_bytes": p.stat().st_size}
        for lbl, p in CHECKPOINT_COLS
        if p is not None
    ],
    "grids": {
        "base_50step": str(DRIVE_OUT_DIR / GRID_BASE_PATH.name),
        "distilled_4step": str(DRIVE_OUT_DIR / GRID_DISTILLED_PATH.name),
    },
    "validation_prompts": VALIDATION_PROMPTS,
}
SUMMARY_JSON_PATH.write_text(json.dumps(training_summary, indent=2) + "\n", encoding="utf-8")
shutil.copyfile(SUMMARY_JSON_PATH, DRIVE_OUT_DIR / SUMMARY_JSON_PATH.name)
os.sync()

print(f"\n[CELL 7 OK] Both validation grids + sample PNGs + training_summary.json synced to {DRIVE_OUT_DIR}")'''
)


CELL_8_CODE = r'''# ==============================================================================
# CELL 8 — Final SHA-256 Drive Sync Verification & Safe AUTO_DISCONNECT
# ==============================================================================
import hashlib
import os
import time
from pathlib import Path

def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

verify_pairs = []
for ck in sorted(OUTPUT_DIR.glob("*.safetensors")):
    verify_pairs.append(("checkpoint", ck, DRIVE_CKPT_DIR / ck.name))
for name in ("grid_base_50step.jpg", "grid_distilled_4step.jpg", "training_summary.json"):
    verify_pairs.append(("artifact", OUTPUT_DIR / name, DRIVE_OUT_DIR / name))

all_ok = True
print(f"{'TYPE':12s} {'FILE':44s} {'SIZE (MiB)':>10s} {'STATUS'}")
print("-" * 80)
for kind, local_p, drive_p in verify_pairs:
    if not local_p.is_file() or not drive_p.is_file():
        print(f"{kind:12s} {local_p.name:44s} {'MISSING':>10s} FAIL")
        all_ok = False
        continue
    l_sz, d_sz = local_p.stat().st_size, drive_p.stat().st_size
    l_sha, d_sha = sha256_file(local_p), sha256_file(drive_p)
    ok = (l_sz == d_sz) and (l_sha == d_sha)
    if not ok:
        all_ok = False
    print(f"{kind:12s} {local_p.name:44s} {l_sz / (1024**2):10.2f} {'PASS ' + l_sha[:10] if ok else 'FAIL SHA'}")

total_min = (time.time() - RUN_START_TIME) / 60.0
print("-" * 80)
print(f"Total notebook wall time: {total_min:.2f} min")
print(f"Drive root output:        {DRIVE_OUT_DIR}")

if not all_ok:
    raise RuntimeError("Drive sync verification FAILED on one or more files! Skipping AUTO_DISCONNECT so you can inspect.")

print("[CELL 8 OK] 100% SHA-256 verification PASSED across all checkpoints, grids, and training_summary.json.")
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
    cleaned = []
    for ln in lines:
        s = ln.lstrip()
        if s.startswith("%") or s.startswith("!"):
            cleaned.append("\n")
        else:
            cleaned.append(ln)
    source = "".join(cleaned)
    ast.parse(source, filename=f"{cell_id}.py")


def main() -> int:
    # 1. Lint all 8 Cell 7 validation prompts against studio style-leak banlist
    lint_validation_prompts()

    cells = [
        md_cell("header_md", HEADER_MD),
        code_cell("cell_01_setup", CELL_1_CODE),
        code_cell("cell_02_install", CELL_2_CODE),
        code_cell("cell_03_models", CELL_3_CODE),
        code_cell("cell_04_cache", CELL_4_CODE),
        code_cell("cell_05_smoke", CELL_5_CODE),
        code_cell("cell_06_train", CELL_6_CODE),
        code_cell("cell_07_grids", CELL_7_CODE),
        code_cell("cell_08_verify_disconnect", CELL_8_CODE),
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

    # 2. Validate written JSON + ast.parse every code cell
    loaded = json.loads(OUT_NB_PATH.read_text(encoding="utf-8"))
    assert loaded["nbformat"] == 4 and loaded["nbformat_minor"] == 5
    code_cells = [c for c in loaded["cells"] if c["cell_type"] == "code"]
    assert len(code_cells) == 8, f"Expected 8 code cells, got {len(code_cells)}"
    for c in code_cells:
        validate_cell_syntax(c["id"], c["source"])

    print("[COLAB NOTEBOOK OK]")
    print(f"  Path:           {OUT_NB_PATH} ({OUT_NB_PATH.stat().st_size // 1024} KiB)")
    print(f"  nbformat:       {loaded['nbformat']}.{loaded['nbformat_minor']}")
    print(f"  Cells:          1 markdown + {len(code_cells)} Python code cells (8/8 ast.parse PASS)")
    print(f"  Prompt lint:    {len(VALIDATION_PROMPTS)}/8 BTIMELINE2D. prefix | 0 style-word leaks")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
