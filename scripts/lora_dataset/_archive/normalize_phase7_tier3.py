"""Normalize Phase 7 Tier 3 Nano Banana outputs using normalize_phase6_tier3.normalize_nano_banana.

Writes STRICTLY into shows/_forges/lora_dataset_work/phase7_micro_fixes/normalized/<crop_id>.png
and renders 4-panel strip (_t3_r{round}.jpg) + 4x zoomed ROI callout (_t3_r{round}_zoom.png)
using lora_dataset_final/<crop_id>.png as BEFORE.

Pure Python 3.12+ stdlib + Pillow + numpy. NEVER touches raw/stage3/final.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import numpy as np
from PIL import Image, ImageFilter

from normalize_phase6_tier3 import _snap_to_hex
from phase6_verify_helpers import FINAL_DIR, STAGE3_META_DIR, hex_to_rgb, save_clean_rgb_png_pil
from run_phase7_tier1 import NORMALIZED_DIR, PHASE7_DIR, TRIAGE_PATH, render_phase7_verify_artifacts

TIER3_DIR = PHASE7_DIR / "tier3_nanobanana"


def _normalize_phase7_only(
    crop_id: str,
    raw_gen_path: Path,
    out_path: Path,
    local_blend_bbox: tuple[int, int, int, int] | None,
    feather_px: int,
    tol_snap: float,
    tol_soft: float,
) -> Path:
    meta = json.loads((STAGE3_META_DIR / f"{crop_id}.json").read_text(encoding="utf-8"))
    target_w, target_h = int(meta["output_width"]), int(meta["output_height"])
    anchored_bottom = bool(meta.get("anchored_bottom", False))
    bg_rgb = hex_to_rgb(meta["bg_hex"])
    with Image.open(raw_gen_path) as im_g:
        gen_rgb = np.asarray(im_g.convert("RGB"), dtype=np.uint8)
    if gen_rgb.shape[1] != target_w or gen_rgb.shape[0] != target_h:
        gen_rgb = np.asarray(
            Image.fromarray(gen_rgb, mode="RGB").resize((target_w, target_h), Image.Resampling.LANCZOS),
            dtype=np.uint8,
        )
    snapped, _ = _snap_to_hex(gen_rgb, bg_rgb, anchored_bottom=anchored_bottom, tol_snap=tol_snap, tol_soft=tol_soft)
    final_arr = snapped
    if local_blend_bbox is not None:
        x0, y0, x1, y1 = local_blend_bbox
        with Image.open(FINAL_DIR / f"{crop_id}.png") as im_orig:
            orig_arr = np.asarray(im_orig.convert("RGB"), dtype=np.uint8)
        m_arr = np.zeros((target_h, target_w), dtype=np.uint8)
        m_arr[max(0, y0):min(target_h, y1), max(0, x0):min(target_w, x1)] = 255
        mask = Image.fromarray(m_arr, mode="L").filter(ImageFilter.GaussianBlur(radius=max(1, feather_px)))
        alpha = (np.asarray(mask, dtype=np.float32) / 255.0)[..., None]
        final_arr = np.clip(snapped.astype(np.float32) * alpha + orig_arr.astype(np.float32) * (1.0 - alpha) + 0.5, 0.0, 255.0).astype(np.uint8)
    # Guarantee exact canonical outer 3px border
    final_arr[:3, :, :] = bg_rgb
    final_arr[:, :3, :] = bg_rgb
    final_arr[:, -3:, :] = bg_rgb
    if not anchored_bottom:
        final_arr[-3:, :, :] = bg_rgb
    save_clean_rgb_png_pil(out_path, final_arr)
    return out_path


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--crop-id", required=True)
    parser.add_argument("--raw-path", required=True)
    parser.add_argument("--round", type=int, default=1)
    parser.add_argument("--local-blend-bbox", type=str, default="", help="Optional x0,y0,x1,y1")
    parser.add_argument("--feather-px", type=int, default=10)
    parser.add_argument("--tol-snap", type=float, default=16.0)
    parser.add_argument("--tol-soft", type=float, default=28.0)
    args = parser.parse_args()

    cid = args.crop_id
    raw_p = Path(args.raw_path)
    assert raw_p.is_file(), f"Missing raw Nano Banana file: {raw_p}"
    out_p = NORMALIZED_DIR / f"{cid}.png"
    lb = tuple(int(x) for x in args.local_blend_bbox.split(",")) if args.local_blend_bbox.strip() else None

    norm_p = _normalize_phase7_only(
        crop_id=cid,
        raw_gen_path=raw_p,
        out_path=out_p,
        local_blend_bbox=lb,
        feather_px=args.feather_px,
        tol_snap=args.tol_snap,
        tol_soft=args.tol_soft,
    )
    # Re-render strip + zoomed callout comparing against lora_dataset_final/<crop_id>.png
    triage = json.loads(TRIAGE_PATH.read_text(encoding="utf-8"))
    by_id = {it["crop_id"]: it for it in triage["items"]}
    dboxes = by_id.get(cid, {}).get("defect_boxes") or [[256, 256, 768, 768]]
    strip_p, zoom_p, p7_obj = render_phase7_verify_artifacts(
        cid, f"TIER3:NB_R{args.round}", args.round, dboxes[:3], before_path=FINAL_DIR / f"{cid}.png", after_path=norm_p
    )
    # Rename to _t3_rN so it never collides with R1/R2/R3 deterministic strips
    t3_strip = strip_p.with_name(f"{cid}_t3_r{args.round}.jpg")
    t3_zoom = zoom_p.with_name(f"{cid}_t3_r{args.round}_zoom.png")
    strip_p.replace(t3_strip)
    zoom_p.replace(t3_zoom)

    assert p7_obj["passed"], f"Phase 7 objective checks failed on {cid}: {p7_obj}"
    print(f"[T3-NORM OK] {cid} R{args.round} | {p7_obj['resolution']} {p7_obj['mode']} | bdr={p7_obj['max_border_diff']} chk=0 info=0 diff6={p7_obj['diff_pct_gt6']:.2f}%")
    print(f"  norm={norm_p}")
    print(f"  strip={t3_strip}")
    print(f"  zoom={t3_zoom}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
