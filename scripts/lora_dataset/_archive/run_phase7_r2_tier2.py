"""Phase 7 Round 2 Tier 2: Re-extract 4 crops cleanly from Stage 1 + 4x-AnimeSharp (ROCm 384x384 tiles).

Fixes:
  1. gemini_6cdf44fbd5683c6d__r2_c01: preserve full pale left smoke tail (x=308..418) + intact smoke outline
  2. chibi_character_pose_reference_sheet__p03_back: protect white-hair outline + smooth lum-preserving despill
  3. chibi_character_pose_reference_sheet__p03_front: protect white-hair outline + smooth lum-preserving despill
  4. chibi_character_pose_reference_sheet__p09_front: protect white-hair outline + clear 2 enclosed sage pockets + smooth despill

Run with `.venv-lora/bin/python scripts/lora_dataset/run_phase7_r2_tier2.py`.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
WORKSPACE_ROOT = SCRIPT_DIR.parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import FINAL_DIR, STAGE3_META_DIR, hex_to_rgb, now_iso, save_clean_rgb_png_pil
from prepare_stage5_batches import write_json_atomic
from run_phase6_tier2 import DEFAULT_UPSCALER_PATH, STAGE1_DIR, Upscaler4x, dilate_rgb_for_halo_free_upscale, exterior_flood_extract
from run_phase7_r2_tier1 import despill_smooth_aa
from run_phase7_tier1 import NORMALIZED_DIR, PHASE7_DIR, TRIAGE_PATH, render_phase7_verify_artifacts
from run_phase7_tier2 import TIER2_DIR, composite_rgba_to_1024

R2_CONFIGS: dict[str, dict[str, Any]] = {
    # Tighter bg tol + clear_shadows=False so faint left smoke tail & thin smoke ink survive intact!
    "gemini_6cdf44fbd5683c6d__r2_c01": {
        "subtype": "protect_interior",
        "pad": [64, 64, 64, 64],
        "bg_de_tol": 6.5,
        "bg_rgb_tol": 13.0,
        "clear_enclosed": False,
        "clear_shadows": False,
        "clear_guides": False,
        "enclosed_boxes": None,
        "smooth_despill": False,
    },
    # Chibi white-hair crops: gentler sage tol, NO harsh alpha chop, smooth lum-preserving despill!
    "chibi_character_pose_reference_sheet__p03_back": {
        "subtype": "halo_gap",
        "pad": [40, 40, 28, 28],
        "bg_de_tol": 10.5,
        "bg_rgb_tol": 24.0,
        "clear_enclosed": False,
        "clear_shadows": True,
        "shadow_max_dist": 88.0,
        "clear_guides": True,
        "enclosed_boxes": None,
        "smooth_despill": True,
    },
    "chibi_character_pose_reference_sheet__p03_front": {
        "subtype": "halo_gap",
        "pad": [40, 40, 28, 28],
        "bg_de_tol": 10.5,
        "bg_rgb_tol": 24.0,
        "clear_enclosed": False,
        "clear_shadows": True,
        "shadow_max_dist": 88.0,
        "clear_guides": True,
        "enclosed_boxes": None,
        "smooth_despill": True,
    },
    "chibi_character_pose_reference_sheet__p09_front": {
        "subtype": "halo_gap",
        "pad": [40, 40, 28, 28],
        "bg_de_tol": 10.5,
        "bg_rgb_tol": 24.0,
        "clear_enclosed": False,
        "clear_shadows": True,
        "shadow_max_dist": 88.0,
        "clear_guides": True,
        "enclosed_boxes": [(412, 366, 444, 402), (518, 746, 536, 804)],
        "smooth_despill": True,
    },
}


def main() -> int:
    t0 = time.time()
    triage = json.loads(TRIAGE_PATH.read_text(encoding="utf-8"))
    by_id = {it["crop_id"]: it for it in triage["items"]}
    upscaler = Upscaler4x(weights_path=DEFAULT_UPSCALER_PATH, device="auto", tile=384, overlap=32)
    print(f"=== Phase 7 R2 Tier 2: 4 crops via {upscaler.upscaler_id} ===")

    sheet_cache: dict[str, np.ndarray] = {}
    rows: list[dict[str, Any]] = []
    for cid, cfg in R2_CONFIGS.items():
        meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
        bg_hex = meta["bg_hex"]
        bg_rgb = hex_to_rgb(bg_hex)
        anchored = bool(meta.get("anchored_bottom", False))
        slug = meta["sheet_slug"]
        if slug not in sheet_cache:
            with Image.open(STAGE1_DIR / f"{slug}.png") as sim:
                sheet_cache[slug] = np.asarray(sim.convert("RGB"), dtype=np.uint8)
        sheet_rgb = sheet_cache[slug]
        fallback_sage = np.asarray(meta.get("sheet_sage_rgb") or [143.0, 168.0, 155.0], dtype=np.float32)

        rgba_cut, ext_stats = exterior_flood_extract(
            sheet_rgb=sheet_rgb,
            slot_bbox=meta["slot_bbox_in_sheet"],
            fallback_sage=fallback_sage,
            subtype=cfg["subtype"],
            anchored_bottom=anchored,
            view_hint=meta.get("view_hint"),
            sheet_type=meta["sheet_type"],
            overrides=cfg,
        )
        rgb_in = dilate_rgb_for_halo_free_upscale(rgba_cut[..., :3], rgba_cut[..., 3], iterations=8)
        rgb_up = upscaler.upscale_rgb(rgb_in)
        alpha_up = cv2.resize(rgba_cut[..., 3], (rgb_up.shape[1], rgb_up.shape[0]), interpolation=cv2.INTER_CUBIC)
        rgba_up = np.dstack([rgb_up, alpha_up])
        comp = composite_rgba_to_1024(rgba_up, bg_rgb=bg_rgb, anchored_bottom=anchored)

        n_dp = 0
        if cfg["smooth_despill"]:
            comp, n_dp = despill_smooth_aa(
                comp, bg_rgb, bg_hex,
                ink_stop_luma=95.0,
                band_depth=7,
                enclosed_boxes=cfg["enclosed_boxes"],
                soft_pale_blend=True,
            )

        out_p = NORMALIZED_DIR / f"{cid}.png"
        orig_p = FINAL_DIR / f"{cid}.png"
        save_clean_rgb_png_pil(out_p, comp)
        zboxes = list(by_id[cid].get("defect_boxes") or [])
        if cfg["enclosed_boxes"]:
            zboxes = [list(b) for b in cfg["enclosed_boxes"]] + zboxes
        strip_p, zoom_p, obj = render_phase7_verify_artifacts(
            cid, "TIER2:r2", 2, zboxes[:3], before_path=orig_p, after_path=out_p
        )
        assert obj["passed"], f"Objective checks failed on {cid}: {obj}"
        print(f"  [T2-R2 OK] {cid:48s} | dp={n_dp:5d}px | diff6={obj['diff_pct_gt6']:5.2f}% | bdr={obj['max_border_diff']} chk=0 info=0")
        rows.append({
            "crop_id": cid,
            "config": cfg,
            "despill_px": n_dp,
            "objective_checks": obj,
            "strip_path": str(strip_p),
            "zoom_path": str(zoom_p),
        })

    write_json_atomic(TIER2_DIR / "tier2_r2_manifest.json", {"generated_at": now_iso(), "elapsed_seconds": round(time.time() - t0, 2), "items": rows})
    print(f"[T2-R2 COMPLETE] {len(rows)} crops in {time.time() - t0:.1f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
