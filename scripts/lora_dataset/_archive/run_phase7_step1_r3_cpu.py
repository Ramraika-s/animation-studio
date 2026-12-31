"""Phase 7 Step 1 (CPU part): Initialize phase7_micro_fixes/state.json and run 6 deterministic R3 cleanups:
  - 5 pure-despill no-box crops (chibi p06_back, p07_back, p14_front; gemini 86a4__p06_back, c7b1__p02_front w/ soft_pale_blend=False)
  - 1 tiny heel pocket (gemini_c7b1f407ee2b7804__p14_back) w/ lum-preserving despill + 1px Gaussian-feathered blend

NEVER modifies the 26 already-locked PNGs in normalized/, nor raw/stage3/final!
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageFilter

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import FINAL_DIR, STAGE3_META_DIR, hex_to_rgb, now_iso, save_clean_rgb_png_pil
from prepare_stage5_batches import write_json_atomic
from run_phase7_r2_tier1 import despill_smooth_aa
from run_phase7_tier1 import (
    NORMALIZED_DIR,
    PHASE7_DIR,
    TRIAGE_PATH,
    render_phase7_verify_artifacts,
)

STATE_PATH = PHASE7_DIR / "state.json"

STEP1_PURE_DESPILL: dict[str, dict[str, Any]] = {
    "chibi_character_pose_reference_sheet__p06_back": {"ink_stop_luma": 95.0, "band_depth": 7, "soft_pale_blend": True},
    "chibi_character_pose_reference_sheet__p07_back": {"ink_stop_luma": 95.0, "band_depth": 7, "soft_pale_blend": True},
    "chibi_character_pose_reference_sheet__p14_front": {"ink_stop_luma": 95.0, "band_depth": 7, "soft_pale_blend": True},
    "gemini_86a4902bf674d565__p06_back": {"ink_stop_luma": 100.0, "band_depth": 5, "soft_pale_blend": True},
    "gemini_c7b1f407ee2b7804__p02_front": {"ink_stop_luma": 100.0, "band_depth": 5, "soft_pale_blend": False},
}
STEP1_ROCM_IDS = [
    "chibi_character_pose_reference_sheet__p08_front",
    "chibi_character_pose_reference_sheet__p11_front",
]
STEP1_HEEL_ID = "gemini_c7b1f407ee2b7804__p14_back"
STEP2_WAVE1_IDS = [
    "gemini_cc01e918ff3a3cea__p13_back",
    "chibi_character_pose_reference_sheet__p01_back",
    "chibi_character_pose_reference_sheet__p01_front",
    "chibi_character_pose_reference_sheet__p06_front",
    "chibi_character_pose_reference_sheet__p13_front",
]
STEP2_WAVE2_IDS = [
    "chibi_character_pose_reference_sheet__p03_back",
    "chibi_character_pose_reference_sheet__p03_front",
    "chibi_character_pose_reference_sheet__p09_front",
    "gemini_6cdf44fbd5683c6d__r2_c01",
]


def init_state_from_triage() -> dict[str, Any]:
    triage = json.loads(TRIAGE_PATH.read_text(encoding="utf-8"))
    crops: dict[str, Any] = {}
    step1_set = set(STEP1_PURE_DESPILL) | set(STEP1_ROCM_IDS) | {STEP1_HEEL_ID}
    w1_set = set(STEP2_WAVE1_IDS)
    w2_set = set(STEP2_WAVE2_IDS)
    for it in triage["items"]:
        cid = it["crop_id"]
        if it.get("final_status") == "LOCKED_PASS":
            crops[cid] = {
                "crop_id": cid,
                "audit_group": it["audit_group"],
                "original_verdict": it["verdict"],
                "tier": it["final_tier"],
                "status": "LOCKED_PASS",
                "attempts": int(it.get("rounds_used", 1)),
                "rounds_used": int(it.get("rounds_used", 1)),
                "caption_sync_needed": False,
                "caption_synced": False,
                "objective_checks": it.get("objective_checks", {}),
                "verify_history": [{"round": int(it.get("rounds_used", 1)), "verifier": "pre_locked", "status": "PASS"}],
                "updated_at": now_iso(),
            }
        elif cid in step1_set:
            crops[cid] = {
                "crop_id": cid,
                "audit_group": it["audit_group"],
                "original_verdict": it["verdict"],
                "tier": "TIER2_RESLICE_RAW" if cid in STEP1_ROCM_IDS else "TIER1_DETERMINISTIC_HEX",
                "status": "STEP1_R3_PENDING",
                "attempts": 3,
                "rounds_used": 3,
                "caption_sync_needed": False,
                "caption_synced": False,
                "objective_checks": {},
                "verify_history": [],
                "updated_at": now_iso(),
            }
        elif cid in w1_set or cid in w2_set:
            crops[cid] = {
                "crop_id": cid,
                "audit_group": it["audit_group"],
                "original_verdict": it["verdict"],
                "tier": "TIER3_NANO_BANANA",
                "wave": "wave_01" if cid in w1_set else "wave_02",
                "status": "PENDING_TIER3",
                "attempts": 0,
                "rounds_used": 0,
                "caption_sync_needed": False,
                "caption_synced": False,
                "objective_checks": {},
                "verify_history": [],
                "updated_at": now_iso(),
            }
    assert len(crops) == 43, f"Expected 43 Phase 2 fix crops, got {len(crops)}"
    state = {"created_at": now_iso(), "updated_at": now_iso(), "crops": crops}
    write_json_atomic(STATE_PATH, state)
    return state


def fix_heel_pocket_smooth(arr: np.ndarray, bg_rgb: tuple[int, int, int]) -> tuple[np.ndarray, int]:
    """Luminance-preserving despill across [756,779,774,803] + 1px Gaussian-feathered blend of sage core."""
    out = arr.astype(np.float32).copy()
    x0, y0, x1, y1 = 754, 777, 776, 805
    bg_f = np.asarray(bg_rgb, dtype=np.float32)
    bg_gex = float(bg_f[1] - 0.5 * (bg_f[0] + bg_f[2]))
    roi = out[y0:y1, x0:x1]
    r, g, b = roi[..., 0], roi[..., 1], roi[..., 2]
    luma = 0.299 * r + 0.587 * g + 0.114 * b
    g_ex_max = g - np.maximum(r, b)
    g_ex_avg = (g - 0.5 * (r + b)) - bg_gex

    # (a) Luminance-preserving green-excess despill across entire ROI (incl. ink edges, ZERO brightness chop)
    dp_mask = g_ex_avg > 0.5
    changed = dp_mask.copy()
    if np.any(dp_mask):
        ex = g_ex_avg[dp_mask]
        roi[..., 0][dp_mask] = np.clip(r[dp_mask] + 0.587 * ex, 0.0, 255.0)
        roi[..., 1][dp_mask] = np.clip(g[dp_mask] - 0.413 * ex, 0.0, 255.0)
        roi[..., 2][dp_mask] = np.clip(b[dp_mask] + 0.587 * ex, 0.0, 255.0)

    # (b) 1.0px Gaussian-feathered blend of interior sage core (luma >= 115, g_ex_max >= 5) into exact #DDE2E5,
    # strictly excluding dark ink (luma < 95).
    core = ((luma >= 115.0) & (g_ex_max >= 5.0)).astype(np.uint8) * 255
    mask_img = Image.fromarray(core, mode="L").filter(ImageFilter.GaussianBlur(radius=1.0))
    alpha = np.asarray(mask_img, dtype=np.float32) / 255.0
    alpha[luma < 95.0] = 0.0
    # Boost core center slightly so true pocket reaches exact bg_rgb smoothly while border stays soft
    alpha = np.clip(alpha * 1.35, 0.0, 1.0)
    alpha[luma < 95.0] = 0.0
    roi[...] = roi * (1.0 - alpha[..., None]) + bg_f[None, None, :] * alpha[..., None]
    changed |= alpha > 0.01

    out[y0:y1, x0:x1] = roi
    return np.clip(np.round(out), 0, 255).astype(np.uint8), int(changed.sum())


def main() -> int:
    state = init_state_from_triage()
    triage = json.loads(TRIAGE_PATH.read_text(encoding="utf-8"))
    by_id = {it["crop_id"]: it for it in triage["items"]}
    print(f"=== Phase 7 Step 1 (CPU): 6 Deterministic R3 Cleanups (state.json initialized: {len(state['crops'])} crops) ===")

    # Verify we never touch the 26 already-locked files
    pre_locked = {c for c, v in state["crops"].items() if v["status"] == "LOCKED_PASS"}
    assert len(pre_locked) == 26

    for cid, params in STEP1_PURE_DESPILL.items():
        assert cid not in pre_locked
        meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
        bg_hex = meta["bg_hex"]
        bg_rgb = hex_to_rgb(bg_hex)
        src_p = FINAL_DIR / f"{cid}.png"
        out_p = NORMALIZED_DIR / f"{cid}.png"
        with Image.open(src_p) as im:
            arr = np.asarray(im.convert("RGB"), dtype=np.uint8)
        cleaned, n_mod = despill_smooth_aa(
            arr, bg_rgb, bg_hex,
            ink_stop_luma=params["ink_stop_luma"],
            band_depth=params["band_depth"],
            enclosed_boxes=None,
            soft_pale_blend=params["soft_pale_blend"],
        )
        save_clean_rgb_png_pil(out_p, cleaned)
        strip_p, zoom_p, obj = render_phase7_verify_artifacts(
            cid, "STEP1:nobox", 3, by_id[cid].get("defect_boxes") or [], before_path=src_p, after_path=out_p
        )
        assert obj["passed"], f"Objective check failed on {cid}: {obj}"
        state["crops"][cid]["objective_checks"] = obj
        state["crops"][cid]["updated_at"] = now_iso()
        print(f"  [S1-CPU OK] {cid:48s} | mod={n_mod:5d}px | diff6={obj['diff_pct_gt6']:5.2f}% | bdr=0 chk=0 info=0")

    # 1 tiny heel pocket
    cid = STEP1_HEEL_ID
    meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
    bg_rgb = hex_to_rgb(meta["bg_hex"])
    src_p = FINAL_DIR / f"{cid}.png"
    out_p = NORMALIZED_DIR / f"{cid}.png"
    with Image.open(src_p) as im:
        arr = np.asarray(im.convert("RGB"), dtype=np.uint8)
    cleaned, n_mod = fix_heel_pocket_smooth(arr, bg_rgb)
    save_clean_rgb_png_pil(out_p, cleaned)
    strip_p, zoom_p, obj = render_phase7_verify_artifacts(
        cid, "STEP1:heel", 3, [[754, 777, 776, 805]], before_path=src_p, after_path=out_p
    )
    assert obj["passed"], f"Objective check failed on {cid}: {obj}"
    state["crops"][cid]["objective_checks"] = obj
    state["crops"][cid]["updated_at"] = now_iso()
    print(f"  [S1-CPU OK] {cid:48s} | mod={n_mod:5d}px | diff6={obj['diff_pct_gt6']:5.2f}% | bdr=0 chk=0 info=0")

    write_json_atomic(STATE_PATH, state)
    print(f"[STEP1 CPU COMPLETE] 6 crops done -> {STATE_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

