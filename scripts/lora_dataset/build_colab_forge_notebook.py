"""Build the lean production-only Google Colab Pro (A100 default / L4 / G4, pure bf16)
Asset Forge Notebook and v2.0.0 episode manifest example for Buried Timeline (BTIMELINE2D.).

Writes:
  shows/_forges/lora_dataset_work/colab_package/forge_btimeline2d_colab.ipynb
  shows/_forges/lora_dataset_work/colab_package/forge_job_example.json

Strictly LOCAL build only. Reuses style-leak and backdrop-hygiene rules from
verify_captions_lint.py.
"""

from __future__ import annotations

import ast
import json
import pprint
import re
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from verify_captions_lint import (
    FORBIDDEN_FORGE_BACKDROP_HEX,
    FORBIDDEN_FORGE_BACKDROP_TERMS,
    FORBIDDEN_STRAY_SHADOW_TERMS,
    PRODUCTION_COOL_GREY_HEX,
    PRODUCTION_COOL_GREY_PHRASE,
    PRODUCTION_WARM_CREAM_HEX,
    PRODUCTION_WARM_CREAM_PHRASE,
    STYLE_LEAK_RES,
    STYLE_LEAK_TERMS,
    TRIGGER_PREFIX,
    find_forbidden_backdrop_hits,
    find_forbidden_shadow_hits,
)

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
COLAB_PKG_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work" / "colab_package"
OUT_NB_PATH = COLAB_PKG_DIR / "forge_btimeline2d_colab.ipynb"
OUT_EXAMPLE_JSON = COLAB_PKG_DIR / "forge_job_example.json"

# ==============================================================================
# LOCKED PRODUCTION DEFAULTS (Option A Whole-Scene + Post-Phase 4B Benchmarks)
# ==============================================================================
LOCKED_LORA_KEY = "ep08"
LOCKED_STEPS = 28
LOCKED_CFG = 4.0
LOCKED_SCENE_BEAT_BASE_MULT = 0.90
LOCKED_SCENE_BEAT_CI_MULT = 0.80
LOCKED_CHAR_MULT = 0.95
LOCKED_ENV_MULT = 0.75
LOCKED_PROP_MULT = 0.75

# ==============================================================================
# EXAMPLE EPISODE MANIFEST TEMPLATE (forge_job_example.json)
# ==============================================================================
ADMIRAL_IDENTITY_ANCHOR = (
    "light-skinned early 19th-century British naval admiral with sandy-brown hair, "
    "a dark navy bicorne hat with gold trim, a dark blue tailcoat with ornate gold epaulets, "
    "a pinned empty right sleeve, and white breeches with black knee boots"
)

EXAMPLE_EPISODE_JOB: dict[str, Any] = {
    "schema_version": "2.0.0",
    "episode_id": "ep01_demo",
    "category": "history",
    "world_tag": "age_of_sail_1805",
    "era": "1805 Napoleonic naval war",
    "notes": (
        "Production-only BTIMELINE2D. Episode Forge manifest (Option A Whole-Scene Flat-Stage primary "
        "~75% + reusable cutouts/overlays ~25%). Upload edited copy to "
        "MyDrive/btimeline2d_lora/jobs/<episode_id>/forge_job.json. Run STAGE_FILTER='stage1' first, "
        "pick the cleanest scene_beats base_reference.png & chunkiest chibi master_reference.png from "
        "stage1_master_candidates.jpg and save them on Drive, then run STAGE_FILTER='stage2'."
    ),
    "defaults": {
        "lora": LOCKED_LORA_KEY,
        "scene_beat_lora": LOCKED_LORA_KEY,
        "scene_beat_base_multiplier": LOCKED_SCENE_BEAT_BASE_MULT,
        "scene_beat_ci_multiplier": LOCKED_SCENE_BEAT_CI_MULT,
        "scene_beat_steps": LOCKED_STEPS,
        "scene_beat_guidance": LOCKED_CFG,
        "character_lora": LOCKED_LORA_KEY,
        "character_multiplier": LOCKED_CHAR_MULT,
        "character_steps": LOCKED_STEPS,
        "character_guidance": LOCKED_CFG,
        "env_lora": LOCKED_LORA_KEY,
        "env_multiplier": LOCKED_ENV_MULT,
        "env_steps": LOCKED_STEPS,
        "env_guidance": LOCKED_CFG,
        "prop_lora": LOCKED_LORA_KEY,
        "prop_multiplier": LOCKED_PROP_MULT,
        "prop_steps": LOCKED_STEPS,
        "prop_guidance": LOCKED_CFG,
    },
    "scene_beats": [
        {
            "scene_id": "sc01_admiralty_orders",
            "era": "1805 Napoleonic naval war",
            "world_tag": "age_of_sail_1805",
            "base_frame": {
                "num_seeds": 2,
                "seeds": [701, 702],
                "default_seed": 701,
                "width": 1344,
                "height": 768,
                "multiplier": LOCKED_SCENE_BEAT_BASE_MULT,
                "prompt": (
                    f"{TRIGGER_PREFIX}Medium shot facing a bright eye-level office back wall with a "
                    "warm cream wall, a simple round wall clock, a chunky dark wooden filing cabinet "
                    "on the left topped with neat stacks of books, and an open wooden doorway on the "
                    "right, standing firmly on the straight floor line and filling most of the frame "
                    "height are a short chunky light-skinned 18th-century officer in a navy coat and "
                    "bicorne hat saluting stiffly in the center and a short chunky mustached civilian "
                    "clerk in a white shirt and dark trousers clasping his hands in the doorway."
                ),
            },
            "reaction_frames": [
                {
                    "beat_id": "beat_shock",
                    "seed": 711,
                    "width": 1344,
                    "height": 768,
                    "multiplier": LOCKED_SCENE_BEAT_CI_MULT,
                    "prompt": (
                        f"{TRIGGER_PREFIX}Medium shot of the exact same bright eye-level office room "
                        "from the reference image keeping the warm cream back wall, round wall clock, "
                        "chunky dark wooden filing cabinet with stacks of books, straight floor line, "
                        "and open wooden doorway locked in the exact same positions, changing only the "
                        "two characters so the officer throws both arms up in panicked shock with wide "
                        "eyes and open mouth while the mustached clerk leans backward in alarm."
                    ),
                },
                {
                    "beat_id": "beat_deadpan",
                    "seed": 712,
                    "width": 1344,
                    "height": 768,
                    "multiplier": LOCKED_SCENE_BEAT_CI_MULT,
                    "prompt": (
                        f"{TRIGGER_PREFIX}Medium shot of the exact same bright eye-level office room "
                        "from the reference image keeping the warm cream back wall, round wall clock, "
                        "chunky dark wooden filing cabinet with stacks of books, straight floor line, "
                        "and open wooden doorway locked in the exact same positions, changing only the "
                        "two characters so the officer stares flatly with half-lidded eyes and arms "
                        "crossed while the mustached clerk holds up a tiny folded telegram slip."
                    ),
                },
            ],
        }
    ],
    "assets": {
        "characters": [
            {
                "asset_id": "admiral_nelson_demo",
                "name": "Admiral Horatio Nelson (Demo)",
                "origin_type": "historical_figure",
                "reusable_as_cameo": True,
                "world_tag": "age_of_sail_1805",
                "era": "1805",
                "silhouette_shape": "bicorne_naval_coat",
                "dominant_colors": ["#1E2D45", "#E8B86D", "#F2EDE4"],
                "tags": ["history", "naval", "admiral", "1805"],
                "identity_anchor": ADMIRAL_IDENTITY_ANCHOR,
                "layout_metrics": {
                    "scale_ratio": 1.0,
                    "facing_default": "right",
                    "ground_anchor_y": 0.94,
                    "waist_occlusion_y": 0.62,
                    "framing_mode": "full_body",
                },
                "master_reference": {
                    "num_seeds": 3,
                    "seeds": [101, 202, 303],
                    "default_seed": 101,
                    "width": 1024,
                    "height": 1024,
                    "bg_hex": PRODUCTION_WARM_CREAM_HEX,
                    "prompt": (
                        f"{TRIGGER_PREFIX}Full-body front view of a {ADMIRAL_IDENTITY_ANCHOR} "
                        f"standing upright with hands relaxed and composed posture, "
                        f"on a {PRODUCTION_WARM_CREAM_PHRASE}."
                    ),
                },
                "poses": [
                    {
                        "pose_id": "pointing_command",
                        "framing_mode": "full_body",
                        "bg_hex": PRODUCTION_WARM_CREAM_HEX,
                        "width": 1024,
                        "height": 1024,
                        "seed": 701,
                        "prompt": (
                            f"{TRIGGER_PREFIX}Full-body three-quarter front view of the same "
                            "{identity_anchor} from the reference image raising his left arm to point "
                            "toward the horizon with determined brows and open mouth giving orders, "
                            f"on a {PRODUCTION_WARM_CREAM_PHRASE}."
                        ),
                    },
                    {
                        "pose_id": "shocked_bust",
                        "framing_mode": "waist_up",
                        "bg_hex": PRODUCTION_COOL_GREY_HEX,
                        "width": 1024,
                        "height": 1024,
                        "seed": 702,
                        "prompt": (
                            f"{TRIGGER_PREFIX}Medium close-up bust shot front view of the same "
                            "{identity_anchor} from the reference image with wide shocked eyes, "
                            "raised eyebrows, and stunned open mouth, "
                            f"on a {PRODUCTION_COOL_GREY_PHRASE}."
                        ),
                    },
                    {
                        "pose_id": "side_stride_walk",
                        "framing_mode": "full_body",
                        "bg_hex": PRODUCTION_WARM_CREAM_HEX,
                        "width": 1024,
                        "height": 1024,
                        "seed": 703,
                        "prompt": (
                            f"{TRIGGER_PREFIX}Full-body side profile facing right of the same "
                            "{identity_anchor} from the reference image striding briskly forward with "
                            "left boot extended ahead and right boot lifted behind, "
                            f"on a {PRODUCTION_WARM_CREAM_PHRASE}."
                        ),
                    },
                ],
                "action_pairs": [
                    {
                        "cycle_id": "salute_wave",
                        "fps": 4,
                        "num_seeds": 2,
                        "bg_hex": PRODUCTION_WARM_CREAM_HEX,
                        "width": 1024,
                        "height": 1024,
                        "notes": (
                            "Planted 2-frame front/three-quarter micro-beat (250 ms/frame preview GIF). "
                            "Pick the tightest stance match from each frame's 2-seed candidates locally."
                        ),
                        "frames": [
                            {
                                "frame_id": "f1_wave_left",
                                "seeds": [811, 812],
                                "prompt": (
                                    f"{TRIGGER_PREFIX}Full-body front view of the same "
                                    "{identity_anchor} from the reference image planted with both boots "
                                    "still while raising his left hand slightly tilted left in a cheerful wave, "
                                    f"on a {PRODUCTION_WARM_CREAM_PHRASE}."
                                ),
                            },
                            {
                                "frame_id": "f2_wave_right",
                                "seeds": [821, 822],
                                "prompt": (
                                    f"{TRIGGER_PREFIX}Full-body front view of the same "
                                    "{identity_anchor} from the reference image planted with both boots "
                                    "still while tilting his raised left hand slightly right in a cheerful wave, "
                                    f"on a {PRODUCTION_WARM_CREAM_PHRASE}."
                                ),
                            },
                        ],
                    }
                ],
                "mini_cycles": [],
            }
        ],
        "archetypes": [],
        "props": [
            {
                "asset_id": "brass_sextant_demo",
                "name": "Brass Marine Sextant (Demo)",
                "origin_type": "shared_prop",
                "reusable_as_cameo": True,
                "world_tag": "age_of_sail_1805",
                "era": "1805",
                "silhouette_shape": "triangular_brass_instrument",
                "dominant_colors": ["#D9A441", "#5A402A", "#F2EDE4"],
                "tags": ["history", "naval", "prop", "navigation"],
                "layout_metrics": {
                    "scale_ratio": 0.45,
                    "facing_default": "front",
                    "ground_anchor_y": 0.9,
                    "framing_mode": "full_body",
                },
                "master_reference": {
                    "width": 1024,
                    "height": 1024,
                    "seed": 901,
                    "bg_hex": PRODUCTION_WARM_CREAM_HEX,
                    "prompt": (
                        f"{TRIGGER_PREFIX}Isolated object three-quarter front view of an antique brass "
                        "marine sextant with curved degree arc, small dark viewing eyepiece, adjustable "
                        "index arm, polished wooden handle, and fine engraved markings, "
                        f"on a {PRODUCTION_WARM_CREAM_PHRASE}."
                    ),
                },
                "poses": [],
            }
        ],
        "vehicles": [],
        "locations": [
            {
                "asset_id": "battleship_bridge_demo",
                "name": "Sailing Flagship Quarterdeck (Demo)",
                "origin_type": "location_plate",
                "reusable_as_cameo": True,
                "world_tag": "age_of_sail_1805",
                "era": "1805",
                "silhouette_shape": "ship_deck_3plane",
                "dominant_colors": ["#6B4E34", "#9AB0BD", "#1C1815"],
                "tags": ["history", "naval", "location", "3plane"],
                "layout_metrics": {
                    "scale_ratio": 1.0,
                    "facing_default": "none",
                    "ground_anchor_y": 0.88,
                    "waist_occlusion_y": 0.72,
                    "framing_mode": "full_bleed_cg",
                },
                "layers": [
                    {
                        "part_id": "bg_far",
                        "slot": "background",
                        "z_index": 0,
                        "width": 1344,
                        "height": 768,
                        "seed": 1001,
                        "prompt": (
                            f"{TRIGGER_PREFIX}Wide establishing shot of an open ocean horizon at crisp "
                            "overcast daylight seen across distant wooden sailing ships with tall masts, "
                            "cream canvas sails, rigging ropes, and choppy grey-blue waves under drifting "
                            "pale clouds, with no people present."
                        ),
                    },
                    {
                        "part_id": "bg_mid",
                        "slot": "midground",
                        "z_index": 5,
                        "width": 1344,
                        "height": 768,
                        "seed": 1002,
                        "prompt": (
                            f"{TRIGGER_PREFIX}Wide establishing shot of a weathered oak quarterdeck "
                            "aboard an early 19th-century sailing warship with planked timber flooring, "
                            "coiled hemp ropes, a twin-spoked wooden helm wheel, mounted brass binnacle "
                            "compass, and side bulwark cannons, with no people present."
                        ),
                    },
                    {
                        "part_id": "fg_occlusion",
                        "slot": "foreground",
                        "z_index": 15,
                        "width": 1024,
                        "height": 1024,
                        "seed": 1003,
                        "bg_hex": PRODUCTION_WARM_CREAM_HEX,
                        "prompt": (
                            f"{TRIGGER_PREFIX}Isolated object front view of a sturdy carved oak ship "
                            "deck railing stretching horizontally across the frame with thick turned wooden "
                            "balusters, brass handrail caps, and a small coiled hemp rope resting on one end, "
                            f"on a {PRODUCTION_WARM_CREAM_PHRASE}."
                        ),
                    },
                ],
            }
        ],
        "comic_panels": [
            {
                "panel_id": "ep01_panel_fleet_orders",
                "title": "Fleet Orders on Quarterdeck",
                "width": 1344,
                "height": 768,
                "seed": 1101,
                "prompt": (
                    f"{TRIGGER_PREFIX}Wide establishing shot on a weathered wooden sailing-ship "
                    "quarterdeck where two early 19th-century British naval officers in dark blue coats "
                    "and bicorne hats lean over a rolled nautical chart beside a brass telescope and oak "
                    "ship railing under warm late afternoon sky with distant canvas sails."
                ),
            }
        ],
    },
}


def inject_identity_anchor_local(prompt: str, identity_anchor: str | None) -> str:
    anchor = (identity_anchor or "").strip().rstrip(".,")
    if not anchor:
        return prompt
    if "{identity_anchor}" in prompt:
        out = prompt.replace("{identity_anchor}", anchor)
    elif anchor.lower() in prompt.lower():
        out = prompt
    else:
        m_ref = re.search(r"\bof the same\s+[^,.;]+?\s+from the reference image\b", prompt, flags=re.IGNORECASE)
        if m_ref:
            out = prompt[:m_ref.start()] + f"of the same {anchor} from the reference image" + prompt[m_ref.end():]
        else:
            m_same = re.search(r"\bof the same\s+", prompt, flags=re.IGNORECASE)
            if m_same:
                out = prompt[:m_same.end()] + f"{anchor} " + prompt[m_same.end():]
            elif prompt.startswith(TRIGGER_PREFIX):
                out = TRIGGER_PREFIX + anchor + ", " + prompt[len(TRIGGER_PREFIX):]
            else:
                out = f"{TRIGGER_PREFIX}{anchor}, {prompt}"
    out = re.sub(r"  +", " ", out).strip()
    assert anchor.lower() in out.lower(), f"identity_anchor missing after injection: {out!r}"
    return out


def lint_local_prompt(
    prompt: str,
    label: str,
    *,
    isolated: bool = False,
    is_bust: bool = False,
    bg_hex: str | None = None,
) -> None:
    if not prompt.startswith(TRIGGER_PREFIX):
        raise ValueError(f"Prompt {label} missing exact trigger prefix {TRIGGER_PREFIX!r}")
    if any(ch in prompt for ch in ("\n", "\r", "\t")):
        raise ValueError(f"Prompt {label} contains newline/tab")
    if "  " in prompt:
        raise ValueError(f"Prompt {label} contains double spaces")
    if not prompt.endswith("."):
        raise ValueError(f"Prompt {label} missing trailing period")
    if "{identity_anchor}" in prompt:
        raise ValueError(f"Prompt {label} contains unresolved {{identity_anchor}} placeholder")
    body = prompt[len(TRIGGER_PREFIX):]
    leaks = sorted({term for term, rx in STYLE_LEAK_RES if rx.search(body)})
    if leaks:
        raise ValueError(f"Prompt {label} tripped STYLE_LEAK_RES: {leaks}")
    shadow_hits = find_forbidden_shadow_hits(prompt)
    if shadow_hits:
        raise ValueError(
            f"Prompt {label} contains forbidden literal oval-shadow phrase(s) {shadow_hits}. "
            "Use 'standing firmly on the floor' instead (prevents stray black coaster discs)."
        )
    if isolated:
        sage_hits = find_forbidden_backdrop_hits(prompt, bg_hex)
        if sage_hits:
            raise ValueError(f"Prompt {label} uses forbidden sage-grey backdrop: {sage_hits}")
        expected_hex = PRODUCTION_COOL_GREY_HEX if is_bust else PRODUCTION_WARM_CREAM_HEX
        expected_phrase = PRODUCTION_COOL_GREY_PHRASE if is_bust else PRODUCTION_WARM_CREAM_PHRASE
        if bg_hex and bg_hex.strip().upper() != expected_hex:
            raise ValueError(f"Prompt {label} bg_hex {bg_hex!r} must be {expected_hex!r}")
        if expected_phrase not in prompt.lower():
            raise ValueError(f"Prompt {label} missing required backdrop phrase {expected_phrase!r}")


def lint_example_job() -> tuple[int, int, int]:
    """Lint all prompts, verify verbatim identity_anchor coverage & scene_beats base-lock."""
    count = 0
    ci_count = 0
    beat_ci_count = 0
    for sb in EXAMPLE_EPISODE_JOB.get("scene_beats", []):
        bf = sb["base_frame"]
        lint_local_prompt(bf["prompt"], f"example.scene.{sb['scene_id']}.base", isolated=False)
        count += 1
        for rf in sb.get("reaction_frames", []):
            lint_local_prompt(rf["prompt"], f"example.scene.{sb['scene_id']}.{rf['beat_id']}", isolated=False)
            assert rf.get("ci_target", "base_reference.png") == "base_reference.png", (
                f"Beat-to-beat --ci chaining forbidden in {sb['scene_id']}.{rf['beat_id']}"
            )
            count += 1
            beat_ci_count += 1
    assets = EXAMPLE_EPISODE_JOB["assets"]
    for c in assets["characters"] + assets["archetypes"]:
        anchor = (c.get("identity_anchor") or "").strip().rstrip(".,")
        assert anchor, f"{c['asset_id']} missing identity_anchor"
        mr = c["master_reference"]
        mr_is_bust = (
            (mr.get("framing_mode") == "waist_up")
            or (c.get("layout_metrics", {}).get("framing_mode") == "waist_up")
            or ("bust shot" in mr["prompt"].lower())
        )
        lint_local_prompt(
            mr["prompt"],
            f"example.{c['asset_id']}.master",
            isolated=True,
            is_bust=mr_is_bust,
            bg_hex=mr.get("bg_hex"),
        )
        count += 1
        for p in c.get("poses", []):
            is_bust = p.get("framing_mode") == "waist_up" or "bust shot" in p["prompt"].lower()
            final_p = inject_identity_anchor_local(p["prompt"], anchor)
            assert anchor.lower() in final_p.lower()
            lint_local_prompt(
                final_p,
                f"example.{c['asset_id']}.{p['pose_id']}",
                isolated=True,
                is_bust=is_bust,
                bg_hex=p.get("bg_hex"),
            )
            count += 1
            ci_count += 1
        for pair in list(c.get("action_pairs", [])) + list(c.get("mini_cycles", [])):
            assert pair.get("mode") != "2x2", f"{c['asset_id']}.{pair['cycle_id']} 2x2 sheets are banned in production"
            for fr in pair.get("frames", []):
                final_p = inject_identity_anchor_local(fr["prompt"], anchor)
                assert anchor.lower() in final_p.lower()
                lint_local_prompt(
                    final_p,
                    f"example.{c['asset_id']}.{pair['cycle_id']}.{fr['frame_id']}",
                    isolated=True,
                    is_bust=False,
                    bg_hex=fr.get("bg_hex", pair.get("bg_hex")),
                )
                count += 1
                ci_count += 1
    for p in assets["props"] + assets["vehicles"]:
        mr = p["master_reference"]
        lint_local_prompt(
            mr["prompt"],
            f"example.{p['asset_id']}.master",
            isolated=True,
            is_bust=False,
            bg_hex=mr.get("bg_hex"),
        )
        count += 1
        for po in p.get("poses", []):
            lint_local_prompt(
                po["prompt"],
                f"example.{p['asset_id']}.{po['pose_id']}",
                isolated=True,
                is_bust=False,
                bg_hex=po.get("bg_hex"),
            )
            count += 1
    for loc in assets["locations"]:
        for lay in loc["layers"]:
            is_fg = lay["part_id"] == "fg_occlusion"
            lint_local_prompt(
                lay["prompt"],
                f"example.{loc['asset_id']}.{lay['part_id']}",
                isolated=is_fg,
                is_bust=False,
                bg_hex=lay.get("bg_hex"),
            )
            count += 1
    for pan in assets["comic_panels"]:
        lint_local_prompt(pan["prompt"], f"example.panel.{pan['panel_id']}", isolated=False)
        count += 1
    return count, ci_count, beat_ci_count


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


HEADER_MD = """# `BTIMELINE2D.` Production Asset Forge — Google Colab Pro (Pure `bf16`)

Lean **production-only Episode Forge** for **Buried Timeline** (`history` / `BTIMELINE2D.`), aligned with `assets/library/history/`, episode-only `scenes/<scene_id>/`, and `AssetManifestSchema v2.0.0`.

- **Recommended Colab Runtimes (High-RAM OFF):** **`L4` + High-RAM OFF** for small batches (cost-efficient), **`A100` + High-RAM OFF** for full episodes (`G4` auto-supported; **non-`bf16` Tesla T4 hard-blocked**). Pure native `bf16` (`MEM_FLAGS = []`; single-retry `--fp8_scaled --fp8_text_encoder` OOM fallback).
- **Engine (Locked):** **`FLUX.2-klein-base-4B`** (`Apache-2.0`) + **`btimeline2d_flux2_klein_4b_v1-000008.safetensors` (`Ep 08`)**, `28` steps, `CFG 4.0`. **Zero Distilled DiT downloads.**
- **Primary Workflow (~75% — Option A Whole-Scene `scene_beats`):** Unified `1344x768` bright eye-level flat-stage `"Medium shot"` bases at **`0.90`** (`0.85–0.90`, multi-seed Stage 1 pick saved as `base_reference.png`) → Stage 2 room-locked `--ci` `reaction_frames` at **`0.80`** anchored **directly to `base_reference.png`** (never beat-to-beat chaining). Saved to `scenes/<scene_id>/` + automatic `600 ms` `672x384` `preview_<scene_id>_beats.gif`.
- **Reusable Cutout Workflow (~25% — `library/history/`):** **`0.95`** for isolated characters, `master_reference.png`, reaction busts, `--ci` pose packs, and 2-frame action pairs (`#F2EDE4` warm cream / `#DDE2E5` cool grey busts; `#8FA89B` sage-grey hard-blocked); **`0.75`** for reusable flat-stage backdrops, standalone props, and solid bottom-edge foreground barriers. Literal `"dark oval shadow(s)"` prompts are hard-blocked (use `"standing firmly on the floor"`). Flat RGB PNGs only (`rembg`, `scrubPngFile()`, Edge-Clip, and Checkpoint 2 stay strictly local)."""


CELL_1_CODE = r'''# ==============================================================================
# CELL 1 — Config, Pure-bf16 Hardware Guard, Drive Mount & Checkpoint Staging
# ==============================================================================
import hashlib
import json
import os
import platform
import shutil
import subprocess
import time
from pathlib import Path

# ---- User Configuration ----
STAGE_FILTER = "stage1"         # "stage1" (safe default: masters/envs/props) | "stage2" (--ci poses & action pairs) | "all"
DRIVE_ROOT = "/content/drive/MyDrive/btimeline2d_lora"
LORA_RUN_NAME = "btimeline2d_flux2_klein_4b_v1"
EPISODE_ID = "ep01_demo"
JOB_MANIFEST_PATH = f"{DRIVE_ROOT}/jobs/{EPISODE_ID}/forge_job.json"
AUTO_DISCONNECT = True
# ----------------------------

assert STAGE_FILTER in ("all", "stage1", "stage2"), f"Invalid STAGE_FILTER: {STAGE_FILTER!r}"
RUN_START_TIME = time.time()

# 1. Mount Google Drive
from google.colab import drive
drive.mount("/content/drive", force_remount=False)

# 2. Check GPU VRAM, native bf16 & system RAM (A100 default; L4/G4 auto-supported; T4 blocked)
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
print(f"Episode:    {EPISODE_ID} | STAGE_FILTER: {STAGE_FILTER}")

if not BF16_OK or VRAM_GB < 20.0:
    raise RuntimeError(
        f"Unsupported runtime: {GPU_NAME} ({VRAM_GB:.1f} GiB, bf16={BF16_OK}). "
        "Connect a Colab Pro A100 (40/80 GiB default), L4 (24 GiB fallback), or G4 (96 GiB) with native bf16. "
        "Non-bf16 Tesla T4 GPUs are hard-blocked (proven ~14.6 min/img fallback vs 31.8 s/img on A100)."
    )

# Pure unquantized bf16 by default (A100 benchmark peaked at 10.22–13.63 GiB VRAM)
MEM_FLAGS: list[str] = []
OOM_FALLBACK_MEM_FLAGS = ["--fp8_scaled", "--fp8_text_encoder"]
PRECISION_MODE = "pure unquantized bf16 (zero FP8; single-retry OOM fallback enabled)"
print(f"Precision:  {PRECISION_MODE}")

# 3. Create local NVMe & Drive directories
WORK_ROOT = Path("/content/work")
MODELS_DIR = WORK_ROOT / "models"
LORAS_DIR = WORK_ROOT / "loras"
FORGE_TMP = WORK_ROOT / "forge_tmp"
OUT_DIR = WORK_ROOT / "out"
for d in (WORK_ROOT, MODELS_DIR, LORAS_DIR, FORGE_TMP, OUT_DIR):
    d.mkdir(parents=True, exist_ok=True)

DRIVE_CKPT_DIR = Path(DRIVE_ROOT) / "outputs" / LORA_RUN_NAME / "checkpoints"

# 4. Load production episode job manifest (accepts forge_job.json OR {EPISODE_ID}_forge_job.json)
job_dir = Path(DRIVE_ROOT) / "jobs" / EPISODE_ID
_manifest_candidates = [
    Path(JOB_MANIFEST_PATH),
    job_dir / "forge_job.json",
    job_dir / f"{EPISODE_ID}_forge_job.json",
]
_dedup_candidates: list[Path] = []
for _c in _manifest_candidates:
    if _c not in _dedup_candidates:
        _dedup_candidates.append(_c)
jm_path = next((p for p in _dedup_candidates if p.is_file()), None)
if jm_path is None:
    checked = ", ".join(str(p) for p in _dedup_candidates)
    raise FileNotFoundError(
        f"Episode job manifest not found. Checked: {checked}. "
        f"Upload forge_job.json or {EPISODE_ID}_forge_job.json to Google Drive before running."
    )
print(f"Manifest:   {jm_path}")
EPISODE_JOB = json.loads(jm_path.read_text(encoding="utf-8"))
if EPISODE_JOB.get("episode_id"):
    EPISODE_ID = str(EPISODE_JOB["episode_id"])
DRIVE_OUT_DIR = Path(DRIVE_ROOT) / "episodes" / EPISODE_ID
DRIVE_OUT_DIR.mkdir(parents=True, exist_ok=True)

LORA_FILENAME_MAP = {
    "ep04": f"{LORA_RUN_NAME}-000004.safetensors",
    "ep08": f"{LORA_RUN_NAME}-000008.safetensors",
    "ep12": f"{LORA_RUN_NAME}-000012.safetensors",
    "ep16": f"{LORA_RUN_NAME}.safetensors",
}
REQUIRED_LORA_KEYS = {"ep08"}
defs = EPISODE_JOB.get("defaults", {})
for lk in ("lora", "scene_beat_lora", "character_lora", "env_lora", "prop_lora"):
    if defs.get(lk):
        REQUIRED_LORA_KEYS.add(str(defs[lk]).lower())

def _scan_lora_override(obj: dict) -> None:
    if isinstance(obj, dict) and obj.get("lora"):
        REQUIRED_LORA_KEYS.add(str(obj["lora"]).lower())

for _sb in EPISODE_JOB.get("scene_beats", []):
    _scan_lora_override(_sb)
    _scan_lora_override(_sb.get("base_frame", {}))
    for _rf in _sb.get("reaction_frames", []):
        _scan_lora_override(_rf)

_assets = EPISODE_JOB.get("assets", {})
for _grp in ("characters", "archetypes", "props", "vehicles", "locations"):
    for _item in _assets.get(_grp, []):
        _scan_lora_override(_item)
        _scan_lora_override(_item.get("master_reference", {}))
        for _p in _item.get("poses", []):
            _scan_lora_override(_p)
        for _mc in list(_item.get("action_pairs", [])) + list(_item.get("mini_cycles", [])):
            _scan_lora_override(_mc)
            for _fr in _mc.get("frames", []):
                _scan_lora_override(_fr)
        for _lay in _item.get("layers", []):
            _scan_lora_override(_lay)
for _pan in _assets.get("comic_panels", []):
    _scan_lora_override(_pan)

# 5. Stage required LoRA checkpoints from Drive to local NVMe with SHA-256 verification
def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

def stage_ckpt_from_drive(filename: str) -> Path:
    src = DRIVE_CKPT_DIR / filename
    if not src.is_file():
        raise FileNotFoundError(
            f"Missing checkpoint {src}. Confirm {LORA_RUN_NAME} checkpoints exist in {DRIVE_CKPT_DIR}."
        )
    dst = LORAS_DIR / filename
    if not dst.is_file() or dst.stat().st_size != src.stat().st_size:
        print(f"Staging {filename} ({src.stat().st_size / (1024**2):.1f} MiB) -> {dst} ...")
        shutil.copyfile(src, dst)
    assert sha256_file(dst) == sha256_file(src), f"SHA-256 mismatch staging {filename}!"
    return dst

LORA_PATHS: dict[str, Path] = {}
for key in sorted(REQUIRED_LORA_KEYS):
    fname = LORA_FILENAME_MAP.get(key, key if key.endswith(".safetensors") else f"{key}.safetensors")
    LORA_PATHS[key] = stage_ckpt_from_drive(fname)

print("\n[CELL 1 OK] Production Forge environment staged:")
for k, p in LORA_PATHS.items():
    print(f"  LORA[{k}]:          {p} ({p.stat().st_size / (1024**2):.1f} MiB)")
print(f"  Drive output dir:   {DRIVE_OUT_DIR}")'''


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
        print("  [PATCHED UPSTREAM BUG] Prevented 2x double LoRA merge in process_batch_prompts (exact 0.95/0.75 preserved).")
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

assert MUSUBI_CAPS["gen_has_from_file"], "Upstream flux_2_generate_image.py missing --from_file"
assert MUSUBI_CAPS["gen_line_wh"], "Upstream parse_prompt_line() missing w/h options"
assert MUSUBI_CAPS["gen_line_seed"], "Upstream parse_prompt_line() missing d (seed) option"
assert MUSUBI_CAPS["gen_line_steps"], "Upstream parse_prompt_line() missing s (steps) option"
assert MUSUBI_CAPS["gen_line_guidance"], "Upstream parse_prompt_line() missing g (guidance) option"
assert MUSUBI_CAPS["gen_line_ci_flag"] == "--ci", "Upstream parse_prompt_line() missing ci (control image) option"'''


CELL_3_CODE = r'''# ==============================================================================
# CELL 3 — Production Weight Downloader (Base 4B + Qwen3-4B + BFL VAE ONLY)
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

# 1. Base DiT ONLY (FLUX.2-klein-base-4B, Apache-2.0 — Distilled DiT permanently removed from production)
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

print("\n[CELL 3 OK] Production weights ready in /content/work/models/:")
print(f"  DIT_BASE:     {DIT_BASE_PATH}")
print(f"  TEXT_ENCODER: {TEXT_ENCODER_PATH}")
print(f"  VAE:          {VAE_PATH}")'''


CELL_4_CODE = (
    r'''# ==============================================================================
# CELL 4 — Lean Production Episode Forge (Ep 08 @ 0.95 / 0.75, Pure bf16)
# ==============================================================================
import collections
import datetime
import json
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
FORBIDDEN_BACKDROP_HEX = '''
    + repr(sorted(FORBIDDEN_FORGE_BACKDROP_HEX))
    + r'''
FORBIDDEN_BACKDROP_TERMS = '''
    + pprint.pformat(list(FORBIDDEN_FORGE_BACKDROP_TERMS), indent=2, width=96)
    + r'''
FORBIDDEN_BACKDROP_RES = [
    (term, re.compile(rf"(?<![a-z0-9]){term}(?![a-z0-9])", flags=re.IGNORECASE))
    for term in FORBIDDEN_BACKDROP_TERMS
]
FORBIDDEN_SHADOW_TERMS = '''
    + pprint.pformat(list(FORBIDDEN_STRAY_SHADOW_TERMS), indent=2, width=96)
    + r'''
FORBIDDEN_SHADOW_RES = [
    (term, re.compile(rf"(?<![a-z0-9]){term}(?![a-z0-9])", flags=re.IGNORECASE))
    for term in FORBIDDEN_SHADOW_TERMS
]
WARM_CREAM_HEX = '''
    + repr(PRODUCTION_WARM_CREAM_HEX)
    + r'''
COOL_GREY_HEX = '''
    + repr(PRODUCTION_COOL_GREY_HEX)
    + r'''
WARM_CREAM_PHRASE = '''
    + repr(PRODUCTION_WARM_CREAM_PHRASE)
    + r'''
COOL_GREY_PHRASE = '''
    + repr(PRODUCTION_COOL_GREY_PHRASE)
    + r'''
LOCKED_SCENE_BEAT_BASE_MULT = '''
    + repr(LOCKED_SCENE_BEAT_BASE_MULT)
    + r'''
LOCKED_SCENE_BEAT_CI_MULT = '''
    + repr(LOCKED_SCENE_BEAT_CI_MULT)
    + r'''
LOCKED_CHAR_MULT = '''
    + repr(LOCKED_CHAR_MULT)
    + r'''
LOCKED_ENV_MULT = '''
    + repr(LOCKED_ENV_MULT)
    + r'''
LOCKED_PROP_MULT = '''
    + repr(LOCKED_PROP_MULT)
    + r'''
LOCKED_STEPS = '''
    + repr(LOCKED_STEPS)
    + r'''
LOCKED_CFG = '''
    + repr(LOCKED_CFG)
    + r'''

def inject_identity_anchor(prompt: str, identity_anchor: str | None) -> str:
    """Inject verbatim identity_anchor into --ci pose/action prompts."""
    anchor = (identity_anchor or "").strip().rstrip(".,")
    if not anchor:
        return prompt
    if "{identity_anchor}" in prompt:
        out = prompt.replace("{identity_anchor}", anchor)
    elif anchor.lower() in prompt.lower():
        out = prompt
    else:
        m_ref = re.search(r"\bof the same\s+[^,.;]+?\s+from the reference image\b", prompt, flags=re.IGNORECASE)
        if m_ref:
            out = prompt[:m_ref.start()] + f"of the same {anchor} from the reference image" + prompt[m_ref.end():]
        else:
            m_same = re.search(r"\bof the same\s+", prompt, flags=re.IGNORECASE)
            if m_same:
                out = prompt[:m_same.end()] + f"{anchor} " + prompt[m_same.end():]
            elif prompt.startswith(TRIGGER_PREFIX):
                out = TRIGGER_PREFIX + anchor + ", " + prompt[len(TRIGGER_PREFIX):]
            else:
                out = f"{TRIGGER_PREFIX}{anchor}, {prompt}"
    out = re.sub(r"  +", " ", out).strip()
    assert anchor.lower() in out.lower(), f"identity_anchor missing after injection: {out!r}"
    return out

def lint_forge_prompt(
    prompt: str,
    job_id: str,
    *,
    isolated: bool = False,
    is_bust: bool = False,
    bg_hex: str | None = None,
    required_anchor: str | None = None,
) -> None:
    if not isinstance(prompt, str) or not prompt:
        raise ValueError(f"[{job_id}] empty prompt")
    if not prompt.startswith(TRIGGER_PREFIX):
        raise ValueError(f"[{job_id}] prompt must start with exact {TRIGGER_PREFIX!r}")
    if any(ch in prompt for ch in ("\n", "\r", "\t")):
        raise ValueError(f"[{job_id}] prompt contains newline/tab")
    if "  " in prompt:
        raise ValueError(f"[{job_id}] prompt contains double spaces")
    if not prompt.endswith("."):
        raise ValueError(f"[{job_id}] prompt must end with a period")
    if "{identity_anchor}" in prompt:
        raise ValueError(f"[{job_id}] unresolved {{identity_anchor}} placeholder")
    body = prompt[len(TRIGGER_PREFIX):]
    leaks = sorted({term for term, rx in STYLE_LEAK_RES if rx.search(body)})
    if leaks:
        raise ValueError(f"[{job_id}] prompt tripped forbidden style-word banlist: {leaks}")
    shadow_hits = sorted({term for term, rx in FORBIDDEN_SHADOW_RES if rx.search(prompt)})
    if shadow_hits:
        raise ValueError(
            f"[{job_id}] FORBIDDEN literal oval-shadow phrase detected: {shadow_hits}. "
            "Use 'standing firmly on the floor' instead (prevents stray black coaster discs)."
        )
    if required_anchor:
        norm_anchor = required_anchor.strip().rstrip(".,").lower()
        if norm_anchor not in prompt.lower():
            raise ValueError(f"[{job_id}] missing verbatim identity_anchor in --ci prompt")
    if isolated:
        sage_hits: list[str] = []
        if bg_hex and bg_hex.strip().lower() in FORBIDDEN_BACKDROP_HEX:
            sage_hits.append(bg_hex.strip().upper())
        for term, rx in FORBIDDEN_BACKDROP_RES:
            if rx.search(prompt):
                sage_hits.append(term)
        if sage_hits:
            raise ValueError(
                f"[{job_id}] FORBIDDEN sage-grey backdrop detected: {sorted(set(sage_hits))}. "
                f"Use {WARM_CREAM_HEX} (warm cream) or {COOL_GREY_HEX} (cool grey busts)."
            )
        expected_hex = COOL_GREY_HEX if is_bust else WARM_CREAM_HEX
        expected_phrase = COOL_GREY_PHRASE if is_bust else WARM_CREAM_PHRASE
        if bg_hex and bg_hex.strip().upper() != expected_hex:
            raise ValueError(f"[{job_id}] invalid bg_hex {bg_hex!r}; expected {expected_hex!r}")
        if expected_phrase not in prompt.lower():
            raise ValueError(f"[{job_id}] missing required backdrop phrase {expected_phrase!r}")

def format_from_file_line(job: dict) -> str:
    parts = [
        job["prompt"],
        f"--w {int(job['width'])}",
        f"--h {int(job['height'])}",
        f"--d {int(job['seed'])}",
        f"--s {int(job['steps'])}",
        f"--g {float(job['guidance']):g}",
    ]
    ci_path = job.get("ci_path")
    if ci_path:
        ci_str = str(ci_path)
        expected_ci_name = str(job.get("expected_ci_name", "master_reference.png"))
        assert " " not in ci_str, f"[{job['job_id']}] --ci path contains spaces: {ci_str!r}"
        assert Path(ci_str).is_file(), f"[{job['job_id']}] missing --ci reference image: {ci_str}"
        assert Path(ci_str).name == expected_ci_name, (
            f"[{job['job_id']}] chaining forbidden! --ci must be {expected_ci_name}, got {ci_str}"
        )
        parts.append(f"{MUSUBI_CAPS['gen_line_ci_flag']} {ci_str}")
    return " ".join(parts)

def build_draft_manifest(
    *,
    asset_id: str,
    asset_type: str,
    name: str,
    world_tag: str,
    origin_type: str,
    reusable_as_cameo: bool,
    master_reference: str,
    silhouette_shape: str,
    dominant_colors: list[str],
    era: str | None,
    tags: list[str],
    layout_metrics: dict,
    poses: list[dict] | None = None,
    action_cycles: list[dict] | None = None,
    parts: list[dict] | None = None,
    notes: str = (
        "Forged via BTIMELINE2D. Colab Pro Forge (FLUX.2-klein-base-4B + Ep 08 LoRA, flat RGB; "
        "run local rembg + scrubPngFile + Edge-Clip + Checkpoint 2 before approval)."
    ),
) -> dict:
    now_iso = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    vis: dict = {
        "dominant_colors": dominant_colors,
        "silhouette_shape": silhouette_shape,
        "tags": tags,
    }
    if era:
        vis["era"] = era
    return {
        "schema_version": "2.0.0",
        "asset_id": asset_id,
        "category": "history",
        "asset_type": asset_type,
        "name": name,
        "master_reference": master_reference,
        "visual_descriptors": vis,
        "layout_metrics": layout_metrics,
        "associated_sfx": [],
        "world_tag": world_tag,
        "origin_type": origin_type,
        "reusable_as_cameo": bool(reusable_as_cameo),
        "approval_status": "pending",
        "license": {
            "asset_id": f"forge_{asset_type}_{asset_id}",
            "kind": "artwork",
            "name": name,
            "provider_or_author": "Buried Timeline Studio (FLUX.2-klein-base-4B Apache-2.0 + BTIMELINE2D LoRA v1)",
            "license": "Apache-2.0",
            "usage_stage": "draft",
            "local_path": master_reference,
            "attribution_required": False,
            "verified_at": now_iso,
            "notes": notes,
        },
        "poses": poses or [],
        "action_cycles": action_cycles or [],
        "parts": parts or [],
        "wardrobe": [],
        "lighting_profiles": [],
        "created_at": now_iso,
        "updated_at": now_iso,
    }

PEAK_VRAM_GB = 0.0
OOM_FALLBACK_USED = False
VERIFY_FILES: list[str] = []
GENERATED_RECORDS: list[dict] = []

def _save_and_mirror(src_path: Path, rel_path: str, record_verify: bool = False) -> Path:
    local_dst = OUT_DIR / rel_path
    drive_dst = DRIVE_OUT_DIR / rel_path
    local_dst.parent.mkdir(parents=True, exist_ok=True)
    drive_dst.parent.mkdir(parents=True, exist_ok=True)
    if src_path.resolve() != local_dst.resolve():
        shutil.copyfile(src_path, local_dst)
    shutil.copyfile(local_dst, drive_dst)
    if record_verify and rel_path not in VERIFY_FILES:
        VERIFY_FILES.append(rel_path)
    return local_dst

def _write_json_and_mirror(data: dict, rel_path: str, record_verify: bool = True) -> Path:
    local_dst = OUT_DIR / rel_path
    local_dst.parent.mkdir(parents=True, exist_ok=True)
    local_dst.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return _save_and_mirror(local_dst, rel_path, record_verify=record_verify)

def _build_gen_cmd(lora_path: Path, multiplier: float, save_dir: Path, prompt_file: Path, mem_flags: list[str]) -> list[str]:
    cmd = [
        sys.executable,
        str(GEN_SCRIPT),
        "--model_version", MUSUBI_CAPS["model_version_base"],
        "--dit", str(DIT_BASE_PATH),
        "--vae", str(VAE_PATH),
        "--text_encoder", str(TEXT_ENCODER_PATH),
        "--lora_weight", str(lora_path),
        "--lora_multiplier", str(multiplier),
        "--infer_steps", str(LOCKED_STEPS),
        "--save_path", str(save_dir),
        "--from_file", str(prompt_file),
        "--seed", "101",
    ]
    if MUSUBI_CAPS["gen_has_output_type"]:
        cmd.extend(["--output_type", "images"])
    if MUSUBI_CAPS["gen_guidance_flag"]:
        cmd.extend([MUSUBI_CAPS["gen_guidance_flag"], str(LOCKED_CFG)])
    if MUSUBI_CAPS["gen_attn_flag"] == "--attn_mode":
        cmd.extend(["--attn_mode", "sdpa"])
    elif MUSUBI_CAPS["gen_attn_flag"] == "--sdpa":
        cmd.append("--sdpa")
    cmd.extend(mem_flags)
    return cmd

def _run_with_vram_monitor(cmd: list[str]) -> tuple[int, float, float, str]:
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

def run_forge_groups(jobs: list[dict], group_tag: str) -> None:
    """Lint ALL prompts & backdrop hygiene first, then execute grouped by (lora_key, multiplier)."""
    global PEAK_VRAM_GB, OOM_FALLBACK_USED
    for j in jobs:
        lint_forge_prompt(
            j["prompt"],
            j["job_id"],
            isolated=bool(j.get("isolated", False)),
            is_bust=bool(j.get("is_bust", False)),
            bg_hex=j.get("bg_hex"),
            required_anchor=j.get("required_anchor"),
        )

    groups: dict[tuple[str, float], list[dict]] = collections.OrderedDict()
    for j in jobs:
        key = (str(j["lora"]), round(float(j["multiplier"]), 4))
        groups.setdefault(key, []).append(j)

    print(f"\n[{group_tag}] Lint PASS on {len(jobs)} job(s) -> {len(groups)} grouped model load(s)")

    for g_idx, ((lora_key, mult), g_jobs) in enumerate(groups.items(), start=1):
        pending: list[dict] = []
        for j in g_jobs:
            local_p = OUT_DIR / j["rel_path"]
            drive_p = DRIVE_OUT_DIR / j["rel_path"]
            if local_p.is_file() and local_p.stat().st_size > 0:
                if not drive_p.is_file() or drive_p.stat().st_size != local_p.stat().st_size:
                    _save_and_mirror(local_p, j["rel_path"])
                print(f"  [SKIP local] {j['rel_path']}")
                continue
            if drive_p.is_file() and drive_p.stat().st_size > 0:
                local_p.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(drive_p, local_p)
                print(f"  [SKIP drive-cached] {j['rel_path']}")
                continue
            pending.append(j)

        if not pending:
            continue

        lora_path = LORA_PATHS[lora_key]
        tmp_dir = FORGE_TMP / f"{group_tag}_{g_idx}_base_{lora_key}"
        if tmp_dir.exists():
            shutil.rmtree(tmp_dir)
        tmp_dir.mkdir(parents=True, exist_ok=True)

        pfile = tmp_dir / "prompts.txt"
        plines = [format_from_file_line(j) for j in pending]
        pfile.write_text("\n".join(plines) + "\n", encoding="utf-8")

        active_flags = list(MEM_FLAGS)
        print(f"\n[{group_tag} | load {g_idx}/{len(groups)}] base-4b | {lora_key} @ {mult:.2f} | {len(pending)} image(s)")
        cmd = _build_gen_cmd(lora_path, mult, tmp_dir, pfile, active_flags)
        rc, elapsed, peak_gb, stdout_txt = _run_with_vram_monitor(cmd)

        if rc != 0 and "out of memory" in stdout_txt.lower() and not active_flags:
            print("  [OOM RECOVERY] Retrying batch once with --fp8_scaled --fp8_text_encoder ...")
            OOM_FALLBACK_USED = True
            shutil.rmtree(tmp_dir, ignore_errors=True)
            tmp_dir.mkdir(parents=True, exist_ok=True)
            pfile.write_text("\n".join(plines) + "\n", encoding="utf-8")
            torch.cuda.empty_cache()
            cmd = _build_gen_cmd(lora_path, mult, tmp_dir, pfile, OOM_FALLBACK_MEM_FLAGS)
            rc, elapsed, peak_gb, stdout_txt = _run_with_vram_monitor(cmd)

        PEAK_VRAM_GB = max(PEAK_VRAM_GB, peak_gb)
        if rc != 0:
            raise RuntimeError(f"[{group_tag}] batch failed (rc={rc}) for (base-4b, {lora_key}, {mult})")

        produced = sorted(tmp_dir.glob("*.png"), key=lambda p: (p.name, p.stat().st_mtime_ns))
        if len(produced) != len(pending):
            raise RuntimeError(
                f"[{group_tag}] expected {len(pending)} PNGs, got {len(produced)}: {[p.name for p in produced]}"
            )

        for j, src_png in zip(pending, produced):
            with Image.open(src_png) as im:
                got_wh = im.size
                rgb = im.convert("RGB")
                arr = np.asarray(rgb, dtype=np.float32)
            exp_wh = (int(j["width"]), int(j["height"]))
            if got_wh != exp_wh:
                raise RuntimeError(f"[{j['job_id']}] size mismatch: got {got_wh}, expected {exp_wh}")
            if not np.isfinite(arr).all() or float(arr.std()) <= 5.0:
                raise RuntimeError(f"[{j['job_id']}] blank/NaN image: std={float(arr.std()):.2f}")
            _save_and_mirror(src_png, j["rel_path"])
            GENERATED_RECORDS.append({
                "job_id": j["job_id"],
                "rel_path": j["rel_path"],
                "model": "base",
                "lora": lora_key,
                "multiplier": mult,
                "steps": int(j["steps"]),
                "guidance": float(j["guidance"]),
                "seed": int(j["seed"]),
                "width": int(j["width"]),
                "height": int(j["height"]),
                "has_ci": bool(j.get("ci_path")),
            })

        shutil.rmtree(tmp_dir, ignore_errors=True)
        os.sync()
        print(f"  [OK] {len(pending)} image(s) in {elapsed / 60.0:.2f} min | peak VRAM={peak_gb:.2f} GiB")

def make_loop_gif(
    frame_rels: list[str],
    out_gif_rel: str,
    duration_ms: int = 250,
    size: int | tuple[int, int] = 512,
    bg_rgb: tuple[int, int, int] = (242, 237, 228),
) -> Path:
    tw, th = (size, size) if isinstance(size, int) else (int(size[0]), int(size[1]))
    frames: list[Image.Image] = []
    for rel in frame_rels:
        with Image.open(OUT_DIR / rel) as im:
            rgb = im.convert("RGB")
            rgb.thumbnail((tw, th), Image.Resampling.LANCZOS)
            canvas = Image.new("RGB", (tw, th), bg_rgb)
            canvas.paste(rgb, ((tw - rgb.width) // 2, (th - rgb.height) // 2))
            frames.append(canvas)
    dst = OUT_DIR / out_gif_rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    frames[0].save(
        dst,
        format="GIF",
        save_all=True,
        append_images=frames[1:],
        duration=duration_ms,
        loop=0,
        optimize=False,
    )
    return _save_and_mirror(dst, out_gif_rel, record_verify=True)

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

def stitch_grid(title: str, col_headers: list[str], row_labels: list[tuple[str, str]], matrix: list[list[str]], out_rel: str, tile_w: int = 400, tile_h: int = 380) -> Path:
    row_lbl_w = 240 if any(r[0] for r in row_labels) else 0
    col_hdr_h = 46
    top_hdr_h = 64
    pad = 12
    cw = row_lbl_w + len(col_headers) * (tile_w + pad) + pad
    ch = top_hdr_h + col_hdr_h + len(row_labels) * (tile_h + pad) + pad

    canvas = Image.new("RGB", (cw, ch), (15, 17, 22))
    draw = ImageDraw.Draw(canvas)
    f_title = _load_font(24, bold=True)
    f_hdr = _load_font(18, bold=True)
    f_row = _load_font(16, bold=True)
    f_sub = _load_font(13, bold=False)

    draw.text((16, 16), title, fill=(242, 245, 250), font=f_title)
    for c, chdr in enumerate(col_headers):
        cx = row_lbl_w + pad + c * (tile_w + pad)
        draw.rectangle([cx, top_hdr_h, cx + tile_w, top_hdr_h + col_hdr_h - 4], fill=(38, 46, 62))
        draw.text((cx + 12, top_hdr_h + 11), chdr, fill=(255, 255, 255), font=f_hdr)

    for r, (r_title, r_sub) in enumerate(row_labels):
        ry = top_hdr_h + col_hdr_h + r * (tile_h + pad)
        if row_lbl_w:
            draw.rectangle([pad, ry, row_lbl_w - 8, ry + tile_h], fill=(24, 28, 36))
            draw.text((pad + 10, ry + 16), r_title, fill=(235, 240, 248), font=f_row)
            draw.text((pad + 10, ry + 42), r_sub, fill=(155, 170, 192), font=f_sub)
        for c, img_rel in enumerate(matrix[r]):
            cx = row_lbl_w + pad + c * (tile_w + pad)
            with Image.open(OUT_DIR / img_rel) as im:
                rgb = im.convert("RGB")
                rgb.thumbnail((tile_w, tile_h), Image.Resampling.LANCZOS)
                ox = cx + (tile_w - rgb.width) // 2
                oy = ry + (tile_h - rgb.height) // 2
                canvas.paste(rgb, (ox, oy))

    out_jpg = OUT_DIR / out_rel
    out_jpg.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_jpg.with_suffix(".jpg.tmp")
    canvas.save(tmp, format="JPEG", quality=92, optimize=True)
    tmp.replace(out_jpg)
    _save_and_mirror(out_jpg, out_rel, record_verify=True)
    print(f"[GRID SAVED & SYNCED] {out_rel} ({canvas.size[0]}x{canvas.size[1]} px, {out_jpg.stat().st_size // 1024} KiB)")
    return out_jpg


# ==============================================================================
# EXECUTION — PRODUCTION EPISODE FORGE (STAGE 1 -> PICK MASTER -> STAGE 2)
# ==============================================================================
assert EPISODE_JOB is not None
defs = EPISODE_JOB.get("defaults", {})
default_wt = str(EPISODE_JOB.get("world_tag", f"history_{EPISODE_ID}"))
default_era = EPISODE_JOB.get("era")
assets = EPISODE_JOB.get("assets", {})

def _route(obj: dict, kind: str) -> dict:
    if str(obj.get("model", "base")).lower() == "distilled":
        raise ValueError(
            "Distilled 4-step FLUX.2-klein-4B is permanently disabled in production Forge! "
            "Use FLUX.2-klein-base-4B (28 steps, CFG 4.0, Ep 08)."
        )
    if kind == "scene_beat_base":
        default_mult = LOCKED_SCENE_BEAT_BASE_MULT
        lk = str(obj.get("lora", defs.get("scene_beat_lora", defs.get("lora", "ep08")))).lower()
        mult = float(obj.get("multiplier", defs.get("scene_beat_base_multiplier", default_mult)))
        stp = int(obj.get("steps", defs.get("scene_beat_steps", LOCKED_STEPS)))
        cfg = float(obj.get("guidance", defs.get("scene_beat_guidance", LOCKED_CFG)))
        return {"lora": lk, "multiplier": mult, "steps": stp, "guidance": cfg}
    if kind == "scene_beat_ci":
        default_mult = LOCKED_SCENE_BEAT_CI_MULT
        lk = str(obj.get("lora", defs.get("scene_beat_lora", defs.get("lora", "ep08")))).lower()
        mult = float(obj.get("multiplier", defs.get("scene_beat_ci_multiplier", default_mult)))
        stp = int(obj.get("steps", defs.get("scene_beat_steps", LOCKED_STEPS)))
        cfg = float(obj.get("guidance", defs.get("scene_beat_guidance", LOCKED_CFG)))
        return {"lora": lk, "multiplier": mult, "steps": stp, "guidance": cfg}
    default_mult = LOCKED_CHAR_MULT if kind == "character" else (LOCKED_PROP_MULT if kind == "prop" else LOCKED_ENV_MULT)
    lk = str(obj.get("lora", defs.get(f"{kind}_lora", defs.get("lora", "ep08")))).lower()
    mult = float(obj.get("multiplier", defs.get(f"{kind}_multiplier", default_mult)))
    stp = int(obj.get("steps", defs.get(f"{kind}_steps", LOCKED_STEPS)))
    cfg = float(obj.get("guidance", defs.get(f"{kind}_guidance", LOCKED_CFG)))
    return {"lora": lk, "multiplier": mult, "steps": stp, "guidance": cfg}

stage1_jobs: list[dict] = []
stage1_master_rows: list[tuple[str, list[str]]] = []
stage2_meta: list[dict] = []
sheet_tiles_for_contact: list[tuple[str, str]] = []
char_master_candidates: dict[str, tuple[str, list[str], int]] = {}
scene_beat_candidates: dict[str, tuple[str, list[str], int]] = {}
scene_beats_list = list(EPISODE_JOB.get("scene_beats", []))

# Stage 1 (Primary ~75%): Whole-Scene Flat-Stage Base Frames (scenes/<scene_id>/, Ep 08 @ 0.90)
for sb in scene_beats_list:
    sid = str(sb["scene_id"])
    sbase = f"scenes/{sid}"
    bf = sb["base_frame"]
    n_seeds = int(bf.get("num_seeds", 2))
    seeds = list(bf.get("seeds") or [701 + i for i in range(n_seeds)])
    default_seed = int(bf.get("default_seed", seeds[0]))
    rt = _route(bf, "scene_beat_base")
    cand_rels = []
    for sd in seeds:
        rel = f"{sbase}/candidates/base_seed_{sd}.png" if len(seeds) > 1 else f"{sbase}/base_reference.png"
        cand_rels.append(rel)
        stage1_jobs.append({
            "job_id": f"scene.{sid}.base_s{sd}",
            "rel_path": rel,
            "prompt": bf["prompt"],
            "width": int(bf.get("width", 1344)),
            "height": int(bf.get("height", 768)),
            "seed": int(sd),
            "isolated": False,
            "is_bust": False,
            **rt,
        })
    scene_beat_candidates[sid] = (sbase, cand_rels, default_seed)
    stage1_master_rows.append((f"scene/{sid}", cand_rels))
    sheet_tiles_for_contact.append((f"scene/{sid}/base", cand_rels[0]))

# Stage 1: Characters & Archetypes (multi-seed master candidates)
for grp in ("characters", "archetypes"):
    for item in assets.get(grp, []):
        aid = str(item["asset_id"])
        abase = f"library/history/{grp}/{aid}"
        mr = item["master_reference"]
        mr_is_bust = (
            (mr.get("framing_mode") == "waist_up")
            or (item.get("layout_metrics", {}).get("framing_mode") == "waist_up")
            or ("bust shot" in mr["prompt"].lower())
        )
        seeds = list(mr.get("seeds") or [101 + i * 101 for i in range(int(mr.get("num_seeds", 3)))])
        default_seed = int(mr.get("default_seed", seeds[0]))
        rt = _route(mr, "character")
        cand_rels = []
        for sd in seeds:
            rel = f"{abase}/candidates/master_seed_{sd}.png" if len(seeds) > 1 else f"{abase}/master_reference.png"
            cand_rels.append(rel)
            stage1_jobs.append({
                "job_id": f"{aid}.master_s{sd}",
                "rel_path": rel,
                "prompt": mr["prompt"],
                "width": int(mr.get("width", 1024)),
                "height": int(mr.get("height", 1024)),
                "seed": int(sd),
                "isolated": True,
                "is_bust": mr_is_bust,
                "bg_hex": mr.get("bg_hex", COOL_GREY_HEX if mr_is_bust else WARM_CREAM_HEX),
                **rt,
            })
        char_master_candidates[f"{grp}/{aid}"] = (abase, cand_rels, default_seed)
        stage1_master_rows.append((aid, cand_rels))
        sheet_tiles_for_contact.append((f"{aid}/master", cand_rels[0]))
        stage2_meta.append({"grp": grp, "item": item, "abase": abase})

# Stage 1: Props & Vehicles (Ep 08 @ 0.75, #F2EDE4)
for grp in ("props", "vehicles"):
    for item in assets.get(grp, []):
        aid = str(item["asset_id"])
        abase = f"library/history/{grp}/{aid}"
        mr = item["master_reference"]
        rt = _route(mr, "prop")
        rel = f"{abase}/master_reference.png"
        stage1_jobs.append({
            "job_id": f"{aid}.master",
            "rel_path": rel,
            "prompt": mr["prompt"],
            "width": int(mr.get("width", 1024)),
            "height": int(mr.get("height", 1024)),
            "seed": int(mr.get("seed", 901)),
            "isolated": True,
            "is_bust": False,
            "bg_hex": mr.get("bg_hex", WARM_CREAM_HEX),
            **rt,
        })
        sheet_tiles_for_contact.append((f"{aid}/master", rel))
        if item.get("poses"):
            stage2_meta.append({"grp": grp, "item": item, "abase": abase})

# Stage 1: Locations (3-plane: bg_far, bg_mid @ 1344x768; fg_occlusion @ 1024x1024 #F2EDE4)
for loc in assets.get("locations", []):
    aid = str(loc["asset_id"])
    abase = f"library/history/locations/{aid}"
    for lay in loc.get("layers", []):
        pid = str(lay["part_id"])
        rt = _route(lay, "env")
        rel = f"{abase}/{pid}.png"
        is_fg = pid == "fg_occlusion"
        stage1_jobs.append({
            "job_id": f"{aid}.{pid}",
            "rel_path": rel,
            "prompt": lay["prompt"],
            "width": int(lay.get("width", 1024 if is_fg else 1344)),
            "height": int(lay.get("height", 1024 if is_fg else 768)),
            "seed": int(lay.get("seed", 1001)),
            "isolated": is_fg,
            "is_bust": False,
            "bg_hex": lay.get("bg_hex", WARM_CREAM_HEX if is_fg else None),
            **rt,
        })
        sheet_tiles_for_contact.append((f"{aid}/{pid}", rel))

# Stage 1: Full-scene Comic Panels (1344x768, Ep 08 @ 0.75)
for pan in assets.get("comic_panels", []):
    pid = str(pan["panel_id"])
    rt = _route(pan, "env")
    rel = f"panels/{pid}.png"
    stage1_jobs.append({
        "job_id": f"panel.{pid}",
        "rel_path": rel,
        "prompt": pan["prompt"],
        "width": int(pan.get("width", 1344)),
        "height": int(pan.get("height", 768)),
        "seed": int(pan.get("seed", 1101)),
        "isolated": False,
        "is_bust": False,
        **rt,
    })
    sheet_tiles_for_contact.append((f"panel/{pid}", rel))

if STAGE_FILTER in ("all", "stage1") and stage1_jobs:
    run_forge_groups(stage1_jobs, f"{EPISODE_ID}_stage1")

# Emit Stage 1 Master Candidates selection grid (user picks chunkiest chibi master!)
if STAGE_FILTER in ("all", "stage1") and stage1_master_rows:
    max_cols = max(len(cands) for _, cands in stage1_master_rows)
    s1_matrix = []
    s1_labels = []
    for aid, cands in stage1_master_rows:
        row = list(cands)
        while len(row) < max_cols:
            row.append(row[-1])
        s1_matrix.append(row)
        s1_labels.append((aid, "Pick chunkiest master"))
    stitch_grid(
        title=f"Stage 1 Master Candidates — {EPISODE_ID} (Ep 08 @ {LOCKED_CHAR_MULT:.2f}, pure bf16)",
        col_headers=[f"Seed #{i + 1}" for i in range(max_cols)],
        row_labels=s1_labels,
        matrix=s1_matrix,
        out_rel="stage1_master_candidates.jpg",
        tile_w=420,
        tile_h=420,
    )

# Resolve master_reference.png (ALWAYS prefer user-picked Drive file; only auto-copy in STAGE_FILTER='all')
for key, (abase, cand_rels, default_seed) in char_master_candidates.items():
    mr_rel = f"{abase}/master_reference.png"
    if (DRIVE_OUT_DIR / mr_rel).is_file() and not (OUT_DIR / mr_rel).is_file():
        shutil.copyfile(DRIVE_OUT_DIR / mr_rel, OUT_DIR / mr_rel)
    elif STAGE_FILTER == "all" and not (OUT_DIR / mr_rel).is_file():
        pick = next((r for r in cand_rels if f"_{default_seed}.png" in r), cand_rels[0])
        if (OUT_DIR / pick).is_file():
            _save_and_mirror(OUT_DIR / pick, mr_rel)

# Resolve base_reference.png for scene_beats (ALWAYS prefer user-picked Drive file; auto-copy only in STAGE_FILTER='all')
for sid, (sbase, cand_rels, default_seed) in scene_beat_candidates.items():
    br_rel = f"{sbase}/base_reference.png"
    if (DRIVE_OUT_DIR / br_rel).is_file() and not (OUT_DIR / br_rel).is_file():
        shutil.copyfile(DRIVE_OUT_DIR / br_rel, OUT_DIR / br_rel)
    elif STAGE_FILTER == "all" and not (OUT_DIR / br_rel).is_file():
        pick = next((r for r in cand_rels if f"_{default_seed}.png" in r), cand_rels[0])
        if (OUT_DIR / pick).is_file():
            _save_and_mirror(OUT_DIR / pick, br_rel)

# Stage 2: --ci Whole-Scene Reaction Beats (0.80, locked to base_reference.png) + Character Poses & Action Pairs
if STAGE_FILTER in ("all", "stage2") and (stage2_meta or scene_beats_list):
    stage2_jobs: list[dict] = []
    pending_gifs: list[tuple[list[str], str, int, int | tuple[int, int]]] = []

    for sb in scene_beats_list:
        sid = str(sb["scene_id"])
        sbase = f"scenes/{sid}"
        br_rel = f"{sbase}/base_reference.png"
        ci_base = OUT_DIR / br_rel
        if not ci_base.is_file():
            raise FileNotFoundError(
                f"Missing {ci_base}! Pick your cleanest Stage 1 flat-stage base from "
                "stage1_master_candidates.jpg and save it as base_reference.png on Drive before running stage2."
            )
        beat_rels: list[str] = [br_rel]
        for rf in sb.get("reaction_frames", []):
            bid = str(rf["beat_id"])
            rt = _route(rf, "scene_beat_ci")
            rel = f"{sbase}/beats/{bid}.png"
            stage2_jobs.append({
                "job_id": f"scene.{sid}.beat.{bid}",
                "rel_path": rel,
                "prompt": rf["prompt"],
                "width": int(rf.get("width", 1344)),
                "height": int(rf.get("height", 768)),
                "seed": int(rf.get("seed", 711)),
                "ci_path": str(ci_base),
                "expected_ci_name": "base_reference.png",
                "isolated": False,
                "is_bust": False,
                **rt,
            })
            beat_rels.append(rel)
            sheet_tiles_for_contact.append((f"scene/{sid}/{bid}", rel))
        if len(beat_rels) >= 2:
            pending_gifs.append((beat_rels, f"{sbase}/preview_{sid}_beats.gif", 600, (672, 384)))

    for meta in stage2_meta:
        grp, item, abase = meta["grp"], meta["item"], meta["abase"]
        aid = str(item["asset_id"])
        ci_master = OUT_DIR / f"{abase}/master_reference.png"
        if not ci_master.is_file():
            raise FileNotFoundError(
                f"Missing {ci_master}! Pick your chunkiest Stage 1 master from "
                "stage1_master_candidates.jpg and save it as master_reference.png on Drive before running stage2."
            )
        kind = "prop" if grp in ("props", "vehicles") else "character"
        identity_anchor = str(item.get("identity_anchor") or "").strip().rstrip(".,")
        if kind == "character" and not identity_anchor:
            raise ValueError(
                f"[{aid}] missing required 'identity_anchor' for Stage 2 --ci poses/action pairs."
            )

        for p in item.get("poses", []):
            pid = str(p["pose_id"])
            rt = _route(p, kind)
            rel = f"{abase}/poses/{pid}.png"
            is_bust = (p.get("framing_mode") == "waist_up") or ("bust shot" in p["prompt"].lower())
            final_prompt = inject_identity_anchor(p["prompt"], identity_anchor) if kind == "character" else p["prompt"]
            stage2_jobs.append({
                "job_id": f"{aid}.pose.{pid}",
                "rel_path": rel,
                "prompt": final_prompt,
                "width": int(p.get("width", 1024)),
                "height": int(p.get("height", 1024)),
                "seed": int(p.get("seed", 701)),
                "ci_path": str(ci_master),
                "isolated": True,
                "is_bust": is_bust,
                "bg_hex": p.get("bg_hex", COOL_GREY_HEX if is_bust else WARM_CREAM_HEX),
                "required_anchor": identity_anchor if kind == "character" else None,
                **rt,
            })
            sheet_tiles_for_contact.append((f"{aid}/{pid}", rel))

        # Support both action_pairs (preferred) and mini_cycles (no 2x2 sheets in production)
        all_cycles = list(item.get("action_pairs", [])) + list(item.get("mini_cycles", []))
        for mc in all_cycles:
            mcid = str(mc["cycle_id"])
            if mc.get("mode") == "2x2":
                raise ValueError(
                    f"[{aid}.{mcid}] mode='2x2' sprite sheets are disabled in production Forge! "
                    "Use planted 2-frame action_pairs (num_seeds=2) or 1 side-stride cutout + Remotion hop/slide."
                )
            fps = int(mc.get("fps", 4))
            dur_ms = max(80, round(1000 / max(1, fps)))
            num_seeds_default = int(mc.get("num_seeds", 2))
            first_cand_rels: list[str] = []
            for fr in mc.get("frames", []):
                fid = str(fr["frame_id"])
                rt = _route(fr, "character")
                base_seed = int(fr.get("seed", 801))
                fr_seeds = list(fr.get("seeds") or [base_seed + k for k in range(int(fr.get("num_seeds", num_seeds_default)))])
                final_prompt = inject_identity_anchor(fr["prompt"], identity_anchor)
                for s_idx, sd in enumerate(fr_seeds):
                    rel = (
                        f"{abase}/action_pairs/{mcid}/{fid}_seed_{sd}.png"
                        if len(fr_seeds) > 1
                        else f"{abase}/action_pairs/{mcid}/{fid}.png"
                    )
                    if s_idx == 0:
                        first_cand_rels.append(rel)
                    stage2_jobs.append({
                        "job_id": f"{aid}.pair.{mcid}.{fid}_s{sd}",
                        "rel_path": rel,
                        "prompt": final_prompt,
                        "width": int(fr.get("width", mc.get("width", 1024))),
                        "height": int(fr.get("height", mc.get("height", 1024))),
                        "seed": int(sd),
                        "ci_path": str(ci_master),
                        "isolated": True,
                        "is_bust": False,
                        "bg_hex": fr.get("bg_hex", mc.get("bg_hex", WARM_CREAM_HEX)),
                        "required_anchor": identity_anchor,
                        **rt,
                    })
                    sheet_tiles_for_contact.append((f"{aid}/{mcid}/{fid}_s{sd}", rel))
            if len(first_cand_rels) >= 2:
                pending_gifs.append((first_cand_rels, f"{abase}/action_pairs/{mcid}_preview_250ms.gif", dur_ms, 512))

    if stage2_jobs:
        run_forge_groups(stage2_jobs, f"{EPISODE_ID}_stage2")
    for fr_rels, g_rel, dur_ms, g_size in pending_gifs:
        make_loop_gif(fr_rels, g_rel, duration_ms=dur_ms, size=g_size)

# Emit Zod-valid draft AssetManifest v2.0.0 stubs for every asset in episode job
for grp in ("characters", "archetypes", "props", "vehicles", "locations"):
    for item in assets.get(grp, []):
        aid = str(item["asset_id"])
        abase = f"library/history/{grp}/{aid}"
        repo_base = f"assets/library/history/{grp}/{aid}"
        if grp == "locations":
            layers = item.get("layers", [])
            mr_repo = f"{repo_base}/{layers[0]['part_id']}.png" if layers else f"{repo_base}/bg_far.png"
            parts = [
                {
                    "part_id": str(l["part_id"]),
                    "slot": str(l.get("slot", "background")),
                    "path": f"{repo_base}/{l['part_id']}.png",
                    "z_index": int(l.get("z_index", 0)),
                    "approval_status": "pending",
                }
                for l in layers
            ]
            man = build_draft_manifest(
                asset_id=aid,
                asset_type=grp,
                name=str(item.get("name", aid)),
                world_tag=str(item.get("world_tag", default_wt)),
                origin_type=str(item.get("origin_type", "location_plate")),
                reusable_as_cameo=bool(item.get("reusable_as_cameo", True)),
                master_reference=mr_repo,
                silhouette_shape=str(item.get("silhouette_shape", "location_3plane")),
                dominant_colors=list(item.get("dominant_colors", ["#F6EFE2", "#1C1815"])),
                era=item.get("era", default_era),
                tags=list(item.get("tags", ["history", EPISODE_ID])),
                layout_metrics=dict(item.get("layout_metrics", {"scale_ratio": 1.0, "facing_default": "none", "ground_anchor_y": 0.88, "framing_mode": "full_bleed_cg"})),
                parts=parts,
            )
        else:
            poses = [
                {
                    "pose_id": str(p["pose_id"]),
                    "path": f"{repo_base}/poses/{p['pose_id']}.png",
                    "framing_mode": str(p.get("framing_mode", "full_body")),
                    "approval_status": "pending",
                }
                for p in item.get("poses", [])
            ]
            cycles = []
            for mc in list(item.get("action_pairs", [])) + list(item.get("mini_cycles", [])):
                mcid = str(mc["cycle_id"])
                fr_paths = [f"{repo_base}/action_pairs/{mcid}/{fr['frame_id']}.png" for fr in mc.get("frames", [])]
                if len(fr_paths) >= 2:
                    cycles.append({
                        "cycle_id": mcid,
                        "frames": fr_paths,
                        "fps": int(mc.get("fps", 4)),
                        "loop": True,
                        "approval_status": "pending",
                    })
            man = build_draft_manifest(
                asset_id=aid,
                asset_type=grp,
                name=str(item.get("name", aid)),
                world_tag=str(item.get("world_tag", default_wt)),
                origin_type=str(item.get("origin_type", "shared_prop" if grp in ("props", "vehicles") else "historical_figure")),
                reusable_as_cameo=bool(item.get("reusable_as_cameo", False)),
                master_reference=f"{repo_base}/master_reference.png",
                silhouette_shape=str(item.get("silhouette_shape", grp)),
                dominant_colors=list(item.get("dominant_colors", ["#F6EFE2", "#1C1815"])),
                era=item.get("era", default_era),
                tags=list(item.get("tags", ["history", EPISODE_ID])),
                layout_metrics=dict(item.get("layout_metrics", {"scale_ratio": 1.0, "facing_default": "right", "ground_anchor_y": 0.94, "framing_mode": "full_body"})),
                poses=poses,
                action_cycles=cycles,
            )
        _write_json_and_mirror(man, f"{abase}/manifest.json")

# Build Episode Contact Sheet
valid_tiles = [(lbl, rel) for lbl, rel in sheet_tiles_for_contact if (OUT_DIR / rel).is_file()]
if valid_tiles:
    cols = min(4, len(valid_tiles))
    rows = (len(valid_tiles) + cols - 1) // cols
    mat, rlbls = [], []
    for r in range(rows):
        chunk = valid_tiles[r * cols:(r + 1) * cols]
        while len(chunk) < cols:
            chunk.append(chunk[-1])
        mat.append([rel for _, rel in chunk])
        rlbls.append((f"Row {r + 1}", chunk[0][0]))
    stitch_grid(
        title=f"Production Episode Forge — {EPISODE_ID} (STAGE_FILTER={STAGE_FILTER}, flat RGB)",
        col_headers=[f"Col {c + 1}" for c in range(cols)],
        row_labels=rlbls,
        matrix=mat,
        out_rel="episode_forge_contact_sheet.jpg",
        tile_w=380,
        tile_h=340,
    )

# Write & mirror forge_summary.json
forge_summary = {
    "stage_filter": STAGE_FILTER,
    "episode_id": EPISODE_ID,
    "lora_run_name": LORA_RUN_NAME,
    "gpu_name": GPU_NAME,
    "vram_gb": round(VRAM_GB, 2),
    "sys_ram_gb": round(SYS_RAM_GB, 2),
    "precision_mode": PRECISION_MODE,
    "oom_fallback_used": OOM_FALLBACK_USED,
    "peak_vram_gb": round(PEAK_VRAM_GB, 2),
    "total_wall_minutes": round((time.time() - RUN_START_TIME) / 60.0, 2),
    "drive_out_dir": str(DRIVE_OUT_DIR),
    "musubi_caps": MUSUBI_CAPS,
    "generated_count": len(GENERATED_RECORDS),
    "verify_files": VERIFY_FILES,
    "generated": GENERATED_RECORDS,
}
_write_json_and_mirror(forge_summary, "forge_summary.json", record_verify=True)

print(f"\n[CELL 4 OK] Production Forge complete in {forge_summary['total_wall_minutes']:.2f} min | peak VRAM={PEAK_VRAM_GB:.2f} GiB | new images={len(GENERATED_RECORDS)}")
print(f"  Drive output dir: {DRIVE_OUT_DIR}")'''
)


CELL_5_CODE = r'''# ==============================================================================
# CELL 5 — SHA-256 Drive Sync Verification & Safe AUTO_DISCONNECT
# ==============================================================================
import os
import time

all_pngs = sorted(p.relative_to(OUT_DIR).as_posix() for p in OUT_DIR.rglob("*.png"))
verify_list = list(dict.fromkeys(VERIFY_FILES + all_pngs))

all_ok = True
print(f"Verifying {len(verify_list)} file(s) ({len(all_pngs)} PNGs + {len(VERIFY_FILES)} grids/GIFs/JSON) on Drive ...")
print(f"{'FILE':56s} {'SIZE (KiB)':>11s} {'STATUS'}")
print("-" * 82)
for rel in verify_list:
    lp = OUT_DIR / rel
    dp = DRIVE_OUT_DIR / rel
    if not lp.is_file() or not dp.is_file():
        print(f"{rel[-56:]:56s} {'MISSING':>11s} FAIL")
        all_ok = False
        continue
    l_sz, d_sz = lp.stat().st_size, dp.stat().st_size
    l_sha, d_sha = sha256_file(lp), sha256_file(dp)
    ok = (l_sz == d_sz) and (l_sha == d_sha)
    if not ok:
        all_ok = False
    if rel in VERIFY_FILES or not ok:
        print(f"{rel[-56:]:56s} {l_sz / 1024.0:11.1f} {'PASS ' + l_sha[:8] if ok else 'FAIL SHA'}")

print("-" * 82)
print(f"Total PNGs verified: {len(all_pngs)} | Peak VRAM: {PEAK_VRAM_GB:.2f} GiB | OOM fallback: {OOM_FALLBACK_USED}")
print(f"Total wall time:     {(time.time() - RUN_START_TIME) / 60.0:.2f} min")
print(f"Drive folder:        {DRIVE_OUT_DIR}")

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


def validate_cell_syntax(cell_id: str, lines: list[str]) -> ast.Module:
    cleaned = [("\n" if ln.lstrip().startswith(("%", "!")) else ln) for ln in lines]
    tree = ast.parse("".join(cleaned), filename=f"{cell_id}.py")
    bad_json = [n.id for n in ast.walk(tree) if isinstance(n, ast.Name) and n.id in ("null", "true", "false")]
    assert not bad_json, f"{cell_id} has JSON literals in Python: {bad_json}"
    return tree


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


def main() -> int:
    import builtins

    prompt_count, ci_count, beat_ci_count = lint_example_job()

    cells = [
        md_cell("header_md", HEADER_MD),
        code_cell("cell_01_setup", CELL_1_CODE),
        code_cell("cell_02_install", CELL_2_CODE),
        code_cell("cell_03_models", CELL_3_CODE),
        code_cell("cell_04_forge_engine", CELL_4_CODE),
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

    COLAB_PKG_DIR.mkdir(parents=True, exist_ok=True)
    tmp_nb = OUT_NB_PATH.with_suffix(".ipynb.tmp")
    tmp_nb.write_text(json.dumps(nb, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp_nb.replace(OUT_NB_PATH)

    tmp_ex = OUT_EXAMPLE_JSON.with_suffix(".json.tmp")
    tmp_ex.write_text(json.dumps(EXAMPLE_EPISODE_JOB, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp_ex.replace(OUT_EXAMPLE_JSON)

    loaded = json.loads(OUT_NB_PATH.read_text(encoding="utf-8"))
    assert loaded["nbformat"] == 4 and loaded["nbformat_minor"] == 5
    assert loaded["metadata"]["colab"]["gpuType"] == "A100"
    code_cells = [c for c in loaded["cells"] if c["cell_type"] == "code"]
    assert len(code_cells) == 5
    known_symbols: set[str] = set(dir(builtins))
    for c in code_cells:
        tree = validate_cell_syntax(c["id"], c["source"])
        cell_defs = _collect_top_level_defs(tree)
        undef = sorted(_collect_loads_outside_defs(tree, known_symbols | cell_defs))
        assert not undef, f"{c['id']} has undefined cross-cell symbols: {undef}"
        known_symbols |= cell_defs

    print("[PRODUCTION COLAB FORGE NOTEBOOK BUILD OK]")
    print(f"  Notebook:    {OUT_NB_PATH} ({OUT_NB_PATH.stat().st_size / 1024:.1f} KiB)")
    print(f"  Example job: {OUT_EXAMPLE_JSON} ({OUT_EXAMPLE_JSON.stat().st_size / 1024:.1f} KiB)")
    print(f"  nbformat:    {loaded['nbformat']}.{loaded['nbformat_minor']} | gpuType: A100")
    print("  Cells:       1 markdown + 5 Python code cells (5/5 ast.parse PASS, 0 JSON literals, 0 undefined cross-cell symbols)")
    print(f"  Prompt lint: {prompt_count}/{prompt_count} BTIMELINE2D. prefix | 0 style leaks | 0 sage-grey | 0 literal oval shadows")
    print(f"  Anchor chk:  {ci_count}/{ci_count} char --ci prompts have verbatim identity_anchor | {beat_ci_count}/{beat_ci_count} scene_beats --ci locked to base_reference.png")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
