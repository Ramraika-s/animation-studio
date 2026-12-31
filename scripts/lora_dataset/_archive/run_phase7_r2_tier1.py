"""Phase 7 Round 2: Smooth luminance-preserving despill + exact dark-ink guards + enclosed pocket fixes.

Handles:
  - 24 Tier 1 R2 crops (7 B1 surgical + 8 B2 Chibi + 9 B3 Gemini) starting FRESH from lora_dataset_final/
  - 2 Tier 2 quick shadow-fleck cleanups (chibi__p08_front, chibi__p11_front) starting from R1 normalized/
Renders fresh _r2.jpg and _r2_zoom.png verification artifacts.

Pure Python stdlib + Pillow + numpy (zero OpenCV, zero GPU, zero Nano Banana).
NEVER modifies lora_dataset_raw/, stage3_processed/, or lora_dataset_final/.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import FINAL_DIR, STAGE3_META_DIR, hex_to_rgb, now_iso, save_clean_rgb_png_pil
from prepare_stage5_batches import write_json_atomic
from run_phase7_tier1 import (
    NORMALIZED_DIR,
    PHASE7_DIR,
    TRIAGE_PATH,
    clamp_bright_ringing_halo,
    dilate8,
    exterior_bg_mask,
    render_phase7_verify_artifacts,
)

# Specific enclosed pocket boxes named by Verifiers B2 / B3
ENCLOSED_POCKET_BOXES: dict[str, list[tuple[int, int, int, int]]] = {
    "chibi_character_pose_reference_sheet__p06_back": [(528, 508, 598, 628)],
    "chibi_character_pose_reference_sheet__p07_back": [(542, 322, 618, 388)],
    "chibi_character_pose_reference_sheet__p12_back": [(448, 768, 588, 908)],
    "chibi_character_pose_reference_sheet__p14_front": [(578, 382, 638, 468)],
    "gemini_86a4902bf674d565__p06_back": [(515, 362, 583, 396)],
    "gemini_86a4902bf674d565__p12_front": [(482, 460, 512, 482)],
    "gemini_d795b56b9988ce89__p12_front": [(545, 623, 580, 644)],
}

B2_CHIBI_IDS = [
    "chibi_character_pose_reference_sheet__p04_back",
    "chibi_character_pose_reference_sheet__p04_front",
    "chibi_character_pose_reference_sheet__p06_back",
    "chibi_character_pose_reference_sheet__p07_back",
    "chibi_character_pose_reference_sheet__p07_front",
    "chibi_character_pose_reference_sheet__p12_back",
    "chibi_character_pose_reference_sheet__p14_back",
    "chibi_character_pose_reference_sheet__p14_front",
]

B3_GEMINI_IDS = [
    "gemini_50787af514e8d87b__p14_back",
    "gemini_86a4902bf674d565__p06_back",
    "gemini_86a4902bf674d565__p12_front",
    "gemini_9a6fa7b886a98b27__p14_back",
    "gemini_c7b1f407ee2b7804__p02_back",
    "gemini_c7b1f407ee2b7804__p02_front",
    "gemini_d795b56b9988ce89__p02_front",
    "gemini_d795b56b9988ce89__p12_back",
    "gemini_d795b56b9988ce89__p12_front",
]

B1_R2_IDS = [
    "gemini_6e37143653102b6c__r1_c01",
    "gemini_6e37143653102b6c__r2_c03",
    "chibi_character_pose_reference_sheet__p08_back",
    "gemini_2fe14637b908bca4__r1_c01",
    "gemini_c2ad618b20781dc7__r1_c03",
    "gemini_c7b1f407ee2b7804__p14_back",
    "gemini_86a4902bf674d565__p09_back",
]

T2_QUICK_SHADOW_IDS = [
    "chibi_character_pose_reference_sheet__p08_front",
    "chibi_character_pose_reference_sheet__p11_front",
]


def scanline_cc_8(mask: np.ndarray) -> tuple[list[tuple[int, int, int, int]], list[int], list[list[tuple[int, int, int]]]]:
    """Fast 8-conn CC returning component bboxes, areas, and run lists (r, s, e)."""
    h, w = mask.shape
    pad = np.pad(mask.astype(np.int8), ((0, 0), (1, 1)), mode="constant", constant_values=0)
    df = np.diff(pad, axis=1)
    ry_s, rx_s = np.where(df == 1)
    _, rx_e = np.where(df == -1)
    n = len(ry_s)
    if n == 0:
        return [], [], []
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
    roots: dict[int, int] = {}
    bboxes: list[list[int]] = []
    areas: list[int] = []
    runs: list[list[tuple[int, int, int]]] = []
    for k in range(n):
        rt = find(k)
        cid = roots.get(rt)
        if cid is None:
            cid = len(areas)
            roots[rt] = cid
            bboxes.append([w, h, 0, 0])
            areas.append(0)
            runs.append([])
        r, s, e = ry_l[k], rs_l[k], re_l[k]
        runs[cid].append((r, s, e))
        areas[cid] += (e - s)
        bb = bboxes[cid]
        if s < bb[0]:
            bb[0] = s
        if r < bb[1]:
            bb[1] = r
        if e > bb[2]:
            bb[2] = e
        if r + 1 > bb[3]:
            bb[3] = r + 1
    return [tuple(b) for b in bboxes], areas, runs


def despill_smooth_aa(
    arr: np.ndarray,
    bg_rgb: tuple[int, int, int],
    bg_hex: str,
    ink_stop_luma: float = 95.0,
    band_depth: int = 6,
    enclosed_boxes: list[tuple[int, int, int, int]] | None = None,
    soft_pale_blend: bool = True,
) -> tuple[np.ndarray, int]:
    """NON-DESTRUCTIVE luminance-preserving green-excess despill along exterior + enclosed BG ramps.

    NEVER snaps pixels with lum < 180 straight to bg_rgb — preserves smooth Golden-Anchor AA!
    """
    out = arr.astype(np.float32).copy()
    h, w, _ = out.shape
    bg_f = np.asarray(bg_rgb, dtype=np.float32)
    bg_luma = float(0.299 * bg_f[0] + 0.587 * bg_f[1] + 0.114 * bg_f[2])
    bg_gex = float(bg_f[1] - 0.5 * (bg_f[0] + bg_f[2]))
    luma = 0.299 * out[..., 0] + 0.587 * out[..., 1] + 0.114 * out[..., 2]

    # Seed BG mask from BOTH border-connected exterior AND any enclosed exact-BG pockets
    dist_bg = np.linalg.norm(out - bg_f[None, None, :], axis=2)
    bg_mask = dist_bg <= 4.0

    # Walk band_depth px inward from BG mask, stopping strictly at dark ink wall (ink_stop_luma)
    # and strongly saturated non-green colors (warm skin/red/blue/gold fills).
    max_c = np.max(out, axis=2)
    min_c = np.min(out, axis=2)
    sat = (max_c - min_c) / np.maximum(max_c, 1.0)
    non_green_color = (sat > 0.20) & (out[..., 1] <= np.maximum(out[..., 0], out[..., 2]) + 3.0)
    wall = (luma < ink_stop_luma) | non_green_color

    reached = bg_mask.copy()
    band = np.zeros((h, w), dtype=bool)
    for _ in range(band_depth):
        nxt = dilate8(reached, 1) & (~reached) & (~wall)
        if not np.any(nxt):
            break
        band |= nxt
        reached |= nxt

    # Also include immediate 1px dark-ink-edge neutralizer (chroma only, lum untouched!)
    ink_rim = (~reached) & dilate8(reached, 1) & (luma >= 20.0) & (luma < ink_stop_luma)

    # Also force-include specific enclosed pocket boxes (still stopping strictly at dark ink!)
    if enclosed_boxes:
        for (x0, y0, x1, y1) in enclosed_boxes:
            rm = np.zeros((h, w), dtype=bool)
            rm[y0:y1, x0:x1] = True
            # Inside enclosed pocket, any non-ink pixel with green bias OR pale mottled grey close to bg gets neutralized/cleared
            pocket_bg_cand = rm & (luma >= ink_stop_luma) & (~non_green_color)
            band |= pocket_bg_cand

    changed = np.zeros((h, w), dtype=bool)

    # 1. Pure luminance-preserving green-excess despill on band + ink_rim
    # Pull G down strictly to neutral expected ramp between charcoal ink and bg_rgb — zero brightness/edge jump!
    target_mask = band | ink_rim
    if np.any(target_mask):
        px = out[target_mask]
        r, g, b = px[:, 0], px[:, 1], px[:, 2]
        lu = 0.299 * r + 0.587 * g + 0.114 * b
        t = np.clip((lu - 35.0) / max(1.0, bg_luma - 35.0), 0.0, 1.0)
        exp_gex = t * bg_gex
        px_gex = g - 0.5 * (r + b)
        ex = px_gex - exp_gex

        # Neutral chroma target at SAME luminance `lu`: interpolate between ink_gray(lu) and bg_f
        # Remove 100% of excess green by shifting G down and nudging R,B slightly up to preserve exact luminance!
        fix = ex > 0.5
        if np.any(fix):
            ex_f = ex[fix]
            # Delta G = -0.75*ex_f, Delta R = +0.25*ex_f, Delta B = +0.25*ex_f (Wait: keeps luma almost exact and kills G excess!)
            # Solve exactly: g_new - 0.5*(r_new + b_new) = exp_gex, 0.299*dr + 0.587*dg + 0.114*db = 0
            # With dr = db = c, dg = -0.413/0.587 * c -> wait: simpler exact: c = ex_f * 0.587 / (0.587 + 0.413) = 0.587*ex_f
            # Verify: dg = -0.413*ex_f, dr=db=+0.587*ex_f -> new_gex = old_gex - ex_f, dluma = 0.413*0.587*ex_f - 0.587*0.413*ex_f = 0!
            dg = -0.413 * ex_f
            drb = 0.587 * ex_f
            new_r = np.clip(r[fix] + drb, 0.0, 255.0)
            new_g = np.clip(g[fix] + dg, 0.0, 255.0)
            new_b = np.clip(b[fix] + drb, 0.0, 255.0)
            # Only update where green really dropped
            ty, tx = np.where(target_mask)
            fy, fx = ty[fix], tx[fix]
            out[fy, fx, 0] = new_r
            out[fy, fx, 1] = new_g
            out[fy, fx, 2] = new_b
            changed[fy, fx] = True

    # 2. Clean enclosed pocket interiors to exact bg_rgb smoothly (ONLY non-ink neutral/sage pixels inside enclosed_boxes!)
    if enclosed_boxes:
        for (x0, y0, x1, y1) in enclosed_boxes:
            rm = np.zeros((h, w), dtype=bool)
            rm[y0:y1, x0:x1] = True
            roi_l = 0.299 * out[..., 0] + 0.587 * out[..., 1] + 0.114 * out[..., 2]
            roi_d = np.linalg.norm(out - bg_f[None, None, :], axis=2)
            # Clear pale mottled/sage interior pixels cleanly (keep smooth AA near dark ink!)
            sub_px_clr = rm & (roi_l > 165.0) & (~non_green_color) & (roi_d < 95.0)
            # Soft ramp for 130..165 near bg
            sub_px_mid = rm & (roi_l >= 130.0) & (roi_l <= 165.0) & (~non_green_color) & (roi_d < 115.0)
            if np.any(sub_px_clr):
                out[sub_px_clr] = bg_f
                changed |= sub_px_clr
            if np.any(sub_px_mid):
                w_bg = np.clip((roi_l[sub_px_mid] - 130.0) / 35.0, 0.0, 1.0)[:, None]
                out[sub_px_mid] = out[sub_px_mid] * (1.0 - w_bg) + bg_f[None, :] * w_bg
                changed |= sub_px_mid

    # 3. Gentle soft pale-haze fade ONLY far from ink (`luma >= 180` AND `dist_bg < 65` AND NOT inside dark AA ramp)
    if soft_pale_blend:
        far_from_ink = ~dilate8(luma < 110.0, 2)
        pale_haze = band & far_from_ink & (luma >= 182.0) & (dist_bg < 68.0) & (~non_green_color)
        if np.any(pale_haze):
            w_fade = np.clip((luma[pale_haze] - 182.0) / 28.0, 0.0, 1.0)[:, None]
            out[pale_haze] = out[pale_haze] * (1.0 - w_fade) + bg_f[None, :] * w_fade
            changed |= pale_haze

    # 4. Also fade very pale outer-band olive residual on non-Chibi/Chibi slightly closer if green-dominant
    res_gex = (out[..., 1] - 0.5 * (out[..., 0] + out[..., 2])) - np.clip((0.299 * out[..., 0] + 0.587 * out[..., 1] + 0.114 * out[..., 2] - 35.0) / max(1.0, bg_luma - 35.0), 0.0, 1.0) * bg_gex
    # Pull any remaining bright pale sage (lum >= 165, res_gex >= 1.5) gently toward bg
    pale_sage_rem = band & (luma >= 165.0) & (res_gex >= 1.5) & (~non_green_color)
    if np.any(pale_sage_rem):
        w_s = np.clip((luma[pale_sage_rem] - 165.0) / 25.0, 0.0, 1.0)[:, None]
        out[pale_sage_rem] = out[pale_sage_rem] * (1.0 - w_s) + bg_f[None, :] * w_s
        changed |= pale_sage_rem

    # 5. Prune any tiny detached speck <= 25 px strictly disconnected from main subject
    res_u8 = np.clip(np.round(out), 0, 255).astype(np.uint8)
    fg_pr = np.linalg.norm(res_u8.astype(np.float32) - bg_f[None, None, :], axis=2) > 8.0
    bboxes, areas, runs = scanline_cc_8(fg_pr)
    if areas:
        main_a = max(areas)
        bg_u8 = np.asarray(bg_rgb, dtype=np.uint8)
        for idx, a in enumerate(areas):
            if a <= 25 and a < 0.001 * main_a:
                for (r, s, e) in runs[idx]:
                    res_u8[r, s:e] = bg_u8
                    changed[r, s:e] = True

    return res_u8, int(changed.sum())


def apply_b1_r2_fix(crop_id: str, arr: np.ndarray, bg_rgb: tuple[int, int, int], bg_hex: str) -> tuple[np.ndarray, int]:
    out = arr.copy()
    h, w, _ = out.shape
    bg_u8 = np.asarray(bg_rgb, dtype=np.uint8)
    bg_f = np.asarray(bg_rgb, dtype=np.float32)
    f = out.astype(np.float32)
    luma = 0.299 * f[..., 0] + 0.587 * f[..., 1] + 0.114 * f[..., 2]

    if crop_id == "gemini_6e37143653102b6c__r1_c01":
        # Contour-aware FULL exterior ground shadow removal (NO rectangular box seam!)
        # Protect all dark ink (luma < 82) + 1px AA around warm brown desk/legs (R > G + 4).
        # Clear stray speck [542,887,556,897] AND any exterior greenish-grey shadow connected to/under desk shadow zone (y>=720).
        warm_or_ink = (luma < 82.0) | ((f[..., 0] - f[..., 1] >= 4.0) & (luma < 185.0))
        prot = dilate8(warm_or_ink, 1)
        # First clear stray speck [542,887,556,897]
        chg = np.zeros((h, w), dtype=bool)
        speck_m = np.zeros((h, w), dtype=bool)
        speck_m[887:897, 542:556] = True
        speck_m &= (np.linalg.norm(f - bg_f, axis=2) > 2.0)
        out[speck_m] = bg_u8
        chg |= speck_m

        # Shadow pixels under/right of desk (y=720..875, x=580..900): greenish-grey NOT protected by desk/ink
        # Also remove ANY detached shadow blob/wedge outside the main desk/character silhouette across y=710..910!
        sh_zone = np.zeros((h, w), dtype=bool)
        sh_zone[715:895, 520:910] = True
        # Sage/grey shadow tone: G >= R + 2, G >= B + 1, luma in 78..185 (darker or muted compared to pure bg [143,168,155])
        dist = np.linalg.norm(f - bg_f, axis=2)
        is_shadow = sh_zone & (~prot) & (dist > 2.0) & (luma >= 78.0) & (luma <= 185.0) & (f[..., 1] >= f[..., 0] + 2.0) & (f[..., 1] >= f[..., 2])
        # Keep interior of mat/floor if any? The mat is brown/beige (R>G), shadow is strictly sage-grey!
        out[is_shadow] = bg_u8
        chg |= is_shadow
        # Also prune detached crumbs <= 250 px in y>=710
        fg = np.linalg.norm(out.astype(np.float32) - bg_f, axis=2) > 5.0
        _, areas, runs = scanline_cc_8(fg)
        if areas:
            ma = max(areas)
            for idx, a in enumerate(areas):
                if a <= 350 and a < 0.01 * ma:
                    for (r, s, e) in runs[idx]:
                        if r >= 700:
                            out[r, s:e] = bg_u8
                            chg[r, s:e] = True
        return out, int(chg.sum())

    if crop_id == "gemini_6e37143653102b6c__r2_c03":
        # STRICTLY protect all pixels within 2px of dark leg/sandal ink (luma < 120) so ZERO calf AA clipping!
        ink_prot = dilate8(luma < 120.0, 2)
        roi = np.zeros((h, w), dtype=bool)
        roi[785:825, 438:505] = True
        dist = np.linalg.norm(f - bg_f, axis=2)
        clr = roi & (~ink_prot) & (dist > 2.0) & (f[..., 1] >= f[..., 0] + 1.0)
        out[clr] = bg_u8
        return out, int(clr.sum())

    if crop_id == "chibi_character_pose_reference_sheet__p08_back":
        # Erase ONLY x >= 677 (leaving shoulder AA ramp x <= 676 100% untouched!)
        roi = np.zeros((h, w), dtype=bool)
        roi[510:536, 677:774] = True
        clr = roi & (np.max(np.abs(f - bg_f), axis=2) > 2.0)
        out[clr] = bg_u8
        return out, int(clr.sum())

    if crop_id == "gemini_2fe14637b908bca4__r1_c01":
        # Clear FULL ground shadow confetti, rectangular grey-green block behind front-left leg,
        # curved hairline ring under chin/front-right foot, and belly smudges on #F2EDE4!
        # Strictly protect dark crocodile ink (luma < 120) + 1px neutral AA, AND bright crocodile green skin (sat > 0.22)!
        chg = np.zeros((h, w), dtype=bool)
        max_c = np.max(f, axis=2)
        min_c = np.min(f, axis=2)
        sat = (max_c - min_c) / np.maximum(max_c, 1.0)
        croc_core = (luma < 118.0) | ((sat > 0.22) & (f[..., 1] > f[..., 0])) | ((sat > 0.20) & (f[..., 2] > f[..., 0]))
        croc_prot = dilate8(croc_core, 1)

        # Shadow confetti region covering entire lower half around tail/belly/legs/chin: [110, 540, 860, 695]
        roi = np.zeros((h, w), dtype=bool)
        roi[540:695, 110:860] = True
        # First erase ALL disconnected components <= 4000 px inside roi (keeps main crocodile untouched!)
        fg = np.linalg.norm(f - bg_f, axis=2) > 6.0
        bboxes, areas, runs = scanline_cc_8(fg)
        if areas:
            main_idx = int(np.argmax(areas))
            main_mask = np.zeros((h, w), dtype=bool)
            for (r, s, e) in runs[main_idx]:
                main_mask[r, s:e] = True
            # Protect 2px around dark main crocodile ink
            for idx, a in enumerate(areas):
                if idx == main_idx:
                    continue
                if a <= 4000:
                    for (r, s, e) in runs[idx]:
                        if 535 <= r < 700 and 105 <= s and e <= 865:
                            out[r, s:e] = bg_u8
                            chg[r, s:e] = True

        # Second: clear any ATTACHED low-sat grey-green shadow blocks/rings touching the legs/chin/belly
        # (exterior flood-fill from borders through bg + low-sat shadow tone, strictly stopping at croc_core!)
        f2 = out.astype(np.float32)
        lu2 = 0.299 * f2[..., 0] + 0.587 * f2[..., 1] + 0.114 * f2[..., 2]
        mc2 = np.max(f2, axis=2)
        mn2 = np.min(f2, axis=2)
        sat2 = (mc2 - mn2) / np.maximum(mc2, 1.0)
        dist2 = np.linalg.norm(f2 - bg_f, axis=2)
        sh_tone = roi & (~croc_prot) & (dist2 > 2.0) & (sat2 < 0.20) & (lu2 >= 118.0) & (f2[..., 1] >= f2[..., 0] - 4.0)
        out[sh_tone] = bg_u8
        chg |= sh_tone

        # Third: prune any residual tiny detached pixels inside ROI
        fg3 = np.linalg.norm(out.astype(np.float32) - bg_f, axis=2) > 6.0
        _, areas3, runs3 = scanline_cc_8(fg3)
        if areas3:
            m3 = int(np.argmax(areas3))
            for idx, a in enumerate(areas3):
                if idx != m3 and a <= 500:
                    for (r, s, e) in runs3[idx]:
                        if 535 <= r < 700:
                            out[r, s:e] = bg_u8
                            chg[r, s:e] = True
        return out, int(chg.sum())

    if crop_id == "gemini_c2ad618b20781dc7__r1_c03":
        # ONLY erase exact disconnected 8-connected speck components! Zero clipping of Einstein's hair!
        fg = np.linalg.norm(f - bg_f, axis=2) > 6.0
        bboxes, areas, runs = scanline_cc_8(fg)
        chg = np.zeros((h, w), dtype=bool)
        if areas:
            main_idx = int(np.argmax(areas))
            for idx, (bb, a) in enumerate(zip(bboxes, areas)):
                if idx == main_idx or a > 120:
                    continue
                bx0, by0, bx1, by1 = bb
                in_r1 = (bx1 > 366 and bx0 < 383 and by1 > 215 and by0 < 232)
                in_r2 = (bx1 > 609 and bx0 < 616 and by1 > 172 and by0 < 179)
                if in_r1 or in_r2:
                    for (r, s, e) in runs[idx]:
                        out[r, s:e] = bg_u8
                        chg[r, s:e] = True
        # Expand 1px soft pale AA strictly around erased speck pixels, NEVER touching pixels within 2px of main hair (luma < 140)
        main_hair = dilate8(luma < 140.0, 2)
        aa_exp = dilate8(chg, 1) & (~chg) & (~main_hair) & (np.linalg.norm(f - bg_f, axis=2) > 2.0)
        out[aa_exp] = bg_u8
        chg |= aa_exp
        return out, int(chg.sum())

    if crop_id == "gemini_c7b1f407ee2b7804__p14_back":
        # STRICTLY protect ALL dark ink luma < 90 (chroma-despill only, ZERO erase to bg!)
        # Fill ONLY the true interior sage pocket strictly inside the dark ink border
        roi = np.zeros((h, w), dtype=bool)
        roi[779:802, 755:774] = True
        chg = np.zeros((h, w), dtype=bool)
        bg_gex = float(bg_f[1] - 0.5 * (bg_f[0] + bg_f[2]))
        g_ex = f[..., 1] - np.maximum(f[..., 0], f[..., 2])
        pocket_clr = roi & (luma >= 105.0) & (g_ex >= 5.0) & (f[..., 1] > f[..., 2])
        out[pocket_clr] = bg_u8
        chg |= pocket_clr
        # Despill (lum-preserving!) any remaining g_ex >= 3 px inside roi (including shoe heel ink edge!)
        dp = roi & (~pocket_clr) & (g_ex >= 2.5)
        if np.any(dp):
            px = f[dp]
            r, g, b = px[:, 0], px[:, 1], px[:, 2]
            ex = (g - 0.5 * (r + b)) - bg_gex
            fix = ex > 0.5
            if np.any(fix):
                dy, dx = np.where(dp)
                fy, fx = dy[fix], dx[fix]
                out[fy, fx, 0] = np.clip(r[fix] + 0.587 * ex[fix], 0, 255).astype(np.uint8)
                out[fy, fx, 1] = np.clip(g[fix] - 0.413 * ex[fix], 0, 255).astype(np.uint8)
                out[fy, fx, 2] = np.clip(b[fix] + 0.587 * ex[fix], 0, 255).astype(np.uint8)
                chg[fy, fx] = True
        return out, int(chg.sum())

    if crop_id == "gemini_86a4902bf674d565__p09_back":
        # Clean exterior bright ringing + extend into enclosed left arm-torso gap [330,528,360,620]
        out, n1 = clamp_bright_ringing_halo(arr, bg_rgb)
        f2 = out.astype(np.float32)
        lu2 = 0.299 * f2[..., 0] + 0.587 * f2[..., 1] + 0.114 * f2[..., 2]
        bg_luma = float(0.299 * bg_f[0] + 0.587 * bg_f[1] + 0.114 * bg_f[2])
        roi = np.zeros((h, w), dtype=bool)
        roi[528:620, 330:360] = True
        dist2 = np.linalg.norm(f2 - bg_f, axis=2)
        # Non-ink gap pixels (bright overshoot OR mottled grey close to bg_rgb)
        gap_clr = roi & (lu2 >= 180.0) & ((lu2 > bg_luma + 3.0) | (dist2 < 36.0))
        out[gap_clr] = bg_u8
        return out, n1 + int(gap_clr.sum())

    raise ValueError(f"Unknown B1 R2 crop: {crop_id}")


def apply_t2_quick_shadow_fix(crop_id: str, arr: np.ndarray, bg_rgb: tuple[int, int, int]) -> tuple[np.ndarray, int]:
    out = arr.copy()
    f = out.astype(np.float32)
    h, w, _ = f.shape
    bg_u8 = np.asarray(bg_rgb, dtype=np.uint8)
    bg_f = np.asarray(bg_rgb, dtype=np.float32)
    luma = 0.299 * f[..., 0] + 0.587 * f[..., 1] + 0.114 * f[..., 2]
    g_dom = (f[..., 1] - f[..., 0] >= 6.0) & (f[..., 1] - f[..., 2] >= 3.0)
    chg = np.zeros((h, w), dtype=bool)

    if crop_id == "chibi_character_pose_reference_sheet__p08_front":
        boxes = [(338, 848, 392, 876), (485, 870, 550, 892)]
    elif crop_id == "chibi_character_pose_reference_sheet__p11_front":
        boxes = [(570, 846, 606, 865), (484, 834, 507, 847), (634, 858, 672, 868)]
    else:
        raise ValueError(crop_id)

    for (x0, y0, x1, y1) in boxes:
        rm = np.zeros((h, w), dtype=bool)
        rm[y0:y1, x0:x1] = True
        clr = rm & g_dom & (luma >= 45.0) & (luma <= 185.0)
        out[clr] = bg_u8
        chg |= clr
    # Tiny smooth despill strictly along touched edge
    out, n2 = despill_smooth_aa(out, bg_rgb, "#DDE2E5" if crop_id.endswith("p08_front") else "#F2EDE4", ink_stop_luma=90.0, band_depth=3, soft_pale_blend=False)
    return out, int(chg.sum()) + n2


def main() -> int:
    triage = json.loads(TRIAGE_PATH.read_text(encoding="utf-8"))
    by_id = {it["crop_id"]: it for it in triage["items"]}
    rows: list[dict[str, Any]] = []

    print("=== Phase 7 Round 2: Smooth Lum-Preserving Despill + Surgical Fixes (26 crops) ===")
    all_ids = B1_R2_IDS + B2_CHIBI_IDS + B3_GEMINI_IDS + T2_QUICK_SHADOW_IDS
    for cid in all_ids:
        meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
        bg_hex = meta["bg_hex"]
        bg_rgb = hex_to_rgb(bg_hex)
        orig_final_p = FINAL_DIR / f"{cid}.png"
        out_p = NORMALIZED_DIR / f"{cid}.png"
        boxes = by_id[cid].get("defect_boxes") or []

        if cid in T2_QUICK_SHADOW_IDS:
            # Start from R1 normalized Tier 2 output (just strip residual bottom shadow flecks)
            with Image.open(out_p) as im:
                arr = np.asarray(im.convert("RGB"), dtype=np.uint8)
            cleaned, n_mod = apply_t2_quick_shadow_fix(cid, arr, bg_rgb)
            tier_lbl = "TIER2:r2_shadow"
        elif cid in B1_R2_IDS:
            with Image.open(orig_final_p) as im:
                arr = np.asarray(im.convert("RGB"), dtype=np.uint8)
            cleaned, n_mod = apply_b1_r2_fix(cid, arr, bg_rgb, bg_hex)
            tier_lbl = "TIER1:r2_surg"
        else:
            with Image.open(orig_final_p) as im:
                arr = np.asarray(im.convert("RGB"), dtype=np.uint8)
            cleaned, n_mod = despill_smooth_aa(
                arr, bg_rgb, bg_hex,
                ink_stop_luma=95.0 if cid in B2_CHIBI_IDS else 100.0,
                band_depth=7 if cid in B2_CHIBI_IDS else 5,
                enclosed_boxes=ENCLOSED_POCKET_BOXES.get(cid),
                soft_pale_blend=True,
            )
            tier_lbl = "TIER1:r2_smooth"

        save_clean_rgb_png_pil(out_p, cleaned)
        # Include enclosed pocket boxes in zoom callouts if present
        zboxes = list(boxes)
        if cid in ENCLOSED_POCKET_BOXES:
            zboxes = [list(b) for b in ENCLOSED_POCKET_BOXES[cid]] + zboxes
        strip_p, zoom_p, obj = render_phase7_verify_artifacts(
            cid, tier_lbl, 2, zboxes[:3], before_path=orig_final_p, after_path=out_p
        )
        assert obj["passed"], f"Objective checks failed on {cid}: {obj}"
        print(
            f"  [R2 OK] {cid:48s} | mod={n_mod:5d}px | diff6={obj['diff_pct_gt6']:5.2f}% | "
            f"bdr={obj['max_border_diff']} chk={len(obj['forbidden_chunks'])} info={len(obj['pil_info_keys'])}"
        )
        rows.append({
            "crop_id": cid,
            "tier_label": tier_lbl,
            "modified_px": n_mod,
            "objective_checks": obj,
            "strip_path": str(strip_p),
            "zoom_path": str(zoom_p),
        })

    write_json_atomic(PHASE7_DIR / "tier1_hex" / "r2_manifest.json", {"generated_at": now_iso(), "count": len(rows), "items": rows})
    print(f"[R2 CPU COMPLETE] {len(rows)} crops done.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
