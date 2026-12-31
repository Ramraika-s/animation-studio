"""Read-only deterministic Python pre-scan across all 400 active LoRA dataset crops.

Pure Python 3.12+ stdlib + Pillow + numpy (zero OpenCV/scipy, zero AI vision, zero writes
to lora_dataset_raw/, stage3_processed/, or lora_dataset_final/).

Outputs:
  - shows/_forges/lora_dataset_work/qa/phase2_prescan_audit.json
  - shows/_forges/lora_dataset_work/qa/06a_prescan_flagged_crops.jpg
  - shows/_forges/lora_dataset_work/qa/06b_prescan_top20_halo_outliers.jpg
  - shows/_forges/lora_dataset_work/phase7_prescan/per_sheet_consistency.json
  - shows/_forges/lora_dataset_work/phase7_prescan/halo_calibration.json
  - shows/_forges/lora_dataset_work/phase7_prescan/prescan_report.md
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import hex_to_rgb, load_font
from prepare_stage5_batches import scan_png_forbidden_chunks, write_json_atomic

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_raw"
WORK_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work"
STAGE3_PNG_DIR = WORK_DIR / "stage3_processed"
STAGE3_META_DIR = WORK_DIR / "stage3_meta"
FINAL_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_final"
STATE_PATH = WORK_DIR / "phase6_defect_fixes" / "state.json"
DATASET_SUMMARY_PATH = FINAL_DIR / "dataset_summary.json"

PHASE7_DIR = WORK_DIR / "phase7_prescan"
QA_DIR = WORK_DIR / "qa"
OUT_AUDIT_JSON = QA_DIR / "phase2_prescan_audit.json"
OUT_FLAGGED_JPG = QA_DIR / "06a_prescan_flagged_crops.jpg"
OUT_TOP20_HALO_JPG = QA_DIR / "06b_prescan_top20_halo_outliers.jpg"
OUT_SHEET_JSON = PHASE7_DIR / "per_sheet_consistency.json"
OUT_HALO_JSON = PHASE7_DIR / "halo_calibration.json"
OUT_REPORT_MD = PHASE7_DIR / "prescan_report.md"

CANONICAL_BG_HEXES = {"#8FA89B", "#F2EDE4", "#DDE2E5"}
CANONICAL_SAGE_RGB = np.array([143.0, 168.0, 155.0], dtype=np.float32)
CANONICAL_CREAM_RGB = np.array([242.0, 237.0, 228.0], dtype=np.float32)
FLAT_HEX_REFS = {
    "#8FA89B": np.array([143.0, 168.0, 155.0], dtype=np.float32),
    "#F2EDE4": np.array([242.0, 237.0, 228.0], dtype=np.float32),
    "#DDE2E5": np.array([221.0, 226.0, 229.0], dtype=np.float32),
    "#000000": np.array([0.0, 0.0, 0.0], dtype=np.float32),
    "#FFFFFF": np.array([255.0, 255.0, 255.0], dtype=np.float32),
}
BASE_SHEET_1 = "Gemini_Generated_Image_bbc13d7d17b2f321.png"
ANCHOR_IDS = (
    "gemini_bbc13d7d17b2f321__r1_c08",
    "gemini_d8a2f5941d789d68__r1_c01",
)

FLAG_COLORS = {
    "INTEGRITY": (239, 68, 68),
    "BORDER_HEX": (239, 68, 68),
    "EDGE_CLIP": (249, 115, 22),
    "FLOATING_SPECK": (34, 211, 238),
    "ENCLOSED_POCKET": (232, 121, 249),
    "CONTOUR_HALO": (250, 204, 21),
}


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def snapshot_dir(path: Path) -> dict[str, int]:
    count = 0
    total_bytes = 0
    max_mtime_ns = 0
    for root, dirs, files in os.walk(path):
        dirs.sort()
        files.sort()
        for fn in files:
            fp = os.path.join(root, fn)
            st = os.stat(fp)
            count += 1
            total_bytes += st.st_size
            if st.st_mtime_ns > max_mtime_ns:
                max_mtime_ns = st.st_mtime_ns
    return {
        "file_count": count,
        "total_bytes": total_bytes,
        "max_mtime_ns": max_mtime_ns,
    }


def dilate8(mask: np.ndarray, steps: int = 1) -> np.ndarray:
    out = mask.copy()
    for _ in range(steps):
        p = np.pad(out, 1, mode="constant", constant_values=False)
        out = (
            p[:-2, :-2] | p[:-2, 1:-1] | p[:-2, 2:]
            | p[1:-1, :-2] | p[1:-1, 1:-1] | p[1:-1, 2:]
            | p[2:, :-2] | p[2:, 1:-1] | p[2:, 2:]
        )
    return out


def erode4(mask: np.ndarray, steps: int = 1) -> np.ndarray:
    out = mask.copy()
    for _ in range(steps):
        p = np.pad(out, 1, mode="constant", constant_values=False)
        out = p[1:-1, 1:-1] & p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
    return out


def scanline_cc(mask: np.ndarray, conn: int = 8) -> tuple[np.ndarray, list[dict[str, Any]]]:
    """Exact connected components via row-wise run-length extraction + Union-Find."""
    h, w = mask.shape
    pad = np.pad(mask.astype(np.int8), ((0, 0), (1, 1)), mode="constant", constant_values=0)
    diff = np.diff(pad, axis=1)
    ry_s, rx_s = np.where(diff == 1)
    _, rx_e = np.where(diff == -1)
    n = len(ry_s)
    if n == 0:
        return np.zeros((h, w), dtype=np.int32), []

    parent = list(range(n))

    def find(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            if ra < rb:
                parent[rb] = ra
            else:
                parent[ra] = rb

    row_ranges: list[tuple[int, int] | None] = [None] * h
    i = 0
    while i < n:
        r = int(ry_s[i])
        j = i
        while j < n and int(ry_s[j]) == r:
            j += 1
        row_ranges[r] = (i, j)
        i = j

    ry_s_l = ry_s.tolist()
    rx_s_l = rx_s.tolist()
    rx_e_l = rx_e.tolist()

    for r in range(1, h):
        prev_rng = row_ranges[r - 1]
        cur_rng = row_ranges[r]
        if prev_rng is None or cur_rng is None:
            continue
        p0, p1 = prev_rng
        c0, c1 = cur_rng
        pi, ci = p0, c0
        while pi < p1 and ci < c1:
            ps, pe = rx_s_l[pi], rx_e_l[pi]
            cs, ce = rx_s_l[ci], rx_e_l[ci]
            if conn == 8:
                touch = (ps <= ce) and (cs <= pe)
            else:
                touch = (ps < ce) and (cs < pe)
            if touch:
                union(pi, ci)
            if pe < ce:
                pi += 1
            else:
                ci += 1

    roots: dict[int, int] = {}
    comps: list[dict[str, Any]] = []
    # [area, x0, y0, x1, y1, sum_x, sum_y]
    acc: list[list[float]] = []
    labels = np.zeros((h, w), dtype=np.int32)

    for k in range(n):
        rt = find(k)
        cid = roots.get(rt)
        if cid is None:
            cid = len(acc) + 1
            roots[rt] = cid
            acc.append([0, w, h, 0, 0, 0.0, 0.0])
        r = ry_s_l[k]
        s = rx_s_l[k]
        e = rx_e_l[k]
        length = e - s
        labels[r, s:e] = cid
        c = acc[cid - 1]
        c[0] += length
        if s < c[1]:
            c[1] = s
        if r < c[2]:
            c[2] = r
        if e > c[3]:
            c[3] = e
        if r + 1 > c[4]:
            c[4] = r + 1
        c[5] += length * (s + e - 1) * 0.5
        c[6] += length * r

    for idx, c in enumerate(acc, start=1):
        area = int(c[0])
        comps.append({
            "id": idx,
            "area": area,
            "bbox": [int(c[1]), int(c[2]), int(c[3]), int(c[4])],
            "cx": round(float(c[5] / area), 1),
            "cy": round(float(c[6] / area), 1),
        })
    return labels, comps


def exterior_bg_mask(
    dist_bg: np.ndarray,
    tol: float,
    exempt_bottom: bool,
) -> np.ndarray:
    lbl, _ = scanline_cc(dist_bg <= tol, conn=4)
    ext_ids = set(np.unique(lbl[0, :]).tolist())
    ext_ids |= set(np.unique(lbl[:, 0]).tolist())
    ext_ids |= set(np.unique(lbl[:, -1]).tolist())
    if not exempt_bottom:
        ext_ids |= set(np.unique(lbl[-1, :]).tolist())
    ext_ids.discard(0)
    if not ext_ids:
        return np.zeros(dist_bg.shape, dtype=bool)
    return np.isin(lbl, list(ext_ids))


def min_point_set_distance(pts_a: np.ndarray, pts_b: np.ndarray, chunk_size: int = 256) -> float:
    """Exact minimum Euclidean distance between two (N, 2) int/float point sets."""
    if len(pts_a) == 0 or len(pts_b) == 0:
        return 9999.0
    a = pts_a.astype(np.float32)
    b = pts_b.astype(np.float32)
    best_sq = float("inf")
    for i in range(0, len(a), chunk_size):
        ac = a[i:i + chunk_size]
        dy = ac[:, None, 0] - b[None, :, 0]
        dx = ac[:, None, 1] - b[None, :, 1]
        d_sq = float(np.min(dy * dy + dx * dx))
        if d_sq < best_sq:
            best_sq = d_sq
            if best_sq <= 1.0:
                break
    return math.sqrt(best_sq)


def find_top_hotspots(sev_map: np.ndarray, win: int = 140, stride: int = 32, k: int = 2) -> list[dict[str, Any]]:
    """Find top-k non-overlapping (win x win) hotspot patches by summed halo severity."""
    h, w = sev_map.shape
    if float(sev_map.sum()) <= 0.0:
        return []
    # 2D integral image for fast window sums.
    ii = np.pad(sev_map.astype(np.float64), ((1, 0), (1, 0)), mode="constant").cumsum(axis=0).cumsum(axis=1)
    ys = np.arange(0, max(1, h - win + 1), stride)
    xs = np.arange(0, max(1, w - win + 1), stride)
    win_sums = ii[np.ix_(ys + win, xs + win)] - ii[np.ix_(ys, xs + win)] - ii[np.ix_(ys + win, xs)] + ii[np.ix_(ys, xs)]
    flat_order = np.argsort(win_sums.ravel())[::-1]
    selected: list[dict[str, Any]] = []
    for fidx in flat_order:
        val = float(win_sums.ravel()[fidx])
        if val <= 0.0:
            break
        yi = int(fidx // len(xs))
        xi = int(fidx % len(xs))
        y0 = int(ys[yi])
        x0 = int(xs[xi])
        cx, cy = x0 + win // 2, y0 + win // 2
        if any(abs(cx - s["cx"]) < int(win * 0.75) and abs(cy - s["cy"]) < int(win * 0.75) for s in selected):
            continue
        selected.append({
            "bbox": [x0, y0, min(w, x0 + win), min(h, y0 + win)],
            "cx": cx,
            "cy": cy,
            "severity_sum": round(val, 2),
        })
        if len(selected) >= k:
            break
    return selected


def check_env_borders(arr_u8: np.ndarray) -> dict[str, Any]:
    """Inspect painted 1344x768 scene edges for letterbox bars / uniform strips / flat-hex bands."""
    h, w, _ = arr_u8.shape
    f = arr_u8.astype(np.float32)
    edge_reports: dict[str, dict[str, Any]] = {}
    issues: list[str] = []

    def get_line(edge: str, idx: int) -> np.ndarray:
        if edge == "top":
            return f[idx, :, :]
        if edge == "bottom":
            return f[h - 1 - idx, :, :]
        if edge == "left":
            return f[:, idx, :]
        return f[:, w - 1 - idx, :]

    for edge in ("top", "bottom", "left", "right"):
        max_scan = 32
        uniform_run = 0
        still_uniform = True
        first_std = 0.0
        first_med = np.zeros(3, dtype=np.float32)
        first_dom_frac = 0.0
        line_stats: list[tuple[float, np.ndarray]] = []
        for idx in range(max_scan):
            line = get_line(edge, idx)
            med = np.median(line, axis=0)
            std_mean = float(np.mean(np.std(line, axis=0)))
            max_ch_dev = np.max(np.abs(line - med[None, :]), axis=1)
            p95_dev = float(np.percentile(max_ch_dev, 95))
            if idx == 0:
                first_std = std_mean
                first_med = med
                first_dom_frac = float(np.mean(max_ch_dev <= 2.0))
            line_stats.append((std_mean, med))
            if still_uniform:
                if std_mean < 2.5 and p95_dev < 4.0:
                    uniform_run += 1
                else:
                    still_uniform = False

        # Nearest canonical/black/white hex for outermost 1px edge median
        nearest_hex = None
        nearest_dist = 999.0
        for hname, href in FLAT_HEX_REFS.items():
            d = float(np.linalg.norm(first_med - href))
            if d < nearest_dist:
                nearest_dist = d
                nearest_hex = hname
        matches_flat_hex = nearest_dist <= 8.0

        # Check abrupt flat-hex band of width 2..24
        abrupt_band = None
        for bw in range(2, 25):
            if edge == "top":
                band = f[:bw, :, :]
                interior = f[bw:bw + 4, :, :]
            elif edge == "bottom":
                band = f[h - bw:, :, :]
                interior = f[h - bw - 4:h - bw, :, :]
            elif edge == "left":
                band = f[:, :bw, :]
                interior = f[:, bw:bw + 4, :]
            else:
                band = f[:, w - bw:, :]
                interior = f[:, w - bw - 4:w - bw, :]
            b_std = float(np.mean(np.std(band.reshape(-1, 3), axis=0)))
            b_mean = np.mean(band.reshape(-1, 3), axis=0)
            i_mean = np.mean(interior.reshape(-1, 3), axis=0)
            jump = float(np.linalg.norm(b_mean - i_mean))
            if b_std < 3.0 and jump > 25.0:
                abrupt_band = {"width_px": bw, "band_std": round(b_std, 2), "interior_jump": round(jump, 2)}
                break

        edge_issues: list[str] = []
        if uniform_run >= 3:
            edge_issues.append(f"uniform_strip:{edge}:{uniform_run}px")
        if abrupt_band is not None:
            edge_issues.append(f"abrupt_flat_band:{edge}:{abrupt_band['width_px']}px(jump={abrupt_band['interior_jump']})")
        if first_dom_frac >= 0.95 and matches_flat_hex:
            edge_issues.append(f"flat_hex_edge:{edge}:{nearest_hex}(frac={first_dom_frac:.3f})")
        issues.extend(edge_issues)

        edge_reports[edge] = {
            "uniform_run_px": uniform_run,
            "outer_1px_std": round(first_std, 3),
            "outer_1px_median_rgb": [round(float(x), 1) for x in first_med],
            "outer_1px_dominant_frac": round(first_dom_frac, 4),
            "nearest_flat_hex": nearest_hex,
            "nearest_flat_hex_dist": round(nearest_dist, 2),
            "matches_flat_hex": matches_flat_hex,
            "abrupt_flat_band": abrupt_band,
            "issues": edge_issues,
        }

    return {
        "ok": len(issues) == 0,
        "issues": issues,
        "edges": edge_reports,
    }


def analyze_single_crop(task: dict[str, Any]) -> dict[str, Any]:
    crop_id = task["crop_id"]
    png_path = Path(task["png_path"])
    meta = task["meta"]
    audit_group = task["audit_group"]
    phase1_status = task["phase1_status"]
    phase1_tier = task["phase1_tier"]
    sheet_type = meta["sheet_type"]
    source_sheet = meta["source_filename"]
    bg_hex = meta.get("bg_hex")
    is_env = sheet_type == "env_2x2_painted"
    exempt_bottom = sheet_type == "grid_3x2_framing"
    expected_w, expected_h = (1344, 768) if is_env else (1024, 1024)

    flags: list[str] = []

    # 1. Technical Integrity
    forbidden_chunks = scan_png_forbidden_chunks(png_path)
    with Image.open(png_path) as im:
        im_mode = im.mode
        im_w, im_h = im.size
        info_keys = sorted(im.info.keys())
        arr_u8 = np.asarray(im, dtype=np.uint8)
    integrity_reasons: list[str] = []
    if (im_w, im_h) != (expected_w, expected_h):
        integrity_reasons.append(f"resolution:{im_w}x{im_h}!=expected:{expected_w}x{expected_h}")
    if im_mode != "RGB":
        integrity_reasons.append(f"mode:{im_mode}!=RGB")
    if forbidden_chunks:
        integrity_reasons.append(f"forbidden_chunks:{','.join(forbidden_chunks)}")
    if info_keys:
        integrity_reasons.append(f"pil_info_keys:{','.join(info_keys)}")
    integrity = {
        "ok": len(integrity_reasons) == 0,
        "resolution": f"{im_w}x{im_h}",
        "expected_resolution": f"{expected_w}x{expected_h}",
        "mode": im_mode,
        "forbidden_chunks": forbidden_chunks,
        "pil_info_keys": info_keys,
        "reasons": integrity_reasons,
    }
    if not integrity["ok"]:
        flags.append("INTEGRITY")

    # Convert to RGB array if mode somehow differs for downstream checks.
    if arr_u8.ndim == 2:
        arr_u8 = np.stack([arr_u8] * 3, axis=2)
    elif arr_u8.shape[2] > 3:
        arr_u8 = arr_u8[:, :, :3]
    h, w, _ = arr_u8.shape
    f = arr_u8.astype(np.float32)
    r, g, b = f[..., 0], f[..., 1], f[..., 2]
    luma = 0.299 * r + 0.587 * g + 0.114 * b

    # Env path (24 painted 1344x768 scenes)
    if is_env:
        border_env = check_env_borders(arr_u8)
        if not border_env["ok"]:
            flags.append("BORDER_HEX")
        dark_mask = luma < 95.0
        ink_luma_med = round(float(np.median(luma[dark_mask])), 2) if np.any(dark_mask) else None
        stroke_frac = round(float(dark_mask.mean()), 4)
        max_c = np.max(f, axis=2)
        min_c = np.min(f, axis=2)
        sat = (max_c - min_c) / np.maximum(max_c, 1.0)
        non_ink = ~dark_mask
        fg_sat_med = round(float(np.median(sat[non_ink])), 4) if np.any(non_ink) else 0.0
        return {
            "crop_id": crop_id,
            "audit_group": audit_group,
            "phase1_status": phase1_status,
            "phase1_tier": phase1_tier,
            "sheet_type": sheet_type,
            "source_sheet": source_sheet,
            "bg_hex": None,
            "bg_rgb": None,
            "exempt_bottom": False,
            "flags": flags,
            "integrity": integrity,
            "border_hex": border_env,
            "edge_clip": None,
            "floating_speck": None,
            "enclosed_pocket": None,
            "contour_halo": None,
            "style_metrics": {
                "dark_ink_luma_median": ink_luma_med,
                "stroke_pixel_fraction": stroke_frac,
                "fg_saturation_median": fg_sat_med,
                "bbox_fill_ratio": 1.0,
                "min_margin_px": 0,
                "halo_score": None,
            },
        }

    # Isolated crop path (376 crops, 1024x1024)
    canonical_ok = isinstance(bg_hex, str) and bg_hex.upper() in CANONICAL_BG_HEXES
    bg_hex_norm = bg_hex.upper() if isinstance(bg_hex, str) else ""
    bg_rgb_tuple = hex_to_rgb(bg_hex_norm) if canonical_ok else tuple(int(x) for x in meta["bg_rgb"])
    bg_rgb_arr = np.asarray(bg_rgb_tuple, dtype=np.float32)
    bg_i16 = np.asarray(bg_rgb_tuple, dtype=np.int16)
    arr_i16 = arr_u8.astype(np.int16)

    # 2. Border Uniformity & Canonical Hex
    border_edges: dict[str, int] = {
        "top": int(np.max(np.abs(arr_i16[0, :, :] - bg_i16[None, :]))),
        "left": int(np.max(np.abs(arr_i16[:, 0, :] - bg_i16[None, :]))),
        "right": int(np.max(np.abs(arr_i16[:, -1, :] - bg_i16[None, :]))),
    }
    if not exempt_bottom:
        border_edges["bottom"] = int(np.max(np.abs(arr_i16[-1, :, :] - bg_i16[None, :])))
    max_border_diff = max(border_edges.values())
    border_ok = canonical_ok and (max_border_diff == 0)
    border_hex_res = {
        "ok": border_ok,
        "canonical_hex_ok": canonical_ok,
        "bg_hex": bg_hex_norm,
        "exempt_bottom": exempt_bottom,
        "max_border_diff": max_border_diff,
        "edge_max_diffs": border_edges,
    }
    if not border_ok:
        flags.append("BORDER_HEX")

    # Shared distance-to-background map
    dist_bg = np.linalg.norm(f - bg_rgb_arr[None, None, :], axis=2)

    # 3. Edge Clipping (EDGE_CLIP_CANDIDATE): dist > 8.0, <= 3 px from border
    fg8 = dist_bg > 8.0
    checked_edges = ("top", "left", "right") if exempt_bottom else ("top", "bottom", "left", "right")
    edge_margins: dict[str, int] = {}
    edge_spans_3px: dict[str, int] = {}
    edge_px_3px: dict[str, int] = {}
    touching_edges: list[str] = []

    ys_fg8, xs_fg8 = np.where(fg8)
    if len(ys_fg8) == 0:
        edge_margins = {e: min(h, w) for e in checked_edges}
        subject_bbox_fg8 = [0, 0, 0, 0]
    else:
        sub_y0, sub_y1 = int(ys_fg8.min()), int(ys_fg8.max())
        sub_x0, sub_x1 = int(xs_fg8.min()), int(xs_fg8.max())
        subject_bbox_fg8 = [sub_x0, sub_y0, sub_x1 + 1, sub_y1 + 1]
        edge_margins["top"] = sub_y0
        edge_margins["left"] = sub_x0
        edge_margins["right"] = (w - 1) - sub_x1
        if not exempt_bottom:
            edge_margins["bottom"] = (h - 1) - sub_y1

    for e in checked_edges:
        if e == "top":
            strip = fg8[:4, :]
            span = int(np.any(strip, axis=0).sum())
        elif e == "bottom":
            strip = fg8[-4:, :]
            span = int(np.any(strip, axis=0).sum())
        elif e == "left":
            strip = fg8[:, :4]
            span = int(np.any(strip, axis=1).sum())
        else:
            strip = fg8[:, -4:]
            span = int(np.any(strip, axis=1).sum())
        px_cnt = int(strip.sum())
        edge_spans_3px[e] = span
        edge_px_3px[e] = px_cnt
        if edge_margins[e] <= 3:
            touching_edges.append(e)

    min_margin_px = min(edge_margins.values())
    edge_clip_res = {
        "flagged": len(touching_edges) > 0,
        "code": "EDGE_CLIP_CANDIDATE" if touching_edges else None,
        "exempt_bottom": exempt_bottom,
        "touching_edges": touching_edges,
        "min_margin_px": int(min_margin_px),
        "edge_margins_px": edge_margins,
        "edge_pixel_span_le3px": edge_spans_3px,
        "edge_fg_px_le3px": edge_px_3px,
    }
    if touching_edges:
        flags.append("EDGE_CLIP")

    # 4. Detached Floating Islands / Stray Specks (dist > 10.0, 8-conn, 4 <= area <= 2500, dist >= 3 px)
    fg10 = dist_bg > 10.0
    cc_lbl8, cc_comps8 = scanline_cc(fg10, conn=8)
    speck_candidates: list[dict[str, Any]] = []
    if len(cc_comps8) > 1:
        max_area = max(c["area"] for c in cc_comps8)
        primary_ids = [c["id"] for c in cc_comps8 if c["area"] == max_area or c["area"] > 2500]
        primary_mask = np.isin(cc_lbl8, primary_ids)
        pys, pxs = np.where(primary_mask)
        sub_x0, sub_x1 = int(pxs.min()), int(pxs.max()) + 1
        sub_y0, sub_y1 = int(pys.min()), int(pys.max()) + 1
        sub_h = max(1, sub_y1 - sub_y0)
        primary_bdy = primary_mask & (~erode4(primary_mask, 1))
        pb_pts = np.argwhere(primary_bdy)

        primary_id_set = set(primary_ids)
        for comp in cc_comps8:
            cid_num = comp["id"]
            area = comp["area"]
            if cid_num in primary_id_set or area < 4 or area > 2500:
                continue
            bx0, by0, bx1, by1 = comp["bbox"]
            cmask = cc_lbl8[by0:by1, bx0:bx1] == cid_num
            cb_local = np.argwhere(cmask & (~erode4(cmask, 1)))
            if len(cb_local) == 0:
                cb_local = np.argwhere(cmask)
            cb_pts = cb_local + np.array([by0, bx0], dtype=cb_local.dtype)
            # Pre-filter primary boundary points within bbox +/- 256 px.
            pad_r = 256
            in_win = (
                (pb_pts[:, 0] >= by0 - pad_r) & (pb_pts[:, 0] <= by1 + pad_r)
                & (pb_pts[:, 1] >= bx0 - pad_r) & (pb_pts[:, 1] <= bx1 + pad_r)
            )
            near_pb = pb_pts[in_win]
            if len(near_pb) == 0:
                near_pb = pb_pts
            dist_main = min_point_set_distance(cb_pts, near_pb)
            if dist_main < 3.0:
                continue

            dists_edge = [by0, bx0, w - bx1]
            if not exempt_bottom:
                dists_edge.append(h - by1)
            min_edge_d = int(min(dists_edge))
            cx, cy = comp["cx"], comp["cy"]
            outside_sub_bbox = (bx1 <= sub_x0 - 20) or (bx0 >= sub_x1 + 20) or (by1 <= sub_y0 - 20) or (by0 >= sub_y1 + 20)
            if min_edge_d <= 64 or (min_edge_d <= 80 and outside_sub_bbox):
                zone = "near_border"
            elif (sub_y0 - 80 <= cy <= sub_y0 + 0.40 * sub_h) and (sub_x0 - 80 <= cx <= sub_x1 + 80):
                zone = "upper_head_zone"
            else:
                zone = "mid_or_lower_body_zone"

            comp_rgb = f[by0:by1, bx0:bx1][cmask]
            mean_rgb = [round(float(x), 1) for x in np.mean(comp_rgb, axis=0)]
            speck_candidates.append({
                "area": area,
                "bbox": [bx0, by0, bx1, by1],
                "centroid": [cx, cy],
                "dist_to_main_px": round(dist_main, 2),
                "min_edge_dist_px": min_edge_d,
                "zone": zone,
                "mean_rgb": mean_rgb,
            })
        speck_candidates.sort(key=lambda s: (-s["area"], s["dist_to_main_px"]))

    floating_speck_res = {
        "flagged": len(speck_candidates) > 0,
        "code": "FLOATING_SPECK_CANDIDATE" if speck_candidates else None,
        "count": len(speck_candidates),
        "components": speck_candidates,
    }
    if speck_candidates:
        flags.append("FLOATING_SPECK")

    # 5. Enclosed Background Pockets & Chroma Punch-Throughs
    ext_bg_12 = exterior_bg_mask(dist_bg, tol=12.0, exempt_bottom=exempt_bottom)
    interior = ~ext_bg_12
    pockets: list[dict[str, Any]] = []
    sheet_sage = meta.get("sheet_sage_rgb")
    sheet_sage_arr = np.asarray(sheet_sage, dtype=np.float32) if sheet_sage else CANONICAL_SAGE_RGB

    # Determine subject vertical span for 5A eye/tooth exclusion
    if np.any(fg10):
        pys10 = np.where(fg10)[0]
        subj_y0_10, subj_y1_10 = int(pys10.min()), int(pys10.max())
        subj_h_10 = max(1, subj_y1_10 - subj_y0_10)
    else:
        subj_y0_10, subj_h_10 = 0, h

    # Sub-check 5A: Foreign backdrop pocket
    if bg_hex_norm in ("#F2EDE4", "#DDE2E5"):
        dist_sheet_sage = np.linalg.norm(f - sheet_sage_arr[None, None, :], axis=2)
        dist_canon_sage = np.linalg.norm(f - CANONICAL_SAGE_RGB[None, None, :], axis=2)
        cand_5a = (
            interior
            & ((dist_sheet_sage < 18.0) | (dist_canon_sage < 14.0))
            & ((g - r) >= 12.0)
            & ((g - b) >= 5.0)
            & (luma >= 65.0)
            & (luma <= 200.0)
        )
        if np.any(cand_5a):
            lbl_5a, comps_5a = scanline_cc(cand_5a, conn=4)
            for comp in comps_5a:
                area = comp["area"]
                if area < 20 or area > 25000:
                    continue
                bx0, by0, bx1, by1 = comp["bbox"]
                px0, py0, px1, py1 = max(0, bx0 - 4), max(0, by0 - 4), min(w, bx1 + 4), min(h, by1 + 4)
                cmask = lbl_5a[py0:py1, px0:px1] == comp["id"]
                patch_f = f[py0:py1, px0:px1]
                patch_l = luma[py0:py1, px0:px1]
                patch_ext = ext_bg_12[py0:py1, px0:px1]
                c_px = patch_f[cmask]
                mean_std = float(np.mean(np.std(c_px, axis=0)))
                if mean_std >= 12.0:
                    continue
                ring = dilate8(cmask, 3) & (~cmask)
                ring_l = patch_l[ring]
                dark_ring_frac = float(np.mean(ring_l < 95.0)) if len(ring_l) > 0 else 0.0
                ext_adj = bool(np.any(patch_ext[ring]))
                if dark_ring_frac >= 0.40 or (dark_ring_frac >= 0.20 and ext_adj):
                    m_rgb = np.mean(c_px, axis=0)
                    pockets.append({
                        "subtype": "FOREIGN_BACKDROP_POCKET_SAGE",
                        "area": area,
                        "bbox": [bx0, by0, bx1, by1],
                        "mean_rgb": [round(float(x), 1) for x in m_rgb],
                        "dist_to_bg": round(float(np.linalg.norm(m_rgb - bg_rgb_arr)), 2),
                        "mean_std": round(mean_std, 2),
                        "dark_ink_ring_frac": round(dark_ring_frac, 3),
                        "colored_fill_ring_frac": round(1.0 - dark_ring_frac, 3),
                    })
    elif bg_hex_norm == "#8FA89B":
        dist_cream = np.linalg.norm(f - CANONICAL_CREAM_RGB[None, None, :], axis=2)
        max_c_all = np.max(f, axis=2)
        min_c_all = np.min(f, axis=2)
        cand_5a = interior & (
            (dist_cream < 10.0)
            | ((luma > 246.0) & ((max_c_all - min_c_all) < 10.0))
        )
        if np.any(cand_5a):
            lbl_5a, comps_5a = scanline_cc(cand_5a, conn=4)
            for comp in comps_5a:
                area = comp["area"]
                if area < 40 or area > 15000:
                    continue
                if area < 180 and comp["cy"] <= subj_y0_10 + 0.38 * subj_h_10:
                    continue
                bx0, by0, bx1, by1 = comp["bbox"]
                px0, py0, px1, py1 = max(0, bx0 - 4), max(0, by0 - 4), min(w, bx1 + 4), min(h, by1 + 4)
                cmask = lbl_5a[py0:py1, px0:px1] == comp["id"]
                patch_f = f[py0:py1, px0:px1]
                patch_l = luma[py0:py1, px0:px1]
                c_px = patch_f[cmask]
                mean_std = float(np.mean(np.std(c_px, axis=0)))
                if mean_std >= 6.0:
                    continue
                ring = dilate8(cmask, 3) & (~cmask)
                ring_l = patch_l[ring]
                dark_ring_frac = float(np.mean(ring_l < 95.0)) if len(ring_l) > 0 else 0.0
                if dark_ring_frac >= 0.55:
                    m_rgb = np.mean(c_px, axis=0)
                    pockets.append({
                        "subtype": "FOREIGN_BACKDROP_POCKET_CREAM_OR_WHITE",
                        "area": area,
                        "bbox": [bx0, by0, bx1, by1],
                        "mean_rgb": [round(float(x), 1) for x in m_rgb],
                        "dist_to_bg": round(float(np.linalg.norm(m_rgb - bg_rgb_arr)), 2),
                        "mean_std": round(mean_std, 2),
                        "dark_ink_ring_frac": round(dark_ring_frac, 3),
                        "colored_fill_ring_frac": round(1.0 - dark_ring_frac, 3),
                    })

    # Sub-check 5B: INTERIOR_KEY_HOLE (true flat exact-bg punch-through inside non-ink fill)
    # Exclude intentional bottom cutoff edge on grid_3x2_framing.
    cand_5b = interior & (dist_bg <= 3.0)
    if exempt_bottom:
        cand_5b[-3:, :] = False
    if np.any(cand_5b):
        lbl_5b, comps_5b = scanline_cc(cand_5b, conn=4)
        for comp in comps_5b:
            area = comp["area"]
            if area < 20 or area > 30000:
                continue
            bx0, by0, bx1, by1 = comp["bbox"]
            if exempt_bottom and by1 >= h - 3:
                continue
            px0, py0, px1, py1 = max(0, bx0 - 8), max(0, by0 - 8), min(w, bx1 + 8), min(h, by1 + 8)
            cmask = lbl_5b[py0:py1, px0:px1] == comp["id"]
            patch_f = f[py0:py1, px0:px1]
            patch_l = luma[py0:py1, px0:px1]
            patch_d = dist_bg[py0:py1, px0:px1]
            c_px = patch_f[cmask]
            c_std = float(np.mean(np.std(c_px, axis=0)))
            if c_std > 1.5:
                continue
            # Step 1..5 px outward stopping at dark ink (luma < 105) so normal 2-3px AA
            # edges around legitimate arm/leg/handle gaps properly reach their ink wall.
            ink_wall = patch_l < 105.0
            reached_5b = cmask.copy()
            for _ in range(5):
                nxt = dilate8(reached_5b, 1) & (~reached_5b) & (~ink_wall)
                reached_5b |= nxt
            frontier = dilate8(reached_5b, 1) & (~reached_5b)
            ink_hit = float(np.mean(ink_wall[frontier])) if np.any(frontier) else 1.0
            fill_mask = reached_5b & (~cmask) & (patch_d > 30.0) & (~ink_wall)
            if np.any(fill_mask):
                fp = patch_f[fill_mask]
                f_max = np.max(fp, axis=1)
                f_min = np.min(fp, axis=1)
                fill_sat_med = float(np.median((f_max - f_min) / np.maximum(f_max, 1.0)))
            else:
                fill_sat_med = 0.0
            if ink_hit < 0.65 and fill_sat_med > 0.15:
                m_rgb = np.mean(c_px, axis=0)
                pockets.append({
                    "subtype": "INTERIOR_KEY_HOLE",
                    "area": area,
                    "bbox": [bx0, by0, bx1, by1],
                    "mean_rgb": [round(float(x), 1) for x in m_rgb],
                    "dist_to_bg": round(float(np.linalg.norm(m_rgb - bg_rgb_arr)), 2),
                    "mean_std": round(c_std, 2),
                    "dark_ink_ring_frac": round(ink_hit, 3),
                    "colored_fill_ring_frac": round(1.0 - ink_hit, 3),
                    "fill_sat_median": round(fill_sat_med, 3),
                })

    pockets.sort(key=lambda p: -p["area"])
    enclosed_pocket_res = {
        "flagged": len(pockets) > 0,
        "code": "ENCLOSED_POCKET_CANDIDATE" if pockets else None,
        "count": len(pockets),
        "pockets": pockets,
    }
    if pockets:
        flags.append("ENCLOSED_POCKET")

    # 6. Outer Contour Halo / Fringe Detector (raw score; calibrated across all 376 after pool)
    ext_bg_4 = exterior_bg_mask(dist_bg, tol=4.0, exempt_bottom=exempt_bottom)
    fg6 = dist_bg > 6.0
    dark_ink_105 = fg6 & (luma < 105.0)
    if int(dark_ink_105.sum()) >= 20:
        ink_rgb = np.median(f[dark_ink_105], axis=0).astype(np.float32)
    else:
        ink_rgb = np.array([38.0, 40.0, 46.0], dtype=np.float32)

    max_c = np.max(f, axis=2)
    min_c = np.min(f, axis=2)
    sat = (max_c - min_c) / np.maximum(max_c, 1.0)
    barrier = (luma < 105.0) | ((sat > 0.22) & (g <= np.maximum(r, b) + 4.0))

    reached = ext_bg_4.copy()
    step_map = np.zeros((h, w), dtype=np.uint8)
    for st in range(1, 5):
        nxt = dilate8(reached, 1) & (~reached) & (~barrier)
        step_map[nxt] = st
        reached |= nxt
    if exempt_bottom:
        step_map[-6:, :] = 0

    band = (step_map > 0) & dilate8(dark_ink_105, 4) & fg6
    perim_px = int((dark_ink_105 & dilate8(reached, 1)).sum())
    bg_luma = float(0.299 * bg_rgb_arr[0] + 0.587 * bg_rgb_arr[1] + 0.114 * bg_rgb_arr[2])
    ink_luma_ref = float(0.299 * ink_rgb[0] + 0.587 * ink_rgb[1] + 0.114 * ink_rgb[2])
    max_ref_luma = max(bg_luma, ink_luma_ref)

    sage_cnt = 0
    bright_cnt = 0
    perp_cnt = 0
    wide_cnt = 0
    band_px = int(band.sum())
    raw_halo_score = 0.0
    hotspots: list[dict[str, Any]] = []

    if perim_px > 0 and band_px > 0:
        px = f[band]
        st_vals = step_map[band]
        pluma = luma[band]
        pdist = dist_bg[band]
        v = bg_rgb_arr - ink_rgb
        v_n2 = float(np.dot(v, v)) + 1e-6
        t = np.clip(np.dot(px - ink_rgb, v) / v_n2, 0.0, 1.0)
        proj = ink_rgb[None, :] + t[:, None] * v[None, :]
        perp = np.linalg.norm(px - proj, axis=1)
        green_px = px[:, 1] - 0.5 * (px[:, 0] + px[:, 2])
        green_pr = proj[:, 1] - 0.5 * (proj[:, 0] + proj[:, 2])
        sage_ex = green_px - green_pr
        bright_ov = np.maximum(0.0, pluma - max_ref_luma - 8.0)

        sev_sage = np.maximum(0.0, sage_ex - 9.0) / 10.0
        sev_bright = bright_ov / 12.0
        sev_perp = np.maximum(0.0, perp - 22.0) / 16.0
        sev_wide = np.where((st_vals >= 3) & (pluma > 110.0) & (pdist > 15.0), 0.6, 0.0)
        sev = np.maximum.reduce([sev_sage, sev_bright, sev_perp, sev_wide])

        sage_cnt = int(np.sum(sev_sage > 0.0))
        bright_cnt = int(np.sum(sev_bright > 0.0))
        perp_cnt = int(np.sum(sev_perp > 0.0))
        wide_cnt = int(np.sum(sev_wide > 0.0))
        raw_halo_score = float(100.0 * sev.sum() / max(perim_px, 1))

        sev_map = np.zeros((h, w), dtype=np.float32)
        sev_map[band] = sev.astype(np.float32)
        hotspots = find_top_hotspots(sev_map, win=140, stride=32, k=2)

    contour_halo_res = {
        "flagged": False,
        "code": None,
        "raw_halo_score": round(raw_halo_score, 3),
        "halo_score": 0.0,  # populated in calibration pass
        "perim_px": perim_px,
        "band_px": band_px,
        "ink_rgb_median": [round(float(x), 1) for x in ink_rgb],
        "counts": {
            "sage": sage_cnt,
            "bright": bright_cnt,
            "perp": perp_cnt,
            "wide": wide_cnt,
        },
        "hotspots": hotspots,
    }

    # 7. Per-crop style/margin metrics for Check 7
    fg_dark_95 = fg8 & (luma < 95.0)
    fg_non_ink = fg8 & (luma >= 95.0)
    fg_px_count = int(fg8.sum())
    ink_luma_med = round(float(np.median(luma[fg_dark_95])), 2) if np.any(fg_dark_95) else None
    stroke_frac = round(float(int(fg_dark_95.sum()) / max(fg_px_count, 1)), 4)
    fg_sat_med = round(float(np.median(sat[fg_non_ink])), 4) if np.any(fg_non_ink) else 0.0
    bw = subject_bbox_fg8[2] - subject_bbox_fg8[0]
    bh = subject_bbox_fg8[3] - subject_bbox_fg8[1]
    bbox_fill = round(float((bw * bh) / float(w * h)), 4)

    return {
        "crop_id": crop_id,
        "audit_group": audit_group,
        "phase1_status": phase1_status,
        "phase1_tier": phase1_tier,
        "sheet_type": sheet_type,
        "source_sheet": source_sheet,
        "bg_hex": bg_hex_norm,
        "bg_rgb": list(bg_rgb_tuple),
        "exempt_bottom": exempt_bottom,
        "flags": flags,
        "integrity": integrity,
        "border_hex": border_hex_res,
        "edge_clip": edge_clip_res,
        "floating_speck": floating_speck_res,
        "enclosed_pocket": enclosed_pocket_res,
        "contour_halo": contour_halo_res,
        "style_metrics": {
            "dark_ink_luma_median": ink_luma_med,
            "stroke_pixel_fraction": stroke_frac,
            "fg_saturation_median": fg_sat_med,
            "bbox_fill_ratio": bbox_fill,
            "min_margin_px": int(min_margin_px),
            "halo_score": None,  # populated after calibration
        },
    }


def median_iqr(values: list[float]) -> dict[str, float | None]:
    clean = [float(v) for v in values if v is not None]
    if not clean:
        return {"median": None, "iqr": None, "q25": None, "q75": None, "min": None, "max": None}
    arr = np.asarray(clean, dtype=np.float64)
    q25, med, q75 = np.percentile(arr, [25, 50, 75])
    return {
        "median": round(float(med), 4),
        "iqr": round(float(q75 - q25), 4),
        "q25": round(float(q25), 4),
        "q75": round(float(q75), 4),
        "min": round(float(arr.min()), 4),
        "max": round(float(arr.max()), 4),
    }


def peer_mad_stats(values: list[float]) -> tuple[float, float]:
    arr = np.asarray(values, dtype=np.float64)
    med = float(np.median(arr))
    mad = float(np.median(np.abs(arr - med)))
    return med, mad


def mod_z(val: float | None, med: float, mad: float) -> float | None:
    if val is None:
        return None
    denom = 1.4826 * mad
    if denom < 1e-6:
        return 0.0 if abs(val - med) < 1e-6 else None
    return round(float((val - med) / denom), 2)


def compute_sheet_consistency(records: list[dict[str, Any]], halo_hard_thr: float) -> dict[str, Any]:
    by_sheet: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for rec in records:
        by_sheet[rec["source_sheet"]].append(rec)

    sheets_out: list[dict[str, Any]] = []
    for sname in sorted(by_sheet.keys()):
        items = by_sheet[sname]
        stype = items[0]["sheet_type"]
        ink_vals = [x["style_metrics"]["dark_ink_luma_median"] for x in items if x["style_metrics"]["dark_ink_luma_median"] is not None]
        strk_vals = [x["style_metrics"]["stroke_pixel_fraction"] for x in items]
        sat_vals = [x["style_metrics"]["fg_saturation_median"] for x in items]
        fill_vals = [x["style_metrics"]["bbox_fill_ratio"] for x in items]
        marg_vals = [x["style_metrics"]["min_margin_px"] for x in items]
        halo_vals = [x["contour_halo"]["halo_score"] for x in items if x["contour_halo"] is not None]
        sheets_out.append({
            "source_sheet": sname,
            "sheet_type": stype,
            "crop_count": len(items),
            "flagged_crop_count": sum(1 for x in items if x["flags"]),
            "metrics": {
                "dark_ink_luma_median": median_iqr(ink_vals),
                "stroke_pixel_fraction": median_iqr(strk_vals),
                "fg_saturation_median": median_iqr(sat_vals),
                "bbox_fill_ratio": median_iqr(fill_vals),
                "min_margin_px": median_iqr(marg_vals),
                "halo_score": median_iqr(halo_vals),
            },
            "delta_vs_base1": {},
            "mod_z": {},
            "outlier_reasons": [],
            "is_outlier": False,
        })

    base1 = next(s for s in sheets_out if s["source_sheet"] == BASE_SHEET_1)
    iso_sheets = [s for s in sheets_out if s["sheet_type"] != "env_2x2_painted"]
    env_sheets = [s for s in sheets_out if s["sheet_type"] == "env_2x2_painted"]

    iso_ink_med, iso_ink_mad = peer_mad_stats([s["metrics"]["dark_ink_luma_median"]["median"] for s in iso_sheets if s["metrics"]["dark_ink_luma_median"]["median"] is not None])
    iso_strk_med, iso_strk_mad = peer_mad_stats([s["metrics"]["stroke_pixel_fraction"]["median"] for s in iso_sheets])
    iso_sat_med, iso_sat_mad = peer_mad_stats([s["metrics"]["fg_saturation_median"]["median"] for s in iso_sheets])
    iso_halo_med, iso_halo_mad = peer_mad_stats([s["metrics"]["halo_score"]["median"] for s in iso_sheets])

    env_ink_med, env_ink_mad = peer_mad_stats([s["metrics"]["dark_ink_luma_median"]["median"] for s in env_sheets if s["metrics"]["dark_ink_luma_median"]["median"] is not None])
    env_strk_med, env_strk_mad = peer_mad_stats([s["metrics"]["stroke_pixel_fraction"]["median"] for s in env_sheets])
    env_sat_med, env_sat_mad = peer_mad_stats([s["metrics"]["fg_saturation_median"]["median"] for s in env_sheets])

    by_stype: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for s in iso_sheets:
        by_stype[s["sheet_type"]].append(s)
    stype_stats: dict[str, dict[str, tuple[float, float]]] = {}
    for st, slist in by_stype.items():
        stype_stats[st] = {
            "fill": peer_mad_stats([s["metrics"]["bbox_fill_ratio"]["median"] for s in slist]),
            "margin": peer_mad_stats([s["metrics"]["min_margin_px"]["median"] for s in slist]),
        }

    b1_ink = base1["metrics"]["dark_ink_luma_median"]["median"]
    b1_strk = base1["metrics"]["stroke_pixel_fraction"]["median"]
    b1_sat = base1["metrics"]["fg_saturation_median"]["median"]
    b1_fill = base1["metrics"]["bbox_fill_ratio"]["median"]
    b1_marg = base1["metrics"]["min_margin_px"]["median"]
    b1_halo = base1["metrics"]["halo_score"]["median"]

    outliers: list[dict[str, Any]] = []
    for s in sheets_out:
        m = s["metrics"]
        ink = m["dark_ink_luma_median"]["median"]
        strk = m["stroke_pixel_fraction"]["median"]
        sat = m["fg_saturation_median"]["median"]
        fill = m["bbox_fill_ratio"]["median"]
        marg = m["min_margin_px"]["median"]
        halo = m["halo_score"]["median"]

        d_ink = round(ink - b1_ink, 3) if (ink is not None and b1_ink is not None) else None
        d_strk = round(strk - b1_strk, 4) if (strk is not None and b1_strk is not None) else None
        d_sat = round(sat - b1_sat, 4) if (sat is not None and b1_sat is not None) else None
        s["delta_vs_base1"] = {
            "dark_ink_luma_median": d_ink,
            "stroke_pixel_fraction": d_strk,
            "fg_saturation_median": d_sat,
            "bbox_fill_ratio": round(fill - b1_fill, 4) if (fill is not None and b1_fill is not None) else None,
            "min_margin_px": round(marg - b1_marg, 2) if (marg is not None and b1_marg is not None) else None,
            "halo_score": round(halo - b1_halo, 3) if (halo is not None and b1_halo is not None) else None,
        }

        reasons: list[str] = []
        base1_drift_notes: list[str] = []
        if d_ink is not None and abs(d_ink) > 10.0:
            base1_drift_notes.append(f"delta_vs_base1(dark_ink_luma_median)={d_ink}")
        if d_strk is not None and abs(d_strk) > 0.06:
            base1_drift_notes.append(f"delta_vs_base1(stroke_pixel_fraction)={d_strk}")
        if d_sat is not None and abs(d_sat) > 0.14:
            base1_drift_notes.append(f"delta_vs_base1(fg_saturation_median)={d_sat}")

        if s["sheet_type"] == "env_2x2_painted":
            mz = {
                "dark_ink_luma_median": mod_z(ink, env_ink_med, env_ink_mad),
                "stroke_pixel_fraction": mod_z(strk, env_strk_med, env_strk_mad),
                "fg_saturation_median": mod_z(sat, env_sat_med, env_sat_mad),
                "bbox_fill_ratio": None,
                "min_margin_px": None,
                "halo_score": None,
            }
            for k, z in mz.items():
                if z is not None and abs(z) > 3.0:
                    reasons.append(f"peer_env_mod_z({k})={z}")
        else:
            st_fill_med, st_fill_mad = stype_stats[s["sheet_type"]]["fill"]
            st_marg_med, st_marg_mad = stype_stats[s["sheet_type"]]["margin"]
            mz = {
                "dark_ink_luma_median": mod_z(ink, iso_ink_med, iso_ink_mad),
                "stroke_pixel_fraction": mod_z(strk, iso_strk_med, iso_strk_mad),
                "fg_saturation_median": mod_z(sat, iso_sat_med, iso_sat_mad),
                "bbox_fill_ratio": mod_z(fill, st_fill_med, st_fill_mad),
                "min_margin_px": mod_z(marg, st_marg_med, st_marg_mad),
                "halo_score": mod_z(halo, iso_halo_med, iso_halo_mad),
            }
            for k, z in mz.items():
                if z is not None and abs(z) > 3.0:
                    reasons.append(f"mod_z({k})={z}")
            # Extreme drift vs Base Sheet #1 (beyond normal cast palette variation)
            if d_ink is not None and abs(d_ink) > 15.0:
                reasons.append(f"extreme_delta_vs_base1(dark_ink_luma_median)={d_ink}")
            if d_strk is not None and abs(d_strk) > 0.20:
                reasons.append(f"extreme_delta_vs_base1(stroke_pixel_fraction)={d_strk}")
            if d_sat is not None and abs(d_sat) > 0.20:
                reasons.append(f"extreme_delta_vs_base1(fg_saturation_median)={d_sat}")
            if halo is not None and halo >= halo_hard_thr:
                reasons.append(f"median_halo_score({halo})>={halo_hard_thr}")

        s["mod_z"] = mz
        s["base1_drift_notes"] = base1_drift_notes
        s["outlier_reasons"] = reasons
        s["is_outlier"] = len(reasons) > 0
        if s["is_outlier"]:
            outliers.append(s)

    return {
        "base_sheet_1": BASE_SHEET_1,
        "base_sheet_1_metrics": base1["metrics"],
        "peer_medians_isolated": {
            "dark_ink_luma_median": {"med": round(iso_ink_med, 4), "mad": round(iso_ink_mad, 4)},
            "stroke_pixel_fraction": {"med": round(iso_strk_med, 4), "mad": round(iso_strk_mad, 4)},
            "fg_saturation_median": {"med": round(iso_sat_med, 4), "mad": round(iso_sat_mad, 4)},
            "halo_score": {"med": round(iso_halo_med, 4), "mad": round(iso_halo_mad, 4)},
        },
        "peer_medians_env": {
            "dark_ink_luma_median": {"med": round(env_ink_med, 4), "mad": round(env_ink_mad, 4)},
            "stroke_pixel_fraction": {"med": round(env_strk_med, 4), "mad": round(env_strk_mad, 4)},
            "fg_saturation_median": {"med": round(env_sat_med, 4), "mad": round(env_sat_mad, 4)},
        },
        "peer_medians_by_sheet_type_geometry": {
            st: {
                "bbox_fill_ratio": {"med": round(d["fill"][0], 4), "mad": round(d["fill"][1], 4)},
                "min_margin_px": {"med": round(d["margin"][0], 2), "mad": round(d["margin"][1], 2)},
            }
            for st, d in sorted(stype_stats.items())
        },
        "total_sheets": len(sheets_out),
        "outlier_sheet_count": len(outliers),
        "outlier_sheets": [s["source_sheet"] for s in outliers],
        "sheets": sheets_out,
    }


def _short_sheet_name(sname: str) -> str:
    if sname.startswith("Gemini_Generated_Image_"):
        return "gem_" + sname[len("Gemini_Generated_Image_"):-4][:8]
    return Path(sname).stem[:22]


def _draw_flagged_card(
    canvas: Image.Image,
    draw: ImageDraw.ImageDraw,
    rec: dict[str, Any],
    x0: int,
    y0: int,
    card_w: int,
    card_h: int,
    thumb_box: int,
    f_hdr: Any,
    f_sub: Any,
    f_tag: Any,
) -> None:
    hdr_h = 56
    pad = 10
    is_p1 = rec["audit_group"] == "phase1_audited"
    primary_flag = rec["flags"][0] if rec["flags"] else "INTEGRITY"
    outline_col = FLAG_COLORS.get(primary_flag, (239, 68, 68))

    draw.rounded_rectangle([x0, y0, x0 + card_w, y0 + card_h], radius=6, fill=(24, 28, 36), outline=outline_col, width=3)
    draw.rectangle([x0 + 2, y0 + 2, x0 + card_w - 2, y0 + hdr_h], fill=(38, 44, 58))
    grp_tag = "P1-REG" if is_p1 else "P2"
    title = f"[{grp_tag}] {rec['crop_id']}"
    if len(title) > 48:
        title = title[:46] + ".."
    draw.text((x0 + 8, y0 + 7), title, fill=(245, 248, 252), font=f_hdr)
    flag_str = ",".join(rec["flags"])
    bg_lbl = rec["bg_hex"] or "ENV"
    meta_line = f"{flag_str} | {rec['sheet_type']} | {bg_lbl}"
    if len(meta_line) > 56:
        meta_line = meta_line[:54] + ".."
    draw.text((x0 + 8, y0 + 29), meta_line, fill=outline_col, font=f_sub)

    png_path = FINAL_DIR / f"{rec['crop_id']}.png"
    with Image.open(png_path) as im:
        rgb = im.convert("RGB")
        orig_w, orig_h = rgb.size
        scale = min(thumb_box / float(orig_w), thumb_box / float(orig_h))
        nw = max(1, int(round(orig_w * scale)))
        nh = max(1, int(round(orig_h * scale)))
        thumb = rgb.resize((nw, nh), Image.Resampling.LANCZOS)

    tx = x0 + pad + (thumb_box - nw) // 2
    ty = y0 + hdr_h + pad + (thumb_box - nh) // 2
    canvas.paste(thumb, (tx, ty))
    draw.rectangle([tx - 1, ty - 1, tx + nw, ty + nh], outline=(70, 78, 94), width=1)

    def map_box(bx: list[int]) -> tuple[int, int, int, int]:
        return (
            tx + int(round(bx[0] * scale)),
            ty + int(round(bx[1] * scale)),
            tx + max(int(round(bx[0] * scale)) + 6, int(round(bx[2] * scale))),
            ty + max(int(round(bx[1] * scale)) + 6, int(round(bx[3] * scale))),
        )

    # Draw overlays by flag type
    if rec.get("edge_clip") and rec["edge_clip"]["flagged"]:
        ec = FLAG_COLORS["EDGE_CLIP"]
        for edge in rec["edge_clip"]["touching_edges"]:
            if edge == "top":
                draw.rectangle([tx, ty, tx + nw, ty + 6], fill=ec)
            elif edge == "bottom":
                draw.rectangle([tx, ty + nh - 6, tx + nw, ty + nh], fill=ec)
            elif edge == "left":
                draw.rectangle([tx, ty, tx + 6, ty + nh], fill=ec)
            elif edge == "right":
                draw.rectangle([tx + nw - 6, ty, tx + nw, ty + nh], fill=ec)

    if rec.get("floating_speck") and rec["floating_speck"]["flagged"]:
        sc = FLAG_COLORS["FLOATING_SPECK"]
        zone_short = {"near_border": "BDR", "upper_head_zone": "HEAD", "mid_or_lower_body_zone": "BODY"}
        for sp in rec["floating_speck"]["components"][:12]:
            mb = map_box(sp["bbox"])
            draw.rectangle([mb[0] - 2, mb[1] - 2, mb[2] + 2, mb[3] + 2], outline=sc, width=2)
            lbl = f"{zone_short.get(sp['zone'], 'SPK')}:{sp['area']}"
            ly = max(ty + 2, mb[1] - 13)
            draw.text((mb[0], ly), lbl, fill=sc, font=f_tag)

    if rec.get("enclosed_pocket") and rec["enclosed_pocket"]["flagged"]:
        pc = FLAG_COLORS["ENCLOSED_POCKET"]
        for pk in rec["enclosed_pocket"]["pockets"][:10]:
            mb = map_box(pk["bbox"])
            draw.rectangle([mb[0] - 2, mb[1] - 2, mb[2] + 2, mb[3] + 2], outline=pc, width=2)
            tag = "HOLE" if pk["subtype"] == "INTERIOR_KEY_HOLE" else "PKT"
            ly = max(ty + 2, mb[1] - 13)
            draw.text((mb[0], ly), f"{tag}:{pk['area']}", fill=pc, font=f_tag)

    if rec.get("contour_halo") and rec["contour_halo"]["flagged"]:
        hc = FLAG_COLORS["CONTOUR_HALO"]
        for hs in rec["contour_halo"]["hotspots"][:2]:
            mb = map_box(hs["bbox"])
            draw.rectangle(mb, outline=hc, width=2)

    if rec.get("border_hex") and not rec["border_hex"]["ok"]:
        draw.rectangle([tx - 3, ty - 3, tx + nw + 2, ty + nh + 2], outline=FLAG_COLORS["BORDER_HEX"], width=3)

    # Compact footer metric line
    parts: list[str] = []
    if rec.get("edge_clip") and rec["edge_clip"]["flagged"]:
        parts.append(f"EDGE:{','.join(rec['edge_clip']['touching_edges'])}(m={rec['edge_clip']['min_margin_px']})")
    if rec.get("floating_speck") and rec["floating_speck"]["flagged"]:
        sp0 = rec["floating_speck"]["components"][0]
        parts.append(f"SPK:{rec['floating_speck']['count']}(max={sp0['area']}px)")
    if rec.get("enclosed_pocket") and rec["enclosed_pocket"]["flagged"]:
        pk0 = rec["enclosed_pocket"]["pockets"][0]
        parts.append(f"PKT:{rec['enclosed_pocket']['count']}(max={pk0['area']}px)")
    if rec.get("contour_halo") and rec["contour_halo"]["flagged"]:
        parts.append(f"HALO:{rec['contour_halo']['halo_score']:.2f}")
    if rec.get("border_hex") and not rec["border_hex"]["ok"]:
        if rec["sheet_type"] == "env_2x2_painted":
            parts.append(f"ENV_BDR:{len(rec['border_hex']['issues'])}")
        else:
            parts.append(f"BDR_DIFF:{rec['border_hex']['max_border_diff']}")
    if not rec["integrity"]["ok"]:
        parts.append("INTG_FAIL")
    footer = "  |  ".join(parts)
    if len(footer) > 62:
        footer = footer[:60] + ".."
    draw.text((x0 + 8, y0 + hdr_h + pad + thumb_box + 8), footer, fill=(210, 220, 232), font=f_sub)


def render_06a_flagged_sheet(
    records: list[dict[str, Any]],
    halo_hard_thr: float,
    out_path: Path,
) -> tuple[int, int]:
    p2_flagged = [r for r in records if r["audit_group"] == "phase2_unaudited" and r["flags"]]
    p1_flagged = [r for r in records if r["audit_group"] == "phase1_audited" and r["flags"]]
    p2_flagged.sort(key=lambda r: (len(r["flags"]) * -1, r["flags"][0], r["crop_id"]))
    p1_flagged.sort(key=lambda r: (len(r["flags"]) * -1, r["flags"][0], r["crop_id"]))

    cols = 4
    thumb_box = 384
    pad = 16
    card_w = thumb_box + 20
    card_h = 56 + 10 + thumb_box + 34
    top_hdr_h = 104
    sec_hdr_h = 48

    p2_rows = math.ceil(len(p2_flagged) / cols) if p2_flagged else 0
    p1_rows = math.ceil(len(p1_flagged) / cols) if p1_flagged else 0

    cw = pad + cols * (card_w + pad)
    ch = top_hdr_h + pad + sec_hdr_h + pad
    if p2_flagged:
        ch += p2_rows * (card_h + pad)
    else:
        ch += 64 + pad
    ch += sec_hdr_h + pad
    if p1_flagged:
        ch += p1_rows * (card_h + pad)
    else:
        ch += 64 + pad

    assert ch < 60000, f"06a canvas height {ch} exceeds JPEG safety limit!"

    canvas = Image.new("RGB", (cw, ch), (14, 16, 22))
    draw = ImageDraw.Draw(canvas)
    f_title = load_font(28, bold=True)
    f_sub = load_font(16, bold=False)
    f_sec = load_font(20, bold=True)
    f_hdr = load_font(12, bold=True)
    f_csub = load_font(11, bold=False)
    f_tag = load_font(10, bold=True)

    draw.text(
        (pad, 14),
        f"Phase 2 Deterministic Pre-Scan — Flagged Crops (P2={len(p2_flagged)} / 327  |  P1 Reg={len(p1_flagged)} / 73)",
        fill=(242, 245, 250),
        font=f_title,
    )
    draw.text(
        (pad, 54),
        f"Boxes: RED=INTEGRITY/BORDER_HEX   ORANGE=EDGE_CLIP   CYAN=FLOATING_SPECK   MAGENTA=ENCLOSED_POCKET   YELLOW=CONTOUR_HALO (thr>={halo_hard_thr:.2f})",
        fill=(190, 202, 218),
        font=f_sub,
    )

    y = top_hdr_h + pad
    # Section 1: Phase 2 Unaudited
    draw.rectangle([pad, y, cw - pad, y + sec_hdr_h], fill=(32, 42, 58), outline=(96, 165, 250), width=2)
    draw.text((pad + 14, y + 12), f"SECTION 1 — PHASE 2 UNAUDITED FLAGGED CROPS ({len(p2_flagged)} / 327)", fill=(147, 197, 253), font=f_sec)
    y += sec_hdr_h + pad

    if p2_flagged:
        for idx, rec in enumerate(p2_flagged):
            r = idx // cols
            c = idx % cols
            _draw_flagged_card(
                canvas, draw, rec,
                pad + c * (card_w + pad),
                y + r * (card_h + pad),
                card_w, card_h, thumb_box, f_hdr, f_csub, f_tag,
            )
        y += p2_rows * (card_h + pad)
    else:
        draw.rectangle([pad, y, cw - pad, y + 58], fill=(18, 42, 28), outline=(52, 211, 153), width=2)
        draw.text((pad + 16, y + 18), "0 Phase 2 Unaudited Crops Flagged Across Checks 1-6", fill=(110, 231, 183), font=f_sec)
        y += 64 + pad

    # Section 2: Phase 1 Regressions
    sec2_outline = (248, 113, 113) if p1_flagged else (52, 211, 153)
    sec2_fill = (52, 24, 28) if p1_flagged else (18, 42, 28)
    sec2_txt = (254, 202, 202) if p1_flagged else (110, 231, 183)
    draw.rectangle([pad, y, cw - pad, y + sec_hdr_h], fill=sec2_fill, outline=sec2_outline, width=2)
    draw.text((pad + 14, y + 12), f"SECTION 2 — PHASE 1 AUDITED REGRESSIONS ({len(p1_flagged)} / 73)", fill=sec2_txt, font=f_sec)
    y += sec_hdr_h + pad

    if p1_flagged:
        for idx, rec in enumerate(p1_flagged):
            r = idx // cols
            c = idx % cols
            _draw_flagged_card(
                canvas, draw, rec,
                pad + c * (card_w + pad),
                y + r * (card_h + pad),
                card_w, card_h, thumb_box, f_hdr, f_csub, f_tag,
            )
    else:
        draw.rectangle([pad, y, cw - pad, y + 58], fill=(18, 42, 28), outline=(52, 211, 153), width=2)
        draw.text((pad + 16, y + 18), "0 Phase 1 Audited Regressions Detected (73 / 73 Clean)", fill=(110, 231, 183), font=f_sec)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(".jpg.tmp")
    canvas.save(tmp, format="JPEG", quality=92, optimize=True)
    tmp.replace(out_path)
    return cw, ch


def render_06b_top20_halo(
    top20: list[dict[str, Any]],
    halo_hard_thr: float,
    anchor_raw_scores: dict[str, float],
    out_path: Path,
) -> tuple[int, int]:
    cols = 2
    rows = math.ceil(len(top20) / cols)
    pad = 16
    left_box = 320
    zoom_w, zoom_h = 280, 154
    inner_gap = 12
    card_hdr_h = 58
    card_w = 12 + left_box + inner_gap + zoom_w + 12
    card_h = card_hdr_h + 10 + left_box + 12
    top_hdr_h = 98

    cw = pad + cols * (card_w + pad)
    ch = top_hdr_h + pad + rows * (card_h + pad)
    assert ch < 60000, f"06b canvas height {ch} exceeds JPEG safety limit!"

    canvas = Image.new("RGB", (cw, ch), (14, 16, 22))
    draw = ImageDraw.Draw(canvas)
    f_title = load_font(26, bold=True)
    f_sub = load_font(15, bold=False)
    f_hdr = load_font(12, bold=True)
    f_csub = load_font(11, bold=False)
    f_badge = load_font(11, bold=True)

    anc_txt = "  |  ".join(f"{k}={v:.2f}" for k, v in anchor_raw_scores.items())
    draw.text(
        (pad, 14),
        f"Top 20 Highest Contour Halo Scores — Phase 2 Unaudited (Hard Threshold >= {halo_hard_thr:.2f})",
        fill=(242, 245, 250),
        font=f_title,
    )
    draw.text(
        (pad, 52),
        f"2x nearest-neighbor contour callout strips on right  |  Golden Anchor raw scores: {anc_txt} (calibrated halo_score = 0.00)",
        fill=(186, 198, 214),
        font=f_sub,
    )

    for idx, rec in enumerate(top20):
        r = idx // cols
        c = idx % cols
        x0 = pad + c * (card_w + pad)
        y0 = top_hdr_h + pad + r * (card_h + pad)
        ch_data = rec["contour_halo"]
        is_flagged = bool(ch_data["flagged"])
        border_col = (250, 204, 21) if is_flagged else (71, 85, 105)
        badge_bg = (161, 98, 7) if is_flagged else (30, 64, 58)
        badge_txt = "FLAGGED" if is_flagged else "BELOW_THR"
        badge_fg = (254, 249, 195) if is_flagged else (167, 243, 208)

        draw.rounded_rectangle([x0, y0, x0 + card_w, y0 + card_h], radius=6, fill=(24, 28, 36), outline=border_col, width=2)
        draw.rectangle([x0 + 2, y0 + 2, x0 + card_w - 2, y0 + card_hdr_h], fill=(34, 40, 52))

        title = f"#{idx + 1:02d}  {rec['crop_id']}  |  {rec['bg_hex']}"
        if len(title) > 58:
            title = title[:56] + ".."
        draw.text((x0 + 10, y0 + 8), title, fill=(245, 248, 252), font=f_hdr)

        cnt = ch_data["counts"]
        sub = (
            f"score={ch_data['halo_score']:.2f} (raw={ch_data['raw_halo_score']:.2f})  |  "
            f"sheet={_short_sheet_name(rec['source_sheet'])}  |  "
            f"sage={cnt['sage']} br={cnt['bright']} perp={cnt['perp']} wide={cnt['wide']}"
        )
        if len(sub) > 84:
            sub = sub[:82] + ".."
        draw.text((x0 + 10, y0 + 32), sub, fill=(205, 214, 226), font=f_csub)

        # Badge top-right
        bw_badge = 82
        bx_badge = x0 + card_w - bw_badge - 10
        draw.rounded_rectangle([bx_badge, y0 + 6, bx_badge + bw_badge, y0 + 25], radius=4, fill=badge_bg)
        draw.text((bx_badge + 8, y0 + 9), badge_txt, fill=badge_fg, font=f_badge)

        png_path = FINAL_DIR / f"{rec['crop_id']}.png"
        with Image.open(png_path) as im:
            rgb = im.convert("RGB")
            orig_w, orig_h = rgb.size
            thumb = rgb.resize((left_box, left_box), Image.Resampling.LANCZOS)
            lx = x0 + 12
            ly = y0 + card_hdr_h + 10
            canvas.paste(thumb, (lx, ly))
            draw.rectangle([lx - 1, ly - 1, lx + left_box, ly + left_box], outline=(70, 78, 94), width=1)

            hotspots = ch_data.get("hotspots") or []
            if not hotspots:
                hotspots = [{"bbox": [380, 380, 520, 520], "cx": 450, "cy": 450, "severity_sum": 0.0}]
            scale = left_box / float(orig_w)
            zx = lx + left_box + inner_gap
            for hi in range(2):
                hs = hotspots[hi] if hi < len(hotspots) else hotspots[0]
                hb = hs["bbox"]
                draw.rectangle([
                    lx + int(round(hb[0] * scale)),
                    ly + int(round(hb[1] * scale)),
                    lx + int(round(hb[2] * scale)),
                    ly + int(round(hb[3] * scale)),
                ], outline=(250, 204, 21), width=2)
                draw.text((lx + int(round(hb[0] * scale)) + 2, ly + int(round(hb[1] * scale)) + 2), f"H{hi + 1}", fill=(250, 204, 21), font=f_badge)

                # 2x zoom crop centered on hotspot (140x77 -> 280x154 nearest)
                cw_src, ch_src = zoom_w // 2, zoom_h // 2
                sx0 = max(0, min(orig_w - cw_src, int(hs["cx"]) - cw_src // 2))
                sy0 = max(0, min(orig_h - ch_src, int(hs["cy"]) - ch_src // 2))
                patch = rgb.crop((sx0, sy0, sx0 + cw_src, sy0 + ch_src)).resize((zoom_w, zoom_h), Image.Resampling.NEAREST)
                zy = ly + hi * (zoom_h + 12)
                canvas.paste(patch, (zx, zy))
                draw.rectangle([zx - 1, zy - 1, zx + zoom_w, zy + zoom_h], outline=(250, 204, 21) if hi == 0 else (148, 163, 184), width=1)
                draw.rectangle([zx, zy, zx + 118, zy + 18], fill=(14, 16, 22))
                draw.text((zx + 4, zy + 3), f"H{hi + 1} 2x (sev={hs['severity_sum']:.1f})", fill=(250, 204, 21), font=f_csub)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(".jpg.tmp")
    canvas.save(tmp, format="JPEG", quality=92, optimize=True)
    tmp.replace(out_path)
    return cw, ch


def write_markdown_report(audit: dict[str, Any], out_path: Path) -> None:
    s = audit["summary"]
    lines = [
        "# Phase 2 Deterministic Python Pre-Scan Report (400 Active Crops)",
        "",
        f"- **Generated:** `{audit['generated_at']}`",
        f"- **Mode:** Read-only deterministic Python (`PIL` + `numpy`, zero AI vision, zero dataset edits)",
        f"- **Read-Only Guard Passed:** `{audit['read_only_guard']['passed']}`",
        "",
        "## Summary Table",
        "",
        "| Group | Total | Flagged | Spotless | Clean % |",
        "|---|---:|---:|---:|---:|",
        f"| `phase2_unaudited` | {s['phase2_unaudited']['total']} | {s['phase2_unaudited']['flagged']} | {s['phase2_unaudited']['spotless']} | {100.0 * s['phase2_unaudited']['spotless'] / max(1, s['phase2_unaudited']['total']):.2f}% |",
        f"| `phase1_audited` | {s['phase1_audited']['total']} | {s['phase1_audited']['flagged']} | {s['phase1_audited']['spotless']} | {100.0 * s['phase1_audited']['spotless'] / max(1, s['phase1_audited']['total']):.2f}% |",
        f"| **TOTAL** | **{s['overall']['total']}** | **{s['overall']['flagged']}** | **{s['overall']['spotless']}** | **{100.0 * s['overall']['spotless'] / max(1, s['overall']['total']):.2f}%** |",
        "",
        "## Counts per Flag Type",
        "",
        "| Flag Type | `phase2_unaudited` (327) | `phase1_audited` (73) | Total (400) |",
        "|---|---:|---:|---:|",
    ]
    for ft in ("INTEGRITY", "BORDER_HEX", "EDGE_CLIP", "FLOATING_SPECK", "ENCLOSED_POCKET", "CONTOUR_HALO"):
        lines.append(
            f"| `{ft}` | {s['flag_counts_phase2'].get(ft, 0)} | {s['flag_counts_phase1'].get(ft, 0)} | {s['flag_counts_overall'].get(ft, 0)} |"
        )
    hc = audit["halo_calibration"]
    lines.extend([
        "",
        "## Halo Calibration",
        "",
        f"- Golden Anchors raw scores: `{hc['anchor_raw_scores']}` (baseline max = `{hc['anchor_raw_max']}`)",
        f"- Calibrated `halo_score`: median=`{hc['median']}`, IQR=`{hc['iqr']}`, MAD=`{hc['mad']}`, p90=`{hc['p90']}`, p95=`{hc['p95']}`, p99=`{hc['p99']}`, max=`{hc['max']}`",
        f"- Hard outlier threshold: `>= {hc['hard_threshold']}`",
        "",
        "## Check 7 Outlier Sheets",
        "",
        f"- Outlier sheets vs Base Sheet #1 (`{BASE_SHEET_1}`): `{audit['sheet_consistency']['outlier_sheet_count']}` / `{audit['sheet_consistency']['total_sheets']}`",
    ])
    for sh in audit["sheet_consistency"]["sheets"]:
        if sh["is_outlier"]:
            lines.append(f"  - `{sh['source_sheet']}` (`{sh['sheet_type']}`, n={sh['crop_count']}): {', '.join(sh['outlier_reasons'])}")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Read-only deterministic Python pre-scan across all 400 crops.")
    parser.add_argument(
        "--summary-out",
        type=Path,
        default=None,
        help="Optional output path for post-promotion summary JSON (skips overwriting 06a/06b/phase2_prescan_audit.json).",
    )
    args = parser.parse_args()

    t0 = time.time()
    if args.summary_out is None:
        PHASE7_DIR.mkdir(parents=True, exist_ok=True)
        QA_DIR.mkdir(parents=True, exist_ok=True)
    else:
        args.summary_out.parent.mkdir(parents=True, exist_ok=True)

    # Read-only BEFORE snapshot
    snap_before = {
        "lora_dataset_raw": snapshot_dir(RAW_DIR),
        "stage3_processed": snapshot_dir(STAGE3_PNG_DIR),
        "lora_dataset_final": snapshot_dir(FINAL_DIR),
    }

    # Load metadata & state
    dataset_summary = json.loads(DATASET_SUMMARY_PATH.read_text(encoding="utf-8"))
    state = json.loads(STATE_PATH.read_text(encoding="utf-8"))
    state_crops = state["crops"]

    final_pngs = sorted(FINAL_DIR.glob("*.png"))
    assert len(final_pngs) == 400, f"Expected 400 PNGs in {FINAL_DIR}, got {len(final_pngs)}"
    assert dataset_summary["total_crops"] == 400, f"dataset_summary total_crops={dataset_summary['total_crops']}"

    tasks: list[dict[str, Any]] = []
    p1_count = 0
    p1_fixed = 0
    p1_no_action = 0
    p2_count = 0
    iso_count = 0
    env_count = 0
    sheet_set: set[str] = set()

    for p in final_pngs:
        cid = p.stem
        meta_path = STAGE3_META_DIR / f"{cid}.json"
        assert meta_path.is_file(), f"Missing stage3_meta for {cid}"
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        sheet_set.add(meta["source_filename"])
        if meta["sheet_type"] == "env_2x2_painted":
            env_count += 1
        else:
            iso_count += 1
        if cid in state_crops:
            st = state_crops[cid]
            audit_group = "phase1_audited"
            p1_status = st.get("status")
            p1_tier = st.get("tier")
            p1_count += 1
            if p1_status == "NO_ACTION":
                p1_no_action += 1
            else:
                p1_fixed += 1
        else:
            audit_group = "phase2_unaudited"
            p1_status = None
            p1_tier = None
            p2_count += 1
        tasks.append({
            "crop_id": cid,
            "png_path": str(p),
            "meta": meta,
            "audit_group": audit_group,
            "phase1_status": p1_status,
            "phase1_tier": p1_tier,
        })

    assert iso_count == 376 and env_count == 24, f"Unexpected split: iso={iso_count}, env={env_count}"
    assert p1_count == 73 and p1_fixed == 71 and p1_no_action == 2, f"Unexpected P1: {p1_count} ({p1_fixed}/{p1_no_action})"
    assert p2_count == 327, f"Unexpected P2: {p2_count}"
    assert len(sheet_set) == 34, f"Unexpected sheet count: {len(sheet_set)}"

    workers = min(8, os.cpu_count() or 4)
    print(f"[PRESCAN] Scanning 400 crops (376 isolated + 24 env) across {len(sheet_set)} sheets using {workers} workers...")
    with ProcessPoolExecutor(max_workers=workers) as ex:
        records = list(ex.map(analyze_single_crop, tasks, chunksize=8))
    records.sort(key=lambda r: r["crop_id"])
    by_id = {r["crop_id"]: r for r in records}

    # Check 6 Calibration Pass
    anchor_raw_scores = {
        aid: by_id[aid]["contour_halo"]["raw_halo_score"]
        for aid in ANCHOR_IDS
    }
    anchor_raw_max = max(anchor_raw_scores.values())
    cal_scores: list[float] = []
    for rec in records:
        ch = rec["contour_halo"]
        if ch is None:
            continue
        hs = round(max(0.0, ch["raw_halo_score"] - anchor_raw_max), 3)
        ch["halo_score"] = hs
        rec["style_metrics"]["halo_score"] = hs
        cal_scores.append(hs)

    arr_hs = np.asarray(cal_scores, dtype=np.float64)
    hs_med = float(np.median(arr_hs))
    hs_mad = float(np.median(np.abs(arr_hs - hs_med)))
    hs_q25, hs_q75, hs_p90, hs_p95, hs_p99 = [float(x) for x in np.percentile(arr_hs, [25, 75, 90, 95, 99])]
    hard_threshold = round(max(8.0, hs_med + 4.5 * 1.4826 * hs_mad), 3)

    for rec in records:
        ch = rec["contour_halo"]
        if ch is None:
            continue
        if ch["halo_score"] >= hard_threshold:
            ch["flagged"] = True
            ch["code"] = "CONTOUR_HALO_CANDIDATE"
            if "CONTOUR_HALO" not in rec["flags"]:
                rec["flags"].append("CONTOUR_HALO")

    halo_calibration = {
        "anchor_ids": list(ANCHOR_IDS),
        "anchor_raw_scores": anchor_raw_scores,
        "anchor_raw_max": round(anchor_raw_max, 3),
        "anchor_calibrated_scores": {aid: by_id[aid]["contour_halo"]["halo_score"] for aid in ANCHOR_IDS},
        "isolated_count": len(cal_scores),
        "median": round(hs_med, 3),
        "iqr": round(hs_q75 - hs_q25, 3),
        "q25": round(hs_q25, 3),
        "q75": round(hs_q75, 3),
        "mad": round(hs_mad, 3),
        "p90": round(hs_p90, 3),
        "p95": round(hs_p95, 3),
        "p99": round(hs_p99, 3),
        "max": round(float(arr_hs.max()), 3),
        "threshold_formula": "max(8.0, median + 4.5 * 1.4826 * MAD)",
        "hard_threshold": hard_threshold,
        "flagged_count": sum(1 for r in records if "CONTOUR_HALO" in r["flags"]),
        "flagged_phase2_count": sum(1 for r in records if r["audit_group"] == "phase2_unaudited" and "CONTOUR_HALO" in r["flags"]),
        "flagged_phase1_count": sum(1 for r in records if r["audit_group"] == "phase1_audited" and "CONTOUR_HALO" in r["flags"]),
    }

    p2_iso = [r for r in records if r["audit_group"] == "phase2_unaudited" and r["contour_halo"] is not None]
    p2_iso.sort(key=lambda r: (-r["contour_halo"]["halo_score"], -r["contour_halo"]["raw_halo_score"], r["crop_id"]))
    top20_p2_halo = p2_iso[:20]

    # Check 7 Per-Sheet Statistical Consistency
    sheet_consistency = compute_sheet_consistency(records, hard_threshold)

    # Summary counts
    flag_types = ("INTEGRITY", "BORDER_HEX", "EDGE_CLIP", "FLOATING_SPECK", "ENCLOSED_POCKET", "CONTOUR_HALO")
    fc_overall: Counter[str] = Counter()
    fc_p2: Counter[str] = Counter()
    fc_p1: Counter[str] = Counter()
    for r in records:
        for fl in r["flags"]:
            fc_overall[fl] += 1
            if r["audit_group"] == "phase2_unaudited":
                fc_p2[fl] += 1
            else:
                fc_p1[fl] += 1

    p2_flagged_n = sum(1 for r in records if r["audit_group"] == "phase2_unaudited" and r["flags"])
    p1_flagged_n = sum(1 for r in records if r["audit_group"] == "phase1_audited" and r["flags"])
    tot_flagged_n = p2_flagged_n + p1_flagged_n

    # Read-only AFTER snapshot
    snap_after = {
        "lora_dataset_raw": snapshot_dir(RAW_DIR),
        "stage3_processed": snapshot_dir(STAGE3_PNG_DIR),
        "lora_dataset_final": snapshot_dir(FINAL_DIR),
    }
    ro_passed = (snap_before == snap_after)
    assert ro_passed, f"READ-ONLY VIOLATION! before={snap_before} after={snap_after}"

    if args.summary_out is not None:
        comparison: dict[str, Any] = {}
        if OUT_AUDIT_JSON.is_file():
            pre_audit = json.loads(OUT_AUDIT_JSON.read_text(encoding="utf-8"))
            pre_thr = float(pre_audit["halo_calibration"]["hard_threshold"])
            pre_fc = pre_audit["summary"]["flag_counts_overall"]
            post_halo_at_pre_thr = sum(
                1 for r in records if r["contour_halo"] is not None and r["contour_halo"]["halo_score"] >= pre_thr
            )
            post_p2_halo_at_pre_thr = sum(
                1
                for r in records
                if r["audit_group"] == "phase2_unaudited"
                and r["contour_halo"] is not None
                and r["contour_halo"]["halo_score"] >= pre_thr
            )
            post_p1_halo_at_pre_thr = sum(
                1
                for r in records
                if r["audit_group"] == "phase1_audited"
                and r["contour_halo"] is not None
                and r["contour_halo"]["halo_score"] >= pre_thr
            )
            pre_by_id = {r["crop_id"]: r for r in pre_audit["all_crops"]}

            p7_state_path = WORK_DIR / "phase7_micro_fixes" / "state.json"
            p2_promoted_ids: list[str] = []
            if p7_state_path.is_file():
                p7_st = json.loads(p7_state_path.read_text(encoding="utf-8"))
                p2_promoted_ids = sorted(
                    cid for cid, st in p7_st["crops"].items() if st.get("status") == "LOCKED_PASS"
                )

            chibi_name = "Chibi Character Pose Reference Sheet.png"
            pre_chibi = [r for r in pre_audit["all_crops"] if r["source_sheet"] == chibi_name and r["contour_halo"] is not None]
            post_chibi = [r for r in records if r["source_sheet"] == chibi_name and r["contour_halo"] is not None]
            pre_chibi_scores = [r["contour_halo"]["halo_score"] for r in pre_chibi]
            post_chibi_scores = [r["contour_halo"]["halo_score"] for r in post_chibi]

            promoted_pre_flags: Counter[str] = Counter()
            promoted_post_flags: Counter[str] = Counter()
            promoted_post_halo_at_pre_thr = 0
            promoted_halo_deltas: list[float] = []
            promoted_details: list[dict[str, Any]] = []
            for cid in p2_promoted_ids:
                pr = pre_by_id[cid]
                po = by_id[cid]
                for fl in pr["flags"]:
                    promoted_pre_flags[fl] += 1
                for fl in po["flags"]:
                    promoted_post_flags[fl] += 1
                pre_hs = pr["contour_halo"]["halo_score"] if pr["contour_halo"] else None
                post_hs = po["contour_halo"]["halo_score"] if po["contour_halo"] else None
                if post_hs is not None and post_hs >= pre_thr:
                    promoted_post_halo_at_pre_thr += 1
                if pre_hs is not None and post_hs is not None:
                    promoted_halo_deltas.append(round(post_hs - pre_hs, 3))
                promoted_details.append(
                    {
                        "crop_id": cid,
                        "pre_flags": pr["flags"],
                        "post_flags": po["flags"],
                        "pre_halo_score": pre_hs,
                        "post_halo_score": post_hs,
                        "post_halo_ge_pre_thr": (post_hs >= pre_thr) if post_hs is not None else False,
                    }
                )

            comparison = {
                "pre_audit_path": str(OUT_AUDIT_JSON),
                "pre_hard_threshold": pre_thr,
                "post_adaptive_threshold": hard_threshold,
                "flag_counts_overall_pre": pre_fc,
                "flag_counts_overall_post_adaptive": {ft: fc_overall.get(ft, 0) for ft in flag_types},
                "contour_halo_at_pre_threshold": {
                    "threshold": pre_thr,
                    "pre_total": pre_fc.get("CONTOUR_HALO", 0),
                    "post_total": post_halo_at_pre_thr,
                    "post_phase2": post_p2_halo_at_pre_thr,
                    "post_phase1": post_p1_halo_at_pre_thr,
                    "delta_total": post_halo_at_pre_thr - pre_fc.get("CONTOUR_HALO", 0),
                },
                "halo_distribution_pre": {
                    "median": pre_audit["halo_calibration"]["median"],
                    "mad": pre_audit["halo_calibration"]["mad"],
                    "p95": pre_audit["halo_calibration"]["p95"],
                    "p99": pre_audit["halo_calibration"]["p99"],
                    "max": pre_audit["halo_calibration"]["max"],
                },
                "halo_distribution_post": {
                    "median": round(hs_med, 3),
                    "mad": round(hs_mad, 3),
                    "p95": round(hs_p95, 3),
                    "p99": round(hs_p99, 3),
                    "max": round(float(arr_hs.max()), 3),
                },
                "chibi_sheet_comparison": {
                    "source_sheet": chibi_name,
                    "crop_count": len(post_chibi),
                    "pre_median_halo": round(float(np.median(pre_chibi_scores)), 3) if pre_chibi_scores else 0.0,
                    "post_median_halo": round(float(np.median(post_chibi_scores)), 3) if post_chibi_scores else 0.0,
                    "pre_max_halo": round(float(max(pre_chibi_scores)), 3) if pre_chibi_scores else 0.0,
                    "post_max_halo": round(float(max(post_chibi_scores)), 3) if post_chibi_scores else 0.0,
                    "pre_halo_flagged_at_pre_thr": sum(1 for x in pre_chibi_scores if x >= pre_thr),
                    "post_halo_flagged_at_pre_thr": sum(1 for x in post_chibi_scores if x >= pre_thr),
                },
                "promoted_43_summary": {
                    "count": len(p2_promoted_ids),
                    "pre_flag_counts": dict(sorted(promoted_pre_flags.items())),
                    "post_flag_counts_adaptive": dict(sorted(promoted_post_flags.items())),
                    "post_halo_ge_pre_thr_count": promoted_post_halo_at_pre_thr,
                    "median_halo_delta": round(float(np.median(promoted_halo_deltas)), 3) if promoted_halo_deltas else 0.0,
                    "details": promoted_details,
                },
            }

        summary_payload = {
            "generated_at": now_iso(),
            "elapsed_seconds": round(time.time() - t0, 2),
            "mode": "read_only_post_phase2_prescan_summary",
            "read_only_guard": {
                "passed": ro_passed,
                "before": snap_before,
                "after": snap_after,
            },
            "dataset_counts": {
                "total": len(records),
                "isolated_1024": iso_count,
                "env_2x2_painted_1344x768": env_count,
                "phase1_audited": p1_count,
                "phase1_fixed": p1_fixed,
                "phase1_no_action": p1_no_action,
                "phase2_unaudited": p2_count,
                "active_raw_sheets": len(sheet_set),
            },
            "summary": {
                "overall": {"total": 400, "flagged": tot_flagged_n, "spotless": 400 - tot_flagged_n},
                "phase2_unaudited": {"total": 327, "flagged": p2_flagged_n, "spotless": 327 - p2_flagged_n},
                "phase1_audited": {"total": 73, "flagged": p1_flagged_n, "spotless": 73 - p1_flagged_n},
                "flag_counts_overall": {ft: fc_overall.get(ft, 0) for ft in flag_types},
                "flag_counts_phase2": {ft: fc_p2.get(ft, 0) for ft in flag_types},
                "flag_counts_phase1": {ft: fc_p1.get(ft, 0) for ft in flag_types},
            },
            "halo_calibration": halo_calibration,
            "sheet_consistency_summary": {
                "total_sheets": sheet_consistency["total_sheets"],
                "outlier_sheet_count": sheet_consistency["outlier_sheet_count"],
                "outlier_sheets": sheet_consistency["outlier_sheets"],
            },
            "pre_vs_post_phase2_comparison": comparison,
            "flagged_crop_ids": [r["crop_id"] for r in records if r["flags"]],
            "flagged_details": [
                {
                    "crop_id": r["crop_id"],
                    "source_sheet": r["source_sheet"],
                    "audit_group": r["audit_group"],
                    "flags": r["flags"],
                    "halo_score": r["contour_halo"]["halo_score"] if r["contour_halo"] else None,
                    "speck_count": r["floating_specks"]["count"] if r.get("floating_specks") else 0,
                    "pocket_count": r["enclosed_pockets"]["count"] if r.get("enclosed_pockets") else 0,
                }
                for r in records
                if r["flags"]
            ],
        }
        write_json_atomic(args.summary_out, summary_payload)
        print(f"[PRESCAN POST-SUMMARY] DONE in {summary_payload['elapsed_seconds']:.2f}s | READ-ONLY GUARD: {'PASS' if ro_passed else 'FAIL'}")
        print(f"[PRESCAN POST-SUMMARY] Overall (adaptive thr={hard_threshold:.3f}): {tot_flagged_n} flagged / {400 - tot_flagged_n} spotless")
        print("[PRESCAN POST-SUMMARY] Flag counts (P2 / P1 / TOT):")
        for ft in flag_types:
            print(f"  {ft:16s}: {fc_p2.get(ft, 0):3d} / {fc_p1.get(ft, 0):3d} / {fc_overall.get(ft, 0):3d}")
        if comparison:
            ch = comparison["contour_halo_at_pre_threshold"]
            cs = comparison["chibi_sheet_comparison"]
            pr = comparison["promoted_43_summary"]
            print(f"[PRESCAN POST-SUMMARY] CONTOUR_HALO @ pre_thr={ch['threshold']:.3f}: {ch['pre_total']} -> {ch['post_total']} (delta={ch['delta_total']})")
            print(f"[PRESCAN POST-SUMMARY] Chibi sheet halo: median {cs['pre_median_halo']} -> {cs['post_median_halo']} | max {cs['pre_max_halo']} -> {cs['post_max_halo']} | >=pre_thr {cs['pre_halo_flagged_at_pre_thr']} -> {cs['post_halo_flagged_at_pre_thr']}")
            print(f"[PRESCAN POST-SUMMARY] Promoted 43: pre_flags={pr['pre_flag_counts']} -> post_flags_adaptive={pr['post_flag_counts_adaptive']} | post_halo>=pre_thr={pr['post_halo_ge_pre_thr_count']} | median_halo_delta={pr['median_halo_delta']}")
        print(f"[PRESCAN POST-SUMMARY] Outlier sheets: {sheet_consistency['outlier_sheet_count']} / {sheet_consistency['total_sheets']}: {sheet_consistency['outlier_sheets']}")
        print(f"[PRESCAN POST-SUMMARY] Wrote -> {args.summary_out}")
        return 0

    # Render contact sheets
    size_06a = render_06a_flagged_sheet(records, hard_threshold, OUT_FLAGGED_JPG)
    size_06b = render_06b_top20_halo(top20_p2_halo, hard_threshold, anchor_raw_scores, OUT_TOP20_HALO_JPG)

    audit = {
        "generated_at": now_iso(),
        "elapsed_seconds": round(time.time() - t0, 2),
        "mode": "read_only_deterministic_python_pil_numpy",
        "read_only_guard": {
            "passed": ro_passed,
            "before": snap_before,
            "after": snap_after,
        },
        "dataset_counts": {
            "total": len(records),
            "isolated_1024": iso_count,
            "env_2x2_painted_1344x768": env_count,
            "phase1_audited": p1_count,
            "phase1_fixed": p1_fixed,
            "phase1_no_action": p1_no_action,
            "phase2_unaudited": p2_count,
            "active_raw_sheets": len(sheet_set),
        },
        "summary": {
            "overall": {"total": 400, "flagged": tot_flagged_n, "spotless": 400 - tot_flagged_n},
            "phase2_unaudited": {"total": 327, "flagged": p2_flagged_n, "spotless": 327 - p2_flagged_n},
            "phase1_audited": {"total": 73, "flagged": p1_flagged_n, "spotless": 73 - p1_flagged_n},
            "flag_counts_overall": {ft: fc_overall.get(ft, 0) for ft in flag_types},
            "flag_counts_phase2": {ft: fc_p2.get(ft, 0) for ft in flag_types},
            "flag_counts_phase1": {ft: fc_p1.get(ft, 0) for ft in flag_types},
        },
        "halo_calibration": halo_calibration,
        "top20_phase2_halo_outliers": [
            {
                "rank": idx + 1,
                "crop_id": r["crop_id"],
                "source_sheet": r["source_sheet"],
                "sheet_type": r["sheet_type"],
                "bg_hex": r["bg_hex"],
                "halo_score": r["contour_halo"]["halo_score"],
                "raw_halo_score": r["contour_halo"]["raw_halo_score"],
                "flagged": r["contour_halo"]["flagged"],
                "counts": r["contour_halo"]["counts"],
                "hotspots": r["contour_halo"]["hotspots"],
            }
            for idx, r in enumerate(top20_p2_halo)
        ],
        "sheet_consistency": sheet_consistency,
        "outputs": {
            "audit_json": str(OUT_AUDIT_JSON),
            "flagged_contact_sheet_jpg": str(OUT_FLAGGED_JPG),
            "flagged_contact_sheet_size": list(size_06a),
            "top20_halo_contact_sheet_jpg": str(OUT_TOP20_HALO_JPG),
            "top20_halo_contact_sheet_size": list(size_06b),
            "per_sheet_consistency_json": str(OUT_SHEET_JSON),
            "halo_calibration_json": str(OUT_HALO_JSON),
            "prescan_report_md": str(OUT_REPORT_MD),
        },
        "flagged_crops": [r for r in records if r["flags"]],
        "all_crops": records,
    }

    write_json_atomic(OUT_SHEET_JSON, sheet_consistency)
    write_json_atomic(OUT_HALO_JSON, halo_calibration)
    write_json_atomic(OUT_AUDIT_JSON, audit)
    write_markdown_report(audit, OUT_REPORT_MD)

    print(f"[PRESCAN] DONE in {audit['elapsed_seconds']:.2f}s  |  READ-ONLY GUARD: {'PASS' if ro_passed else 'FAIL'}")
    print(f"[PRESCAN] Overall: {tot_flagged_n} flagged / {400 - tot_flagged_n} spotless (400 total)")
    print(f"[PRESCAN] Phase 2 Unaudited: {p2_flagged_n} flagged / {327 - p2_flagged_n} spotless (327 total)")
    print(f"[PRESCAN] Phase 1 Audited:   {p1_flagged_n} flagged / {73 - p1_flagged_n} spotless (73 total)")
    print(f"[PRESCAN] Flag counts (P2 / P1 / TOT):")
    for ft in flag_types:
        print(f"  {ft:16s}: {fc_p2.get(ft, 0):3d} / {fc_p1.get(ft, 0):3d} / {fc_overall.get(ft, 0):3d}")
    print(f"[PRESCAN] Halo calibration: anchors={anchor_raw_scores}, median={hs_med:.3f}, mad={hs_mad:.3f}, p95={hs_p95:.3f}, max={float(arr_hs.max()):.3f}, hard_thr={hard_threshold:.3f}")
    print(f"[PRESCAN] Outlier sheets: {sheet_consistency['outlier_sheet_count']} / {sheet_consistency['total_sheets']}: {sheet_consistency['outlier_sheets']}")
    print(f"[PRESCAN] Wrote 06a {size_06a[0]}x{size_06a[1]} -> {OUT_FLAGGED_JPG}")
    print(f"[PRESCAN] Wrote 06b {size_06b[0]}x{size_06b[1]} -> {OUT_TOP20_HALO_JPG}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
