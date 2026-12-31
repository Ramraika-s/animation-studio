"""Build the self-contained Free Kaggle GPU T4 x2 Diagnostic Notebook for v1 LoRA checkpoints.

Writes:
  shows/_forges/lora_dataset_work/kaggle_diag/diag_btimeline2d_v1_kaggle_t4.ipynb

Validates:
  - nbformat 4.5 JSON structure
  - ast.parse() on every Python code cell
  - 0 JSON literals (null/true/false) in Python code
  - All 6 Cell 5 stress-test prompts start with "BTIMELINE2D. " and have 0 STYLE_LEAK_RES hits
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
    / "kaggle_diag"
    / "diag_btimeline2d_v1_kaggle_t4.ipynb"
)

DIAG_PROMPTS: list[dict[str, Any]] = [
    {
        "id": "p01_snow_camp_env",
        "label": "P1: Snow Camp (1344x768)",
        "height": 768,
        "width": 1344,
        "multiseed": True,
        "prompt": (
            "BTIMELINE2D. Wide establishing shot of a snowy pine mountain clearing with pitched canvas military tents, "
            "wooden supply crates, a glowing stone campfire, footprints in deep white snow, and a crisp pale winter sky, "
            "with no people present."
        ),
    },
    {
        "id": "p02_ship_cabin_env",
        "label": "P2: Ship Cabin (1344x768)",
        "height": 768,
        "width": 1344,
        "multiseed": True,
        "prompt": (
            "BTIMELINE2D. Wide establishing shot of a candlelit wooden sailing-ship captain's cabin interior with heavy "
            "oak ceiling beams, a large wooden table covered in rolled nautical charts and a brass compass, a hanging "
            "glowing oil lantern, and multi-paned stern windows looking out over a dark night sea, with no people present."
        ),
    },
    {
        "id": "p03_ancient_forest_env",
        "label": "P3: Ancient Forest (1344x768)",
        "height": 768,
        "width": 1344,
        "multiseed": False,
        "prompt": (
            "BTIMELINE2D. Wide establishing shot of a sun-dappled mossy stone footpath winding through tall ancient oak "
            "trees, thick leafy ferns, and a weathered wooden signpost in a quiet woodland clearing, with no people present."
        ),
    },
    {
        "id": "p04_two_guards_sunset",
        "label": "P4: Two Guards (1344x768)",
        "height": 768,
        "width": 1344,
        "multiseed": False,
        "prompt": (
            "BTIMELINE2D. Wide establishing shot of exactly two light-skinned Roman soldiers in bronze helmets, iron "
            "armor, and red capes standing guard with wooden spears on either side of an arched weathered stone city gate "
            "at warm golden sunset."
        ),
    },
    {
        "id": "p05_printing_press_prop",
        "label": "P5: Printing Press (#F2EDE4)",
        "height": 1024,
        "width": 1024,
        "multiseed": True,
        "prompt": (
            "BTIMELINE2D. Isolated wooden and brass medieval printing press angled in three-quarter view with heavy timber "
            "frame, vertical threaded screw lever, wooden platen bed, dark pigment rollers, and a neat stack of cream "
            "parchment sheets, on a flat solid warm cream background."
        ),
    },
    {
        "id": "p06_astronaut_light_skin",
        "label": "P6: Astronaut (#F2EDE4)",
        "height": 1024,
        "width": 1024,
        "multiseed": False,
        "prompt": (
            "BTIMELINE2D. Full-body front view of a light-skinned 1960s astronaut with short brown hair standing upright "
            "in a bulky white spacesuit with chest control pack, dark gloves, and heavy boots, holding a round tinted visor "
            "helmet tucked under one arm, on a flat solid warm cream background."
        ),
    },
]


def lint_diag_prompts() -> None:
    for item in DIAG_PROMPTS:
        p = item["prompt"]
        assert p.startswith(TRIGGER_PREFIX), f"{item['id']} missing trigger prefix"
        body = p[len(TRIGGER_PREFIX) :]
        leaks = [term for term, rx in STYLE_LEAK_RES if rx.search(body)]
        assert not leaks, f"{item['id']} contains forbidden style-leak term(s): {leaks}"
        assert "\n" not in p and "\r" not in p, f"{item['id']} has newline"
        assert p.endswith("."), f"{item['id']} missing trailing period"
        assert item["height"] % 16 == 0 and item["width"] % 16 == 0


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


HEADER_MD = """# `BTIMELINE2D.` v1 Checkpoint Diagnostic — Free Kaggle `GPU T4 x2` (`FLUX.2-klein-base-4B`)

Self-contained stress-test notebook auditing **`Ep 04`** and **`Ep 08`** (`28` steps, `CFG 4.0`) across **6 brand-new unseen prompts** (environments, counting, mechanical prop, out-of-era character) and **LoRA multipliers `0.75`, `0.85`, `1.00`**.

- **Turing T4 (`sm_75`, 15 GiB VRAM) Safe:** Pins `CUDA_VISIBLE_DEVICES=0` (keeps host RAM well under ~29 GB), uses upstream-verified `--fp8_scaled` (software block-wise E4M3 dequantization, `use_scaled_mm=False`), `--fp8_text_encoder`, `--attn_mode sdpa`, and automatic `--blocks_to_swap 8` OOM fallback.
- **Exact LoRA Strengths:** Applies our verified idempotent patch disabling upstream `process_batch_prompts()` double-LoRA-merge bug so `0.75`, `0.85`, and `1.00` apply at exact intended strength (NOT `1.5×`/`1.7×`/`2.0×`).
- **Lean Scratch Layout:** All clones, HF caches, and `FLUX.2-klein-base-4B` weights (NO distilled DiT download) live in `/kaggle/temp/`; only contact sheets, full-res PNGs, and `diag_summary.json` are written to `/kaggle/working/`."""


CELL_1_CODE = r'''# ==============================================================================
# CELL 1 — Kaggle Hardware Check, Temp Layout & Checkpoint Auto-Discovery
# ==============================================================================
import os
import platform
import shutil
import subprocess
import sys
import time
from pathlib import Path

# ---- User Configuration ----
EP04_FILENAME = "btimeline2d_flux2_klein_4b_v1-000004.safetensors"
EP08_FILENAME = "btimeline2d_flux2_klein_4b_v1-000008.safetensors"
INFER_STEPS = 28
GUIDANCE_SCALE = 4.0
RUN_MULTISEED_GRID = True   # Grid B: 3 seeds (101, 202, 303) on 3 hardest prompts
OPTIONAL_EP04_GDRIVE_ID = ""  # Optional gdown fallback if not attached via /kaggle/input/
OPTIONAL_EP08_GDRIVE_ID = ""
# ----------------------------

RUN_START_TIME = time.time()

# Keep all heavy caches/clones/weights in /kaggle/temp/ and pin to 1x T4 (safe under ~29 GB RAM)
TEMP_ROOT = Path("/kaggle/temp")
WORK_OUT = Path("/kaggle/working")
for sub in ("models", "loras", "hf_cache", "tmp", "diag_tmp"):
    (TEMP_ROOT / sub).mkdir(parents=True, exist_ok=True)
(WORK_OUT / "samples").mkdir(parents=True, exist_ok=True)

os.environ["CUDA_VISIBLE_DEVICES"] = "0"
os.environ["HF_HOME"] = str(TEMP_ROOT / "hf_cache")
os.environ["TMPDIR"] = str(TEMP_ROOT / "tmp")
os.environ["TOKENIZERS_PARALLELISM"] = "false"

# Hardware report
gpu_out = subprocess.check_output(
    ["nvidia-smi", "--query-gpu=index,name,memory.total,driver_version", "--format=csv,noheader,nounits"],
    text=True,
).strip()
print("Detected GPUs:")
for line in gpu_out.splitlines():
    print(f"  {line}")

first_gpu = [x.strip() for x in gpu_out.splitlines()[0].split(",")]
GPU_NAME = first_gpu[1]
VRAM_GB = float(first_gpu[2]) / 1024.0
DRIVER_VER = first_gpu[3]

SYS_RAM_GB = 0.0
with open("/proc/meminfo", "r", encoding="utf-8") as f:
    for line in f:
        if line.startswith("MemTotal:"):
            SYS_RAM_GB = int(line.split()[1]) / (1024.0 * 1024.0)
            break

temp_free_gb = shutil.disk_usage(TEMP_ROOT).free / (1024 ** 3)
work_free_gb = shutil.disk_usage(WORK_OUT).free / (1024 ** 3)
print(f"Pinned GPU 0: {GPU_NAME} ({VRAM_GB:.1f} GiB VRAM, driver {DRIVER_VER})")
print(f"System RAM:   {SYS_RAM_GB:.1f} GiB | /kaggle/temp free: {temp_free_gb:.1f} GiB | /kaggle/working free: {work_free_gb:.1f} GiB")
print(f"Python:       {platform.python_version()}")

# Auto-discover checkpoints anywhere under /kaggle/input/ (with optional gdown fallback)
def find_or_fetch_lora(filename: str, gdrive_id: str) -> Path:
    input_root = Path("/kaggle/input")
    if input_root.is_dir():
        matches = sorted(input_root.rglob(filename))
        if matches:
            return matches[0]
    local_target = TEMP_ROOT / "loras" / filename
    if local_target.is_file() and local_target.stat().st_size > 1_000_000:
        return local_target
    if gdrive_id.strip():
        print(f"Downloading {filename} via gdown (id={gdrive_id.strip()}) ...")
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", "gdown"], check=True)
        subprocess.run(
            [sys.executable, "-m", "gdown", "--id", gdrive_id.strip(), "-O", str(local_target)],
            check=True,
        )
        if local_target.is_file() and local_target.stat().st_size > 1_000_000:
            return local_target
    raise FileNotFoundError(
        f"Could not find {filename} under /kaggle/input/ and no gdown ID was provided.\n"
        f"Fix: Upload {EP04_FILENAME} and {EP08_FILENAME} as a private Kaggle Dataset, attach it to this "
        "notebook (+ Add Input), and re-run Cell 1 (or set OPTIONAL_EP04_GDRIVE_ID / OPTIONAL_EP08_GDRIVE_ID)."
    )

EP04_PATH = find_or_fetch_lora(EP04_FILENAME, OPTIONAL_EP04_GDRIVE_ID)
EP08_PATH = find_or_fetch_lora(EP08_FILENAME, OPTIONAL_EP08_GDRIVE_ID)

print("\n[CELL 1 OK] Located both v1 LoRA checkpoints:")
print(f"  EP04: {EP04_PATH} ({EP04_PATH.stat().st_size / (1024**2):.1f} MiB)")
print(f"  EP08: {EP08_PATH} ({EP08_PATH.stat().st_size / (1024**2):.1f} MiB)")'''


CELL_2_CODE = r'''# ==============================================================================
# CELL 2 — Install musubi-tuner (pyproject.toml), Patch Double-LoRA & sm_75 Probe
# ==============================================================================
import os
import re
import subprocess
import sys
import tomllib
from pathlib import Path

MUSUBI_DIR = TEMP_ROOT / "musubi-tuner"
if not (MUSUBI_DIR / ".git").is_dir():
    subprocess.run(
        ["git", "clone", "--depth", "1", "https://github.com/kohya-ss/musubi-tuner.git", str(MUSUBI_DIR)],
        check=True,
    )
else:
    print(f"musubi-tuner already cloned at {MUSUBI_DIR}")

import torch
import torch.nn.functional as F

print(f"Preinstalled PyTorch: {torch.__version__} | CUDA: {torch.cuda.is_available()} | is_bf16_supported: {torch.cuda.is_bf16_supported()}")
assert torch.cuda.is_available(), "CUDA GPU required!"
CC_MAJOR, CC_MINOR = torch.cuda.get_device_capability(0)
IS_TURING = (CC_MAJOR, CC_MINOR) == (7, 5)
print(f"Compute capability (GPU 0): sm_{CC_MAJOR}{CC_MINOR} (Turing T4={IS_TURING})")

# Parse real upstream pyproject.toml dependencies (skip ONLY torch/torchvision/torchaudio)
def _norm_pkg_name(spec: str) -> str:
    return re.split(r"[=<>!~;\[ ]", spec.strip(), maxsplit=1)[0].lower().replace("_", "-")

_SKIP_PKGS = {"torch", "torchvision", "torchaudio"}
_pyproject = tomllib.loads((MUSUBI_DIR / "pyproject.toml").read_text(encoding="utf-8"))
deps = []
for _raw_spec in _pyproject["project"]["dependencies"]:
    if _norm_pkg_name(_raw_spec) in _SKIP_PKGS:
        continue
    deps.append(_raw_spec)

print(f"Installing {len(deps)} dependencies from pyproject.toml (preserving Kaggle CUDA torch):")
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-e", str(MUSUBI_DIR), "--no-deps"], check=True)
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "--upgrade-strategy", "only-if-needed", *deps], check=True)

# 1. Surgical idempotent patch for upstream double-LoRA-merge bug in flux_2_generate_image.py
#    (load_dit_model already merges LoRA inside load_flow_model / lycoris branch; process_batch_prompts merges a 2nd time!)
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
        print("  [PATCHED UPSTREAM BUG] Prevented 2x double LoRA merge in process_batch_prompts (exact 0.75/0.85/1.00 preserved).")
    else:
        print("  [PATCH WARN] Could not find duplicate merge_lora_weights block; upstream may have fixed it.")

# 2. Live 1-second Turing sm_75 bf16 / fp8 micro-probe
SM_PROBE = {"cc": f"sm_{CC_MAJOR}{CC_MINOR}", "bf16_matmul": False, "bf16_sdpa": False, "bf16_autocast": False, "fp8_cast": False, "sdpa_f32_patched": False}
with torch.no_grad():
    try:
        a = torch.randn(64, 64, device="cuda:0", dtype=torch.bfloat16)
        b = torch.randn(64, 64, device="cuda:0", dtype=torch.bfloat16)
        _ = (a @ b).sum().item()
        SM_PROBE["bf16_matmul"] = True
    except Exception as e:
        print(f"  [PROBE WARN] bf16 matmul failed: {e}")

    try:
        q = torch.randn(1, 4, 64, 64, device="cuda:0", dtype=torch.bfloat16)
        _ = F.scaled_dot_product_attention(q, q, q).sum().item()
        SM_PROBE["bf16_sdpa"] = True
    except Exception as e:
        print(f"  [PROBE WARN] bf16 SDPA failed on sm_{CC_MAJOR}{CC_MINOR}: {e}")

    try:
        with torch.autocast(device_type="cuda", dtype=torch.bfloat16):
            x = torch.randn(32, 32, device="cuda:0", dtype=torch.float32)
            _ = (x @ x).sum().item()
        SM_PROBE["bf16_autocast"] = True
    except Exception as e:
        print(f"  [PROBE WARN] bf16 autocast failed: {e}")

    try:
        w = torch.randn(64, 64, device="cuda:0", dtype=torch.float32).to(torch.float8_e4m3fn)
        _ = w.to(torch.bfloat16).sum().item()
        SM_PROBE["fp8_cast"] = True
    except Exception as e:
        print(f"  [PROBE WARN] fp8_e4m3fn -> bf16 cast failed: {e}")

torch.cuda.empty_cache()
print(f"Live GPU micro-probe: {SM_PROBE}")
assert SM_PROBE["bf16_matmul"] and SM_PROBE["fp8_cast"], f"Critical dtype failure on sm_{CC_MAJOR}{CC_MINOR}: {SM_PROBE}"

# If bf16 SDPA fails on this PyTorch/T4 build, apply a minimal idempotent fp32-upcast wrapper in modules/attention.py
if not SM_PROBE["bf16_sdpa"]:
    _attn_py = MUSUBI_DIR / "src" / "musubi_tuner" / "modules" / "attention.py"
    _attn_txt = _attn_py.read_text(encoding="utf-8")
    _sdpa_marker = "# PATCHED: sm75 bf16 SDPA fp32 upcast"
    if _sdpa_marker not in _attn_txt:
        _attn_txt = _attn_txt.replace("torch.nn.functional.scaled_dot_product_attention(", "_sdpa_bf16_safe(")
        _attn_txt = _attn_txt.replace("F.scaled_dot_product_attention(", "_sdpa_bf16_safe(")
        _helper = (
            f"\n{_sdpa_marker}\n"
            "def _sdpa_bf16_safe(q, k, v, *args, **kwargs):\n"
            "    if q.dtype == torch.bfloat16:\n"
            "        return torch.nn.functional.scaled_dot_product_attention(\n"
            "            q.float(), k.float(), v.float(), *args, **kwargs\n"
            "        ).to(q.dtype)\n"
            "    return torch.nn.functional.scaled_dot_product_attention(q, k, v, *args, **kwargs)\n"
        )
        _attn_txt = _attn_txt.replace("def attention(", _helper + "\ndef attention(", 1)
        _attn_py.write_text(_attn_txt, encoding="utf-8")
    SM_PROBE["sdpa_f32_patched"] = True
    print("  [PATCHED] Enabled fp32 upcast wrapper for bf16 SDPA on sm_75.")

# Add src/ to sys.path & run --help check + MUSUBI_CAPS introspection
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
    "gen_has_fp8_scaled": "--fp8_scaled" in gen_help,
    "gen_has_fp8_te": "--fp8_text_encoder" in gen_help,
    "gen_has_blocks_to_swap": "--blocks_to_swap" in gen_help,
    "gen_has_from_file": "--from_file" in gen_help,
    "gen_line_wh": bool(
        re.search(r"""option\s*==\s*['"]w['"]""", parser_src)
        and re.search(r"""option\s*==\s*['"]h['"]""", parser_src)
    ),
    "gen_line_seed": bool(re.search(r"""option\s*==\s*['"]d['"]""", parser_src)),
    "gen_line_steps": bool(re.search(r"""option\s*==\s*['"]s['"]""", parser_src)),
    "gen_line_guidance": bool(re.search(r"""option\s*==\s*['"]g['"]""", parser_src)),
}

git_rev = subprocess.check_output(["git", "-C", str(MUSUBI_DIR), "rev-parse", "--short", "HEAD"], text=True).strip()
print(f"\n[CELL 2 OK] musubi-tuner @ {git_rev}")
for k, v in MUSUBI_CAPS.items():
    print(f"  {k}: {v}")
assert MUSUBI_CAPS["gen_has_fp8_scaled"] and MUSUBI_CAPS["gen_has_fp8_te"] and MUSUBI_CAPS["gen_has_from_file"]'''


CELL_3_CODE = r'''# ==============================================================================
# CELL 3 — Download Ungated FLUX.2-klein-base-4B Weights Only to /kaggle/temp/
# ==============================================================================
import gc
import inspect
import re
from pathlib import Path
from huggingface_hub import HfApi, hf_hub_download, snapshot_download

MODELS_DIR = TEMP_ROOT / "models"
MODELS_DIR.mkdir(parents=True, exist_ok=True)
api = HfApi()

_DL_KW = {"local_dir_use_symlinks": False} if "local_dir_use_symlinks" in inspect.signature(hf_hub_download).parameters else {}
_SNAP_KW = {"local_dir_use_symlinks": False} if "local_dir_use_symlinks" in inspect.signature(snapshot_download).parameters else {}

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
            f"No file matching /{pattern}/ (exclude={exclude}) found in {repo_id}."
        )
    matches.sort()
    return matches[0]

# 1. Base DiT ONLY (skipping 7.75 GB distilled DiT to save Kaggle download & temp disk)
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

# 2. Qwen3-4B Text Encoder + tokenizer from Base repo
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

# 3. Ungated BFL-format FLUX.2 VAE + immediate load_ae() smoke test
def smoke_test_vae_load(vae_path: str) -> None:
    import torch
    from musubi_tuner.flux_2 import flux2_utils
    sig = inspect.signature(flux2_utils.load_ae)
    print(f"  Testing load_ae{sig} on {vae_path} ...")
    ae = flux2_utils.load_ae(vae_path, dtype=torch.float32, device="cpu", disable_mmap=True)
    del ae
    gc.collect()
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

print("\n[CELL 3 OK] All 3 inference weights ready in /kaggle/temp/models/:")
print(f"  DIT_BASE:     {DIT_BASE_PATH}")
print(f"  TEXT_ENCODER: {TEXT_ENCODER_PATH}")
print(f"  VAE:          {VAE_PATH}")'''


CELL_4_CODE = r'''# ==============================================================================
# CELL 4 — 1-Image T4 Preflight Smoke Check (VRAM, Speed, Non-Black / Zero-NaN)
# ==============================================================================
import numpy as np
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from PIL import Image

SMOKE_DIR = TEMP_ROOT / "diag_tmp" / "smoke"
if SMOKE_DIR.exists():
    shutil.rmtree(SMOKE_DIR)
SMOKE_DIR.mkdir(parents=True, exist_ok=True)

def build_gen_base_cmd(lora_path: Path, multiplier: float, steps: int, guidance: float, save_dir: Path, mem_flags: list[str]) -> list[str]:
    cmd = [
        sys.executable,
        str(GEN_SCRIPT),
        "--model_version", MUSUBI_CAPS["model_version_base"],
        "--dit", str(DIT_BASE_PATH),
        "--vae", str(VAE_PATH),
        "--text_encoder", str(TEXT_ENCODER_PATH),
        "--lora_weight", str(lora_path),
        "--lora_multiplier", str(multiplier),
        "--infer_steps", str(steps),
        "--save_path", str(save_dir),
        "--seed", "101",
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

def run_with_vram_monitor(cmd: list[str]) -> tuple[int, str, float, float]:
    peak_mib = [0.0]
    stop_evt = threading.Event()
    def _poll():
        while not stop_evt.is_set():
            try:
                out = subprocess.check_output(
                    ["nvidia-smi", "-i", "0", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                    text=True,
                ).strip().splitlines()[0]
                peak_mib[0] = max(peak_mib[0], float(out))
            except Exception:
                pass
            stop_evt.wait(0.5)
    th = threading.Thread(target=_poll, daemon=True)
    th.start()
    env = os.environ.copy()
    env["CUDA_VISIBLE_DEVICES"] = "0"
    env["PYTHONPATH"] = str(MUSUBI_DIR / "src") + (":" + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
    t0 = time.time()
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env, bufsize=1)
    buf = []
    for line in proc.stdout:
        print(line, end="")
        buf.append(line)
    rc = proc.wait()
    elapsed = time.time() - t0
    stop_evt.set()
    th.join(timeout=2)
    return rc, "".join(buf), elapsed, peak_mib[0] / 1024.0

SMOKE_PROMPT = (
    "BTIMELINE2D. Full-body front view of a light-skinned Roman soldier standing upright in bronze armor "
    "and a red cape, on a flat solid warm cream background."
)

# Tier A: fp8_scaled DiT + fp8_text_encoder Qwen3-4B (fits comfortably on 15 GiB T4 sequentially)
TIER_A_FLAGS = ["--fp8_scaled", "--fp8_text_encoder"]
TIER_B_FLAGS = ["--fp8_scaled", "--fp8_text_encoder", "--blocks_to_swap", "8"]

T4_MEM_FLAGS = list(TIER_A_FLAGS)
smoke_cmd = build_gen_base_cmd(EP04_PATH, 1.0, 10, GUIDANCE_SCALE, SMOKE_DIR, T4_MEM_FLAGS)
smoke_cmd.extend(["--prompt", SMOKE_PROMPT, "--image_size", "1024", "1024"])

print(f"Running 1-image T4 preflight smoke check (Tier A: {T4_MEM_FLAGS}, steps=10) ...")
s_rc, s_log, s_elapsed, s_peak_gb = run_with_vram_monitor(smoke_cmd)

if s_rc != 0 and "out of memory" in s_log.lower():
    print("\n[SMOKE] OOM on Tier A — retrying with Tier B (--blocks_to_swap 8) ...")
    shutil.rmtree(SMOKE_DIR, ignore_errors=True)
    SMOKE_DIR.mkdir(parents=True, exist_ok=True)
    T4_MEM_FLAGS = list(TIER_B_FLAGS)
    smoke_cmd = build_gen_base_cmd(EP04_PATH, 1.0, 10, GUIDANCE_SCALE, SMOKE_DIR, T4_MEM_FLAGS)
    smoke_cmd.extend(["--prompt", SMOKE_PROMPT, "--image_size", "1024", "1024"])
    s_rc, s_log, s_elapsed, s_peak_gb = run_with_vram_monitor(smoke_cmd)

if s_rc != 0:
    raise RuntimeError(f"T4 smoke check FAILED (rc={s_rc}). See logs above.")

produced = sorted(SMOKE_DIR.glob("*.png"))
if not produced:
    raise RuntimeError("T4 smoke check produced no PNG!")

with Image.open(produced[0]) as im:
    assert im.size == (1024, 1024), f"Unexpected smoke PNG size: {im.size}"
    arr = np.asarray(im.convert("RGB"), dtype=np.float32)

assert np.isfinite(arr).all(), "Smoke PNG contains NaN/Inf values!"
img_mean, img_std = float(arr.mean()), float(arr.std())
if img_std <= 5.0 or img_mean <= 1.0 or img_mean >= 254.0:
    raise RuntimeError(f"Smoke PNG looks blank/corrupt (mean={img_mean:.2f}, std={img_std:.2f})!")

PEAK_VRAM_GB = s_peak_gb
est_sec_per_img_28 = max(15.0, s_elapsed * (INFER_STEPS / 10.0) * 0.85)
total_imgs = 24 + (12 if RUN_MULTISEED_GRID else 0)
est_total_min = (est_sec_per_img_28 * total_imgs) / 60.0

print(f"\n[CELL 4 OK] T4 Preflight Smoke Check PASSED!")
print(f"  Locked mem flags: {T4_MEM_FLAGS}")
print(f"  Image stats:      1024x1024 | mean={img_mean:.2f} | std={img_std:.2f} (non-black, finite)")
print(f"  Peak VRAM:        {s_peak_gb:.2f} / {VRAM_GB:.1f} GiB")
print(f"  10-step elapsed:  {s_elapsed:.1f}s -> Est. ~{est_sec_per_img_28:.1f}s/img @ {INFER_STEPS} steps")
print(f"  Est. total ({total_imgs} imgs): ~{est_total_min:.1f} min")

shutil.rmtree(SMOKE_DIR, ignore_errors=True)'''


CELL_5_CODE = (
    r'''# ==============================================================================
# CELL 5 — Stress-Test Diagnostic Grids A & B (Batched --from_file)
# ==============================================================================
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

DIAG_PROMPTS = '''
    + pprint.pformat(DIAG_PROMPTS, indent=2, width=100, sort_dicts=False)
    + r'''

GRID_A_COLS = [
    ("Ep04 @ 1.00", "ep04_m100", EP04_PATH, 1.00),
    ("Ep08 @ 0.75", "ep08_m075", EP08_PATH, 0.75),
    ("Ep08 @ 0.85", "ep08_m085", EP08_PATH, 0.85),
    ("Ep08 @ 1.00", "ep08_m100", EP08_PATH, 1.00),
]

SAMPLES_ROOT = WORK_OUT / "samples"
DIAG_TMP = TEMP_ROOT / "diag_tmp"

def _run_batch(job_label: str, lora_path: Path, multiplier: float, jobs: list[dict], out_dir: Path) -> list[Path]:
    """Run one --from_file call for a single (lora_path, multiplier) config and verify exact (W, H) mapping."""
    out_dir.mkdir(parents=True, exist_ok=True)
    missing = [j for j in jobs if not (j["canon_path"].is_file() and j["canon_path"].stat().st_size > 0)]
    if not missing:
        print(f"  [{job_label}] all {len(jobs)} sample(s) already cached (skipping)")
        return [j["canon_path"] for j in jobs]

    tmp_dir = DIAG_TMP / f"batch_{job_label}"
    if tmp_dir.exists():
        shutil.rmtree(tmp_dir)
    tmp_dir.mkdir(parents=True, exist_ok=True)

    pfile = tmp_dir / "prompts.txt"
    plines = []
    for j in missing:
        parts = [j["prompt"], f"--w {j['width']}", f"--h {j['height']}"]
        if MUSUBI_CAPS["gen_line_seed"]:
            parts.append(f"--d {j['seed']}")
        if MUSUBI_CAPS["gen_line_steps"]:
            parts.append(f"--s {INFER_STEPS}")
        if MUSUBI_CAPS["gen_line_guidance"]:
            parts.append(f"--g {GUIDANCE_SCALE}")
        plines.append(" ".join(parts))
    pfile.write_text("\n".join(plines) + "\n", encoding="utf-8")

    cmd = build_gen_base_cmd(lora_path, multiplier, INFER_STEPS, GUIDANCE_SCALE, tmp_dir, T4_MEM_FLAGS)
    cmd.extend(["--from_file", str(pfile)])
    print(f"\n[{job_label}] Generating {len(missing)} image(s) via --from_file (mult={multiplier:.2f}, steps={INFER_STEPS}, cfg={GUIDANCE_SCALE}) ...")
    rc, _, elapsed, peak_gb = run_with_vram_monitor(cmd)
    global PEAK_VRAM_GB
    PEAK_VRAM_GB = max(PEAK_VRAM_GB, peak_gb)
    if rc != 0:
        raise RuntimeError(f"Batch {job_label} failed (rc={rc})")

    produced = sorted(tmp_dir.glob("*.png"), key=lambda p: (p.name, p.stat().st_mtime_ns))
    if len(produced) != len(missing):
        raise RuntimeError(f"Batch {job_label}: expected {len(missing)} PNGs, got {len(produced)}: {[p.name for p in produced]}")

    for j, src_png in zip(missing, produced):
        with Image.open(src_png) as im:
            got_wh = im.size
        exp_wh = (int(j["width"]), int(j["height"]))
        if got_wh != exp_wh:
            raise RuntimeError(f"[{job_label}] size mismatch for {j['id']}_s{j['seed']}: got {got_wh}, expected {exp_wh}")
        j["canon_path"].parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src_png, j["canon_path"])
    shutil.rmtree(tmp_dir, ignore_errors=True)
    print(f"[{job_label}] OK in {elapsed / 60.0:.2f} min | peak VRAM={peak_gb:.2f} GiB")
    return [j["canon_path"] for j in jobs]

def _load_font(size: int, bold: bool = True):
    candidates = (
        ["/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"]
        if bold
        else ["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf"]
    )
    for fp in candidates:
        if Path(fp).is_file():
            try:
                return ImageFont.truetype(fp, size)
            except OSError:
                pass
    return ImageFont.load_default()

def stitch_grid(title: str, col_headers: list[str], row_labels: list[tuple[str, str]], matrix: list[list[Path]], out_jpg: Path, tile_w: int = 440, tile_h: int = 340) -> None:
    row_lbl_w = 260
    col_hdr_h = 46
    top_hdr_h = 68
    pad = 12
    n_rows = len(row_labels)
    n_cols = len(col_headers)
    cw = row_lbl_w + n_cols * (tile_w + pad) + pad
    ch = top_hdr_h + col_hdr_h + n_rows * (tile_h + pad) + pad

    canvas = Image.new("RGB", (cw, ch), (15, 17, 22))
    draw = ImageDraw.Draw(canvas)
    f_title = _load_font(26, bold=True)
    f_hdr = _load_font(19, bold=True)
    f_row = _load_font(16, bold=True)
    f_sub = _load_font(14, bold=False)

    draw.text((16, 16), title, fill=(242, 245, 250), font=f_title)
    for c, chdr in enumerate(col_headers):
        cx = row_lbl_w + pad + c * (tile_w + pad)
        draw.rectangle([cx, top_hdr_h, cx + tile_w, top_hdr_h + col_hdr_h - 4], fill=(38, 46, 62))
        draw.text((cx + 12, top_hdr_h + 10), chdr, fill=(255, 255, 255), font=f_hdr)

    for r, (r_title, r_sub) in enumerate(row_labels):
        ry = top_hdr_h + col_hdr_h + r * (tile_h + pad)
        draw.rectangle([pad, ry, row_lbl_w - 8, ry + tile_h], fill=(24, 28, 36))
        draw.text((pad + 10, ry + 16), r_title, fill=(235, 240, 248), font=f_row)
        draw.text((pad + 10, ry + 44), r_sub, fill=(155, 170, 192), font=f_sub)
        for c, img_p in enumerate(matrix[r]):
            cx = row_lbl_w + pad + c * (tile_w + pad)
            with Image.open(img_p) as im:
                rgb = im.convert("RGB")
                rgb.thumbnail((tile_w, tile_h), Image.Resampling.LANCZOS)
                ox = cx + (tile_w - rgb.width) // 2
                oy = ry + (tile_h - rgb.height) // 2
                canvas.paste(rgb, (ox, oy))

    tmp = out_jpg.with_suffix(".jpg.tmp")
    canvas.save(tmp, format="JPEG", quality=92, optimize=True)
    tmp.replace(out_jpg)
    print(f"[GRID SAVED] {out_jpg} ({canvas.size[0]}x{canvas.size[1]} px, {out_jpg.stat().st_size // 1024} KiB)")

# ---- GRID A: 6 prompts x 4 checkpoint/multiplier columns (seed=101, 4 model loads = 24 images) ----
grid_a_root = SAMPLES_ROOT / "grid_a"
grid_a_map: dict[tuple[str, str], Path] = {}
all_records: list[dict] = []

for col_label, col_slug, lora_p, mult in GRID_A_COLS:
    jobs = []
    for p_item in DIAG_PROMPTS:
        canon = grid_a_root / col_slug / f"{p_item['id']}.png"
        jobs.append({
            "id": p_item["id"],
            "prompt": p_item["prompt"],
            "width": p_item["width"],
            "height": p_item["height"],
            "seed": 101,
            "canon_path": canon,
        })
    _run_batch(f"gridA_{col_slug}", lora_p, mult, jobs, grid_a_root / col_slug)
    for j in jobs:
        grid_a_map[(j["id"], col_slug)] = j["canon_path"]
        all_records.append({
            "grid": "A",
            "col": col_label,
            "prompt_id": j["id"],
            "seed": 101,
            "width": j["width"],
            "height": j["height"],
            "path": str(j["canon_path"]),
        })

grid_a_matrix = [[grid_a_map[(p["id"], c_slug)] for _, c_slug, _, _ in GRID_A_COLS] for p in DIAG_PROMPTS]
GRID_A_JPG = WORK_OUT / "diag_matrix_seed101.jpg"
stitch_grid(
    title=f"BTIMELINE2D. v1 Stress-Test — Grid A (seed=101, {INFER_STEPS} steps, CFG {GUIDANCE_SCALE}, T4 fp8_scaled)",
    col_headers=[lbl for lbl, _, _, _ in GRID_A_COLS],
    row_labels=[(p["label"], f"{p['width']}x{p['height']}") for p in DIAG_PROMPTS],
    matrix=grid_a_matrix,
    out_jpg=GRID_A_JPG,
)

# ---- GRID B: 3 hardest prompts x 6 columns (reuses s101 from Grid A -> 2 model loads = 12 extra images) ----
GRID_B_JPG = WORK_OUT / "diag_multiseed_stability.jpg"
if RUN_MULTISEED_GRID:
    ms_prompts = [p for p in DIAG_PROMPTS if p["multiseed"]]
    grid_b_root = SAMPLES_ROOT / "grid_b"
    grid_b_map: dict[tuple[str, str, int], Path] = {}

    ms_configs = [
        ("Ep04@1.00", "ep04_m100", EP04_PATH, 1.00),
        ("Ep08@0.75", "ep08_m075", EP08_PATH, 0.75),
    ]
    for cfg_lbl, col_slug, lora_p, mult in ms_configs:
        # Reuse s101 directly from Grid A
        for p_item in ms_prompts:
            grid_b_map[(p_item["id"], col_slug, 101)] = grid_a_map[(p_item["id"], col_slug)]
        # Generate only s202 & s303 (6 images per config, 1 model load)
        extra_jobs = []
        for seed in (202, 303):
            for p_item in ms_prompts:
                canon = grid_b_root / col_slug / f"{p_item['id']}__s{seed}.png"
                extra_jobs.append({
                    "id": p_item["id"],
                    "prompt": p_item["prompt"],
                    "width": p_item["width"],
                    "height": p_item["height"],
                    "seed": seed,
                    "canon_path": canon,
                })
        _run_batch(f"gridB_{col_slug}", lora_p, mult, extra_jobs, grid_b_root / col_slug)
        for j in extra_jobs:
            grid_b_map[(j["id"], col_slug, j["seed"])] = j["canon_path"]
            all_records.append({
                "grid": "B",
                "col": f"{cfg_lbl} s{j['seed']}",
                "prompt_id": j["id"],
                "seed": j["seed"],
                "width": j["width"],
                "height": j["height"],
                "path": str(j["canon_path"]),
            })

    b_col_specs = [
        ("Ep04 s101", "ep04_m100", 101),
        ("Ep04 s202", "ep04_m100", 202),
        ("Ep04 s303", "ep04_m100", 303),
        ("Ep08@0.75 s101", "ep08_m075", 101),
        ("Ep08@0.75 s202", "ep08_m075", 202),
        ("Ep08@0.75 s303", "ep08_m075", 303),
    ]
    grid_b_matrix = [[grid_b_map[(p["id"], cs, sd)] for _, cs, sd in b_col_specs] for p in ms_prompts]
    stitch_grid(
        title=f"BTIMELINE2D. v1 Multi-Seed Stability — Grid B ({INFER_STEPS} steps, CFG {GUIDANCE_SCALE}, T4 fp8_scaled)",
        col_headers=[lbl for lbl, _, _ in b_col_specs],
        row_labels=[(p["label"], f"{p['width']}x{p['height']}") for p in ms_prompts],
        matrix=grid_b_matrix,
        out_jpg=GRID_B_JPG,
        tile_w=360,
        tile_h=290,
    )

# Write /kaggle/working/diag_summary.json
SUMMARY_PATH = WORK_OUT / "diag_summary.json"
diag_summary = {
    "gpu_name": GPU_NAME,
    "vram_gb": round(VRAM_GB, 2),
    "sys_ram_gb": round(SYS_RAM_GB, 2),
    "sm_probe": SM_PROBE,
    "t4_mem_flags": T4_MEM_FLAGS,
    "musubi_caps": MUSUBI_CAPS,
    "ep04_path": str(EP04_PATH),
    "ep08_path": str(EP08_PATH),
    "infer_steps": INFER_STEPS,
    "guidance_scale": GUIDANCE_SCALE,
    "run_multiseed_grid": RUN_MULTISEED_GRID,
    "peak_vram_gb": round(PEAK_VRAM_GB, 2),
    "total_wall_minutes": round((time.time() - RUN_START_TIME) / 60.0, 2),
    "grids": {
        "grid_a": str(GRID_A_JPG),
        "grid_b": str(GRID_B_JPG) if RUN_MULTISEED_GRID else None,
    },
    "total_generated_images": len(all_records),
    "images": all_records,
    "prompts": DIAG_PROMPTS,
}
SUMMARY_PATH.write_text(json.dumps(diag_summary, indent=2) + "\n", encoding="utf-8")

print("\n[CELL 5 OK] Diagnostic complete!")
print(f"  Total wall time: {diag_summary['total_wall_minutes']:.2f} min | Peak VRAM: {PEAK_VRAM_GB:.2f} / {VRAM_GB:.1f} GiB")
print(f"  Grid A:  {GRID_A_JPG}")
if RUN_MULTISEED_GRID:
    print(f"  Grid B:  {GRID_B_JPG}")
print(f"  Summary: {SUMMARY_PATH}")'''
)


def validate_cell_syntax(cell_id: str, lines: list[str]) -> None:
    cleaned = [("\n" if ln.lstrip().startswith(("%", "!")) else ln) for ln in lines]
    src = "".join(cleaned)
    tree = ast.parse(src, filename=f"{cell_id}.py")
    bad_json = [n.id for n in ast.walk(tree) if isinstance(n, ast.Name) and n.id in ("null", "true", "false")]
    assert not bad_json, f"{cell_id} has JSON literals in Python: {bad_json}"


def main() -> int:
    lint_diag_prompts()

    cells = [
        md_cell("header_md", HEADER_MD),
        code_cell("cell_01_setup", CELL_1_CODE),
        code_cell("cell_02_install_probe", CELL_2_CODE),
        code_cell("cell_03_models", CELL_3_CODE),
        code_cell("cell_04_smoke", CELL_4_CODE),
        code_cell("cell_05_diag_grids", CELL_5_CODE),
    ]

    nb = {
        "nbformat": 4,
        "nbformat_minor": 5,
        "metadata": {
            "accelerator": "GPU",
            "kernelspec": {
                "display_name": "Python 3",
                "language": "python",
                "name": "python3",
            },
            "language_info": {
                "name": "python",
                "version": "3.10",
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

    print("[KAGGLE T4 DIAG NOTEBOOK OK]")
    print(f"  Path:        {OUT_NB_PATH} ({OUT_NB_PATH.stat().st_size / 1024:.1f} KiB)")
    print(f"  nbformat:    {loaded['nbformat']}.{loaded['nbformat_minor']}")
    print(f"  Cells:       1 markdown + {len(code_cells)} Python code cells (5/5 ast.parse PASS, 0 JSON literals)")
    print(f"  Prompt lint: {len(DIAG_PROMPTS)}/6 BTIMELINE2D. prefix | 0 style-word leaks")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
