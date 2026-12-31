#!/usr/bin/env python3
"""Dual-GPU Parallel Kaggle T4 x 2 Style-A Stress Test (Proof v2) — Buried Timeline (`history`).

3-Phase T4 x 2 Memory-Safe Architecture (`15 GiB` VRAM/GPU, `30 GiB` Host RAM, `1x` quota clock):
  - Phase A (Parent, `cuda:0` only): Load `Flux2KleinPipeline` text encoder + tokenizer ONLY
    (`transformer=None, vae=None`), assert `negative_prompt_embeds` is accepted by
    `Flux2KleinPipeline.__call__`, pre-encode all 24 positive prompts AND 4 per-kind negative prompts
    (`character`, `prop`, `mascot`, `background`) into `/tmp/prompt_embeds/*.pt`, then unload
    completely (`del` + `gc.collect()` + `torch.cuda.empty_cache()`).
  - Phase B (2 Parallel Spawn Workers — `CUDA_VISIBLE_DEVICES=0` & `CUDA_VISIBLE_DEVICES=1`):
    Shards one locked Style-A art bible 50/50 (12 assets on GPU 0, 12 assets on GPU 1).
    Load `Flux2KleinPipeline` DiT + VAE ONLY (`text_encoder=None, tokenizer=None`, ~8.4 GB / 15 GiB VRAM
    per T4!). Pass precomputed `prompt_embeds` + `negative_prompt_embeds` (and `text_ids` /
    `negative_text_ids` dynamically if accepted by `__call__`).
    Save every clean pre-cutout RGB render to `/tmp/raw_rgb/{asset_id}.png` and load
    multi-reference images strictly from that clean RGB file (NEVER an RGBA cutout).
    Uses undistilled `FLUX.2-klein-base-4B` (`num_inference_steps=35`, `guidance_scale=4.0`, `float16`)
    with automatic `float16` NaN / collapsed-std (`std < 1.0`) detection and VAE float32 / bfloat16 retry.
  - Phase C (Parent, after GPU Pool exits): Set `U2NET_HOME=/tmp/u2net`, load ONE CPU `rembg`
    (`birefnet-general`, `CPUExecutionProvider`) session configured for full CPU core threading,
    print live progress `[Phase C] [i/20] Cutting out <asset_id>...`, then run sage-grey `#8FA89B`
    hue-aware spill defringe, raw-pixel scrub (`pnginfo=None`, ZERO blur/smoothing), and Alpha Edge-Clip
    checks across a `ThreadPoolExecutor(max_workers=os.cpu_count() or 4)`.
    Build 3 contact sheets (`gpu0_males_and_naval_sheet.png`, `gpu1_females_and_world_sheet.png`,
    `all_24_overview_sheet.png`) and zip into `/kaggle/working/history_style_proof_v2_outputs.zip`.

Model & License (100% Commercial-Safe):
  - Generator: black-forest-labs/FLUX.2-klein-base-4B (Apache-2.0, undistilled, 35 steps, CFG 4.0)
  - Cutouts:   rembg (MIT) with commercial-safe ONNX `birefnet-general` on CPU
"""

from __future__ import annotations

import os

# MUST run BEFORE huggingface_hub / transformers / torch / diffusers imports
os.environ["HF_HOME"] = "/tmp/hf_cache"
os.environ["HUGGINGFACE_HUB_CACHE"] = "/tmp/hf_cache/hub"
os.environ.setdefault("U2NET_HOME", "/tmp/u2net")
os.environ.setdefault("TMPDIR", "/tmp")
os.environ["USE_TF"] = "0"
os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import gc
import importlib.metadata
import inspect
import json
import multiprocessing as mp
from pathlib import Path
import shutil
import struct
import subprocess
import threading
import time
import zipfile
import zlib
from typing import Any

APPROVED_MODEL_REPO_ID = "black-forest-labs/FLUX.2-klein-base-4B"
APPROVED_MODEL_REPO_URL = "https://huggingface.co/black-forest-labs/FLUX.2-klein-base-4B"
APPROVED_MODEL_LICENSE = "Apache-2.0"
APPROVED_REMBG_WEIGHT = "birefnet-general"
APPROVED_REMBG_URL = "https://github.com/danielgatis/rembg"
TORCH_CONSTRAINTS_PATH = Path("/tmp/torch_constraints.txt")
DEFAULT_PROMPT_EMBEDS_DIR = Path("/tmp/prompt_embeds")
DEFAULT_RAW_RGB_DIR = Path("/tmp/raw_rgb")
DEFAULT_NUM_INFERENCE_STEPS = 35
DEFAULT_GUIDANCE_SCALE = 4.0
CHROMA_BACKDROP_HEX = "#8FA89B"
CHROMA_BACKDROP_RGB = (143, 168, 155)
LOCKED_STYLE_ID = "style_a_clean_cel_rim_light"

# ---------------------------------------------------------------------------
# Strict Per-Kind Style Clauses (Positive Only — Zero Cross-Kind Leakage)
# ---------------------------------------------------------------------------
SHARED_CEL_FINISH = (
    "clean 2D animation production art style, uniform crisp dark charcoal-sepia outlines (#1E1713), "
    "clean flat solid matte color fills, hard-edged 2-tone cel shading with crisp warm directional rim highlight, "
    "clean vibrant-but-balanced matte palette, crisp digital vector-like cel finish"
)

CHARACTER_STYLE_CLAUSE = (
    "stylized chibi 2D animation character with a large oversized round head nearly half the total standing height, "
    "compact plump torso, short stubby cartoon arms with clean four-fingered hands, "
    "short sturdy legs and simple boots or shoes completely inside the frame, "
    "clean oval cartoon eyes with crisp white sclera and solid dark pupils, "
    "subtle simple nose, bold expressive eyebrows and clean cartoon mouth, "
    "centered on a flat solid uniform muted sage-grey studio backdrop (#8FA89B) with generous wide empty margin on all four sides, "
    + SHARED_CEL_FINISH
)

# Strictly object/vehicle-only: ZERO character/figure/head/leg/boot/foot/shoe/person/text words.
PROP_STYLE_CLAUSE = (
    "isolated standalone 2D animation object sprite, crisp mechanical and silhouette clarity, "
    "centered on a flat solid uniform muted sage-grey studio backdrop (#8FA89B) with generous wide empty margin on all four sides, "
    + SHARED_CEL_FINISH
)

# Dedicated mascot clause allowing natural animal anatomy (stubby crocodile legs, cartoon eyes).
MASCOT_STYLE_CLAUSE = (
    "isolated stylized 2D animation cartoon animal mascot sprite, "
    "centered on a flat solid uniform muted sage-grey studio backdrop (#8FA89B) with generous wide empty margin on all four sides, "
    + SHARED_CEL_FINISH
)

# Strictly empty 16:9 background: ZERO person/character/figure/head/leg/boot/crowd words.
BACKGROUND_STYLE_CLAUSE = (
    "wide 16:9 empty uninhabited 2D animation background environment painting, "
    "clean cel-shaded architecture and atmospheric directional lighting, layered foreground midground and far depth, "
    + SHARED_CEL_FINISH
)

# ---------------------------------------------------------------------------
# True CFG Negative Prompts Per Kind (Passed via `negative_prompt_embeds`)
# ---------------------------------------------------------------------------
GLOBAL_NEGATIVE = (
    "cross-hatching, sketch lines, pen hatching, watercolor wash, coffee-stain paper texture, "
    "stitched fabric patches, airbrush soft gradient, glossy plastic highlights, 3D render, Pixar, "
    "photorealistic, anime sparkle eyes, text, letters, words, gibberish writing, watermark, "
    "signature, cropped edges"
)

NEGATIVE_PROMPTS: dict[str, str] = {
    "character": (
        f"{GLOBAL_NEGATIVE}, tall realistic adult proportions, slender realistic anatomy, "
        "6 heads tall, stiff mugshot symmetry, extra limbs, mangled hands, detached floating props"
    ),
    "prop": (
        f"{GLOBAL_NEGATIVE}, human legs, boots, feet, shoes, arms, hands, face, eyes, "
        "anthropomorphic mascot limbs, person, character, printed words, labels"
    ),
    # Excludes "human legs, boots, shoes, person" so natural stubby crocodile legs & eyes remain crisp.
    "mascot": (
        f"{GLOBAL_NEGATIVE}, tall realistic adult proportions, extra limbs, detached floating props, "
        "printed words, labels"
    ),
    "background": (
        f"{GLOBAL_NEGATIVE}, person, human, character, soldier, sailor, crowd, silhouette figure, "
        "statue person, drawn map lines on blank board"
    ),
}

# ---------------------------------------------------------------------------
# Symmetric 24-Asset Stress-Test Batch (12 GPU 0, 12 GPU 1 — Locked Style A)
# ---------------------------------------------------------------------------
ASSET_SPECS: list[dict[str, Any]] = [
    # --- GPU 0: Males, Ref-Locked Admiral Poses & Naval Assets (01-12) ---
    {
        "id": "01_male_admiral_neutral",
        "gpu_slot": 0,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 101,
        "prompt": (
            "Full-body standing 1904 fair-skinned older European naval admiral angled in a dynamic three-quarter right stance, "
            "dark peaked naval cap with plain gold emblem, thick trimmed dark beard, stern brows, "
            "navy double-breasted coat with brass buttons and gold epaulets, polished black boots planted cleanly"
        ),
    },
    {
        "id": "02_male_admiral_angry_pointing",
        "gpu_slot": 0,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": ["01_male_admiral_neutral"],
        "seed_offset": 102,
        "prompt": (
            "Same fair-skinned 1904 naval admiral from reference image in a dynamic three-quarter right stance, "
            "furious lowered eyebrows and intense scowl, right arm pointing decisively forward, "
            "left hand firmly gripping vintage brass naval binoculars attached securely to hand, black boots planted cleanly"
        ),
    },
    {
        "id": "03_male_admiral_deadpan_crossed",
        "gpu_slot": 0,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": ["01_male_admiral_neutral"],
        "seed_offset": 103,
        "prompt": (
            "Same fair-skinned 1904 naval admiral from reference image in a three-quarter right stance, "
            "arms crossed tightly across navy chest, half-lidded unimpressed deadpan squint, flat straight mouth, "
            "dry comedic stillness, black boots planted cleanly"
        ),
    },
    {
        "id": "04_male_admiral_speaking_command",
        "gpu_slot": 0,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": ["01_male_admiral_neutral"],
        "seed_offset": 104,
        "prompt": (
            "Same fair-skinned 1904 naval admiral from reference image in a dynamic three-quarter right stance, "
            "expressive wide-open speaking shouting mouth delivering a command, one gloved hand raised firmly, "
            "black boots planted cleanly"
        ),
    },
    {
        "id": "05_male_african_general",
        "gpu_slot": 0,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 105,
        "prompt": (
            "Full-body standing adult dark-skinned African historical military commander in a dynamic three-quarter left stance, "
            "decorated olive-and-gold dress uniform jacket with shoulder cords, peaked military cap, "
            "confident commanding posture, sturdy polished dark boots planted cleanly"
        ),
    },
    {
        "id": "06_male_indian_scholar",
        "gpu_slot": 0,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 106,
        "prompt": (
            "Full-body standing middle-aged wheatish-brown Indian historical scholar and royal advisor in a three-quarter right stance, "
            "crisp cream kurta with saffron-and-gold shawl, neatly tied royal turban, trimmed mustache, "
            "carrying one blank rolled parchment scroll cleanly in hand, simple leather sandals visible"
        ),
    },
    {
        "id": "07_male_east_asian_courier",
        "gpu_slot": 0,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 107,
        "prompt": (
            "Full-body standing young East Asian historical messenger with light warm tan skin in a dynamic three-quarter left ready stance, "
            "slate-blue period uniform tunic with brass buckle belt, cloth cap, leather dispatch satchel strapped diagonally across shoulder, "
            "sturdy dark boots planted cleanly"
        ),
    },
    {
        "id": "08_prop_battleship",
        "gpu_slot": 0,
        "kind": "prop",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 108,
        "prompt": (
            "Side-profile 1904 imperial pre-dreadnought naval warship, armored slate-grey hull with crimson waterline stripe, "
            "twin main deck gun turrets, tall brass-tipped twin smokestacks puffing stylized flat cel smoke clouds"
        ),
    },
    {
        "id": "09_prop_fishing_trawler",
        "gpu_slot": 0,
        "kind": "prop",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 109,
        "prompt": (
            "Side-profile small weathered wooden 1904 British fishing trawler boat, compact timber wheelhouse, "
            "warm glowing brass mast lantern, coiled deck fishing net bundle, floating wooden hull resting horizontally"
        ),
    },
    {
        "id": "10_prop_vintage_biplane",
        "gpu_slot": 0,
        "kind": "prop",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 110,
        "prompt": (
            "Three-quarter side view of an early-twentieth-century canvas-and-wood biplane aircraft, "
            "warm tan fabric wings with crisp struts, wooden fuselage, blurred spinning propeller disc, "
            "simple concentric crimson-and-blue roundel emblem on tail and wing"
        ),
    },
    {
        "id": "11_bg_war_room",
        "gpu_slot": 0,
        "kind": "background",
        "cutout": False,
        "framing_mode": "full_bleed_cg",
        "width": 1280,
        "height": 720,
        "refs": [],
        "seed_offset": 111,
        "prompt": (
            "1904 wood-paneled Admiralty War Room interior with warm glowing brass hanging lamps, "
            "wooden wainscoting and side bookshelves, lower wooden briefing table edge in foreground, "
            "large clean completely blank empty framed cream parchment wall-board centered prominently on the back wall "
            "ready for overlay compositing"
        ),
    },
    {
        "id": "12_bg_north_sea_deck",
        "gpu_slot": 0,
        "kind": "background",
        "cutout": False,
        "framing_mode": "full_bleed_cg",
        "width": 1280,
        "height": 720,
        "refs": [],
        "seed_offset": 112,
        "prompt": (
            "1904 wooden battleship bridge deck with riveted steel gunwale railing overlooking misty slate-blue North Sea waters, "
            "distant overcast coastal horizon, layered atmospheric fog bands, warm golden bridge lantern casting subtle rim glow"
        ),
    },
    # --- GPU 1: Females Across Ages, Ref-Locked Queen Poses & World Assets (13-24) ---
    {
        "id": "13_female_queen_neutral",
        "gpu_slot": 1,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 201,
        "prompt": (
            "Full-body standing adult olive-skinned Mediterranean historical queen in a dynamic three-quarter left stance, "
            "regal crimson-and-gold draped mantle over an ivory tunic, simple golden diadem crown over dark braided hair, "
            "composed confident expression, simple leather boots or strapped sandals visible"
        ),
    },
    {
        "id": "14_female_queen_commanding",
        "gpu_slot": 1,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": ["13_female_queen_neutral"],
        "seed_offset": 202,
        "prompt": (
            "Same olive-skinned Mediterranean historical queen from reference image in a dynamic three-quarter left stance, "
            "authoritative furrowed eyebrows and resolute expression, one arm raised gesturing decisively forward, "
            "crimson-and-gold mantle billowing slightly, simple footwear clearly visible"
        ),
    },
    {
        "id": "15_female_queen_shocked",
        "gpu_slot": 1,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": ["13_female_queen_neutral"],
        "seed_offset": 203,
        "prompt": (
            "Same olive-skinned Mediterranean historical queen from reference image in a dynamic three-quarter left stance, "
            "wide-eyed dramatic shock reaction, eyebrows raised high, startled gasp mouth, both hands lifted defensively, "
            "simple footwear clearly visible"
        ),
    },
    {
        "id": "16_female_queen_walking_side",
        "gpu_slot": 1,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": ["13_female_queen_neutral"],
        "seed_offset": 204,
        "prompt": (
            "Same olive-skinned Mediterranean historical queen from reference image in a clean side three-quarter mid-stride walking pose, "
            "front leg stepping forward and back heel lifting naturally, flowing crimson-and-gold hem, arms swinging gently in stride, "
            "simple footwear clearly visible"
        ),
    },
    {
        "id": "17_female_indian_grandmother",
        "gpu_slot": 1,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 205,
        "prompt": (
            "Full-body standing elderly brown-skinned Indian grandmother in a gentle three-quarter right stance, "
            "warm silver-streaked hair tied in a neat low bun, thin round brass spectacles, warm knowing smile, "
            "clean crimson-and-cream traditional saree with gold border trim, simple sandals clearly visible"
        ),
    },
    {
        "id": "18_female_1940s_spy",
        "gpu_slot": 1,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 206,
        "prompt": (
            "Full-body standing fair-skinned young 1940s European undercover agent in a dynamic three-quarter left stance, "
            "tailored dark emerald double-breasted trench coat with cinched belt, angled wool beret hat, "
            "sharp observant eyes, subtle knowing smirk, sturdy dark lace-up ankle boots planted cleanly"
        ),
    },
    {
        "id": "19_female_african_child",
        "gpu_slot": 1,
        "kind": "character",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 207,
        "prompt": (
            "Full-body standing dark-skinned African child around eight to ten years old in a lively three-quarter right stance, "
            "visibly younger shorter chibi child silhouette, neat braided hair with small golden beads, "
            "bright curious eyes and cheerful expression, colorful clean woven saffron-and-teal historical tunic, simple sandals visible"
        ),
    },
    {
        "id": "20_prop_dossier_binoculars",
        "gpu_slot": 1,
        "kind": "prop",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 208,
        "prompt": (
            "Closed completely blank smooth cream parchment envelope folder sealed with a plain round crimson wax seal, "
            "resting neatly beside a pair of vintage brass naval binoculars with dark leather grip bands"
        ),
    },
    {
        "id": "21_prop_crocodile_mascot",
        "gpu_slot": 1,
        "kind": "mascot",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 209,
        "prompt": (
            "Goofy deadpan unimpressed olive-green cartoon crocodile wearing a tiny navy sailor ribbon collar, "
            "compact stubby natural crocodile legs and gently curling tail completely visible, half-lidded funny expression"
        ),
    },
    {
        "id": "22_prop_field_cannon",
        "gpu_slot": 1,
        "kind": "prop",
        "cutout": True,
        "framing_mode": "full_body",
        "width": 896,
        "height": 896,
        "refs": [],
        "seed_offset": 210,
        "prompt": (
            "Three-quarter side view of a classic antique bronze-and-oak wheeled historical field artillery cannon, "
            "cast patinated bronze barrel with subtle metallic sheen, sturdy dark oak carriage, large spoked wooden wheels with iron rims"
        ),
    },
    {
        "id": "23_bg_sunlit_ancient_market",
        "gpu_slot": 1,
        "kind": "background",
        "cutout": False,
        "framing_mode": "full_bleed_cg",
        "width": 1280,
        "height": 720,
        "refs": [],
        "seed_offset": 211,
        "prompt": (
            "Sunlit warm-terracotta ancient Mediterranean and Middle Eastern bazaar plaza courtyard, "
            "carved limestone arches, striped saffron and crimson woven fabric awnings, stacked ceramic amphorae and crates, "
            "crisp diagonal late-afternoon sunlight and cool blue architectural shadows across cobblestone ground"
        ),
    },
    {
        "id": "24_bg_royal_throne_hall",
        "gpu_slot": 1,
        "kind": "background",
        "cutout": False,
        "framing_mode": "full_bleed_cg",
        "width": 1280,
        "height": 720,
        "refs": [],
        "seed_offset": 212,
        "prompt": (
            "Grand candlelit historic stone palace throne hall interior, soaring carved pillars, tall hanging crimson-and-gold silk banners, "
            "warm golden angled clerestory light shafts cutting through subtle dust haze, polished stone steps leading up to an ornate vacant royal dais"
        ),
    },
]

KIND_STYLE_CLAUSES: dict[str, str] = {
    "character": CHARACTER_STYLE_CLAUSE,
    "prop": PROP_STYLE_CLAUSE,
    "mascot": MASCOT_STYLE_CLAUSE,
    "background": BACKGROUND_STYLE_CLAUSE,
}


def write_torch_constraints(path: Path = TORCH_CONSTRAINTS_PATH) -> list[str]:
    """Pin preinstalled torch stack + numpy/scipy so pip -U never breaks Jupyter C extensions."""
    pins: list[str] = []
    for pkg in ("torch", "torchaudio", "torchvision", "numpy", "scipy"):
        try:
            ver = importlib.metadata.version(pkg)
            pins.append(f"{pkg}=={ver}")
        except importlib.metadata.PackageNotFoundError:
            continue
    if pins:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("\n".join(pins) + "\n", encoding="utf-8")
    return pins


def build_prompt(spec: dict[str, Any]) -> str:
    """Strictly isolated per-kind positive prompt builder (zero cross-kind clause leakage)."""
    kind = str(spec["kind"])
    if kind not in KIND_STYLE_CLAUSES:
        raise ValueError(f"Unknown asset kind: {kind}")
    return f"{spec['prompt']}. {KIND_STYLE_CLAUSES[kind]}"


def get_negative_prompt(kind: str) -> str:
    """Returns true CFG negative prompt for the given asset kind."""
    if kind not in NEGATIVE_PROMPTS:
        raise ValueError(f"Unknown asset kind for negative prompt: {kind}")
    return NEGATIVE_PROMPTS[kind]


def is_image_corrupt_or_nan(img: Any) -> tuple[bool, float]:
    """Detects float16 NaN corruption or collapsed flat/black outputs (`std < 1.0`)."""
    import numpy as np  # type: ignore

    arr = np.asarray(img.convert("RGB"), dtype=np.float32)
    if np.isnan(arr).any() or np.isinf(arr).any():
        return True, 0.0
    std = float(arr.std())
    return std < 1.0, std


def defringe_backdrop_spill(
    img: Any,
    target_rgb: tuple[int, int, int] = CHROMA_BACKDROP_RGB,
    color_dist_thresh: float = 48.0,
) -> Any:
    """Hue-aware edge defringe targeting semi-transparent sage-grey (#8FA89B) backdrop spill.

    Zero blur or smoothing applied — preserves crisp undistilled cel linework verbatim.
    """
    import numpy as np  # type: ignore
    from PIL import Image  # type: ignore

    rgba = img.convert("RGBA")
    arr = np.array(rgba, dtype=np.uint8)
    alpha = arr[:, :, 3]
    rgb = arr[:, :, :3].astype(np.float32)
    tr, tg, tb = float(target_rgb[0]), float(target_rgb[1]), float(target_rgb[2])
    dist = np.sqrt((rgb[:, :, 0] - tr) ** 2 + (rgb[:, :, 1] - tg) ** 2 + (rgb[:, :, 2] - tb) ** 2)
    spill_mask = (alpha > 0) & (alpha < 225) & (dist <= color_dist_thresh)
    arr[spill_mask, 3] = 0
    return Image.fromarray(arr, mode="RGBA")


def save_scrubbed_png(img: Any, path: Path) -> None:
    """Rebuilds PNG strictly from raw pixel buffer (`pnginfo=None`, zero EXIF/tEXt/iTXt/caBX)."""
    from PIL import Image  # type: ignore

    mode = img.mode
    if mode not in ("RGB", "RGBA"):
        img = img.convert("RGBA" if "A" in mode else "RGB")
    clean = Image.frombytes(img.mode, img.size, img.tobytes())
    path.parent.mkdir(parents=True, exist_ok=True)
    clean.save(path, format="PNG", pnginfo=None)


def check_alpha_edge_clip(
    png_path: Path,
    framing_mode: str = "full_body",
    min_margin: float = 0.10,
    alpha_thresh: int = 16,
) -> dict[str, Any]:
    """Verifies transparent cutouts keep breathing room and never crop edges."""
    from PIL import Image  # type: ignore

    with Image.open(png_path) as im:
        w, h = im.size
        if framing_mode == "full_bleed_cg":
            return {"ok": True, "width": w, "height": h, "framing_mode": framing_mode, "clipped_borders": []}
        if "A" not in im.mode:
            return {"ok": False, "width": w, "height": h, "framing_mode": framing_mode, "reason": "missing_alpha"}
        alpha = im.convert("RGBA").getchannel("A")
        data = alpha.tobytes()
        bbox = alpha.point(lambda p: 255 if p >= alpha_thresh else 0).getbbox()
        if bbox is None:
            return {"ok": False, "width": w, "height": h, "framing_mode": framing_mode, "reason": "empty_alpha"}
        l_b, t_b, r_ex, b_ex = bbox
        m_top = t_b / max(1, h)
        m_bot = (h - b_ex) / max(1, h)
        m_left = l_b / max(1, w)
        m_right = (w - r_ex) / max(1, w)
        clipped: list[str] = []
        if sum(1 for x in range(w) if data[x] >= alpha_thresh) > 0:
            clipped.append("top")
        if framing_mode == "full_body" and sum(1 for x in range(w) if data[(h - 1) * w + x] >= alpha_thresh) > 0:
            clipped.append("bottom")
        if sum(1 for y in range(h) if data[y * w] >= alpha_thresh) > 0:
            clipped.append("left")
        if sum(1 for y in range(h) if data[y * w + (w - 1)] >= alpha_thresh) > 0:
            clipped.append("right")
        return {
            "ok": len(clipped) == 0 and min(m_top, m_left, m_right, m_bot if framing_mode == "full_body" else 1.0) >= min_margin * 0.5,
            "width": w,
            "height": h,
            "framing_mode": framing_mode,
            "margins": {"top": round(m_top, 3), "bottom": round(m_bot, 3), "left": round(m_left, 3), "right": round(m_right, 3)},
            "clipped_borders": clipped,
        }


def _assets_for_gpu(gpu_slot: int) -> list[dict[str, Any]]:
    return [s for s in ASSET_SPECS if int(s["gpu_slot"]) == gpu_slot]


def _write_mock_png(
    path: Path,
    width: int,
    height: int,
    fg_rgb: tuple[int, int, int],
    cutout: bool,
    bg_rgb: tuple[int, int, int] = CHROMA_BACKDROP_RGB,
    alpha_bg: bool = False,
) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    w = min(width, 96) if cutout else min(width, 128)
    h = min(height, 128) if cutout else min(height, 72)
    rows = []
    for y in range(h):
        row = bytearray([0])
        in_y = (int(h * 0.16) <= y < int(h * 0.84)) if cutout else True
        for x in range(w):
            in_x = (int(w * 0.22) <= x < int(w * 0.78)) if cutout else True
            if in_x and in_y:
                row.extend((*fg_rgb, 255))
            else:
                row.extend((*bg_rgb, 0 if alpha_bg else 255))
        rows.append(bytes(row))
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(b"".join(rows))) + chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


def _gpu_monitor_loop(stop_event: threading.Event, interval_sec: int = 25) -> None:
    while not stop_event.is_set():
        try:
            out = subprocess.check_output(
                [
                    "nvidia-smi",
                    "--query-gpu=index,name,utilization.gpu,memory.used,memory.total",
                    "--format=csv,noheader",
                ],
                text=True,
                stderr=subprocess.DEVNULL,
            ).strip()
            if out:
                print(f"[nvidia-smi] {out.replace(chr(10), ' | ')}", flush=True)
        except Exception:
            pass
        stop_event.wait(interval_sec)


def _encode_one(enc_pipe: Any, text: str, device: Any) -> dict[str, Any]:
    import torch  # type: ignore

    out = enc_pipe.encode_prompt(prompt=text, device=device)
    if isinstance(out, tuple):
        prompt_embeds = out[0].detach().to("cpu")
        text_ids = out[1].detach().to("cpu") if len(out) > 1 and isinstance(out[1], torch.Tensor) else None
    else:
        prompt_embeds = out.detach().to("cpu")
        text_ids = None
    return {"prompt_embeds": prompt_embeds, "text_ids": text_ids}


def _preencode_all_prompts(embeds_dir: Path, mock_backend: bool) -> None:
    """Phase A (Parent, cuda:0 only): pre-encode 24 positive + 4 negative prompts and free text encoder."""
    embeds_dir.mkdir(parents=True, exist_ok=True)
    if mock_backend:
        for spec in ASSET_SPECS:
            (embeds_dir / f"pos_{spec['id']}.json").write_text(
                json.dumps({"prompt": build_prompt(spec), "kind": spec["kind"]}),
                encoding="utf-8",
            )
        for kind, neg_text in NEGATIVE_PROMPTS.items():
            (embeds_dir / f"neg_{kind}.json").write_text(
                json.dumps({"negative_prompt": neg_text, "kind": kind}),
                encoding="utf-8",
            )
        return

    import torch  # type: ignore
    from diffusers import Flux2KleinPipeline  # type: ignore

    call_params = set(inspect.signature(Flux2KleinPipeline.__call__).parameters.keys())
    assert "negative_prompt_embeds" in call_params, (
        f"Flux2KleinPipeline.__call__ missing negative_prompt_embeds (got: {sorted(call_params)})"
    )

    hf_token = os.environ.get("HF_TOKEN", "").strip() or None
    major, _minor = torch.cuda.get_device_capability(0)
    dtype = torch.float16 if major < 8 else torch.bfloat16

    print(f"[Phase A] Loading text encoder ONLY for {APPROVED_MODEL_REPO_ID} on cuda:0 ({dtype})...", flush=True)
    enc_pipe = Flux2KleinPipeline.from_pretrained(
        APPROVED_MODEL_REPO_ID,
        transformer=None,
        vae=None,
        torch_dtype=dtype,
        low_cpu_mem_usage=True,
        token=hf_token,
    )
    if getattr(enc_pipe, "text_encoder", None) is not None:
        enc_pipe.text_encoder.to("cuda:0")

    device = torch.device("cuda:0")
    with torch.inference_mode():
        for spec in ASSET_SPECS:
            payload = _encode_one(enc_pipe, build_prompt(spec), device)
            torch.save(payload, embeds_dir / f"pos_{spec['id']}.pt")
        for kind, neg_text in NEGATIVE_PROMPTS.items():
            payload = _encode_one(enc_pipe, neg_text, device)
            torch.save(payload, embeds_dir / f"neg_{kind}.pt")

    print(
        f"[Phase A] Saved {len(ASSET_SPECS)} positive + {len(NEGATIVE_PROMPTS)} negative embeds to {embeds_dir}; freeing text encoder...",
        flush=True,
    )
    del enc_pipe
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def _run_gpu_worker(payload: dict[str, Any]) -> dict[str, Any]:
    """Phase B (Parallel GPU Worker): DiT + VAE ONLY (~8.4 GB / 15 GiB VRAM per T4)."""
    gpu_index: int = payload["gpu_index"]
    embeds_dir = Path(payload["embeds_dir"])
    raw_rgb_dir = Path(payload["raw_rgb_dir"])
    raw_rgb_dir.mkdir(parents=True, exist_ok=True)
    mock_backend: bool = payload["mock_backend"]
    stagger_sec: int = payload["stagger_sec"]
    base_seed: int = payload["base_seed"]
    steps: int = payload["num_inference_steps"]
    guidance_scale: float = payload["guidance_scale"]
    specs = _assets_for_gpu(gpu_index)

    if not mock_backend:
        os.environ["CUDA_VISIBLE_DEVICES"] = str(gpu_index)
        os.environ["HF_HOME"] = "/tmp/hf_cache"
        os.environ["HUGGINGFACE_HUB_CACHE"] = "/tmp/hf_cache/hub"
        os.environ["USE_TF"] = "0"
        os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"
        if stagger_sec > 0:
            print(f"[Phase B | GPU {gpu_index}] Staggering model load by {stagger_sec}s...", flush=True)
            time.sleep(stagger_sec)

    pipe = None
    call_params: set[str] = set()
    active_dtype = None
    if not mock_backend:
        import torch  # type: ignore
        from diffusers import Flux2KleinPipeline  # type: ignore

        hf_token = os.environ.get("HF_TOKEN", "").strip() or None
        major, _minor = torch.cuda.get_device_capability(0)
        active_dtype = torch.float16 if major < 8 else torch.bfloat16
        print(
            f"[Phase B | GPU {gpu_index}] Loading DiT+VAE ONLY ({APPROVED_MODEL_REPO_ID}, "
            f"text_encoder=None, tokenizer=None, {active_dtype}, steps={steps}, cfg={guidance_scale})...",
            flush=True,
        )
        pipe = Flux2KleinPipeline.from_pretrained(
            APPROVED_MODEL_REPO_ID,
            text_encoder=None,
            tokenizer=None,
            torch_dtype=active_dtype,
            low_cpu_mem_usage=True,
            token=hf_token,
        )
        pipe.to("cuda")
        if hasattr(pipe, "vae") and hasattr(pipe.vae, "enable_slicing"):
            pipe.vae.enable_slicing()
        call_params = set(inspect.signature(pipe.__call__).parameters.keys())
        assert "negative_prompt_embeds" in call_params, (
            f"Flux2KleinPipeline.__call__ missing negative_prompt_embeds (got: {sorted(call_params)})"
        )
        gc.collect()

    saved_raw_rgb: dict[str, str] = {}
    fg_rgb = (232, 184, 109) if gpu_index == 0 else (208, 124, 106)

    for idx, spec in enumerate(specs):
        asset_id = spec["id"]
        kind = spec["kind"]
        raw_path = raw_rgb_dir / f"{asset_id}.png"
        seed = base_seed + spec["seed_offset"]

        if mock_backend:
            _write_mock_png(raw_path, spec["width"], spec["height"], fg_rgb, bool(spec["cutout"]), alpha_bg=False)
        else:
            import torch  # type: ignore
            from PIL import Image  # type: ignore

            # Always load clean pre-cutout RGB reference(s), NEVER an RGBA cutout!
            ref_imgs = [Image.open(saved_raw_rgb[r]).convert("RGB") for r in spec["refs"] if r in saved_raw_rgb]
            pos_data = torch.load(embeds_dir / f"pos_{asset_id}.pt", map_location="cpu", weights_only=True)
            neg_data = torch.load(embeds_dir / f"neg_{kind}.pt", map_location="cpu", weights_only=True)
            prompt_embeds = pos_data["prompt_embeds"].to(device="cuda", dtype=active_dtype)
            neg_embeds = neg_data["prompt_embeds"].to(device="cuda", dtype=active_dtype)
            text_ids = pos_data.get("text_ids")
            neg_text_ids = neg_data.get("text_ids")

            def _invoke(p_embeds: Any, n_embeds: Any, t_ids: Any, nt_ids: Any) -> Any:
                gen = torch.Generator(device="cpu").manual_seed(seed)
                kwargs: dict[str, Any] = {
                    "prompt_embeds": p_embeds,
                    "negative_prompt_embeds": n_embeds,
                    "width": spec["width"],
                    "height": spec["height"],
                    "num_inference_steps": steps,
                    "guidance_scale": guidance_scale,
                    "generator": gen,
                }
                if t_ids is not None and "text_ids" in call_params:
                    kwargs["text_ids"] = t_ids.to(device="cuda")
                if nt_ids is not None and "negative_text_ids" in call_params:
                    kwargs["negative_text_ids"] = nt_ids.to(device="cuda")
                if len(ref_imgs) == 1:
                    kwargs["image"] = ref_imgs[0]
                elif len(ref_imgs) > 1:
                    kwargs["image"] = ref_imgs
                return pipe(**kwargs).images[0]  # type: ignore[misc]

            img = _invoke(prompt_embeds, neg_embeds, text_ids, neg_text_ids)
            bad, std = is_image_corrupt_or_nan(img)
            if bad:
                print(
                    f"[Phase B | GPU {gpu_index}] NaN/flat image detected on {asset_id} (std={std:.3f}); "
                    "upcasting VAE to float32 / switching bfloat16 and retrying...",
                    flush=True,
                )
                if hasattr(pipe, "vae") and pipe.vae is not None:
                    pipe.vae.to(dtype=torch.float32)
                if active_dtype == torch.float16:
                    active_dtype = torch.bfloat16
                    pipe.to(dtype=torch.bfloat16)
                    if hasattr(pipe, "vae") and pipe.vae is not None:
                        pipe.vae.to(dtype=torch.float32)
                    prompt_embeds = pos_data["prompt_embeds"].to(device="cuda", dtype=torch.bfloat16)
                    neg_embeds = neg_data["prompt_embeds"].to(device="cuda", dtype=torch.bfloat16)
                img = _invoke(prompt_embeds, neg_embeds, text_ids, neg_text_ids)
                bad2, std2 = is_image_corrupt_or_nan(img)
                print(f"[Phase B | GPU {gpu_index}] Retry {asset_id}: std={std2:.2f}, corrupt={bad2}", flush=True)
                std = std2

            # Raw undistilled pixels saved with zero blur/smoothing filter
            img.convert("RGB").save(raw_path, format="PNG")
            print(
                f"[Phase B | GPU {gpu_index}] [{idx + 1}/{len(specs)}] raw RGB saved: {asset_id} (std={std:.1f})",
                flush=True,
            )

        saved_raw_rgb[asset_id] = str(raw_path)

    return {"gpu_index": gpu_index, "raw_rgb_paths": saved_raw_rgb}


def _init_cpu_rembg_session() -> Any:
    """Create ONE CPU birefnet-general session using all available CPU cores."""
    from rembg import new_session as rembg_new_session  # type: ignore

    n_threads = os.cpu_count() or 4
    print(
        f"[Phase C] Loading single CPU rembg ({APPROVED_REMBG_WEIGHT}) session "
        f"(U2NET_HOME={os.environ['U2NET_HOME']}, intra_op_num_threads={n_threads})...",
        flush=True,
    )
    try:
        import onnxruntime as ort  # type: ignore

        sess_opts = ort.SessionOptions()
        sess_opts.intra_op_num_threads = n_threads
        sess_opts.inter_op_num_threads = max(1, min(4, n_threads // 2))
        return rembg_new_session(APPROVED_REMBG_WEIGHT, providers=["CPUExecutionProvider"], sess_opts=sess_opts)
    except Exception as exc:
        print(f"[Phase C] SessionOptions fallback to default CPUExecutionProvider ({exc})", flush=True)
        return rembg_new_session(APPROVED_REMBG_WEIGHT, providers=["CPUExecutionProvider"])


def _postprocess_cutouts_and_package(
    raw_rgb_dir: Path,
    output_dir: Path,
    zip_path: Path,
    base_seed: int,
    num_inference_steps: int,
    guidance_scale: float,
    mock_backend: bool,
) -> dict[str, Any]:
    """Phase C (Parent, post-Pool): single multi-core CPU rembg session + ThreadPool scrub/defringe/edge-clip."""
    os.environ["U2NET_HOME"] = "/tmp/u2net"
    rembg_session = None if mock_backend else _init_cpu_rembg_session()

    cutout_specs = [s for s in ASSET_SPECS if s["cutout"]]
    total_cutouts = len(cutout_specs)
    cutout_images: dict[str, Any] = {}

    for ci, spec in enumerate(cutout_specs, start=1):
        asset_id = spec["id"]
        print(f"[Phase C] [{ci}/{total_cutouts}] Cutting out {asset_id}...", flush=True)
        if not mock_backend:
            from PIL import Image  # type: ignore
            from rembg import remove as rembg_remove  # type: ignore

            raw_path = raw_rgb_dir / f"{asset_id}.png"
            with Image.open(raw_path) as raw_im:
                cutout_images[asset_id] = rembg_remove(raw_im.convert("RGB"), session=rembg_session)

    def _finalize_one(spec: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
        asset_id = spec["id"]
        gpu_slot = int(spec["gpu_slot"])
        slot_dir = output_dir / f"gpu{gpu_slot}"
        slot_dir.mkdir(parents=True, exist_ok=True)
        raw_path = raw_rgb_dir / f"{asset_id}.png"
        out_path = slot_dir / f"{asset_id}.png"
        seed = base_seed + spec["seed_offset"]
        fg_rgb = (232, 184, 109) if gpu_slot == 0 else (208, 124, 106)

        if mock_backend:
            if spec["cutout"]:
                _write_mock_png(out_path, spec["width"], spec["height"], fg_rgb, True, alpha_bg=True)
            else:
                from PIL import Image  # type: ignore

                with Image.open(raw_path) as im:
                    save_scrubbed_png(im, out_path)
        else:
            from PIL import Image  # type: ignore

            if spec["cutout"]:
                defringed = defringe_backdrop_spill(cutout_images[asset_id], target_rgb=CHROMA_BACKDROP_RGB)
                save_scrubbed_png(defringed, out_path)
            else:
                with Image.open(raw_path) as raw_im:
                    save_scrubbed_png(raw_im.convert("RGB"), out_path)

        clip_report = check_alpha_edge_clip(out_path, spec["framing_mode"])
        asset_entry = {
            "id": asset_id,
            "gpu_index": gpu_slot,
            "kind": spec["kind"],
            "path": f"gpu{gpu_slot}/{asset_id}.png",
            "seed": seed,
            "width": spec["width"],
            "height": spec["height"],
            "cutout": bool(spec["cutout"]),
            "refs": list(spec["refs"]),
            "edge_clip_ok": clip_report["ok"],
        }
        return asset_entry, clip_report

    max_workers = max(1, os.cpu_count() or 4)
    all_assets: list[dict[str, Any]] = []
    edge_reports: dict[str, dict[str, Any]] = {}
    with ThreadPoolExecutor(max_workers=max_workers) as executor:
        results = list(executor.map(_finalize_one, ASSET_SPECS))
    for asset_entry, clip_report in results:
        all_assets.append(asset_entry)
        edge_reports[asset_entry["id"]] = clip_report

    build_grid_sheet(
        "GPU 0 — Males, Ref-Locked Admiral Poses & Naval Assets (12)",
        _assets_for_gpu(0),
        cols=4,
        rows=3,
        output_dir=output_dir,
        out_path=output_dir / "gpu0_males_and_naval_sheet.png",
    )
    build_grid_sheet(
        "GPU 1 — Females Across Ages, Ref-Locked Queen Poses & World Assets (12)",
        _assets_for_gpu(1),
        cols=4,
        rows=3,
        output_dir=output_dir,
        out_path=output_dir / "gpu1_females_and_world_sheet.png",
    )
    build_grid_sheet(
        "Proof v2 — Locked Style A Overview (FLUX.2-klein-base-4B, 35 steps, CFG 4.0, 24 Assets)",
        ASSET_SPECS,
        cols=6,
        rows=4,
        output_dir=output_dir,
        out_path=output_dir / "all_24_overview_sheet.png",
    )

    now_iso = datetime.now(timezone.utc).isoformat()
    (output_dir / "edge_clip_report.json").write_text(json.dumps(edge_reports, indent=2), encoding="utf-8")
    (output_dir / "licenses.json").write_text(json.dumps(build_licenses_json(now_iso), indent=2), encoding="utf-8")
    (output_dir / "proof_manifest.json").write_text(
        json.dumps(
            {
                "schema_version": "2.0.0",
                "generated_at": now_iso,
                "style_id": LOCKED_STYLE_ID,
                "model_repo_id": APPROVED_MODEL_REPO_ID,
                "license": APPROVED_MODEL_LICENSE,
                "num_inference_steps": num_inference_steps,
                "guidance_scale": guidance_scale,
                "chroma_backdrop_hex": CHROMA_BACKDROP_HEX,
                "architecture": "3_phase_preencoded_cfg_dit_parallel_multicore_cpu_rembg",
                "total_assets": len(all_assets),
                "assets": all_assets,
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    zip_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(output_dir.rglob("*")):
            if file_path.is_file():
                zf.write(file_path, arcname=file_path.relative_to(output_dir))

    return {"total_assets": len(all_assets), "edge_reports": edge_reports}


def build_grid_sheet(
    title: str,
    specs: list[dict[str, Any]],
    cols: int,
    rows: int,
    output_dir: Path,
    out_path: Path,
) -> None:
    from PIL import Image, ImageDraw  # type: ignore

    tile_w = 340 if cols >= 6 else 420
    tile_h = 260 if cols >= 6 else 310
    label_h = 30
    header_h = 54
    sheet = Image.new("RGB", (cols * tile_w, header_h + rows * (tile_h + label_h)), (28, 24, 21))
    draw = ImageDraw.Draw(sheet)
    draw.text((20, 18), title, fill=(232, 184, 109))

    for idx, spec in enumerate(specs):
        r = idx // cols
        c = idx % cols
        x0 = c * tile_w
        y0 = header_h + r * (tile_h + label_h)
        draw.rectangle(
            [x0 + 4, y0 + 4, x0 + tile_w - 4, y0 + tile_h + label_h - 4],
            fill=(42, 48, 46),
            outline=(232, 184, 109),
            width=2,
        )
        draw.text((x0 + 10, y0 + 8), f"{spec['id']} [{spec['kind']}]", fill=(245, 234, 212))
        p = output_dir / f"gpu{spec['gpu_slot']}" / f"{spec['id']}.png"
        if p.exists():
            with Image.open(p) as im:
                im_rgba = im.convert("RGBA")
                im_rgba.thumbnail((tile_w - 18, tile_h - 14))
                paste_x = x0 + (tile_w - im_rgba.width) // 2
                paste_y = y0 + label_h + (tile_h - im_rgba.height) // 2
                sheet.paste(im_rgba.convert("RGB"), (paste_x, paste_y), im_rgba)
    save_scrubbed_png(sheet, out_path)


def build_licenses_json(verified_at: str) -> dict[str, Any]:
    return {
        "schema_version": "1.0.0",
        "episode_id": "history_style_proof_v2",
        "category": "history",
        "commercial_safe": True,
        "generated_at": verified_at,
        "entries": [
            {
                "asset_id": "flux2_klein_base_4b",
                "kind": "image_model",
                "name": "FLUX.2 Klein Base 4B",
                "provider_or_author": "Black Forest Labs",
                "license": APPROVED_MODEL_LICENSE,
                "usage_stage": "final",
                "source_url": APPROVED_MODEL_REPO_URL,
                "attribution_required": False,
                "verified_at": verified_at,
            },
            {
                "asset_id": "rembg_birefnet_general",
                "kind": "other",
                "name": "rembg (birefnet-general)",
                "provider_or_author": "Daniel Gatis",
                "license": "MIT",
                "usage_stage": "final",
                "source_url": APPROVED_REMBG_URL,
                "attribution_required": False,
                "verified_at": verified_at,
            },
        ],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Proof v2: Dual-GPU Kaggle T4 x 2 FLUX.2-klein-base-4B Style-A Stress Test")
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--zip-out", default="/kaggle/working/history_style_proof_v2_outputs.zip")
    parser.add_argument("--embeds-dir", default=str(DEFAULT_PROMPT_EMBEDS_DIR))
    parser.add_argument("--raw-rgb-dir", default=str(DEFAULT_RAW_RGB_DIR))
    parser.add_argument("--base-seed", type=int, default=1904)
    parser.add_argument("--num-inference-steps", type=int, default=DEFAULT_NUM_INFERENCE_STEPS)
    parser.add_argument("--guidance-scale", type=float, default=DEFAULT_GUIDANCE_SCALE)
    parser.add_argument("--stagger-sec", type=int, default=6)
    parser.add_argument("--mock-backend", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)

    output_dir = Path(args.output_dir)
    embeds_dir = Path(args.embeds_dir)
    raw_rgb_dir = Path(args.raw_rgb_dir)

    if args.dry_run:
        print(
            json.dumps(
                {
                    "model_repo_id": APPROVED_MODEL_REPO_ID,
                    "model_repo_url": APPROVED_MODEL_REPO_URL,
                    "license": APPROVED_MODEL_LICENSE,
                    "style_id": LOCKED_STYLE_ID,
                    "num_inference_steps": args.num_inference_steps,
                    "guidance_scale": args.guidance_scale,
                    "rembg_weight": APPROVED_REMBG_WEIGHT,
                    "chroma_backdrop_hex": CHROMA_BACKDROP_HEX,
                    "architecture": "3_phase_preencoded_cfg_dit_parallel_multicore_cpu_rembg",
                    "gpu_counts": {
                        "cuda:0": len(_assets_for_gpu(0)),
                        "cuda:1": len(_assets_for_gpu(1)),
                    },
                    "total_assets": len(ASSET_SPECS),
                    "cutout_assets": sum(1 for s in ASSET_SPECS if s["cutout"]),
                    "negative_kinds": sorted(NEGATIVE_PROMPTS.keys()),
                    "embeds_dir": str(embeds_dir),
                    "raw_rgb_dir": str(raw_rgb_dir),
                    "hf_home": os.environ.get("HF_HOME"),
                    "u2net_home": os.environ.get("U2NET_HOME"),
                },
                indent=2,
            )
        )
        return 0

    output_dir.mkdir(parents=True, exist_ok=True)
    write_torch_constraints()

    # Pre-download weights once into /tmp/hf_cache before Phase A
    if not args.mock_backend:
        from huggingface_hub import snapshot_download  # type: ignore

        print(f"[setup] Pre-downloading {APPROVED_MODEL_REPO_ID} into {os.environ['HF_HOME']}...", flush=True)
        snapshot_download(repo_id=APPROVED_MODEL_REPO_ID, token=os.environ.get("HF_TOKEN") or None)

    # Phase A: Parent pre-encodes all 24 positive + 4 negative prompts on cuda:0 and frees text encoder
    _preencode_all_prompts(embeds_dir, args.mock_backend)

    # Phase B: 2 Parallel Spawn Workers (DiT + VAE ONLY on cuda:0 and cuda:1)
    stop_mon = threading.Event()
    mon_thread = threading.Thread(target=_gpu_monitor_loop, args=(stop_mon, 25), daemon=True)
    if not args.mock_backend:
        mon_thread.start()

    try:
        ctx = mp.get_context("spawn")
        payloads = [
            {
                "gpu_index": 0,
                "embeds_dir": str(embeds_dir),
                "raw_rgb_dir": str(raw_rgb_dir),
                "mock_backend": args.mock_backend,
                "stagger_sec": 0,
                "base_seed": args.base_seed,
                "num_inference_steps": args.num_inference_steps,
                "guidance_scale": args.guidance_scale,
            },
            {
                "gpu_index": 1,
                "embeds_dir": str(embeds_dir),
                "raw_rgb_dir": str(raw_rgb_dir),
                "mock_backend": args.mock_backend,
                "stagger_sec": 0 if args.mock_backend else args.stagger_sec,
                "base_seed": args.base_seed,
                "num_inference_steps": args.num_inference_steps,
                "guidance_scale": args.guidance_scale,
            },
        ]
        with ctx.Pool(processes=2) as pool:
            pool.map(_run_gpu_worker, payloads)
    finally:
        stop_mon.set()

    # Phase C: Parent runs ONE multi-core CPU rembg session + ThreadPool scrub/defringe/contact sheets
    zip_path = Path(args.zip_out)
    summary = _postprocess_cutouts_and_package(
        raw_rgb_dir,
        output_dir,
        zip_path,
        args.base_seed,
        args.num_inference_steps,
        args.guidance_scale,
        args.mock_backend,
    )

    if not args.mock_backend:
        shutil.rmtree(embeds_dir, ignore_errors=True)

    print(f"[done] Proof v2 complete: {summary['total_assets']} assets + 3 contact sheets -> {zip_path}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
