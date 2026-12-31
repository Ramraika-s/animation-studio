"""Phase 7 Tier 2: Targeted raw Stage 1 re-extraction + 4x-AnimeSharp.pth (384x384 ROCm tiles)
for all 11 confirmed TIER2_RESLICE_RAW crops.

Run with `.venv-lora/bin/python scripts/lora_dataset/run_phase7_tier2.py` (ZERO rembg, ZERO Nano Banana).
Reads from stage1_clean_sheets/ and stage3_meta/ (read-only); writes ONLY into
shows/_forges/lora_dataset_work/phase7_micro_fixes/{tier2_reslice,normalized,verify_strips}/.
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

from run_phase6_tier2 import (
    DEFAULT_UPSCALER_PATH,
    STAGE1_DIR,
    Upscaler4x,
    _fit_resize_box,
    dilate_rgb_for_halo_free_upscale,
    estimate_local_sage,
    exterior_flood_extract,
)
from run_phase7_tier1 import (
    NORMALIZED_DIR,
    PHASE7_DIR,
    STAGE3_META_DIR,
    TRIAGE_PATH,
    VERIFY_STRIPS_DIR,
    despill_outer_contour,
    hex_to_rgb,
    now_iso,
    render_phase7_verify_artifacts,
    save_clean_rgb_png_pil,
)
from phase6_verify_helpers import FINAL_DIR
from prepare_stage5_batches import write_json_atomic

TIER2_DIR = PHASE7_DIR / "tier2_reslice"

# Per-crop deterministic extraction overrides tuned to the exact Stage 1 defects found by auditors.
CROP_CONFIGS: dict[str, dict[str, Any]] = {
    # Interior chroma punch-throughs: exterior-only flood-fill preserves teal waist wrap & smoke plume!
    "gemini_50787af514e8d87b__p06_back": {
        "subtype": "protect_interior",
        "pad": [60, 60, 50, 50],
        "bg_de_tol": 10.5,
        "bg_rgb_tol": 24.0,
        "clear_enclosed": False,
        "clear_shadows": True,
        "shadow_max_dist": 70.0,
        "clear_guides": True,
        "post_despill": None,
    },
    "gemini_6cdf44fbd5683c6d__r2_c01": {
        "subtype": "protect_interior",
        "pad": [64, 64, 64, 64],
        "bg_de_tol": 10.0,
        "bg_rgb_tol": 22.0,
        "clear_enclosed": False,
        "clear_shadows": True,
        "shadow_max_dist": 68.0,
        "clear_guides": False,
        "post_despill": None,
    },
    # Unkeyed sage ground shadow wrapping bottom & staff edge on #DDE2E5:
    "gemini_46e0235b6a75bc73__r1_c03": {
        "subtype": "halo_gap",
        "pad": [72, 72, 60, 60],
        "bg_de_tol": 12.5,
        "bg_rgb_tol": 32.0,
        "clear_enclosed": True,
        "clear_shadows": True,
        "shadow_max_dist": 108.0,
        "clear_guides": True,
        "post_despill": "gemini",
    },
    # Chibi Character Pose Reference Sheet.png (6 severe outer sage-halo crops):
    "chibi_character_pose_reference_sheet__p03_back": {
        "subtype": "halo_gap",
        "pad": [40, 40, 28, 28],
        "bg_de_tol": 14.0,
        "bg_rgb_tol": 36.0,
        "clear_enclosed": True,
        "enclosed_de_tol": 15.0,
        "outline_l_thresh": 58.0,
        "clear_shadows": True,
        "shadow_max_dist": 98.0,
        "clear_guides": True,
        "post_despill": "chibi",
    },
    "chibi_character_pose_reference_sheet__p03_front": {
        "subtype": "halo_gap",
        "pad": [40, 40, 28, 28],
        "bg_de_tol": 14.5,
        "bg_rgb_tol": 38.0,
        "clear_enclosed": True,
        "enclosed_de_tol": 15.5,
        "outline_l_thresh": 58.0,
        "clear_shadows": True,
        "shadow_max_dist": 100.0,
        "clear_guides": True,
        "post_despill": "chibi",
    },
    "chibi_character_pose_reference_sheet__p08_front": {
        "subtype": "halo_gap",
        "pad": [40, 40, 32, 32],
        "bg_de_tol": 14.0,
        "bg_rgb_tol": 36.0,
        "clear_enclosed": True,
        "enclosed_de_tol": 14.5,
        "outline_l_thresh": 58.0,
        "clear_shadows": True,
        "shadow_max_dist": 98.0,
        "clear_guides": True,
        "post_despill": "chibi",
    },
    "chibi_character_pose_reference_sheet__p09_front": {
        "subtype": "halo_gap",
        "pad": [40, 40, 28, 28],
        "bg_de_tol": 14.5,
        "bg_rgb_tol": 38.0,
        "clear_enclosed": True,
        "enclosed_de_tol": 15.5,
        "outline_l_thresh": 58.0,
        "clear_shadows": True,
        "shadow_max_dist": 100.0,
        "clear_guides": True,
        "post_despill": "chibi",
    },
    "chibi_character_pose_reference_sheet__p11_back": {
        "subtype": "protect_interior",
        "pad": [40, 40, 28, 28],
        "bg_de_tol": 13.5,
        "bg_rgb_tol": 34.0,
        "clear_enclosed": False,
        "clear_shadows": True,
        "shadow_max_dist": 95.0,
        "clear_guides": True,
        "post_despill": "chibi",
    },
    "chibi_character_pose_reference_sheet__p11_front": {
        "subtype": "protect_interior",
        "pad": [40, 40, 28, 28],
        "bg_de_tol": 13.5,
        "bg_rgb_tol": 34.0,
        "clear_enclosed": False,
        "clear_shadows": True,
        "shadow_max_dist": 95.0,
        "clear_guides": True,
        "post_despill": "chibi",
    },
    # Phase 1 regressions with wide muddy olive-sage halos on #F2EDE4:
    "gemini_9a6fa7b886a98b27__p14_front": {
        "subtype": "halo_gap",
        "pad": [72, 72, 60, 60],
        "bg_de_tol": 13.5,
        "bg_rgb_tol": 36.0,
        "clear_enclosed": True,
        "clear_shadows": True,
        "shadow_max_dist": 105.0,
        "clear_guides": True,
        "post_despill": "gemini_strong",
    },
    "gemini_c7b1f407ee2b7804__p03_front": {
        "subtype": "halo_gap",
        "pad": [72, 72, 60, 60],
        "bg_de_tol": 14.0,
        "bg_rgb_tol": 36.0,
        "clear_enclosed": True,
        "clear_shadows": True,
        "shadow_max_dist": 105.0,
        "clear_guides": True,
        "post_despill": "gemini_strong",
    },
}


def composite_rgba_to_1024(
    rgba_up: np.ndarray,
    bg_rgb: tuple[int, int, int],
    anchored_bottom: bool,
) -> np.ndarray:
    """Center cutout on exact 1024x1024 solid bg_rgb canvas matching Stage 3 margins (122px)."""
    canvas_w, canvas_h = 1024, 1024
    alpha = rgba_up[..., 3]
    ys, xs = np.where(alpha > 20)
    if len(ys) == 0:
        raise RuntimeError("Empty alpha mask after upscale!")
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    tight = rgba_up[y0:y1, x0:x1]
    th, tw = tight.shape[:2]

    margin = 122
    max_w = canvas_w - 2 * margin
    max_h = canvas_h - (margin if anchored_bottom else 2 * margin)
    new_w, new_h = _fit_resize_box(tw, th, max_w, max_h)
    interp = cv2.INTER_AREA if (new_w < tw or new_h < th) else cv2.INTER_CUBIC
    resized = cv2.resize(tight, (new_w, new_h), interpolation=interp)

    ox = (canvas_w - new_w) // 2
    oy = (canvas_h - new_h) if anchored_bottom else ((canvas_h - new_h) // 2)

    canvas = np.zeros((canvas_h, canvas_w, 3), dtype=np.float32)
    canvas[:, :] = np.asarray(bg_rgb, dtype=np.float32)[None, None, :]
    fg_rgb = resized[..., :3].astype(np.float32)
    fg_a = (resized[..., 3:4].astype(np.float32) / 255.0)
    patch = canvas[oy:oy + new_h, ox:ox + new_w]
    canvas[oy:oy + new_h, ox:ox + new_w] = fg_rgb * fg_a + patch * (1.0 - fg_a)
    return np.clip(np.round(canvas), 0, 255).astype(np.uint8)


def main() -> int:
    t0 = time.time()
    TIER2_DIR.mkdir(parents=True, exist_ok=True)
    NORMALIZED_DIR.mkdir(parents=True, exist_ok=True)
    VERIFY_STRIPS_DIR.mkdir(parents=True, exist_ok=True)

    triage = json.loads(TRIAGE_PATH.read_text(encoding="utf-8"))
    t2_items = [it for it in triage["items"] if it["verdict"] == "TIER2_RESLICE_RAW"]
    print(f"=== Phase 7 Tier 2: Raw Stage 1 Re-Extraction + 4x-AnimeSharp ({len(t2_items)} crops) ===")

    upscaler = Upscaler4x(weights_path=DEFAULT_UPSCALER_PATH, device="auto", tile=384, overlap=32)
    print(f"Loaded upscaler: {DEFAULT_UPSCALER_PATH.name} ({upscaler.upscaler_id})")

    sheet_cache: dict[str, np.ndarray] = {}
    manifest_rows: list[dict[str, Any]] = []

    for it in t2_items:
        cid = it["crop_id"]
        cfg = CROP_CONFIGS[cid]
        meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
        bg_hex = meta["bg_hex"]
        bg_rgb = hex_to_rgb(bg_hex)
        anchored_bottom = bool(meta.get("anchored_bottom", False))
        sheet_slug = meta["sheet_slug"]

        if sheet_slug not in sheet_cache:
            with Image.open(STAGE1_DIR / f"{sheet_slug}.png") as sim:
                sheet_cache[sheet_slug] = np.asarray(sim.convert("RGB"), dtype=np.uint8)
        sheet_rgb = sheet_cache[sheet_slug]
        fallback_sage = np.asarray(meta.get("sheet_sage_rgb") or [143.0, 168.0, 155.0], dtype=np.float32)

        rgba_cut, ext_stats = exterior_flood_extract(
            sheet_rgb=sheet_rgb,
            slot_bbox=meta["slot_bbox_in_sheet"],
            fallback_sage=fallback_sage,
            subtype=cfg["subtype"],
            anchored_bottom=anchored_bottom,
            view_hint=meta.get("view_hint"),
            sheet_type=meta["sheet_type"],
            overrides=cfg,
        )

        # Save raw cutout PNG inside phase7 tier2_reslice
        cut_p = TIER2_DIR / f"{cid}_cutout.png"
        Image.fromarray(rgba_cut, mode="RGBA").save(cut_p, format="PNG", pnginfo=None)

        # Halo-free RGB dilation + 4x-AnimeSharp upscale on 384x384 padded ROCm tiles
        rgb_in = dilate_rgb_for_halo_free_upscale(rgba_cut[..., :3], rgba_cut[..., 3], iterations=8)
        rgb_up = upscaler.upscale_rgb(rgb_in)
        alpha_up = cv2.resize(
            rgba_cut[..., 3],
            (rgb_up.shape[1], rgb_up.shape[0]),
            interpolation=cv2.INTER_CUBIC,
        )
        # Mild alpha tighten on halo-prone re-extractions to snap fuzzy edge cleanly
        if cfg.get("post_despill") in ("chibi", "gemini_strong"):
            alpha_up = np.clip((alpha_up.astype(np.float32) - 42.0) * (255.0 / 185.0), 0.0, 255.0).astype(np.uint8)
        rgba_up = np.dstack([rgb_up, alpha_up])

        comp = composite_rgba_to_1024(rgba_up, bg_rgb=bg_rgb, anchored_bottom=anchored_bottom)

        # Post-upscale contour sage despill if configured
        n_despill = 0
        if cfg.get("post_despill"):
            comp, n_despill = despill_outer_contour(comp, bg_rgb, bg_hex, strength=cfg["post_despill"])

        out_p = NORMALIZED_DIR / f"{cid}.png"
        src_p = FINAL_DIR / f"{cid}.png"
        save_clean_rgb_png_pil(out_p, comp)

        strip_p, zoom_p, obj = render_phase7_verify_artifacts(
            cid, f"TIER2:{cfg['subtype']}", 1, it.get("defect_boxes") or [], before_path=src_p, after_path=out_p
        )
        assert obj["passed"], f"Objective checks failed on {cid}: {obj}"
        print(
            f"  [T2 OK] {cid:48s} | despill={n_despill:5d}px | diff6={obj['diff_pct_gt6']:5.2f}% | "
            f"bdr={obj['max_border_diff']} chk={len(obj['forbidden_chunks'])} info={len(obj['pil_info_keys'])}"
        )
        manifest_rows.append({
            "crop_id": cid,
            "audit_group": it["audit_group"],
            "bg_hex": bg_hex,
            "config": cfg,
            "extract_stats": ext_stats,
            "post_despill_px": n_despill,
            "before_path": str(src_p),
            "after_path": str(out_p),
            "strip_path": str(strip_p),
            "zoom_path": str(zoom_p),
            "objective_checks": obj,
        })

    write_json_atomic(TIER2_DIR / "tier2_manifest.json", {
        "generated_at": now_iso(),
        "elapsed_seconds": round(time.time() - t0, 2),
        "count": len(manifest_rows),
        "items": manifest_rows,
    })
    print(f"[TIER2 COMPLETE] {len(manifest_rows)} crops in {time.time() - t0:.1f}s -> {TIER2_DIR / 'tier2_manifest.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
