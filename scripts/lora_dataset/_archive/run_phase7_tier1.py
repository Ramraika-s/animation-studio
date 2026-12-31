"""Phase 7 Tier 1: Deterministic surgical cleanup for all 27 confirmed Tier 1 crops.

Uses Python 3.12+ stdlib + Pillow + numpy only (zero OpenCV, zero GPU, zero Nano Banana).
Reads from shows/_forges/lora_dataset_final/ (read-only) and writes ONLY into
shows/_forges/lora_dataset_work/phase7_micro_fixes/{normalized,verify_strips}/.

Also provides shared `render_phase7_verify_artifacts()` used by run_phase7_tier2.py.
"""

from __future__ import annotations

import json
import sys
from collections import deque
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import (
    FINAL_DIR,
    STAGE3_META_DIR,
    hex_to_rgb,
    load_font,
    load_golden_anchor_path,
    make_diff_heatmap,
    now_iso,
    save_clean_rgb_png_pil,
)
from prepare_stage5_batches import scan_png_forbidden_chunks, write_json_atomic

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
WORK_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work"
PHASE7_DIR = WORK_DIR / "phase7_micro_fixes"
TRIAGE_PATH = PHASE7_DIR / "audit" / "phase2_micro_triage.json"
TIER1_DIR = PHASE7_DIR / "tier1_hex"
NORMALIZED_DIR = PHASE7_DIR / "normalized"
VERIFY_STRIPS_DIR = PHASE7_DIR / "verify_strips"

CHIBI_DEFRINGE_IDS = {
    "chibi_character_pose_reference_sheet__p04_back",
    "chibi_character_pose_reference_sheet__p04_front",
    "chibi_character_pose_reference_sheet__p06_back",
    "chibi_character_pose_reference_sheet__p07_back",
    "chibi_character_pose_reference_sheet__p07_front",
    "chibi_character_pose_reference_sheet__p12_back",
    "chibi_character_pose_reference_sheet__p14_back",
    "chibi_character_pose_reference_sheet__p14_front",
}

GEMINI_HALO_IDS = {
    "gemini_50787af514e8d87b__p14_back",
    "gemini_86a4902bf674d565__p06_back",
    "gemini_86a4902bf674d565__p12_front",
    "gemini_9a6fa7b886a98b27__p14_back",
    "gemini_c7b1f407ee2b7804__p02_back",
    "gemini_c7b1f407ee2b7804__p02_front",
    "gemini_d795b56b9988ce89__p02_front",
    "gemini_d795b56b9988ce89__p12_back",
    "gemini_d795b56b9988ce89__p12_front",
}


def dilate8(m: np.ndarray, steps: int = 1) -> np.ndarray:
    out = m.copy()
    for _ in range(steps):
        p = np.pad(out, 1, mode="constant", constant_values=False)
        out = (
            p[:-2, :-2] | p[:-2, 1:-1] | p[:-2, 2:]
            | p[1:-1, :-2] | p[1:-1, 1:-1] | p[1:-1, 2:]
            | p[2:, :-2] | p[2:, 1:-1] | p[2:, 2:]
        )
    return out


def exterior_bg_mask(arr: np.ndarray, bg_rgb: tuple[int, int, int], tol: int = 3, anchored_bottom: bool = False) -> np.ndarray:
    h, w, _ = arr.shape
    bg = np.asarray(bg_rgb, dtype=np.int16)
    is_bg = np.max(np.abs(arr.astype(np.int16) - bg[None, None, :]), axis=2) <= tol
    # Fast vectorized scanline? Keep simple BFS starting on borders (fast on sparse-fg 1024x1024 via PIL? No, numpy run-length!).
    pad = np.pad(is_bg.astype(np.int8), ((0, 0), (1, 1)), mode="constant", constant_values=0)
    diff = np.diff(pad, axis=1)
    ry_s, rx_s = np.where(diff == 1)
    _, rx_e = np.where(diff == -1)
    n = len(ry_s)
    if n == 0:
        return np.zeros((h, w), dtype=bool)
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
    ry_l = ry_s.tolist()
    rs_l = rx_s.tolist()
    re_l = rx_e.tolist()
    while i < n:
        r = ry_l[i]
        j = i
        while j < n and ry_l[j] == r:
            j += 1
        row_ranges[r] = (i, j)
        i = j
    for r in range(1, h):
        pr, cr = row_ranges[r - 1], row_ranges[r]
        if pr is None or cr is None:
            continue
        pi, ci = pr[0], cr[0]
        while pi < pr[1] and ci < cr[1]:
            if rs_l[pi] < re_l[ci] and rs_l[ci] < re_l[pi]:
                union(pi, ci)
            if re_l[pi] < re_l[ci]:
                pi += 1
            else:
                ci += 1
    border_roots: set[int] = set()
    for k in range(n):
        r, s, e = ry_l[k], rs_l[k], re_l[k]
        if r == 0 or s == 0 or e == w or ((not anchored_bottom) and r == h - 1):
            border_roots.add(find(k))
    mask = np.zeros((h, w), dtype=bool)
    for k in range(n):
        if find(k) in border_roots:
            mask[ry_l[k], rs_l[k]:re_l[k]] = True
    return mask


def run_phase7_objective_checks(crop_id: str, before_path: Path, after_path: Path) -> dict[str, Any]:
    meta = json.loads((STAGE3_META_DIR / f"{crop_id}.json").read_text(encoding="utf-8"))
    exp_w, exp_h = int(meta["output_width"]), int(meta["output_height"])
    bg_hex = meta.get("bg_hex")
    exempt_bottom = meta.get("sheet_type") == "grid_3x2_framing"
    chunks = scan_png_forbidden_chunks(after_path)
    with Image.open(after_path) as im_a:
        im_mode = im_a.mode
        w, h = im_a.size
        info_keys = sorted(im_a.info.keys())
        after_arr = np.asarray(im_a, dtype=np.uint8)
    with Image.open(before_path) as im_b:
        before_arr = np.asarray(im_b.convert("RGB"), dtype=np.uint8)

    res_ok = (w == exp_w and h == exp_h and im_mode == "RGB")
    max_border_diff = 0
    if bg_hex and meta.get("sheet_type") != "env_2x2_painted":
        target = np.asarray(hex_to_rgb(bg_hex), dtype=np.int16)
        strips = [after_arr[0, :, :], after_arr[:, 0, :], after_arr[:, -1, :]]
        if not exempt_bottom:
            strips.append(after_arr[-1, :, :])
        max_border_diff = max(int(np.max(np.abs(s.astype(np.int16) - target[None, :]))) for s in strips)
    border_ok = (max_border_diff == 0)

    delta = np.max(np.abs(after_arr.astype(np.int16) - before_arr.astype(np.int16)), axis=2)
    diff_gt6 = round(100.0 * float((delta > 6).mean()), 3)
    diff_gt0 = round(100.0 * float((delta > 0).mean()), 3)
    passed = res_ok and len(chunks) == 0 and len(info_keys) == 0 and border_ok
    return {
        "passed": passed,
        "resolution": f"{w}x{h}",
        "mode": im_mode,
        "forbidden_chunks": chunks,
        "pil_info_keys": info_keys,
        "bg_hex": bg_hex,
        "exempt_bottom": exempt_bottom,
        "max_border_diff": max_border_diff,
        "border_ok": border_ok,
        "diff_pct_gt6": diff_gt6,
        "diff_pct_gt0": diff_gt0,
    }


def render_phase7_verify_artifacts(
    crop_id: str,
    tier_label: str,
    round_num: int,
    defect_boxes: list[list[int]],
    before_path: Path | None = None,
    after_path: Path | None = None,
) -> tuple[Path, Path, dict[str, Any]]:
    """Render both 4-panel strip (_rN.jpg) and 4x zoomed BEFORE|AFTER|DIFF_x4 callout (_rN_zoom.png)."""
    meta = json.loads((STAGE3_META_DIR / f"{crop_id}.json").read_text(encoding="utf-8"))
    bp = before_path or (FINAL_DIR / f"{crop_id}.png")
    ap = after_path or (NORMALIZED_DIR / f"{crop_id}.png")
    anchor_p = load_golden_anchor_path(meta["sheet_type"])
    obj = run_phase7_objective_checks(crop_id, bp, ap)

    with Image.open(bp) as im_b:
        b_arr = np.asarray(im_b.convert("RGB"), dtype=np.uint8)
    with Image.open(ap) as im_a:
        a_arr = np.asarray(im_a.convert("RGB"), dtype=np.uint8)
    with Image.open(anchor_p) as im_g:
        g_rgb = im_g.convert("RGB")
    diff_arr = make_diff_heatmap(b_arr, a_arr, amp=4.0)

    # 1. Standard 4-panel strip
    panels = [
        ("BEFORE (final)", Image.fromarray(b_arr, mode="RGB")),
        (f"AFTER ({tier_label} R{round_num})", Image.fromarray(a_arr, mode="RGB")),
        ("PIXEL DIFF (x4 amplified)", Image.fromarray(diff_arr, mode="RGB")),
        (f"GOLDEN ANCHOR ({anchor_p.stem})", g_rgb),
    ]
    pw, ph = 512, 512
    pad, hdr_h, lbl_h = 14, 58, 28
    cw = pad + 4 * (pw + pad)
    ch = hdr_h + lbl_h + ph + pad
    canvas = Image.new("RGB", (cw, ch), (15, 17, 22))
    draw = ImageDraw.Draw(canvas)
    f_hdr = load_font(17, bold=True)
    f_lbl = load_font(13, bold=True)
    scol = (56, 211, 108) if obj["passed"] else (248, 113, 113)
    hdr = (
        f"{crop_id}  |  {tier_label} R{round_num}  |  {obj['resolution']} {obj['mode']}  |  "
        f"CHUNKS={len(obj['forbidden_chunks'])}  INFO={len(obj['pil_info_keys'])}  |  "
        f"BORDER={obj['max_border_diff']}  |  DIFF6={obj['diff_pct_gt6']:.2f}%  |  BG={obj['bg_hex']}"
    )
    draw.rectangle([0, 0, cw, hdr_h - 4], fill=(24, 28, 36))
    draw.text((pad, 16), hdr, fill=scol, font=f_hdr)
    for i, (lbl, im) in enumerate(panels):
        x0 = pad + i * (pw + pad)
        draw.text((x0, hdr_h + 5), lbl, fill=(215, 222, 232), font=f_lbl)
        canvas.paste(im.resize((pw, ph), Image.Resampling.LANCZOS), (x0, hdr_h + lbl_h))
        draw.rectangle([x0 - 1, hdr_h + lbl_h - 1, x0 + pw, hdr_h + lbl_h + ph], outline=(60, 68, 84))

    VERIFY_STRIPS_DIR.mkdir(parents=True, exist_ok=True)
    strip_p = VERIFY_STRIPS_DIR / f"{crop_id}_r{round_num}.jpg"
    tmp = strip_p.with_suffix(".jpg.tmp")
    canvas.save(tmp, format="JPEG", quality=92, optimize=True)
    tmp.replace(strip_p)

    # 2. Zoomed BEFORE | AFTER | DIFF_x4 callout (up to 3 bboxes)
    boxes = defect_boxes[:3] if defect_boxes else [[256, 256, 768, 768]]
    h_img, w_img, _ = b_arr.shape
    tw, th = 280, 280
    z_hdr_h = 44
    row_h = th + 28
    z_cw = pad + 3 * (tw + pad)
    z_ch = z_hdr_h + pad + len(boxes) * (row_h + pad)
    z_canvas = Image.new("RGB", (z_cw, z_ch), (15, 17, 22))
    z_draw = ImageDraw.Draw(z_canvas)
    z_draw.rectangle([0, 0, z_cw, z_hdr_h - 2], fill=(24, 28, 36))
    z_draw.text((pad, 12), f"{crop_id}  |  {tier_label} R{round_num}  |  ZOOMED BEFORE / AFTER / DIFFx4", fill=scol, font=load_font(14, bold=True))

    b_im = Image.fromarray(b_arr, mode="RGB")
    a_im = Image.fromarray(a_arr, mode="RGB")
    d_im = Image.fromarray(diff_arr, mode="RGB")
    for ri, bx in enumerate(boxes):
        x0, y0, x1, y1 = [int(v) for v in bx]
        cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
        span = max(x1 - x0, y1 - y0)
        if span <= 40:
            src_sz = 70  # 4x
        elif span <= 140:
            src_sz = max(70, min(160, int(span * 1.35)))
        else:
            src_sz = min(560, int(span * 1.15))
        sx0 = max(0, min(w_img - src_sz, cx - src_sz // 2))
        sy0 = max(0, min(h_img - src_sz, cy - src_sz // 2))
        sx1, sy1 = sx0 + src_sz, sy0 + src_sz
        zf = tw / float(src_sz)
        ry = z_hdr_h + pad + ri * (row_h + pad)
        z_draw.text((pad, ry + 3), f"ROI {ri + 1}: {bx}  (scale={zf:.1f}x NEAREST)", fill=(205, 215, 230), font=f_lbl)
        for ci, (cname, src_im) in enumerate((("BEFORE", b_im), ("AFTER", a_im), ("DIFFx4", d_im))):
            px_x = pad + ci * (tw + pad)
            py_y = ry + 24
            patch = src_im.crop((sx0, sy0, sx1, sy1)).resize((tw, th), Image.Resampling.NEAREST)
            z_canvas.paste(patch, (px_x, py_y))
            z_draw.rectangle([px_x - 1, py_y - 1, px_x + tw, py_y + th], outline=(70, 78, 94))
            z_draw.rectangle([px_x, py_y, px_x + 62, py_y + 18], fill=(14, 16, 22))
            z_draw.text((px_x + 4, py_y + 3), cname, fill=(250, 204, 21), font=load_font(11, bold=True))

    zoom_p = VERIFY_STRIPS_DIR / f"{crop_id}_r{round_num}_zoom.png"
    tmp_z = zoom_p.with_suffix(".png.tmp")
    z_canvas.save(tmp_z, format="PNG", pnginfo=None, compress_level=6)
    tmp_z.replace(zoom_p)
    return strip_p, zoom_p, obj


def clear_exact_roi(arr: np.ndarray, box: tuple[int, int, int, int], bg_rgb: tuple[int, int, int], pred_fn) -> tuple[np.ndarray, int]:
    out = arr.copy()
    x0, y0, x1, y1 = box
    roi = out[y0:y1, x0:x1].astype(np.float32)
    mask = pred_fn(roi)
    out[y0:y1, x0:x1][mask] = np.asarray(bg_rgb, dtype=np.uint8)
    return out, int(mask.sum())


def clear_sage_pocket_with_aa(arr: np.ndarray, box: tuple[int, int, int, int], bg_rgb: tuple[int, int, int]) -> tuple[np.ndarray, int]:
    x0, y0, x1, y1 = box
    out = arr.copy()
    roi = out[y0:y1, x0:x1].astype(np.float32)
    r, g, b = roi[..., 0], roi[..., 1], roi[..., 2]
    luma = 0.299 * r + 0.587 * g + 0.114 * b
    bg_f = np.asarray(bg_rgb, dtype=np.float32)
    dist = np.linalg.norm(roi - bg_f[None, None, :], axis=2)
    core = (dist > 3.0) & (luma > 55.0) & (g - r >= 6.0) & (g >= b - 1.0)
    aa_cand = (dist > 3.0) & (luma > 58.0) & (g >= r + 1.0) & (g >= b - 3.0)
    grown = core.copy()
    for _ in range(2):
        nbr = dilate8(grown, 1) & (~grown) & aa_cand
        if not np.any(nbr):
            break
        grown |= nbr
    out[y0:y1, x0:x1][grown] = np.asarray(bg_rgb, dtype=np.uint8)
    return out, int(grown.sum())


def despill_outer_contour(
    arr: np.ndarray,
    bg_rgb: tuple[int, int, int],
    bg_hex: str,
    strength: str = "gemini",
) -> tuple[np.ndarray, int]:
    """Deterministically remove exterior olive/sage cutout halo strictly outside dark ink contour."""
    out = arr.copy()
    bg_u8 = np.asarray(bg_rgb, dtype=np.uint8)
    bg_f = np.asarray(bg_rgb, dtype=np.float32)
    bg_luma = float(0.299 * bg_f[0] + 0.587 * bg_f[1] + 0.114 * bg_f[2])
    bg_gex = float(bg_f[1] - 0.5 * (bg_f[0] + bg_f[2]))
    total_mod = 0

    if strength == "chibi":
        steps = 6
        ink_wall_luma = 82.0
        sage_ex_thr = 3.0
        haze_luma_min = 84.0
        choke_steps = 2
    elif strength == "gemini_strong":
        steps = 5
        ink_wall_luma = 78.0
        sage_ex_thr = 3.5
        haze_luma_min = 80.0
        choke_steps = 2
    else:  # "gemini" mild/standard
        steps = 4
        ink_wall_luma = 75.0
        sage_ex_thr = 4.5
        haze_luma_min = 82.0
        choke_steps = 1

    # Pass 1: Erase green-contaminated soft outer rim pixels progressively from exterior bg inward.
    for st in range(steps):
        ext = exterior_bg_mask(out, bg_rgb, tol=3, anchored_bottom=False)
        ring = (~ext) & dilate8(ext, 1)
        if not np.any(ring):
            break
        px = out[ring].astype(np.float32)
        r, g, b = px[:, 0], px[:, 1], px[:, 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        # Linear blend green index expected for pixel at this luminance
        t = np.clip((luma - 40.0) / max(1.0, bg_luma - 40.0), 0.0, 1.0)
        exp_gex = t * bg_gex
        px_gex = g - 0.5 * (r + b)
        sage_ex = px_gex - exp_gex

        dist_bg = np.linalg.norm(px - bg_f[None, :], axis=1)
        # On cream/grey bg, green-dominant mid-tone pixels outside dark ink are pure raw-sage halo.
        is_sage_rim = (luma > ink_wall_luma) & ((sage_ex >= sage_ex_thr) | ((g > r + 2.0) & (g > b + 2.0)))
        # Wide soft outer transition haze near bg (only first choke_steps passes)
        is_soft_haze = (st < choke_steps) & (luma > haze_luma_min) & (dist_bg < (135.0 if strength == "chibi" else 95.0)) & (sage_ex >= 1.0)
        if strength == "chibi" and st < 2:
            # Also trim blurred outer brownish-olive glow well away from solid ink core
            is_soft_haze |= (luma > 105.0) & (dist_bg < 155.0)
        erase = is_sage_rim | is_soft_haze

        # Neutralize dark olive-tinted ink boundary pixels without thinning the silhouette
        dark_olive = (luma <= ink_wall_luma) & (luma > 12.0) & ((g - r >= 3.0) & (g - b >= 2.0))

        ry, rx = np.where(ring)
        if np.any(erase):
            out[ry[erase], rx[erase]] = bg_u8
            total_mod += int(erase.sum())
        if np.any(dark_olive):
            dy, dx = ry[dark_olive], rx[dark_olive]
            # Clamp green down to max(R, B) slightly pulled toward warm neutral ink
            rn = out[dy, dx, 0].astype(np.float32)
            bn = out[dy, dx, 2].astype(np.float32)
            gn_new = np.clip(0.5 * (rn + bn), 0, 255).astype(np.uint8)
            out[dy, dx, 1] = np.minimum(out[dy, dx, 1], gn_new)
            total_mod += int(dark_olive.sum())
        if not np.any(erase) and not np.any(dark_olive):
            break

    # Pass 2: Neutralize any remaining subtle olive tint inside the immediate 1-2px AA transition band
    # by projecting excess green straight onto the neutral [ink, bg] blend (preserves smooth AA without jagging).
    ext2 = exterior_bg_mask(out, bg_rgb, tol=2, anchored_bottom=False)
    band2 = (~ext2) & dilate8(ext2, 2)
    if np.any(band2):
        px = out[band2].astype(np.float32)
        r, g, b = px[:, 0], px[:, 1], px[:, 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        t = np.clip((luma - 40.0) / max(1.0, bg_luma - 40.0), 0.0, 1.0)
        exp_gex = t * bg_gex
        px_gex = g - 0.5 * (r + b)
        ex = px_gex - exp_gex
        # Only pull down green excess (never touch warm skin/reds/blues where G <= max(R,B))
        fix = (ex > 2.0) & (luma > 35.0)
        if np.any(fix):
            by, bx = np.where(band2)
            fy, fx = by[fix], bx[fix]
            g_fix = np.clip(0.5 * (r[fix] + b[fix]) + exp_gex[fix], 0, 255).astype(np.uint8)
            out[fy, fx, 1] = np.minimum(out[fy, fx, 1], g_fix)
            total_mod += int(fix.sum())

    return out, total_mod


def clamp_bright_ringing_halo(arr: np.ndarray, bg_rgb: tuple[int, int, int]) -> tuple[np.ndarray, int]:
    """Remove white sharpening ringing halo in the 1-4px exterior band outside dark ink."""
    out = arr.copy()
    bg_u8 = np.asarray(bg_rgb, dtype=np.uint8)
    bg_f = np.asarray(bg_rgb, dtype=np.float32)
    bg_luma = float(0.299 * bg_f[0] + 0.587 * bg_f[1] + 0.114 * bg_f[2])
    total = 0
    for _ in range(4):
        ext = exterior_bg_mask(out, bg_rgb, tol=3, anchored_bottom=False)
        ring = (~ext) & dilate8(ext, 1)
        if not np.any(ring):
            break
        px = out[ring].astype(np.float32)
        luma = 0.299 * px[:, 0] + 0.587 * px[:, 1] + 0.114 * px[:, 2]
        dist_bg = np.linalg.norm(px - bg_f[None, :], axis=1)
        # Bright white overshoot ring OR tiny ringing undershoot pixel just brighter than 180 near bg
        bright_ov = (luma > bg_luma + 3.0) | ((dist_bg < 28.0) & (luma > bg_luma - 18.0))
        ry, rx = np.where(ring)
        if not np.any(bright_ov):
            break
        out[ry[bright_ov], rx[bright_ov]] = bg_u8
        total += int(bright_ov.sum())
    # Also replace any isolated bright overshoot pixels up to 4px from exterior bg
    ext_f = exterior_bg_mask(out, bg_rgb, tol=2, anchored_bottom=False)
    band = (~ext_f) & dilate8(ext_f, 4)
    if np.any(band):
        px = out[band].astype(np.float32)
        luma = 0.299 * px[:, 0] + 0.587 * px[:, 1] + 0.114 * px[:, 2]
        by, bx = np.where(band)
        ov = luma > bg_luma + 4.0
        if np.any(ov):
            out[by[ov], bx[ov]] = bg_u8
            total += int(ov.sum())
    return out, total


def apply_tier1_fix(crop_id: str, arr: np.ndarray, bg_rgb: tuple[int, int, int], bg_hex: str) -> tuple[np.ndarray, int]:
    bg_f = np.asarray(bg_rgb, dtype=np.float32)

    if crop_id == "gemini_6e37143653102b6c__r1_c01":
        # Stray crossbar speck [542,887,556,897] + residual ground-shadow blotches/crumbs in [620,740,830,830]
        # Strictly outside closed dark ink desk/leg contour (shadow is greenish-grey, lower luma than bg or close to bg).
        out, n1 = clear_exact_roi(arr, (542, 887, 556, 897), bg_rgb, lambda roi: np.max(np.abs(roi - bg_f), axis=2) > 2)
        # In [615,738,835,835], protect warm brown wooden desk/legs (R > G) and dark ink (luma < 65).
        out, n2 = clear_exact_roi(
            out, (615, 738, 835, 835), bg_rgb,
            lambda roi: (
                (np.linalg.norm(roi - bg_f, axis=2) > 2)
                & (0.299 * roi[..., 0] + 0.587 * roi[..., 1] + 0.114 * roi[..., 2] > 62.0)
                & (roi[..., 1] >= roi[..., 0] + 4.0)
                & (roi[..., 1] >= roi[..., 2] + 2.0)
            ),
        )
        # Also remove any detached non-primary small crumbs in [615,738,835,835] surrounded by bg
        return out, n1 + n2

    if crop_id == "gemini_6e37143653102b6c__r1_c02":
        out, n1 = clear_exact_roi(arr, (202, 785, 212, 795), bg_rgb, lambda roi: np.max(np.abs(roi - bg_f), axis=2) > 2)
        out, n2 = clear_exact_roi(out, (429, 887, 438, 894), bg_rgb, lambda roi: np.max(np.abs(roi - bg_f), axis=2) > 2)
        return out, n1 + n2

    if crop_id == "gemini_6e37143653102b6c__r2_c03":
        # Residual shadow crumbs & hairline rim in [440,790,502,822] strictly outside sandal/leg ink outlines
        # Sandals/legs are dark brown/skin (R > G); residual sage shadow is cool/green-grey (G >= R + 2, luma > 68).
        out, n = clear_exact_roi(
            arr, (440, 790, 502, 822), bg_rgb,
            lambda roi: (
                (np.linalg.norm(roi - bg_f, axis=2) > 2)
                & (0.299 * roi[..., 0] + 0.587 * roi[..., 1] + 0.114 * roi[..., 2] > 68.0)
                & (roi[..., 1] >= roi[..., 0] + 2.0)
            ),
        )
        return out, n

    if crop_id == "chibi_character_pose_reference_sheet__p08_back":
        # Leaked horizontal height-chart grid line [670,512,772,530] strictly outside right shoulder outline
        # Protect shoulder ink (keep left of x=673 untouched if connected).
        out, n = clear_exact_roi(arr, (672, 510, 774, 536), bg_rgb, lambda roi: np.max(np.abs(roi - bg_f), axis=2) > 2)
        return out, n

    if crop_id == "gemini_2fe14637b908bca4__r1_c01":
        # Clear shattered grey-green ground-shadow confetti and hairline rings outside crocodile closed dark ink contour
        # Only erase components/pixels strictly disconnected from the crocodile OR low-sat grey-green shadow outside dark ink.
        out = arr.copy()
        x0, y0, x1, y1 = 115, 548, 852, 684
        # First compute 8-connected components on whole image (excluding shadow tolerance dist>4)
        # Keep the largest component (crocodile) completely untouched, erase all detached confetti in ROI!
        diff_all = np.max(np.abs(out.astype(np.int16) - np.asarray(bg_rgb, dtype=np.int16)), axis=2) > 6
        # Fast scanline CC? Simply use ROI + global border-safe check:
        # Actually, shadow confetti is cool grey-green (G >= R - 3, low sat, NOT bright green crocodile skin which has high G-R & G-B).
        # Let's check exact HSV saturation + luminance AND keep crocodile pixels completely safe!
        ext = exterior_bg_mask(out, bg_rgb, tol=5, anchored_bottom=False)
        # Step 1: label connected components of (~ext) -> keep ONLY main crocodile (largest component)!
        fg = ~ext
        h, w = fg.shape
        pad = np.pad(fg.astype(np.int8), ((0, 0), (1, 1)), mode="constant", constant_values=0)
        df = np.diff(pad, axis=1)
        ry_s, rx_s = np.where(df == 1)
        _, rx_e = np.where(df == -1)
        n = len(ry_s)
        parent = list(range(n))

        def find(a: int) -> int:
            while parent[a] != a:
                parent[a] = parent[parent[a]]
                a = parent[a]
            return a

        def union(a: int, b: int) -> None:
            ra, rb = find(a), find(b)
            if ra != rb:
                parent[max(ra, rb)] = min(ra, rb)

        rr: list[tuple[int, int] | None] = [None] * h
        ry_l, rs_l, re_l = ry_s.tolist(), rx_s.tolist(), rx_e.tolist()
        i = 0
        while i < n:
            r = ry_l[i]
            j = i
            while j < n and ry_l[j] == r:
                j += 1
            rr[r] = (i, j)
            i = j
        for r in range(1, h):
            pr, cr = rr[r - 1], rr[r]
            if pr is None or cr is None:
                continue
            pi, ci = pr[0], cr[0]
            while pi < pr[1] and ci < cr[1]:
                if rs_l[pi] <= re_l[ci] and rs_l[ci] <= re_l[pi]:
                    union(pi, ci)
                if re_l[pi] < re_l[ci]:
                    pi += 1
                else:
                    ci += 1
        areas: dict[int, int] = {}
        for k in range(n):
            rt = find(k)
            areas[rt] = areas.get(rt, 0) + (re_l[k] - rs_l[k])
        main_rt = max(areas, key=areas.get)
        main_mask = np.zeros((h, w), dtype=bool)
        for k in range(n):
            if find(k) == main_rt:
                main_mask[ry_l[k], rs_l[k]:re_l[k]] = True
        # Erase ALL detached components inside ROI (keep 2px AA safety buffer around main crocodile)
        prot = dilate8(main_mask, 2)
        roi_erase = np.zeros((h, w), dtype=bool)
        roi_erase[y0:y1, x0:x1] = (~prot[y0:y1, x0:x1]) & (diff_all[y0:y1, x0:x1])
        out[roi_erase] = np.asarray(bg_rgb, dtype=np.uint8)
        n_er = int(roi_erase.sum())
        # Also remove attached faint pale grey-green shadow rim hugging outside the bottom of crocodile (luma > 130, low sat, G>=R-4)
        for _ in range(8):
            e2 = exterior_bg_mask(out, bg_rgb, tol=4, anchored_bottom=False)
            ring = (~e2) & dilate8(e2, 1)
            roi_m = np.zeros((h, w), dtype=bool)
            roi_m[y0:y1, x0:x1] = True
            ring &= roi_m
            if not np.any(ring):
                break
            px = out[ring].astype(np.float32)
            r_, g_, b_ = px[:, 0], px[:, 1], px[:, 2]
            lu = 0.299 * r_ + 0.587 * g_ + 0.114 * b_
            mc = np.max(px, axis=1)
            mn = np.min(px, axis=1)
            sat = (mc - mn) / np.maximum(mc, 1.0)
            sh = (lu > 118.0) & (sat < 0.20) & (g_ >= r_ - 3.0)
            ry_, rx_ = np.where(ring)
            if not np.any(sh):
                break
            out[ry_[sh], rx_[sh]] = np.asarray(bg_rgb, dtype=np.uint8)
            n_er += int(sh.sum())
        return out, n_er

    if crop_id == "gemini_50787af514e8d87b__p11_back":
        return clear_exact_roi(arr, (730, 235, 758, 263), bg_rgb, lambda roi: np.max(np.abs(roi - bg_f), axis=2) > 2)

    if crop_id == "gemini_c2ad618b20781dc7__r1_c03":
        out, n1 = clear_exact_roi(arr, (366, 215, 383, 232), bg_rgb, lambda roi: np.max(np.abs(roi - bg_f), axis=2) > 2)
        out, n2 = clear_exact_roi(out, (609, 172, 616, 179), bg_rgb, lambda roi: np.max(np.abs(roi - bg_f), axis=2) > 2)
        return out, n1 + n2

    if crop_id == "gemini_bead73d88f86a989__r1_c05":
        return clear_sage_pocket_with_aa(arr, (608, 540, 623, 556), bg_rgb)

    if crop_id == "gemini_c7b1f407ee2b7804__p14_back":
        return clear_sage_pocket_with_aa(arr, (755, 783, 773, 802), bg_rgb)

    if crop_id == "gemini_86a4902bf674d565__p09_back":
        return clamp_bright_ringing_halo(arr, bg_rgb)

    if crop_id in CHIBI_DEFRINGE_IDS:
        return despill_outer_contour(arr, bg_rgb, bg_hex, strength="chibi")

    if crop_id == "gemini_86a4902bf674d565__p12_front":
        out, n1 = clear_sage_pocket_with_aa(arr, (538, 608, 554, 632), bg_rgb)
        out, n2 = clear_sage_pocket_with_aa(out, (538, 403, 590, 444), bg_rgb)
        out, n3 = despill_outer_contour(out, bg_rgb, bg_hex, strength="gemini_strong")
        return out, n1 + n2 + n3

    if crop_id == "gemini_d795b56b9988ce89__p12_front":
        out, n1 = clear_sage_pocket_with_aa(arr, (545, 623, 580, 644), bg_rgb)
        out, n2 = despill_outer_contour(out, bg_rgb, bg_hex, strength="gemini")
        return out, n1 + n2

    if crop_id in GEMINI_HALO_IDS:
        strength = "gemini_strong" if crop_id == "gemini_9a6fa7b886a98b27__p14_back" else "gemini"
        return despill_outer_contour(arr, bg_rgb, bg_hex, strength=strength)

    raise ValueError(f"No Tier 1 rule for {crop_id}")


def main() -> int:
    TIER1_DIR.mkdir(parents=True, exist_ok=True)
    NORMALIZED_DIR.mkdir(parents=True, exist_ok=True)
    VERIFY_STRIPS_DIR.mkdir(parents=True, exist_ok=True)

    triage = json.loads(TRIAGE_PATH.read_text(encoding="utf-8"))
    t1_items = [it for it in triage["items"] if it["verdict"] == "TIER1_DETERMINISTIC_HEX"]
    print(f"=== Phase 7 Tier 1: Deterministic Cleanup ({len(t1_items)} crops) ===")

    manifest_rows: list[dict[str, Any]] = []
    for it in t1_items:
        cid = it["crop_id"]
        meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
        bg_hex = meta["bg_hex"]
        bg_rgb = hex_to_rgb(bg_hex)
        src_p = FINAL_DIR / f"{cid}.png"
        out_p = NORMALIZED_DIR / f"{cid}.png"
        with Image.open(src_p) as im:
            arr = np.asarray(im.convert("RGB"), dtype=np.uint8)

        cleaned, n_mod = apply_tier1_fix(cid, arr, bg_rgb, bg_hex)
        save_clean_rgb_png_pil(out_p, cleaned)
        strip_p, zoom_p, obj = render_phase7_verify_artifacts(
            cid, "TIER1", 1, it.get("defect_boxes") or [], before_path=src_p, after_path=out_p
        )
        assert obj["passed"], f"Objective checks failed on {cid}: {obj}"
        print(
            f"  [T1 OK] {cid:48s} | mod={n_mod:6d}px | diff6={obj['diff_pct_gt6']:5.2f}% | "
            f"bdr={obj['max_border_diff']} chk={len(obj['forbidden_chunks'])} info={len(obj['pil_info_keys'])}"
        )
        manifest_rows.append({
            "crop_id": cid,
            "audit_group": it["audit_group"],
            "bg_hex": bg_hex,
            "modified_px": n_mod,
            "before_path": str(src_p),
            "after_path": str(out_p),
            "strip_path": str(strip_p),
            "zoom_path": str(zoom_p),
            "objective_checks": obj,
        })

    write_json_atomic(TIER1_DIR / "tier1_manifest.json", {"generated_at": now_iso(), "count": len(manifest_rows), "items": manifest_rows})
    print(f"[TIER1 COMPLETE] {len(manifest_rows)} crops -> {TIER1_DIR / 'tier1_manifest.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
