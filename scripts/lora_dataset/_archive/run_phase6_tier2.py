"""Phase 6 Tier 2: Targeted exterior-flood-fill raw re-extraction (ZERO rembg) + 4x-AnimeSharp.pth.

Run with `.venv-lora/bin/python scripts/lora_dataset/run_phase6_tier2.py` (uses ROCm fp16 + 384x384 tiles).
Supports `--crops id1,id2` and per-crop tuning in `phase6_defect_fixes/tier2_reslice/crop_overrides.json`.
NEVER modifies raw sheets, stage1_clean_sheets/, stage3_processed/, or lora_dataset_final/.
"""

from __future__ import annotations

import argparse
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

from scripts.lora_dataset.compat import delta_e_lab, rgb_to_cielab_float
from scripts.lora_dataset.stage3_upscale_composite import (
    DEFAULT_UPSCALER_PATH,
    Upscaler4x,
    _fit_resize_box,
    dilate_rgb_for_halo_free_upscale,
)
from phase6_verify_helpers import (
    NORMALIZED_DIR,
    PHASE6_DIR,
    STAGE3_META_DIR,
    WORK_DIR,
    hex_to_rgb,
    load_state,
    load_triage_plan,
    now_iso,
    render_4panel_strip,
    save_clean_rgb_png_pil,
    save_state,
)
from prepare_stage5_batches import write_json_atomic

STAGE1_DIR = WORK_DIR / "stage1_clean_sheets"
TIER2_DIR = PHASE6_DIR / "tier2_reslice"
OVERRIDES_PATH = TIER2_DIR / "crop_overrides.json"

CLIPPED_EDGE_IDS = {
    "gemini_491bfee47c9ede3b__r1_c08",
    "gemini_50787af514e8d87b__p01_back",
    "gemini_50787af514e8d87b__p01_front",
    "gemini_86a4902bf674d565__p09_back",
    "gemini_8f4343d74b5b861f__p09_back",
    "gemini_cc01e918ff3a3cea__p01_back",
}

SWEAT_DROP_IDS = {
    "gemini_50787af514e8d87b__p11_front",
    "gemini_86a4902bf674d565__p11_back",
    "gemini_86a4902bf674d565__p11_front",
    "gemini_8f4343d74b5b861f__p11_front",
    "gemini_cc01e918ff3a3cea__p14_front",
    "gemini_d8a2f5941d789d68__r2_c01",
}

PROTECT_INTERIOR_IDS = {
    "gemini_8f4343d74b5b861f__p12_back",
    "gemini_bead73d88f86a989__r1_c06",
    "gemini_d795b56b9988ce89__p07_back",
}


def classify_subtype(crop_id: str) -> str:
    if crop_id in CLIPPED_EDGE_IDS:
        return "clipped_edge"
    if crop_id in SWEAT_DROP_IDS:
        return "sweat_drop"
    if crop_id in PROTECT_INTERIOR_IDS:
        return "protect_interior"
    return "halo_gap"


def default_padding(subtype: str, anchored_bottom: bool) -> tuple[int, int, int, int]:
    # (pad_left, pad_right, pad_top, pad_bottom)
    if subtype == "clipped_edge":
        return (160, 120, 80, 80)
    if subtype == "sweat_drop":
        return (110, 110, 100, 0 if anchored_bottom else 60)
    if subtype == "protect_interior":
        return (64, 64, 56, 0 if anchored_bottom else 56)
    return (80, 80, 64, 0 if anchored_bottom else 64)


def estimate_local_sage(crop_rgb: np.ndarray, fallback_sage: np.ndarray) -> np.ndarray:
    """Robustly sample median sage RGB from outer border pixels close to fallback_sage."""
    border = np.concatenate(
        [crop_rgb[0:4, :, :].reshape(-1, 3), crop_rgb[:, 0:4, :].reshape(-1, 3), crop_rgb[:, -4:, :].reshape(-1, 3)],
        axis=0,
    ).astype(np.float32)
    dists = np.linalg.norm(border - fallback_sage[None, :], axis=1)
    good = border[dists < 32.0]
    if len(good) >= 200:
        return np.median(good, axis=0).astype(np.float32)
    return fallback_sage.astype(np.float32)


def is_sage_like_shadow(rgb_f: np.ndarray, sage_rgb: np.ndarray, max_dist: float = 88.0) -> np.ndarray:
    """Identify darkened soft oval ground shadows on sage sheets (similar green hue, darker value)."""
    delta = rgb_f - sage_rgb[None, None, :]
    # Green channel must remain strictly higher than red and blue (sage tint preserved), darker than backdrop.
    sage_gr = float(sage_rgb[1] - sage_rgb[0])
    sage_gb = float(sage_rgb[1] - sage_rgb[2])
    g_dom = (
        (rgb_f[..., 1] - rgb_f[..., 0] >= max(14.0, sage_gr - 14.0))
        & (rgb_f[..., 1] - rgb_f[..., 2] >= max(6.0, sage_gb - 12.0))
        & (rgb_f[..., 1] - rgb_f[..., 0] <= sage_gr + 16.0)
    )
    luma = 0.299 * rgb_f[..., 0] + 0.587 * rgb_f[..., 1] + 0.114 * rgb_f[..., 2]
    sage_luma = float(0.299 * sage_rgb[0] + 0.587 * sage_rgb[1] + 0.114 * sage_rgb[2])
    dist = np.linalg.norm(delta, axis=2)
    # Reject dark black ink lines outright.
    return g_dom & (luma > 42.0) & (luma <= sage_luma + 14.0) & (dist <= max_dist)


def remove_thin_horizontal_guides(is_bg_like: np.ndarray, rgb_f: np.ndarray) -> np.ndarray:
    """Mark thin (1-4px tall) light horizontal grid/height lines surrounded by sage as pass-through bg."""
    fg = (~is_bg_like).astype(np.uint8)
    # Morphological vertical open (1x5) keeps real character/weapon vertical thickness while erasing 1-4px horizontal lines.
    v_open = cv2.morphologyEx(fg, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, 5)))
    thin_h = (fg > 0) & (v_open == 0)
    # Only erase thin horizontal fragments that are NOT crisp very-dark ink outlines (so spear shafts / eyelashes stay!).
    luma = 0.299 * rgb_f[..., 0] + 0.587 * rgb_f[..., 1] + 0.114 * rgb_f[..., 2]
    # Also require horizontal continuity or lighter grid-line tone.
    h_open = cv2.morphologyEx(thin_h.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (9, 1)))
    guide_mask = (h_open > 0) & (luma > 68.0)
    # Slightly dilate vertically 1px to catch AA fringe of the horizontal guide line only if light.
    guide_dil = (cv2.dilate(guide_mask.astype(np.uint8), np.ones((3, 1), dtype=np.uint8), iterations=1) > 0) & (luma > 88.0)
    return is_bg_like | guide_dil


def exterior_flood_extract(
    sheet_rgb: np.ndarray,
    slot_bbox: list[int],
    fallback_sage: np.ndarray,
    subtype: str,
    anchored_bottom: bool,
    view_hint: str | None,
    sheet_type: str,
    overrides: dict[str, Any],
) -> tuple[np.ndarray, dict[str, Any]]:
    sh, sw, _ = sheet_rgb.shape
    sx0, sy0, sx1, sy1 = [int(v) for v in slot_bbox]
    pl, pr, pt, pb = default_padding(subtype, anchored_bottom)
    if "pad" in overrides:
        pl, pr, pt, pb = [int(v) for v in overrides["pad"]]

    cx0 = max(0, sx0 - pl)
    cy0 = max(0, sy0 - pt)
    cx1 = min(sw, sx1 + pr)
    cy1 = min(sh, sy1 + pb)

    # Track original slot bbox inside the padded crop coordinates.
    orig_x0, orig_y0 = sx0 - cx0, sy0 - cy0
    orig_x1, orig_y1 = sx1 - cx0, sy1 - cy0
    orig_cx = 0.5 * (orig_x0 + orig_x1)
    orig_cy = 0.5 * (orig_y0 + orig_y1)

    crop_rgb = np.ascontiguousarray(sheet_rgb[cy0:cy1, cx0:cx1])
    ch, cw, _ = crop_rgb.shape
    rgb_f = crop_rgb.astype(np.float32)

    local_sage = estimate_local_sage(crop_rgb, fallback_sage)
    lab_img = rgb_to_cielab_float(crop_rgb)
    sage_lab = rgb_to_cielab_float(np.clip(local_sage, 0, 255).astype(np.uint8).reshape(1, 1, 3)).reshape(3)
    de = delta_e_lab(lab_img, sage_lab[None, None, :])
    l_chan = lab_img[..., 0]
    rgb_dist = np.linalg.norm(rgb_f - local_sage[None, None, :], axis=2)

    bg_de_tol = float(overrides.get("bg_de_tol", 11.5))
    bg_rgb_tol = float(overrides.get("bg_rgb_tol", 28.0))
    clear_shadows = bool(overrides.get("clear_shadows", True))
    clear_enclosed = bool(overrides.get("clear_enclosed", subtype != "protect_interior"))
    enclosed_de_tol = float(overrides.get("enclosed_de_tol", 13.5))
    outline_l_thresh = float(overrides.get("outline_l_thresh", 52.0))
    outline_frac_thresh = float(overrides.get("outline_frac_thresh", 0.38))
    clear_guides = bool(overrides.get("clear_guides", True))

    # Primary flat-sage background mask + whole-image guide-line/seated-shadow pass-through.
    # Dark ink outlines (luma <= 42) strictly block exterior flood-fill from entering green/teal garments.
    is_bg_like = (de <= bg_de_tol) | (rgb_dist <= bg_rgb_tol)
    if clear_shadows:
        is_bg_like |= is_sage_like_shadow(rgb_f, local_sage, max_dist=float(overrides.get("shadow_max_dist", 92.0)))

    if clear_guides:
        is_bg_like = remove_thin_horizontal_guides(is_bg_like, rgb_f)

    # Seed exterior flood-fill from border pixels of the padded crop (skip bottom if bottom-anchored).
    num_cc, labels = cv2.connectedComponents(is_bg_like.astype(np.uint8), connectivity=4)
    seed_edges = [labels[0, :], labels[:, 0], labels[:, -1]]
    if not anchored_bottom:
        seed_edges.append(labels[-1, :])
    edge_lbls = np.unique(np.concatenate(seed_edges))
    edge_lbls = edge_lbls[edge_lbls != 0]
    ext_bg = np.isin(labels, edge_lbls)

    # Optional gentle guide-line pass-through inside the narrow gap below/above feet if trapped.
    fg_raw = ~ext_bg
    # Remove 1px isolated dust specs inside exterior background (already excluded since ext_bg surrounds them).

    # Connected component selection on fg_raw.
    num_fg, fg_labels, fg_stats, fg_centroids = cv2.connectedComponentsWithStats(fg_raw.astype(np.uint8), connectivity=8)
    if num_fg <= 1:
        raise RuntimeError("No foreground components detected after exterior flood-fill!")

    # Choose main subject component: largest component whose bbox/mask overlaps the original slot center region.
    best_lbl = 0
    best_score = -1.0
    slot_mask = np.zeros((ch, cw), dtype=bool)
    iy0, iy1 = max(0, orig_y0), min(ch, orig_y1)
    ix0, ix1 = max(0, orig_x0), min(cw, orig_x1)
    slot_mask[iy0:iy1, ix0:ix1] = True

    for lbl in range(1, num_fg):
        area = int(fg_stats[lbl, cv2.CC_STAT_AREA])
        if area < 200:
            continue
        comp_m = fg_labels == lbl
        overlap = int(np.sum(comp_m & slot_mask))
        # Prefer massive overlap inside original slot bbox; penalize components centered outside the slot.
        cx, cy = float(fg_centroids[lbl][0]), float(fg_centroids[lbl][1])
        inside_slot_x = orig_x0 <= cx <= orig_x1
        inside_slot_y = orig_y0 <= cy <= orig_y1
        bonus = 1.5 if (inside_slot_x and inside_slot_y) else (0.7 if overlap > 0 else 0.0)
        score = float(overlap) * bonus
        if score > best_score:
            best_score = score
            best_lbl = lbl

    if best_lbl == 0:
        best_lbl = max(range(1, num_fg), key=lambda l: int(fg_stats[l, cv2.CC_STAT_AREA]))

    main_mask = fg_labels == best_lbl
    main_area = int(fg_stats[best_lbl, cv2.CC_STAT_AREA])
    mx = int(fg_stats[best_lbl, cv2.CC_STAT_LEFT])
    my = int(fg_stats[best_lbl, cv2.CC_STAT_TOP])
    mw = int(fg_stats[best_lbl, cv2.CC_STAT_WIDTH])
    mh = int(fg_stats[best_lbl, cv2.CC_STAT_HEIGHT])

    # Distance map from main subject for clean detached reaction-mark preservation & neighbor rejection.
    dist_main = cv2.distanceTransform((~main_mask).astype(np.uint8), cv2.DIST_L2, 3)

    keep_mask = main_mask.copy()
    kept_extra = 0
    dropped_extra = 0
    is_pairs = sheet_type == "dynamic_pairs_14"

    for lbl in range(1, num_fg):
        if lbl == best_lbl:
            continue
        area = int(fg_stats[lbl, cv2.CC_STAT_AREA])
        bw = int(fg_stats[lbl, cv2.CC_STAT_WIDTH])
        bh = int(fg_stats[lbl, cv2.CC_STAT_HEIGHT])
        cx, cy = float(fg_centroids[lbl][0]), float(fg_centroids[lbl][1])
        comp_m = fg_labels == lbl
        d_main = float(dist_main[comp_m].min())

        # Always reject tiny stray specks (area < 18) or huge neighbor figures outside the main subject.
        if area < 18 or area >= 0.06 * main_area:
            dropped_extra += 1
            continue

        # Never keep horizontal text labels or circled pair numbers in sheet corners/bottom strips.
        if cy > orig_y1 - 0.14 * (orig_y1 - orig_y0) and bw > bh * 1.3 and bh <= 34:
            dropped_extra += 1
            continue
        if is_pairs and cy < orig_y0 + 0.11 * (orig_y1 - orig_y0) and (cx < orig_x0 + 0.18 * (orig_x1 - orig_x0) or cx > orig_x1 - 0.18 * (orig_x1 - orig_x0)):
            dropped_extra += 1
            continue

        # For sweat_drop subtype: protect crisp ink-outlined PALE drops near head/shoulders (reject black text like 'K').
        if subtype == "sweat_drop":
            in_rx = (mx - 0.30 * mw) <= cx <= (mx + 1.30 * mw)
            in_ry = (my - 0.25 * mh) <= cy <= (my + 0.55 * mh)
            max_dist_drop = float(overrides.get("sweat_max_dist", max(45.0, 0.35 * mw)))
            has_dark_outline = float((l_chan[comp_m] < 48.0).mean()) >= 0.12
            has_pale_fill = float(np.percentile(l_chan[comp_m], 85)) >= 68.0
            if in_rx and in_ry and d_main <= max_dist_drop and has_dark_outline and has_pale_fill and area <= 0.025 * main_area:
                keep_mask |= comp_m
                kept_extra += 1
                continue
            dropped_extra += 1
            continue

        # Non-sweat-drop crops: keep only truly close meaningful detached props/marks (e.g. close floating accessories)
        # that are NOT touching the outer crop padding edge (which indicates clipped neighbor figures!).
        bx0 = int(fg_stats[lbl, cv2.CC_STAT_LEFT])
        by0 = int(fg_stats[lbl, cv2.CC_STAT_TOP])
        touches_pad_edge = bx0 <= 1 or by0 <= 1 or (bx0 + bw) >= cw - 1 or (by0 + bh) >= ch - 1
        if touches_pad_edge:
            dropped_extra += 1
            continue

        # Reject stray fragments from adjacent figures even if small & inside padded region.
        in_orig_tight = (orig_x0 + 4 <= cx <= orig_x1 - 4) and (orig_y0 + 4 <= cy <= orig_y1 - 4)
        if overrides.get("keep_detached", False) and in_orig_tight and d_main <= 0.18 * mw and area >= 35:
            keep_mask |= comp_m
            kept_extra += 1
            continue
        dropped_extra += 1

    # Enclosed-pocket sage clearing (STRICTLY skipped for protect_interior so green/teal clothing stays 100% intact!).
    cleared_holes = 0
    cleared_px = 0
    if clear_enclosed:
        # Interior sage / guide-line pocket candidates strictly inside keep_mask.
        cand = keep_mask & ((de <= enclosed_de_tol) | is_sage_like_shadow(rgb_f, local_sage, max_dist=72.0)) & (l_chan > 42.0)
        if np.any(cand):
            n_h, h_labels, h_stats, _ = cv2.connectedComponentsWithStats(cand.astype(np.uint8), connectivity=4)
            k_dil = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
            hole_clear = np.zeros((ch, cw), dtype=bool)
            for lbl in range(1, n_h):
                area = int(h_stats[lbl, cv2.CC_STAT_AREA])
                if area < 4:
                    continue
                comp = h_labels == lbl
                # Must be mostly surrounded by dark ink outline or touching exterior (prevents clearing unoutlined green fabric!).
                ring = (cv2.dilate(comp.astype(np.uint8), k_dil, iterations=1) > 0) & (~comp)
                if not np.any(ring):
                    continue
                dark_frac = float((l_chan[ring] < outline_l_thresh).mean())
                touches_ext = bool(np.any(ring & (~keep_mask)))
                # Ignore huge regions that look like actual green robes/coats (> 6% of main_area).
                if area <= 0.06 * main_area and (dark_frac >= outline_frac_thresh or (touches_ext and area >= 6)):
                    hole_clear |= comp
                    cleared_holes += 1
                    cleared_px += area
            if cleared_px > 0:
                keep_mask &= ~hole_clear

    # Build clean RGBA with 2px exterior boundary analytical despill & smooth alpha matte.
    alpha = (keep_mask.astype(np.float32) * 255.0)
    k3 = np.ones((3, 3), dtype=np.uint8)
    k5 = np.ones((5, 5), dtype=np.uint8)
    ext_mask = ~keep_mask
    edge_ring = keep_mask & (cv2.dilate(ext_mask.astype(np.uint8), k5, iterations=1) > 0)
    out_rgb = rgb_f.copy()

    if np.any(edge_ring):
        d_edge = rgb_dist[edge_ring]
        l_edge = l_chan[edge_ring]
        de_edge = de[edge_ring]
        px = out_rgb[edge_ring]
        # Non-ink transition pixels with greenish sage spill fade smoothly and drop stippled olive crumbs (<40).
        has_green_spill = (px[:, 1] - px[:, 0] >= 4.0) & (de_edge < 36.0)
        soft_a = np.where(
            l_edge < 40.0,
            255.0,
            np.where(
                has_green_spill,
                np.clip((d_edge - 18.0) / max(1.0, float(overrides.get("aa_hi", 56.0)) - 18.0), 0.0, 1.0) * 255.0,
                255.0,
            ),
        )
        soft_a = np.where(soft_a < 40.0, 0.0, soft_a)
        alpha[edge_ring] = soft_a
        # Despill remaining semi-transparent or near-edge sage-tinted pixels.
        despill_idx = (l_edge >= 40.0) & has_green_spill & (soft_a > 0.0)
        if np.any(despill_idx):
            a_norm = np.clip(soft_a[despill_idx] / 255.0, 0.35, 1.0)[:, None]
            unmixed = np.clip((px[despill_idx] - (1.0 - a_norm) * local_sage[None, :]) / a_norm, 0.0, 255.0)
            px[despill_idx] = 0.75 * unmixed + 0.25 * px[despill_idx]
        out_rgb[edge_ring] = px

    # Also strip any single stray dark pixel halo 1px outside the ink line where de < 28 (already zeroed by ext_mask!).
    # Small optional 1px alpha choke only if requested per crop via overrides.
    if overrides.get("erode_1px", False):
        alpha = cv2.erode(alpha, k3, iterations=1)

    rgba = np.dstack([np.clip(out_rgb + 0.5, 0, 255).astype(np.uint8), np.clip(alpha + 0.5, 0, 255).astype(np.uint8)])
    stats = {
        "crop_bbox_in_sheet": [cx0, cy0, cx1, cy1],
        "local_sage_rgb": [round(float(v), 1) for v in local_sage],
        "main_area": main_area,
        "kept_extra": kept_extra,
        "dropped_extra": dropped_extra,
        "cleared_holes": cleared_holes,
        "cleared_hole_px": cleared_px,
    }
    return rgba, stats


def upscale_and_composite(
    rgba: np.ndarray,
    upscaler: Upscaler4x,
    bg_rgb: tuple[int, int, int],
    anchored_bottom: bool,
    canvas_size: int = 1024,
) -> np.ndarray:
    alpha = rgba[..., 3]
    ys, xs = np.where(alpha > 8)
    if len(xs) == 0:
        out = np.empty((canvas_size, canvas_size, 3), dtype=np.uint8)
        out[:, :] = bg_rgb
        return out

    tx0, tx1 = int(xs.min()), int(xs.max()) + 1
    ty0, ty1 = int(ys.min()), int(ys.max()) + 1
    h, w = rgba.shape[:2]
    pad = 8
    x0 = max(0, tx0 - pad)
    x1 = min(w, tx1 + pad)
    y0 = max(0, ty0 - pad)
    y1 = min(h, ty1 if anchored_bottom else min(h, ty1 + pad))

    crop_rgba = np.ascontiguousarray(rgba[y0:y1, x0:x1])
    # Use strict alpha >= 210 mask so 4x-AnimeSharp NEVER sees outer sage-tinted AA fringe pixels.
    dil_alpha = np.where(crop_rgba[..., 3] >= 210, 255, 0).astype(np.uint8)
    dilated_rgb = dilate_rgb_for_halo_free_upscale(crop_rgba[..., :3], dil_alpha, iterations=16)
    up_rgb = upscaler.upscale_rgb(dilated_rgb)
    up_h, up_w = up_rgb.shape[:2]

    up_a_raw = np.asarray(
        Image.fromarray(crop_rgba[..., 3], mode="L").resize((up_w, up_h), Image.Resampling.LANCZOS),
        dtype=np.uint8,
    ).copy()
    # Gentle 0.6-sigma smoothing strictly on exterior boundary alpha ring for razor-clean anti-aliasing.
    up_blur = cv2.GaussianBlur(up_a_raw, (0, 0), sigmaX=0.6)
    up_edge = (up_a_raw > 0) & (up_a_raw < 255)
    up_edge_dil = cv2.dilate(up_edge.astype(np.uint8), np.ones((5, 5), dtype=np.uint8), iterations=1) > 0
    up_a = up_a_raw.copy()
    up_a[up_edge_dil] = up_blur[up_edge_dil]
    up_a[up_a < 18] = 0
    up_a[up_a > 240] = 255

    uys, uxs = np.where(up_a > 8)
    ux0, ux1 = int(uxs.min()), int(uxs.max()) + 1
    uy0, uy1 = int(uys.min()), int(uys.max()) + 1
    tight_rgb = up_rgb[uy0:uy1, ux0:ux1]
    tight_a = up_a[uy0:uy1, ux0:ux1]

    if anchored_bottom:
        new_w, new_h = _fit_resize_box(tight_rgb.shape[1], tight_rgb.shape[0], max_w=840, max_h=896)
        pos_x = (canvas_size - new_w) // 2
        pos_y = canvas_size - new_h
    else:
        new_w, new_h = _fit_resize_box(tight_rgb.shape[1], tight_rgb.shape[0], max_w=780, max_h=780)
        pos_x = (canvas_size - new_w) // 2
        pos_y = (canvas_size - new_h) // 2

    ds_rgb = np.asarray(
        Image.fromarray(tight_rgb, mode="RGB").resize((new_w, new_h), Image.Resampling.LANCZOS),
        dtype=np.float32,
    )
    ds_a = (
        np.asarray(
            Image.fromarray(tight_a, mode="L").resize((new_w, new_h), Image.Resampling.LANCZOS),
            dtype=np.float32,
        )
        / 255.0
    )[..., None]

    canvas = np.empty((canvas_size, canvas_size, 3), dtype=np.float32)
    canvas[:, :] = np.asarray(bg_rgb, dtype=np.float32)
    patch = canvas[pos_y : pos_y + new_h, pos_x : pos_x + new_w]
    canvas[pos_y : pos_y + new_h, pos_x : pos_x + new_w] = ds_rgb * ds_a + patch * (1.0 - ds_a)
    return np.clip(canvas + 0.5, 0.0, 255.0).astype(np.uint8)


def main() -> int:
    parser = argparse.ArgumentParser(description="Phase 6 Tier 2 targeted raw re-extraction + 4x-AnimeSharp.")
    parser.add_argument("--crops", default="", help="Optional comma-separated crop_ids to re-run.")
    parser.add_argument("--round", type=int, default=1, help="Verification round number for strip naming.")
    parser.add_argument("--device", default="auto", choices=("auto", "cuda", "cpu"))
    args = parser.parse_args()

    TIER2_DIR.mkdir(parents=True, exist_ok=True)
    plan = load_triage_plan()
    state = load_state()

    overrides_all: dict[str, dict[str, Any]] = {}
    if OVERRIDES_PATH.is_file():
        overrides_all = json.loads(OVERRIDES_PATH.read_text(encoding="utf-8"))

    target_filter = {c.strip() for c in args.crops.split(",") if c.strip()} if args.crops else None
    if target_filter is not None:
        t2_items = [it for it in plan["items"] if it["crop_id"] in target_filter]
    else:
        t2_items = [it for it in plan["items"] if state["crops"][it["crop_id"]]["tier"] == "TIER2_RESLICE_RAW"]

    print(f"=== Phase 6 Tier 2: Exterior Flood-Fill + 4x-AnimeSharp ({len(t2_items)} crops, round={args.round}) ===")
    t0 = time.time()
    upscaler = Upscaler4x(weights_path=DEFAULT_UPSCALER_PATH, device=args.device, tile=384, overlap=32)

    # Cache loaded Stage 1 sheets to minimize disk I/O.
    sheet_cache: dict[str, np.ndarray] = {}
    manifest_path = TIER2_DIR / f"tier2_manifest_r{args.round}.json"
    rows: list[dict[str, Any]] = []

    for idx, it in enumerate(t2_items, start=1):
        cid = it["crop_id"]
        if target_filter is None and state["crops"][cid]["status"] == "LOCKED_PASS":
            print(f"  [{idx}/{len(t2_items)}] [SKIP LOCKED] {cid}")
            continue

        meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
        slug = meta["sheet_slug"]
        if slug not in sheet_cache:
            s1_path = STAGE1_DIR / f"{slug}.png"
            with Image.open(s1_path) as sim:
                sheet_cache[slug] = np.asarray(sim.convert("RGB"), dtype=np.uint8)
        sheet_rgb = sheet_cache[slug]

        subtype = classify_subtype(cid)
        anchored_bottom = bool(meta.get("anchored_bottom", False))
        fallback_sage = np.asarray(meta.get("sheet_sage_rgb") or [126.0, 159.0, 141.0], dtype=np.float32)
        bg_hex = meta["bg_hex"]
        bg_rgb = hex_to_rgb(bg_hex)
        ov = overrides_all.get(cid, {})

        rgba, stats = exterior_flood_extract(
            sheet_rgb=sheet_rgb,
            slot_bbox=meta["slot_bbox_in_sheet"],
            fallback_sage=fallback_sage,
            subtype=subtype,
            anchored_bottom=anchored_bottom,
            view_hint=meta.get("view_hint"),
            sheet_type=meta["sheet_type"],
            overrides=ov,
        )
        comp = upscale_and_composite(rgba, upscaler, bg_rgb, anchored_bottom=anchored_bottom, canvas_size=1024)

        out_path = NORMALIZED_DIR / f"{cid}.png"
        save_clean_rgb_png_pil(out_path, comp)
        strip_path, obj = render_4panel_strip(cid, f"TIER2:{subtype}", args.round, after_path=out_path)

        print(
            f"  [{idx:2d}/{len(t2_items)}] {cid:38s} | {subtype:16s} | extra={stats['kept_extra']} holes={stats['cleared_holes']} | "
            f"obj={'OK' if obj['passed'] else 'FAIL'} diff={obj['diff_pct_gt6']:.2f}%"
        )
        state["crops"][cid]["attempts"] = args.round
        state["crops"][cid]["objective_checks"] = obj
        state["crops"][cid]["updated_at"] = now_iso()

        rows.append(
            {
                "crop_id": cid,
                "subtype": subtype,
                "bg_hex": bg_hex,
                "before_path": it["stage3_image_path"],
                "after_path": str(out_path),
                "strip_path": str(strip_path),
                "stats": stats,
                "objective_checks": obj,
            }
        )

    save_state(state)
    write_json_atomic(
        manifest_path,
        {"generated_at": now_iso(), "round": args.round, "upscaler": upscaler.upscaler_id, "count": len(rows), "items": rows},
    )
    print(f"[TIER2 COMPLETE] {len(rows)} crops processed in {time.time() - t0:.1f}s -> {manifest_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
