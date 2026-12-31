"""Stage 2: Type-aware sheet slicing, line/label scrubbing, CPU rembg cutouts, and sage cleanup."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import os
import queue
import time
from pathlib import Path
from typing import Any, Callable, Optional

import cv2
import numpy as np
from PIL import Image

from .compat import (
    apply_numpy_compat_shims,
    delta_e_lab,
    fast_file_sig,
    load_rgb_image,
    read_json,
    rgb_to_cielab_float,
    sample_border_median_rgb,
    save_clean_rgb_png,
    save_clean_rgba_png,
    write_json,
)
from .stage1_manifest_watermark import EXPECTED_CROPS_PER_TYPE

RembgCallable = Callable[[np.ndarray, bool], np.ndarray]


class _CpuBirefnetPool:
    """Thread-safe pool of CPU BiRefNet-General rembg sessions (never bria-rmbg)."""

    def __init__(self, pool_size: int = 2) -> None:
        apply_numpy_compat_shims()
        import onnxruntime as ort
        import rembg

        self._rembg = rembg
        self._pool: queue.Queue[Any] = queue.Queue()
        self.pool_size = max(1, pool_size)
        threads_per_sess = max(2, (os.cpu_count() or 8) // (2 * self.pool_size))
        # On Ryzen 7 8840HS (16 logical / 8 physical), 2 sessions x 4 threads = 8 physical cores.
        for _ in range(self.pool_size):
            sess_opts = ort.SessionOptions()
            sess_opts.intra_op_num_threads = threads_per_sess
            sess_opts.inter_op_num_threads = 1
            sess = rembg.new_session(
                model_name="birefnet-general",
                sess_opts=sess_opts,
                providers=["CPUExecutionProvider"],
            )
            self._pool.put(sess)
        self.threads_per_sess = threads_per_sess

    def __call__(self, padded_rgb: np.ndarray, is_framing_bottom_touch: bool = False) -> np.ndarray:
        del is_framing_bottom_touch
        sess = self._pool.get()
        try:
            pil_in = Image.fromarray(padded_rgb, mode="RGB")
            pil_out = self._rembg.remove(pil_in, session=sess)
            return np.asarray(pil_out.convert("RGBA"), dtype=np.uint8)
        finally:
            self._pool.put(sess)


def _group_slots_into_tiles(
    slots: list[dict[str, Any]],
    sheet_type: str,
    sheet_w: int,
    sheet_h: int,
) -> list[list[dict[str, Any]]]:
    """Group disjoint sheet slots into 2-4 near-square tiles for ~1:1 BiRefNet efficiency."""
    if sheet_type == "dynamic_pairs_14":
        quads: dict[tuple[int, int], list[dict[str, Any]]] = {}
        for s in slots:
            x0, y0, x1, y1 = s["bbox_xyxy"]
            cx, cy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
            key = (0 if cy < sheet_h * 0.5 else 1, 0 if cx < sheet_w * 0.5 else 1)
            quads.setdefault(key, []).append(s)
        return [quads[k] for k in sorted(quads.keys()) if quads[k]]

    if sheet_type == "base_row_8":
        return [g for g in (slots[:4], slots[4:]) if g]

    if sheet_type == "grid_4x2_isolated":
        left = [s for s in slots if s["slot_id"].endswith(("c01", "c02"))]
        right = [s for s in slots if s["slot_id"].endswith(("c03", "c04"))]
        return [g for g in (left, right) if g]

    if sheet_type == "grid_3x2_framing":
        cols: list[list[dict[str, Any]]] = []
        for col_tag in ("c01", "c02", "c03"):
            grp = [s for s in slots if s["slot_id"].endswith(col_tag)]
            if grp:
                cols.append(grp)
        return cols

    return [slots] if slots else []


def _find_contiguous_divider_band(
    values: np.ndarray,
    center_lo: int,
    center_hi: int,
    threshold: float = 230.0,
) -> tuple[int, int]:
    """Find contiguous band of bright white divider lines near center."""
    seg = values[center_lo:center_hi]
    mask = seg > threshold
    if not np.any(mask):
        mid = (center_lo + center_hi) // 2
        return mid - 2, mid + 2
    idx = np.where(mask)[0]
    # Pick the longest contiguous run inside the center window.
    runs: list[tuple[int, int]] = []
    start = int(idx[0])
    prev = int(idx[0])
    for v in idx[1:]:
        vi = int(v)
        if vi == prev + 1:
            prev = vi
        else:
            runs.append((start, prev))
            start = vi
            prev = vi
    runs.append((start, prev))
    best = max(runs, key=lambda r: r[1] - r[0])
    return center_lo + best[0], center_lo + best[1] + 1


def _trim_dark_frame_and_bleed(panel_rgb: np.ndarray, max_dark_scan: int = 10, bleed_px: int = 4) -> np.ndarray:
    """Trim thin dark ink frame border (if present) plus inner bleed pixels on all 4 edges."""
    h, w = panel_rgb.shape[:2]
    top, bottom, left, right = 0, h, 0, w

    def _is_dark_border_line(line: np.ndarray) -> bool:
        mean_l = float(line.mean())
        std_l = float(line.std())
        return mean_l < 85.0 and std_l < 35.0

    def _is_white_border_line(line: np.ndarray) -> bool:
        return float(np.median(line)) > 232.0

    # Top
    for _ in range(max_dark_scan):
        if top < bottom - 40 and (_is_white_border_line(panel_rgb[top, :]) or _is_dark_border_line(panel_rgb[top, :])):
            top += 1
        else:
            break
    # Bottom
    for _ in range(max_dark_scan):
        if bottom - 1 > top + 40 and (_is_white_border_line(panel_rgb[bottom - 1, :]) or _is_dark_border_line(panel_rgb[bottom - 1, :])):
            bottom -= 1
        else:
            break
    # Left
    for _ in range(max_dark_scan):
        if left < right - 40 and (_is_white_border_line(panel_rgb[top:bottom, left]) or _is_dark_border_line(panel_rgb[top:bottom, left])):
            left += 1
        else:
            break
    # Right
    for _ in range(max_dark_scan):
        if right - 1 > left + 40 and (_is_white_border_line(panel_rgb[top:bottom, right - 1]) or _is_dark_border_line(panel_rgb[top:bottom, right - 1])):
            right -= 1
        else:
            break

    # Apply guaranteed inner bleed trim so zero divider lines remain.
    if (bottom - top) > 2 * bleed_px + 40:
        top += bleed_px
        bottom -= bleed_px
    if (right - left) > 2 * bleed_px + 40:
        left += bleed_px
        right -= bleed_px

    return np.ascontiguousarray(panel_rgb[top:bottom, left:right])


def slice_env_2x2_panels(rgb: np.ndarray, bleed_px: int = 4) -> list[dict[str, Any]]:
    """Slice a 2x2 painted environment sheet into 4 clean borderless 16:9 panels (NO rembg)."""
    h, w = rgb.shape[:2]
    row_med = np.median(rgb, axis=1).min(axis=1)
    col_med = np.median(rgb, axis=0).min(axis=1)

    # Outer white margin scan.
    y_top = 0
    while y_top < h // 6 and row_med[y_top] > 232:
        y_top += 1
    y_bot = h
    while y_bot > h - h // 6 and row_med[y_bot - 1] > 232:
        y_bot -= 1
    x_left = 0
    while x_left < w // 6 and col_med[x_left] > 232:
        x_left += 1
    x_right = w
    while x_right > w - w // 6 and col_med[x_right - 1] > 232:
        x_right -= 1

    hy0, hy1 = _find_contiguous_divider_band(row_med, int(h * 0.42), int(h * 0.58), threshold=230.0)
    vx0, vx1 = _find_contiguous_divider_band(col_med, int(w * 0.42), int(w * 0.58), threshold=230.0)

    raw_boxes = [
        (1, x_left, y_top, vx0, hy0),
        (2, vx1, y_top, x_right, hy0),
        (3, x_left, hy1, vx0, y_bot),
        (4, vx1, hy1, x_right, y_bot),
    ]

    panels: list[dict[str, Any]] = []
    for p_idx, x0, y0, x1, y1 in raw_boxes:
        cropped = rgb[y0:y1, x0:x1]
        trimmed = _trim_dark_frame_and_bleed(cropped, max_dark_scan=10, bleed_px=bleed_px)
        panels.append(
            {
                "slot_id": f"panel_{p_idx:02d}",
                "panel_index": p_idx,
                "bbox_xyxy": [int(x0), int(y0), int(x1), int(y1)],
                "touches_sheet_br_corner": p_idx == 4,
                "rgb": trimmed,
            }
        )
    return panels


def _sage_fg_mask(rgb: np.ndarray, sage_rgb: np.ndarray, dist_thresh: float = 24.0) -> np.ndarray:
    """Build foreground binary mask with thin horizontal height guide lines suppressed."""
    dist = np.linalg.norm(rgb.astype(np.float32) - sage_rgb[None, None, :], axis=2)
    fg = (dist > dist_thresh).astype(np.uint8)
    # Suppress thin horizontal height lines (1-4px tall) while preserving characters.
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, 5))
    fg_clean = cv2.morphologyEx(fg, cv2.MORPH_OPEN, kernel)
    return fg_clean


def find_valley_cuts(proj_1d: np.ndarray, expected_positions: list[float], search_radius: int) -> list[int]:
    """Find minimum-energy cut indices near expected positions, breaking ties closest to prior."""
    n = len(proj_1d)
    cuts: list[int] = []
    # Smooth projection slightly to ignore 1px noise.
    if n >= 7:
        smooth = np.convolve(proj_1d.astype(np.float32), np.ones(5, dtype=np.float32) / 5.0, mode="same")
    else:
        smooth = proj_1d.astype(np.float32)
    for pos in expected_positions:
        p = int(round(pos))
        lo = max(1, p - search_radius)
        hi = min(n - 1, p + search_radius + 1)
        if lo >= hi:
            cuts.append(max(1, min(n - 1, p)))
            continue
        window = smooth[lo:hi]
        min_val = float(window.min())
        # Tie-break: among indices within tiny epsilon of minimum, choose closest to expected pos.
        candidates = np.where(window <= min_val + 1e-4)[0] + lo
        best = int(min(candidates, key=lambda idx: abs(int(idx) - p)))
        cuts.append(best)
    return cuts


def compute_sage_sheet_slots(rgb: np.ndarray, sheet_type: str, sage_rgb: np.ndarray) -> list[dict[str, Any]]:
    """Compute per-slot bounding boxes and view hints for any sage-backdrop sheet type."""
    h, w = rgb.shape[:2]
    fg = _sage_fg_mask(rgb, sage_rgb)
    slots: list[dict[str, Any]] = []

    if sheet_type == "base_row_8":
        y_proj = fg.mean(axis=1)
        ys = np.where(y_proj > 0.01)[0]
        if len(ys) > 0:
            y0 = max(0, int(ys[0]) - int(h * 0.04))
            y1 = min(h, int(ys[-1]) + int(h * 0.05))
        else:
            y0, y1 = 0, h
        x_proj = fg[y0:y1, :].mean(axis=0)
        xs = np.where(x_proj > 0.005)[0]
        span_l = max(0, int(xs[0]) - int(w * 0.015)) if len(xs) > 0 else 0
        span_r = min(w, int(xs[-1]) + int(w * 0.015)) if len(xs) > 0 else w
        expected_x = [span_l + (span_r - span_l) * k / 8.0 for k in range(1, 8)]
        x_cuts = [0] + find_valley_cuts(x_proj, expected_x, search_radius=int(0.045 * w)) + [w]
        for c in range(8):
            x0, x1 = x_cuts[c], x_cuts[c + 1]
            slots.append(
                {
                    "slot_id": f"r1_c{c + 1:02d}",
                    "bbox_xyxy": [int(x0), int(y0), int(x1), int(y1)],
                    "pair_index": None,
                    "view_hint": None,
                    "framing_edge_bottom_expected": False,
                    "touches_sheet_br_corner": (c == 7),
                }
            )
        return slots

    if sheet_type == "grid_4x2_isolated":
        y_proj = fg.mean(axis=1)
        y_cut = find_valley_cuts(y_proj, [h * 0.5], search_radius=int(0.07 * h))[0]
        y_bounds = [(0, y_cut), (y_cut, h)]
        for r, (y0, y1) in enumerate(y_bounds, start=1):
            x_proj = fg[y0:y1, :].mean(axis=0)
            expected_x = [w * k / 4.0 for k in range(1, 4)]
            x_cuts = [0] + find_valley_cuts(x_proj, expected_x, search_radius=int(0.055 * w)) + [w]
            for c in range(4):
                slots.append(
                    {
                        "slot_id": f"r{r}_c{c + 1:02d}",
                        "bbox_xyxy": [int(x_cuts[c]), int(y0), int(x_cuts[c + 1]), int(y1)],
                        "pair_index": None,
                        "view_hint": None,
                        "framing_edge_bottom_expected": False,
                        "touches_sheet_br_corner": (r == 2 and c == 3),
                    }
                )
        return slots

    if sheet_type == "grid_3x2_framing":
        y_proj = fg.mean(axis=1)
        y_cut = find_valley_cuts(y_proj, [h * 0.5], search_radius=int(0.07 * h))[0]
        y_bounds = [(0, y_cut), (y_cut, h)]
        for r, (y0, y1) in enumerate(y_bounds, start=1):
            x_proj = fg[y0:y1, :].mean(axis=0)
            expected_x = [w * k / 3.0 for k in range(1, 3)]
            x_cuts = [0] + find_valley_cuts(x_proj, expected_x, search_radius=int(0.065 * w)) + [w]
            for c in range(3):
                slots.append(
                    {
                        "slot_id": f"r{r}_c{c + 1:02d}",
                        "bbox_xyxy": [int(x_cuts[c]), int(y0), int(x_cuts[c + 1]), int(y1)],
                        "pair_index": None,
                        "view_hint": None,
                        "framing_edge_bottom_expected": True,
                        "touches_sheet_br_corner": (r == 2 and c == 2),
                    }
                )
        return slots

    if sheet_type == "dynamic_pairs_14":
        y_proj = fg.mean(axis=1)
        y_cuts = [0] + find_valley_cuts(
            y_proj, [h * 0.25, h * 0.50, h * 0.75], search_radius=int(0.055 * h)
        ) + [h]
        row_pair_counts = [4, 4, 3, 3]
        pair_idx = 0
        for r, n_pairs in enumerate(row_pair_counts):
            ry0, ry1 = y_cuts[r], y_cuts[r + 1]
            rh = ry1 - ry0
            # Ignore top 13% (circled numbers) and bottom 10% (FRONT/BACK labels) for X projection.
            body_y0 = ry0 + int(rh * 0.13)
            body_y1 = ry1 - int(rh * 0.10)
            if body_y1 <= body_y0 + 10:
                body_y0, body_y1 = ry0, ry1
            x_proj_row = fg[body_y0:body_y1, :].mean(axis=0)
            # Find actual horizontal foreground span (critical for 3-pair rows centered inside the square).
            xs = np.where(x_proj_row > 0.008)[0]
            if len(xs) > 0:
                pad_x = max(8, int(w * 0.015))
                span_l = max(0, int(xs[0]) - pad_x)
                span_r = min(w, int(xs[-1]) + pad_x)
            else:
                span_l, span_r = 0, w
            expected_pair_x = [
                span_l + (span_r - span_l) * k / float(n_pairs) for k in range(1, n_pairs)
            ]
            pair_cuts = [span_l] + find_valley_cuts(
                x_proj_row, expected_pair_x, search_radius=int(0.055 * w)
            ) + [span_r]
            for p_col in range(n_pairs):
                pair_idx += 1
                px0, px1 = pair_cuts[p_col], pair_cuts[p_col + 1]
                pw = px1 - px0
                sub_proj = x_proj_row[px0:px1]
                # Split FRONT (left) vs BACK (right) near the middle of the pair box.
                split_lo = int(pw * 0.36)
                split_hi = int(pw * 0.64)
                if split_hi > split_lo + 1:
                    rel_cut = split_lo + int(
                        min(
                            np.where(sub_proj[split_lo:split_hi] <= sub_proj[split_lo:split_hi].min() + 1e-4)[0],
                            key=lambda k: abs((split_lo + int(k)) - pw * 0.5),
                        )
                    )
                else:
                    rel_cut = pw // 2
                mid_x = px0 + rel_cut
                for view_hint, sx0, sx1 in (("front", px0, mid_x), ("back", mid_x, px1)):
                    is_br = r == 3 and p_col == n_pairs - 1 and view_hint == "back"
                    slots.append(
                        {
                            "slot_id": f"p{pair_idx:02d}_{view_hint}",
                            "bbox_xyxy": [int(sx0), int(ry0), int(sx1), int(ry1)],
                            "pair_index": pair_idx,
                            "view_hint": view_hint,
                            "framing_edge_bottom_expected": False,
                            "touches_sheet_br_corner": is_br,
                        }
                    )
        return slots

    raise ValueError(f"Unsupported sage sheet_type: {sheet_type}")


def filter_connected_components_zone_aware(
    rgba: np.ndarray,
    sheet_type: str,
    view_hint: Optional[str] = None,
) -> tuple[np.ndarray, dict[str, int]]:
    """Remove circled numbers, FRONT/BACK text fragments, and noise while keeping reaction marks."""
    h, w = rgba.shape[:2]
    alpha = rgba[..., 3]
    binary = (alpha >= 24).astype(np.uint8)
    num_labels, labels, stats, centroids = cv2.connectedComponentsWithStats(binary, connectivity=8)

    if num_labels <= 2:
        return rgba.copy(), {"kept_components": max(0, num_labels - 1), "dropped_components": 0}

    # Main subject = largest component overlapping the central 60% box (fallback: largest overall).
    cx0, cy0 = int(w * 0.20), int(h * 0.20)
    cx1, cy1 = int(w * 0.80), int(h * 0.80)
    best_label = 1
    best_area = -1
    best_central_label = -1
    best_central_area = -1
    for lbl in range(1, num_labels):
        area = int(stats[lbl, cv2.CC_STAT_AREA])
        if area > best_area:
            best_area = area
            best_label = lbl
        x0 = int(stats[lbl, cv2.CC_STAT_LEFT])
        y0 = int(stats[lbl, cv2.CC_STAT_TOP])
        x1 = x0 + int(stats[lbl, cv2.CC_STAT_WIDTH])
        y1 = y0 + int(stats[lbl, cv2.CC_STAT_HEIGHT])
        if x1 > cx0 and x0 < cx1 and y1 > cy0 and y0 < cy1 and area > best_central_area:
            best_central_area = area
            best_central_label = lbl

    main_lbl = best_central_label if best_central_label > 0 else best_label
    main_area = int(stats[main_lbl, cv2.CC_STAT_AREA])
    main_y0 = int(stats[main_lbl, cv2.CC_STAT_TOP])
    main_w = int(stats[main_lbl, cv2.CC_STAT_WIDTH])
    main_h = int(stats[main_lbl, cv2.CC_STAT_HEIGHT])

    main_mask_inv = (labels != main_lbl).astype(np.uint8)
    dist_map = cv2.distanceTransform(main_mask_inv, cv2.DIST_L2, 3)

    keep_mask = np.zeros((h, w), dtype=bool)
    keep_mask[labels == main_lbl] = True
    kept = 1
    dropped = 0
    is_pairs = sheet_type == "dynamic_pairs_14"

    for lbl in range(1, num_labels):
        if lbl == main_lbl:
            continue
        area = int(stats[lbl, cv2.CC_STAT_AREA])
        bw = int(stats[lbl, cv2.CC_STAT_WIDTH])
        bh = int(stats[lbl, cv2.CC_STAT_HEIGHT])
        cx, cy = float(centroids[lbl][0]), float(centroids[lbl][1])
        comp_mask = labels == lbl
        d_main = float(dist_map[comp_mask].min())

        top_zone_limit = 0.16 * h
        bot_zone_limit = 0.85 * h

        # Drop circled numbers in top zone & FRONT/BACK text fragments in bottom zone.
        if cy < top_zone_limit and area < 0.045 * main_area:
            dropped += 1
            continue
        if cy > bot_zone_limit and area < 0.045 * main_area:
            dropped += 1
            continue

        # Also catch bottom/top text strips and pair-center circled numbers inside dynamic_pairs_14.
        if is_pairs and (cy < 0.14 * h or cy > 0.87 * h) and area < 0.09 * main_area:
            dropped += 1
            continue
        if is_pairs and cy < 0.27 * h and area < 0.045 * main_area and (bh >= 30 or d_main > 0.07 * w):
            in_front_corner = view_hint == "front" and cx > 0.80 * w
            in_back_corner = view_hint == "back" and cx < 0.20 * w
            in_generic_corner = view_hint is None and (cx < 0.18 * w or cx > 0.82 * w) and cy < 0.22 * h
            if in_front_corner or in_back_corner or in_generic_corner:
                dropped += 1
                continue
        if is_pairs and cy > 0.81 * h and area < 0.06 * main_area and ((bw / max(1, bh) >= 1.5 and bh <= 28) or cy > 0.85 * h):
            dropped += 1
            continue

        # Drop tiny stray speckles far from main subject.
        if area < 25 and d_main > 10.0:
            dropped += 1
            continue

        # Protect intentional detached reaction marks (sweat drops, steam puffs, exclamation marks).
        in_reaction_band = (main_y0 - 0.18 * main_h) <= cy <= (main_y0 + 0.65 * main_h)
        near_silhouette = d_main <= max(18.0, 0.16 * main_w)
        if 12 <= area < 0.03 * main_area and in_reaction_band and near_silhouette and not (is_pairs and cy < 0.14 * h):
            keep_mask |= comp_mask
            kept += 1
            continue

        # Keep meaningful detached props (scrolls, floating hats, clipboards).
        if area >= 0.015 * main_area and d_main <= max(40.0, 0.30 * max(main_w, main_h)):
            keep_mask |= comp_mask
            kept += 1
            continue

        dropped += 1

    out = rgba.copy()
    out[~keep_mask, 3] = 0
    return out, {"kept_components": kept, "dropped_components": dropped}


def cleanup_enclosed_sage_and_defringe(
    rgba: np.ndarray,
    sage_rgb: np.ndarray,
    hole_delta_e_thresh: float = 11.5,
    outline_l_thresh: float = 48.0,
    outline_frac_thresh: float = 0.55,
    defringe_delta_e_thresh: float = 22.0,
) -> tuple[np.ndarray, dict[str, int]]:
    """Remove trapped sage backdrop inside ink-outlined holes and gently defringe edge spill."""
    out = rgba.copy()
    rgb = out[..., :3].astype(np.float32)
    alpha = out[..., 3].astype(np.float32)
    h, w = alpha.shape

    lab_img = rgb_to_cielab_float(out[..., :3])
    sage_lab = rgb_to_cielab_float(np.clip(sage_rgb, 0, 255).astype(np.uint8).reshape(1, 1, 3)).reshape(3)
    de = delta_e_lab(lab_img, sage_lab[None, None, :])
    l_chan = lab_img[..., 0]

    # Strict sage candidates inside opaque regions (never dark ink outlines).
    cand = (alpha > 128) & (de < hole_delta_e_thresh) & (l_chan > 45.0)
    cleared_px = 0
    cleared_holes = 0

    if np.any(cand):
        num_cc, labels, stats, _ = cv2.connectedComponentsWithStats(cand.astype(np.uint8), connectivity=4)
        exterior = alpha <= 32
        clear_mask = np.zeros((h, w), dtype=bool)
        k_dil = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))

        for lbl in range(1, num_cc):
            area = int(stats[lbl, cv2.CC_STAT_AREA])
            if area < 4:
                continue
            comp = labels == lbl
            comp_u8 = comp.astype(np.uint8)
            ring = (cv2.dilate(comp_u8, k_dil, iterations=1) > 0) & (~comp)
            if not np.any(ring):
                continue
            # Case A: touches exterior transparent region (missed background pocket).
            touches_ext = bool(np.any(ring & exterior))
            # Case B: enclosed hole surrounded by dark ink outline loop (protects green coats/crocodiles).
            opaque_ring = ring & (alpha > 96)
            dark_frac = float((l_chan[opaque_ring] < outline_l_thresh).mean()) if np.any(opaque_ring) else 0.0
            if touches_ext or (area >= 12 and dark_frac >= outline_frac_thresh):
                clear_mask |= comp
                cleared_px += area
                cleared_holes += 1

        if cleared_px > 0:
            new_alpha = alpha.copy()
            new_alpha[clear_mask] = 0.0
            # Soft 1px feather on newly cleared boundary ring only so edges remain anti-aliased.
            blur_a = cv2.GaussianBlur(new_alpha, (3, 3), 0.7)
            feather_zone = cv2.dilate(clear_mask.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=1) > 0
            new_alpha[feather_zone] = np.minimum(new_alpha[feather_zone], blur_a[feather_zone])
            alpha = new_alpha

    # Gentle edge spill-defringe on semi-transparent boundary pixels matching sage hue.
    edge_mask = (alpha > 10.0) & (alpha < 235.0) & (de < defringe_delta_e_thresh)
    if np.any(edge_mask):
        a_norm = np.clip(alpha[edge_mask] / 255.0, 0.25, 1.0)[:, None]
        bg = sage_rgb[None, :]
        fg_est = (rgb[edge_mask] - (1.0 - a_norm) * bg) / a_norm
        # Conservative blend (50%) to strip green halo without creating noisy edge spikes.
        rgb[edge_mask] = np.clip(0.5 * rgb[edge_mask] + 0.5 * fg_est, 0.0, 255.0)

    out[..., :3] = np.clip(rgb, 0.0, 255.0).astype(np.uint8)
    out[..., 3] = np.clip(alpha, 0.0, 255.0).astype(np.uint8)
    return out, {"cleared_holes": cleared_holes, "cleared_hole_px": cleared_px}


def _pad_slot_for_rembg(
    slot_rgb: np.ndarray,
    sage_rgb: np.ndarray,
    pad: int = 24,
    framing_bottom_touch: bool = False,
    square_wide_tile: bool = False,
) -> tuple[np.ndarray, tuple[int, int, int, int]]:
    """Pad tile/slot with sage backdrop to prevent BiRefNet edge-fade and extreme aspect squash."""
    h, w = slot_rgb.shape[:2]
    fill = tuple(int(round(x)) for x in np.clip(sage_rgb, 0, 255))
    top, left, right = pad, pad, pad
    bottom = 0 if framing_bottom_touch else pad
    if square_wide_tile and w > 1.45 * h:
        target_h = int(round(w / 1.2))
        extra = max(0, target_h - (h + top + bottom))
        add_top = extra // 2
        top += add_top
        bottom += extra - add_top
    padded = np.empty((h + top + bottom, w + left + right, 3), dtype=np.uint8)
    padded[:, :] = fill
    padded[top : top + h, left : left + w] = slot_rgb
    return padded, (top, bottom, left, right)


def run_stage2(
    manifest: dict[str, Any],
    dirs: dict[str, Path],
    force: bool = False,
    rembg_fn: Optional[RembgCallable] = None,
) -> list[dict[str, Any]]:
    """Run Stage 2 across all enabled sheets in sheet_manifest.json."""
    print("\n=== Stage 2: Type-Aware Slicing, Label Scrubbing & Cutouts ===")
    enabled_sheets = [s for s in manifest.get("sheets", []) if s.get("enabled", True)]
    active_rembg = rembg_fn
    all_crop_metas: list[dict[str, Any]] = []

    for sheet in enabled_sheets:
        slug = sheet["sheet_slug"]
        stype = sheet["sheet_type"]
        stage1_sig = sheet["stage1_sig"]
        clean_path = Path(sheet["stage1_clean_path"])
        wm_meta = sheet.get("watermark") or {}

        # Check cached completion for this sheet (require full expected crop count to catch partial interrupted runs).
        expected_count = EXPECTED_CROPS_PER_TYPE.get(stype, 0)
        existing_metas = sorted(dirs["stage2_meta"].glob(f"{slug}__*.json"))
        if not force and existing_metas and (expected_count == 0 or len(existing_metas) == expected_count):
            valid_cache = True
            cached_items: list[dict[str, Any]] = []
            for mp in existing_metas:
                m = read_json(mp)
                img_p = Path(m["stage2_image_path"])
                if m.get("stage1_sig") != stage1_sig or m.get("sheet_type") != stype or not img_p.is_file():
                    valid_cache = False
                    break
                cached_items.append(m)
            if valid_cache:
                all_crop_metas.extend(cached_items)
                print(f"  [S2] {sheet['source_filename']:48s} -> cached ({len(cached_items)} crops)")
                continue

        # Clear stale stage2 outputs for this sheet slug when reprocessing.
        for mp in existing_metas:
            try:
                old_m = read_json(mp)
                old_img = Path(old_m.get("stage2_image_path", ""))
                if old_img.is_file():
                    old_img.unlink()
            except Exception:
                pass
            mp.unlink(missing_ok=True)

        t0 = time.time()
        sheet_rgb = load_rgb_image(clean_path)

        if stype == "env_2x2_painted":
            panels = slice_env_2x2_panels(sheet_rgb, bleed_px=4)
            sheet_metas: list[dict[str, Any]] = []
            for p in panels:
                crop_id = f"{slug}__{p['slot_id']}"
                out_path = dirs["stage2_envs"] / f"{crop_id}.png"
                save_clean_rgb_png(p["rgb"], out_path)
                meta = {
                    "crop_id": crop_id,
                    "sheet_slug": slug,
                    "source_filename": sheet["source_filename"],
                    "sheet_type": stype,
                    "slot_id": p["slot_id"],
                    "slot_bbox_in_sheet": p["bbox_xyxy"],
                    "touches_sheet_br_corner": bool(p["touches_sheet_br_corner"]),
                    "is_full_bleed": True,
                    "framing_edge_bottom_expected": False,
                    "pair_index": None,
                    "view_hint": None,
                    "sheet_sage_rgb": None,
                    "stage1_sig": stage1_sig,
                    "stage1_watermark_meta": wm_meta,
                    "stage2_image_path": str(out_path),
                    "stage2_sig": fast_file_sig(out_path),
                    "cleanup_stats": {},
                }
                write_json(dirs["stage2_meta"] / f"{crop_id}.json", meta)
                sheet_metas.append(meta)
            all_crop_metas.extend(sheet_metas)
            print(
                f"  [S2] {sheet['source_filename']:48s} -> env_2x2_painted "
                f"({len(sheet_metas)} panels, no rembg, {time.time() - t0:.1f}s)"
            )
            continue

        # Sage-backdrop sheet: lazily initialize 2-session CPU BiRefNet-General pool once.
        if active_rembg is None:
            print("  [S2] Initializing CPU rembg pool (2x birefnet-general)...")
            pool = _CpuBirefnetPool(pool_size=2)
            print(f"  [S2] Pool ready: {pool.pool_size} sessions x {pool.threads_per_sess} threads")
            active_rembg = pool

        sage_rgb = sample_border_median_rgb(sheet_rgb)
        sh_h, sh_w = sheet_rgb.shape[:2]
        slots = compute_sage_sheet_slots(sheet_rgb, stype, sage_rgb)
        tile_groups = _group_slots_into_tiles(slots, stype, sh_w, sh_h)

        def _process_tile_group(group: list[dict[str, Any]]) -> list[tuple[dict[str, Any], np.ndarray]]:
            ux0 = min(s["bbox_xyxy"][0] for s in group)
            uy0 = min(s["bbox_xyxy"][1] for s in group)
            ux1 = max(s["bbox_xyxy"][2] for s in group)
            uy1 = max(s["bbox_xyxy"][3] for s in group)
            tile_rgb = np.ascontiguousarray(sheet_rgb[uy0:uy1, ux0:ux1])
            is_framing_b = any(bool(s["framing_edge_bottom_expected"]) for s in group) and uy1 >= (sh_h - 4)
            padded_rgb, (pt, pb, pl, pr) = _pad_slot_for_rembg(
                tile_rgb,
                sage_rgb,
                pad=24,
                framing_bottom_touch=is_framing_b,
                square_wide_tile=(stype == "base_row_8"),
            )
            padded_rgba = active_rembg(padded_rgb, is_framing_b)
            uh, uw = padded_rgba.shape[:2]
            tile_rgba = np.ascontiguousarray(
                padded_rgba[pt : uh - pb if pb > 0 else uh, pl : uw - pr if pr > 0 else uw]
            )
            if tile_rgba.shape[:2] != tile_rgb.shape[:2]:
                tile_rgba = cv2.resize(
                    tile_rgba, (tile_rgb.shape[1], tile_rgb.shape[0]), interpolation=cv2.INTER_LINEAR
                )
            tile_alpha = tile_rgba[..., 3]
            results: list[tuple[dict[str, Any], np.ndarray]] = []
            for s in group:
                x0, y0, x1, y1 = s["bbox_xyxy"]
                slot_alpha = tile_alpha[y0 - uy0 : y1 - uy0, x0 - ux0 : x1 - ux0]
                results.append((s, np.ascontiguousarray(slot_alpha)))
            return results

        max_workers = 2 if (rembg_fn is None and len(tile_groups) > 1) else 1
        slot_results: list[tuple[dict[str, Any], np.ndarray]] = []
        if max_workers > 1:
            with ThreadPoolExecutor(max_workers=max_workers) as ex:
                for grp_out in ex.map(_process_tile_group, tile_groups):
                    slot_results.extend(grp_out)
        else:
            for group in tile_groups:
                slot_results.extend(_process_tile_group(group))

        # Keep deterministic slot ordering matching slots list.
        alpha_by_slot_id = {s["slot_id"]: sa for s, sa in slot_results}
        sheet_metas = []

        for s in slots:
            x0, y0, x1, y1 = s["bbox_xyxy"]
            slot_rgb = np.ascontiguousarray(sheet_rgb[y0:y1, x0:x1])
            slot_alpha = alpha_by_slot_id[s["slot_id"]]
            is_framing_b = bool(s["framing_edge_bottom_expected"])
            rgba_combined = np.empty((slot_rgb.shape[0], slot_rgb.shape[1], 4), dtype=np.uint8)
            rgba_combined[..., :3] = slot_rgb
            rgba_combined[..., 3] = slot_alpha

            filtered, cc_stats = filter_connected_components_zone_aware(
                rgba_combined,
                sheet_type=stype,
                view_hint=s["view_hint"],
            )
            cleaned, hole_stats = cleanup_enclosed_sage_and_defringe(filtered, sage_rgb=sage_rgb)

            crop_id = f"{slug}__{s['slot_id']}"
            out_path = dirs["stage2_cutouts"] / f"{crop_id}.png"
            save_clean_rgba_png(cleaned, out_path)

            meta = {
                "crop_id": crop_id,
                "sheet_slug": slug,
                "source_filename": sheet["source_filename"],
                "sheet_type": stype,
                "slot_id": s["slot_id"],
                "slot_bbox_in_sheet": s["bbox_xyxy"],
                "touches_sheet_br_corner": bool(s["touches_sheet_br_corner"]),
                "is_full_bleed": False,
                "framing_edge_bottom_expected": is_framing_b,
                "pair_index": s["pair_index"],
                "view_hint": s["view_hint"],
                "sheet_sage_rgb": [round(float(v), 2) for v in sage_rgb],
                "stage1_sig": stage1_sig,
                "stage1_watermark_meta": wm_meta,
                "stage2_image_path": str(out_path),
                "stage2_sig": fast_file_sig(out_path),
                "cleanup_stats": {**cc_stats, **hole_stats},
            }
            write_json(dirs["stage2_meta"] / f"{crop_id}.json", meta)
            sheet_metas.append(meta)

        all_crop_metas.extend(sheet_metas)
        print(
            f"  [S2] {sheet['source_filename']:48s} -> {stype:18s} "
            f"({len(sheet_metas)} cutouts across {len(tile_groups)} tiles, {time.time() - t0:.1f}s)"
        )

    print(f"  [S2] Total crops ready: {len(all_crop_metas)}\n")
    return all_crop_metas
