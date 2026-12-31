"""Build the standalone Google Colab Pro (A100/G4 + High-RAM) pure-bf16 v1 diagnostic notebook.

Writes:
  shows/_forges/lora_dataset_work/colab_package/diag_btimeline2d_v1_colab_a100.ipynb

Reuses exact verified musubi-tuner v0.3.6 patterns from build_colab_notebook.py and exact
6 lint-clean diagnostic prompts & Grid A / Grid B layout from build_kaggle_diag_notebook.py.
Strictly LOCAL build only.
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

from build_kaggle_diag_notebook import DIAG_PROMPTS, lint_diag_prompts

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
OUT_NB_PATH = (
    WORKSPACE_ROOT
    / "shows"
    / "_forges"
    / "lora_dataset_work"
    / "colab_package"
    / "diag_btimeline2d_v1_colab_a100.ipynb"
)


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


HEADER_MD = """# `BTIMELINE2D.` v1 Checkpoint Diagnostic — Google Colab Pro (`A100` / `G4` + `High-RAM`, Pure `bf16`)

Standalone stress-test notebook auditing **`Ep 04`** and **`Ep 08`** on **`FLUX.2-klein-base-4B`** (`28` steps, `CFG 4.0`) across **6 brand-new unseen prompts** and **LoRA multipliers `0.75`, `0.85`, `1.00`**.

- **Zero-Compromise Precision:** Runs **pure unquantized `bf16`** (ZERO FP8) on A100/G4 (`>= 38 GB` VRAM); auto-enables `--fp8_scaled --fp8_text_encoder` only if running on a `20–37 GB` native-`bf16` GPU (e.g., L4 24GB).
- **Exact LoRA Strengths:** Applies our verified idempotent patch disabling upstream `process_batch_prompts()` double-LoRA-merge bug so `0.75`, `0.85`, and `1.00` apply at exact intended strength.
- **Lean & Safe:** Skips the `7.75 GiB` distilled DiT, runs **6 `--from_file` loads total** (`24` Grid A + `12` Grid B extra = `36` images), mirrors everything to `${DRIVE_ROOT}/outputs/${RUN_NAME}/diag_v1/`, verifies SHA-256, and safely auto-disconnects."""


CELL_1_CODE = r'''# ==============================================================================
# CELL 1 — Hardware Check, Google Drive Mount & Checkpoint Locate
# ==============================================================================
import hashlib
import os
import platform
import shutil
import subprocess
import time
from pathlib import Path

# ---- User Configuration ----
DRIVE_ROOT = "/content/drive/MyDrive/btimeline2d_lora"
RUN_NAME = "btimeline2d_flux2_klein_4b_v1"
INFER_STEPS = 28
GUIDANCE_SCALE = 4.0
RUN_MULTISEED_GRID = True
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
        "Connect a Colab Pro A100/G4 (recommended, pure bf16) or L4 24GB (>= 20 GiB, native bf16)."
    )

if VRAM_GB >= 38.0:
    MEM_FLAGS = []
    PRECISION_MODE = "pure unquantized bf16 (zero FP8)"
else:
    MEM_FLAGS = ["--fp8_scaled", "--fp8_text_encoder"]
    PRECISION_MODE = "L4 24GB fallback (--fp8_scaled --fp8_text_encoder)"

print(f"Mode:       {PRECISION_MODE} | MEM_FLAGS={MEM_FLAGS}")

# 3. Create local NVMe & Drive output directories
WORK_ROOT = Path("/content/work")
MODELS_DIR = WORK_ROOT / "models"
LORAS_DIR = WORK_ROOT / "loras"
DIAG_TMP = WORK_ROOT / "diag_tmp"
OUT_DIR = WORK_ROOT / "out"
SAMPLES_DIR = OUT_DIR / "samples"
for d in (WORK_ROOT, MODELS_DIR, LORAS_DIR, DIAG_TMP, OUT_DIR, SAMPLES_DIR):
    d.mkdir(parents=True, exist_ok=True)

DRIVE_CKPT_DIR = Path(DRIVE_ROOT) / "outputs" / RUN_NAME / "checkpoints"
DRIVE_DIAG_DIR = Path(DRIVE_ROOT) / "outputs" / RUN_NAME / "diag_v1"
DRIVE_SAMPLES_DIR = DRIVE_DIAG_DIR / "samples"
DRIVE_DIAG_DIR.mkdir(parents=True, exist_ok=True)
DRIVE_SAMPLES_DIR.mkdir(parents=True, exist_ok=True)

# 4. Locate Ep 04 & Ep 08 checkpoints on Drive & copy to local NVMe for fast loading
def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

EP04_NAME = f"{RUN_NAME}-000004.safetensors"
EP08_NAME = f"{RUN_NAME}-000008.safetensors"

def stage_ckpt_from_drive(filename: str) -> Path:
    src = DRIVE_CKPT_DIR / filename
    if not src.is_file():
        raise FileNotFoundError(
            f"Missing checkpoint {src}. Confirm {RUN_NAME} checkpoints exist in {DRIVE_CKPT_DIR}."
        )
    dst = LORAS_DIR / filename
    if not dst.is_file() or dst.stat().st_size != src.stat().st_size:
        print(f"Staging {filename} ({src.stat().st_size / (1024**2):.1f} MiB) -> {dst} ...")
        shutil.copyfile(src, dst)
    assert sha256_file(dst) == sha256_file(src), f"SHA-256 mismatch staging {filename}!"
    return dst

EP04_PATH = stage_ckpt_from_drive(EP04_NAME)
EP08_PATH = stage_ckpt_from_drive(EP08_NAME)

print("\n[CELL 1 OK] Ready for diagnostic:")
print(f"  EP04:           {EP04_PATH} ({EP04_PATH.stat().st_size / (1024**2):.1f} MiB)")
print(f"  EP08:           {EP08_PATH} ({EP08_PATH.stat().st_size / (1024**2):.1f} MiB)")
print(f"  Drive diag dir: {DRIVE_DIAG_DIR}")'''


CELL_2_CODE = r'''# ==============================================================================
# CELL 2 — Install musubi-tuner (pyproject.toml) + Patch Double-LoRA-Merge Bug
# ==============================================================================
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

# Dynamically parse upstream pyproject.toml dependencies (excluding ONLY torch/torchvision/torchaudio)
def _norm_pkg_name(spec: str) -> str:
    return re.split(r"[=<>!~;\[ ]", spec.strip(), maxsplit=1)[0].lower().replace("_", "-")

_SKIP_PKGS = {"torch", "torchvision", "torchaudio"}
_pyproject = tomllib.loads((MUSUBI_DIR / "pyproject.toml").read_text(encoding="utf-8"))
deps = []
for _raw_spec in _pyproject["project"]["dependencies"]:
    if _norm_pkg_name(_raw_spec) in _SKIP_PKGS:
        continue
    deps.append(_raw_spec)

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
        print("  [PATCHED UPSTREAM BUG] Prevented 2x double LoRA merge in process_batch_prompts (exact 0.75/0.85/1.00 preserved).")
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
}

git_rev = subprocess.check_output(["git", "-C", str(MUSUBI_DIR), "rev-parse", "--short", "HEAD"], text=True).strip()
print(f"\n[CELL 2 OK] musubi-tuner @ {git_rev}")
for k, v in MUSUBI_CAPS.items():
    print(f"  {k}: {v}")
assert MUSUBI_CAPS["gen_has_from_file"] and MUSUBI_CAPS["gen_line_wh"]'''


CELL_3_CODE = r'''# ==============================================================================
# CELL 3 — Download Ungated FLUX.2-klein-base-4B Weights ONLY to /content/work/models/
# ==============================================================================
import gc
import inspect
import re
from pathlib import Path
from huggingface_hub import HfApi, hf_hub_download, snapshot_download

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

# 1. Base DiT ONLY (skips 7.75 GiB distilled DiT)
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

print("\n[CELL 3 OK] All 3 weights ready in /content/work/models/:")
print(f"  DIT_BASE:     {DIT_BASE_PATH}")
print(f"  TEXT_ENCODER: {TEXT_ENCODER_PATH}")
print(f"  VAE:          {VAE_PATH}")'''


CELL_4_CODE = (
    r'''# ==============================================================================
# CELL 4 — Pure-bf16 Grid A (24 imgs) & Grid B (12 extra imgs) via --from_file
# ==============================================================================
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

DIAG_PROMPTS = '''
    + pprint.pformat(DIAG_PROMPTS, indent=2, width=100, sort_dicts=False)
    + r'''

GRID_A_COLS = [
    ("Ep04 @ 1.00", "ep04_m100", EP04_PATH, 1.00),
    ("Ep08 @ 0.75", "ep08_m075", EP08_PATH, 0.75),
    ("Ep08 @ 0.85", "ep08_m085", EP08_PATH, 0.85),
    ("Ep08 @ 1.00", "ep08_m100", EP08_PATH, 1.00),
]

PEAK_VRAM_GB = 0.0

def build_gen_cmd(lora_path: Path, multiplier: float, save_dir: Path, prompt_file: Path) -> list[str]:
    cmd = [
        sys.executable,
        str(GEN_SCRIPT),
        "--model_version", MUSUBI_CAPS["model_version_base"],
        "--dit", str(DIT_BASE_PATH),
        "--vae", str(VAE_PATH),
        "--text_encoder", str(TEXT_ENCODER_PATH),
        "--lora_weight", str(lora_path),
        "--lora_multiplier", str(multiplier),
        "--infer_steps", str(INFER_STEPS),
        "--save_path", str(save_dir),
        "--from_file", str(prompt_file),
        "--seed", "101",
    ]
    if MUSUBI_CAPS["gen_has_output_type"]:
        cmd.extend(["--output_type", "images"])
    if MUSUBI_CAPS["gen_guidance_flag"]:
        cmd.extend([MUSUBI_CAPS["gen_guidance_flag"], str(GUIDANCE_SCALE)])
    if MUSUBI_CAPS["gen_attn_flag"] == "--attn_mode":
        cmd.extend(["--attn_mode", "sdpa"])
    elif MUSUBI_CAPS["gen_attn_flag"] == "--sdpa":
        cmd.append("--sdpa")
    cmd.extend(MEM_FLAGS)
    return cmd

def run_with_vram_monitor(cmd: list[str]) -> tuple[int, float, float]:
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
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env, bufsize=1)
    for line in proc.stdout:
        print(line, end="")
    rc = proc.wait()
    elapsed = time.time() - t0
    stop_evt.set()
    th.join(timeout=2)
    return rc, elapsed, peak_mib[0] / 1024.0

def run_batch(job_label: str, lora_path: Path, multiplier: float, jobs: list[dict], drive_sub: str) -> None:
    global PEAK_VRAM_GB
    missing = [j for j in jobs if not (j["canon_path"].is_file() and j["canon_path"].stat().st_size > 0)]
    if not missing:
        print(f"  [{job_label}] all {len(jobs)} sample(s) already cached (skipping)")
        return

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

    cmd = build_gen_cmd(lora_path, multiplier, tmp_dir, pfile)
    print(f"\n[{job_label}] Generating {len(missing)} image(s) via --from_file (mult={multiplier:.2f}, steps={INFER_STEPS}, cfg={GUIDANCE_SCALE}, mode={PRECISION_MODE}) ...")
    rc, elapsed, peak_gb = run_with_vram_monitor(cmd)
    PEAK_VRAM_GB = max(PEAK_VRAM_GB, peak_gb)
    if rc != 0:
        raise RuntimeError(f"Batch {job_label} failed (rc={rc})")

    produced = sorted(tmp_dir.glob("*.png"), key=lambda p: (p.name, p.stat().st_mtime_ns))
    if len(produced) != len(missing):
        raise RuntimeError(f"Batch {job_label}: expected {len(missing)} PNGs, got {len(produced)}: {[p.name for p in produced]}")

    for j, src_png in zip(missing, produced):
        with Image.open(src_png) as im:
            got_wh = im.size
            arr = np.asarray(im.convert("RGB"), dtype=np.float32)
        exp_wh = (int(j["width"]), int(j["height"]))
        if got_wh != exp_wh:
            raise RuntimeError(f"[{job_label}] size mismatch for {j['id']}_s{j['seed']}: got {got_wh}, expected {exp_wh}")
        if not np.isfinite(arr).all() or float(arr.std()) <= 5.0:
            raise RuntimeError(f"[{job_label}] blank/NaN image for {j['id']}_s{j['seed']}: std={float(arr.std()):.2f}")
        j["canon_path"].parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src_png, j["canon_path"])
        dst_drive = DRIVE_SAMPLES_DIR / drive_sub / j["canon_path"].parent.name / j["canon_path"].name
        dst_drive.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src_png, dst_drive)

    shutil.rmtree(tmp_dir, ignore_errors=True)
    os.sync()
    print(f"[{job_label}] OK in {elapsed / 60.0:.2f} min | peak VRAM={peak_gb:.2f} GiB (mirrored to Drive)")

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
    cw = row_lbl_w + len(col_headers) * (tile_w + pad) + pad
    ch = top_hdr_h + col_hdr_h + len(row_labels) * (tile_h + pad) + pad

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
    shutil.copyfile(out_jpg, DRIVE_DIAG_DIR / out_jpg.name)
    os.sync()
    print(f"[GRID SAVED & SYNCED] {out_jpg.name} ({canvas.size[0]}x{canvas.size[1]} px, {out_jpg.stat().st_size // 1024} KiB)")

# ---- GRID A: 6 prompts x 4 checkpoint/multiplier columns (seed=101, 4 loads = 24 images) ----
grid_a_root = SAMPLES_DIR / "grid_a"
grid_a_map: dict[tuple[str, str], Path] = {}
all_records: list[dict] = []

for col_label, col_slug, lora_p, mult in GRID_A_COLS:
    jobs = [
        {
            "id": p_item["id"],
            "prompt": p_item["prompt"],
            "width": p_item["width"],
            "height": p_item["height"],
            "seed": 101,
            "canon_path": grid_a_root / col_slug / f"{p_item['id']}.png",
        }
        for p_item in DIAG_PROMPTS
    ]
    run_batch(f"gridA_{col_slug}", lora_p, mult, jobs, "grid_a")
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

GRID_A_JPG = OUT_DIR / "diag_matrix_seed101.jpg"
grid_a_matrix = [[grid_a_map[(p["id"], cs)] for _, cs, _, _ in GRID_A_COLS] for p in DIAG_PROMPTS]
stitch_grid(
    title=f"BTIMELINE2D. v1 Stress-Test — Grid A (seed=101, {INFER_STEPS} steps, CFG {GUIDANCE_SCALE}, {'bf16' if not MEM_FLAGS else 'fp8'})",
    col_headers=[lbl for lbl, _, _, _ in GRID_A_COLS],
    row_labels=[(p["label"], f"{p['width']}x{p['height']}") for p in DIAG_PROMPTS],
    matrix=grid_a_matrix,
    out_jpg=GRID_A_JPG,
)

# ---- GRID B: 3 hardest prompts x 6 columns (reuses s101 -> 2 extra loads = 12 extra images) ----
GRID_B_JPG = OUT_DIR / "diag_multiseed_stability.jpg"
if RUN_MULTISEED_GRID:
    ms_prompts = [p for p in DIAG_PROMPTS if p["multiseed"]]
    grid_b_root = SAMPLES_DIR / "grid_b"
    grid_b_map: dict[tuple[str, str, int], Path] = {}

    for cfg_lbl, col_slug, lora_p, mult in [
        ("Ep04@1.00", "ep04_m100", EP04_PATH, 1.00),
        ("Ep08@0.75", "ep08_m075", EP08_PATH, 0.75),
    ]:
        for p_item in ms_prompts:
            grid_b_map[(p_item["id"], col_slug, 101)] = grid_a_map[(p_item["id"], col_slug)]
        extra_jobs = [
            {
                "id": p_item["id"],
                "prompt": p_item["prompt"],
                "width": p_item["width"],
                "height": p_item["height"],
                "seed": seed,
                "canon_path": grid_b_root / col_slug / f"{p_item['id']}__s{seed}.png",
            }
            for seed in (202, 303)
            for p_item in ms_prompts
        ]
        run_batch(f"gridB_{col_slug}", lora_p, mult, extra_jobs, "grid_b")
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
        title=f"BTIMELINE2D. v1 Multi-Seed Stability — Grid B ({INFER_STEPS} steps, CFG {GUIDANCE_SCALE}, {'bf16' if not MEM_FLAGS else 'fp8'})",
        col_headers=[lbl for lbl, _, _ in b_col_specs],
        row_labels=[(p["label"], f"{p['width']}x{p['height']}") for p in ms_prompts],
        matrix=grid_b_matrix,
        out_jpg=GRID_B_JPG,
        tile_w=360,
        tile_h=290,
    )

# Write & sync diag_summary.json
SUMMARY_PATH = OUT_DIR / "diag_summary.json"
diag_summary = {
    "run_name": RUN_NAME,
    "gpu_name": GPU_NAME,
    "vram_gb": round(VRAM_GB, 2),
    "sys_ram_gb": round(SYS_RAM_GB, 2),
    "precision_mode": PRECISION_MODE,
    "mem_flags": MEM_FLAGS,
    "musubi_caps": MUSUBI_CAPS,
    "ep04_name": EP04_NAME,
    "ep08_name": EP08_NAME,
    "infer_steps": INFER_STEPS,
    "guidance_scale": GUIDANCE_SCALE,
    "run_multiseed_grid": RUN_MULTISEED_GRID,
    "peak_vram_gb": round(PEAK_VRAM_GB, 2),
    "total_wall_minutes": round((time.time() - RUN_START_TIME) / 60.0, 2),
    "grids": {
        "grid_a": str(DRIVE_DIAG_DIR / GRID_A_JPG.name),
        "grid_b": str(DRIVE_DIAG_DIR / GRID_B_JPG.name) if RUN_MULTISEED_GRID else None,
    },
    "total_generated_images": len(all_records),
    "images": all_records,
    "prompts": DIAG_PROMPTS,
}
SUMMARY_PATH.write_text(json.dumps(diag_summary, indent=2) + "\n", encoding="utf-8")
shutil.copyfile(SUMMARY_PATH, DRIVE_DIAG_DIR / SUMMARY_PATH.name)
os.sync()

print(f"\n[CELL 4 OK] Diagnostic complete in {diag_summary['total_wall_minutes']:.2f} min | peak VRAM={PEAK_VRAM_GB:.2f} GiB")
print(f"  Grid A:  {DRIVE_DIAG_DIR / GRID_A_JPG.name}")
if RUN_MULTISEED_GRID:
    print(f"  Grid B:  {DRIVE_DIAG_DIR / GRID_B_JPG.name}")
print(f"  Summary: {DRIVE_DIAG_DIR / SUMMARY_PATH.name}")'''
)


CELL_5_CODE = r'''# ==============================================================================
# CELL 5 — SHA-256 Drive Sync Verification & Safe AUTO_DISCONNECT
# ==============================================================================
import os
import time

check_names = ["diag_matrix_seed101.jpg", "diag_summary.json"]
if RUN_MULTISEED_GRID:
    check_names.insert(1, "diag_multiseed_stability.jpg")

all_ok = True
print(f"{'FILE':36s} {'SIZE (KiB)':>12s} {'STATUS'}")
print("-" * 68)
for name in check_names:
    lp = OUT_DIR / name
    dp = DRIVE_DIAG_DIR / name
    if not lp.is_file() or not dp.is_file():
        print(f"{name:36s} {'MISSING':>12s} FAIL")
        all_ok = False
        continue
    l_sz, d_sz = lp.stat().st_size, dp.stat().st_size
    l_sha, d_sha = sha256_file(lp), sha256_file(dp)
    ok = (l_sz == d_sz) and (l_sha == d_sha)
    if not ok:
        all_ok = False
    print(f"{name:36s} {l_sz / 1024.0:12.1f} {'PASS ' + l_sha[:10] if ok else 'FAIL SHA'}")

print("-" * 68)
print(f"Total wall time: {(time.time() - RUN_START_TIME) / 60.0:.2f} min")
print(f"Drive folder:    {DRIVE_DIAG_DIR}")

if not all_ok:
    raise RuntimeError("Drive SHA-256 verification FAILED! Skipping AUTO_DISCONNECT.")

print("[CELL 5 OK] 100% SHA-256 verification PASSED on Drive.")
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
    lint_diag_prompts()

    cells = [
        md_cell("header_md", HEADER_MD),
        code_cell("cell_01_setup", CELL_1_CODE),
        code_cell("cell_02_install", CELL_2_CODE),
        code_cell("cell_03_models", CELL_3_CODE),
        code_cell("cell_04_diag_grids", CELL_4_CODE),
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

    print("[COLAB A100 DIAG NOTEBOOK OK]")
    print(f"  Path:        {OUT_NB_PATH} ({OUT_NB_PATH.stat().st_size / 1024:.1f} KiB)")
    print(f"  nbformat:    {loaded['nbformat']}.{loaded['nbformat_minor']}")
    print(f"  Cells:       1 markdown + {len(code_cells)} Python code cells (5/5 ast.parse PASS, 0 JSON literals)")
    print(f"  Prompt lint: {len(DIAG_PROMPTS)}/6 BTIMELINE2D. prefix | 0 style-word leaks")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
