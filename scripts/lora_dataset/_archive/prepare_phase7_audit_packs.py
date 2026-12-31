"""Step 1 of Phase 2 Micro-Sweep: Build deterministic visual inspection packs for all 75 flagged crops
plus Check 7 visual comparison boards (dbc214 vs Base Sheet #1, and Chibi Pose Sheet 28-crop board).

Strictly read-only on lora_dataset_raw/, stage3_processed/, stage1_clean_sheets/, and lora_dataset_final/.
Runs with /usr/bin/python3 (PIL + numpy only).
"""

from __future__ import annotations

import json
import math
import os
import sys
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import load_font
from prepare_stage5_batches import write_json_atomic

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_raw"
WORK_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work"
STAGE1_DIR = WORK_DIR / "stage1_clean_sheets"
STAGE3_PNG_DIR = WORK_DIR / "stage3_processed"
STAGE3_META_DIR = WORK_DIR / "stage3_meta"
FINAL_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_final"
PRESCAN_AUDIT_PATH = WORK_DIR / "qa" / "phase2_prescan_audit.json"
GOLDEN_ANCHORS_PATH = WORK_DIR / "phase6_defect_fixes" / "triage" / "golden_anchors.json"

PHASE7_DIR = WORK_DIR / "phase7_micro_fixes"
AUDIT_DIR = PHASE7_DIR / "audit"
ZOOMS_DIR = AUDIT_DIR / "zooms"

COLORS = {
    "FLOATING_SPECK": (34, 211, 238),
    "ENCLOSED_POCKET": (232, 121, 249),
    "CONTOUR_HALO": (250, 204, 21),
    "CUSTOM": (52, 211, 153),
}

BATCHES: dict[str, list[str]] = {
    "auditor_1_holes_pockets_rigging": [
        "gemini_50787af514e8d87b__p06_front",
        "gemini_50787af514e8d87b__p13_front",
        "gemini_cc01e918ff3a3cea__p13_back",
        "gemini_dbc214ccf291d9ef__r1_c07",
        "gemini_ef14f8f85336b9a7__r1_c02",
        "gemini_50787af514e8d87b__p05_back",
        "gemini_d795b56b9988ce89__p13_front",
        "gemini_46e0235b6a75bc73__r1_c03",
        "gemini_5a28daa499a692d8__r1_c01",
        "gemini_5a28daa499a692d8__r1_c03",
        "gemini_5a28daa499a692d8__r1_c04",
    ],
    "auditor_2_specks_smudges_props": [
        "gemini_6e37143653102b6c__r1_c01",
        "gemini_6e37143653102b6c__r1_c02",
        "gemini_6e37143653102b6c__r2_c03",
        "gemini_50787af514e8d87b__p06_back",
        "chibi_character_pose_reference_sheet__p01_back",
        "chibi_character_pose_reference_sheet__p01_front",
        "chibi_character_pose_reference_sheet__p13_front",
        "chibi_character_pose_reference_sheet__p08_back",
        "chibi_character_pose_reference_sheet__p13_back",
        "gemini_2fe14637b908bca4__r1_c01",
        "gemini_6cdf44fbd5683c6d__r2_c01",
        "gemini_50787af514e8d87b__p11_back",
    ],
    "auditor_3_chibi_sheet_15": [
        "chibi_character_pose_reference_sheet__p03_back",
        "chibi_character_pose_reference_sheet__p03_front",
        "chibi_character_pose_reference_sheet__p04_back",
        "chibi_character_pose_reference_sheet__p04_front",
        "chibi_character_pose_reference_sheet__p06_back",
        "chibi_character_pose_reference_sheet__p06_front",
        "chibi_character_pose_reference_sheet__p07_back",
        "chibi_character_pose_reference_sheet__p07_front",
        "chibi_character_pose_reference_sheet__p08_front",
        "chibi_character_pose_reference_sheet__p09_front",
        "chibi_character_pose_reference_sheet__p11_back",
        "chibi_character_pose_reference_sheet__p11_front",
        "chibi_character_pose_reference_sheet__p12_back",
        "chibi_character_pose_reference_sheet__p14_back",
        "chibi_character_pose_reference_sheet__p14_front",
    ],
    "auditor_4_gemini_halos_13": [
        "gemini_50787af514e8d87b__p14_back",
        "gemini_86a4902bf674d565__p06_back",
        "gemini_86a4902bf674d565__p12_front",
        "gemini_9a6fa7b886a98b27__p05_back",
        "gemini_9a6fa7b886a98b27__p07_back",
        "gemini_9a6fa7b886a98b27__p14_back",
        "gemini_bbc13d7d17b2f321__r1_c02",
        "gemini_c7b1f407ee2b7804__p02_back",
        "gemini_c7b1f407ee2b7804__p02_front",
        "gemini_d795b56b9988ce89__p02_front",
        "gemini_d795b56b9988ce89__p06_back",
        "gemini_d795b56b9988ce89__p12_back",
        "gemini_d795b56b9988ce89__p12_front",
    ],
    "auditor_5_gemini_pockets_8": [
        "gemini_8f4343d74b5b861f__p01_front",
        "gemini_8f4343d74b5b861f__p03_front",
        "gemini_8f4343d74b5b861f__p12_front",
        "gemini_9a6fa7b886a98b27__p11_front",
        "gemini_d795b56b9988ce89__p09_back",
        "gemini_d795b56b9988ce89__p09_front",
        "gemini_d795b56b9988ce89__p11_front",
        "gemini_dbc214ccf291d9ef__r1_c04",
    ],
    "auditor_6_phase1_regressions_16": [
        "gemini_50787af514e8d87b__p11_front",
        "gemini_6e37143653102b6c__r2_c04",
        "gemini_86a4902bf674d565__p09_back",
        "gemini_86a4902bf674d565__p11_back",
        "gemini_86a4902bf674d565__p11_front",
        "gemini_8f4343d74b5b861f__p11_front",
        "gemini_8f4343d74b5b861f__p12_back",
        "gemini_9a6fa7b886a98b27__p14_front",
        "gemini_bead73d88f86a989__r1_c05",
        "gemini_bead73d88f86a989__r1_c06",
        "gemini_c2ad618b20781dc7__r1_c03",
        "gemini_c7b1f407ee2b7804__p03_front",
        "gemini_c7b1f407ee2b7804__p14_back",
        "gemini_cc01e918ff3a3cea__p14_front",
        "gemini_d795b56b9988ce89__p07_back",
        "gemini_d8a2f5941d789d68__r2_c01",
    ],
}


def snapshot_dir(path: Path) -> dict[str, int]:
    cnt = 0
    b = 0
    mt = 0
    for root, dirs, files in os.walk(path):
        dirs.sort()
        files.sort()
        for fn in files:
            st = os.stat(os.path.join(root, fn))
            cnt += 1
            b += st.st_size
            if st.st_mtime_ns > mt:
                mt = st.st_mtime_ns
    return {"file_count": cnt, "total_bytes": b, "max_mtime_ns": mt}


def collect_zoom_targets(rec: dict[str, Any]) -> list[dict[str, Any]]:
    targets: list[dict[str, Any]] = []
    if rec.get("enclosed_pocket") and rec["enclosed_pocket"]["flagged"]:
        for pk in rec["enclosed_pocket"]["pockets"][:2]:
            short = "HOLE" if pk["subtype"] == "INTERIOR_KEY_HOLE" else "PKT"
            targets.append({
                "kind": "ENCLOSED_POCKET",
                "label": f"{short} {pk['area']}px {pk['bbox']}",
                "bbox": pk["bbox"],
                "color": COLORS["ENCLOSED_POCKET"],
            })
    if rec.get("floating_speck") and rec["floating_speck"]["flagged"]:
        for sp in rec["floating_speck"]["components"][:2]:
            targets.append({
                "kind": "FLOATING_SPECK",
                "label": f"SPK {sp['area']}px {sp['zone'][:4]} {sp['bbox']}",
                "bbox": sp["bbox"],
                "color": COLORS["FLOATING_SPECK"],
            })
    if rec.get("contour_halo") and rec["contour_halo"]["flagged"]:
        for hi, hs in enumerate(rec["contour_halo"].get("hotspots", [])[:2]):
            targets.append({
                "kind": "CONTOUR_HALO",
                "label": f"HALO H{hi + 1} sev={hs['severity_sum']:.1f} {hs['bbox']}",
                "bbox": hs["bbox"],
                "color": COLORS["CONTOUR_HALO"],
            })
    return targets[:4]


def make_inspect_png(rec: dict[str, Any], meta: dict[str, Any], sheet_cache: dict[str, Image.Image], out_path: Path) -> None:
    cid = rec["crop_id"]
    crop_path = FINAL_DIR / f"{cid}.png"
    with Image.open(crop_path) as im:
        rgb = im.convert("RGB")
    orig_w, orig_h = rgb.size

    sheet_slug = meta["sheet_slug"]
    if sheet_slug not in sheet_cache:
        with Image.open(STAGE1_DIR / f"{sheet_slug}.png") as sim:
            sheet_cache[sheet_slug] = sim.convert("RGB")
    sheet_im = sheet_cache[sheet_slug]
    sw, sh = sheet_im.size
    bx0, by0, bx1, by1 = [int(v) for v in meta["slot_bbox_in_sheet"]]
    pad_s = 40
    rx0, ry0 = max(0, bx0 - pad_s), max(0, by0 - pad_s)
    rx1, ry1 = min(sw, bx1 + pad_s), min(sh, by1 + pad_s)
    raw_crop = sheet_im.crop((rx0, ry0, rx1, ry1))

    pw, ph = 512, 512
    pad = 12
    hdr_h = 56
    lbl_h = 24
    cw = pad + 3 * (pw + pad)
    ch = hdr_h + lbl_h + ph + pad

    canvas = Image.new("RGB", (cw, ch), (15, 17, 22))
    draw = ImageDraw.Draw(canvas)
    f_hdr = load_font(15, bold=True)
    f_sub = load_font(12, bold=False)
    f_lbl = load_font(12, bold=True)
    f_tiny = load_font(10, bold=True)

    grp = "P1" if rec["audit_group"] == "phase1_audited" else "P2"
    hdr = f"[{grp}] {cid}  |  {rec['sheet_type']}  |  {rec['bg_hex']}  |  FLAGS: {', '.join(rec['flags'])}"
    draw.rectangle([0, 0, cw, hdr_h - 4], fill=(26, 30, 40))
    draw.text((pad, 8), hdr, fill=(244, 247, 252), font=f_hdr)

    sub_parts = [f"source={rec['source_sheet']}", f"slot={meta['slot_bbox_in_sheet']}"]
    if rec.get("contour_halo"):
        sub_parts.append(f"halo={rec['contour_halo']['halo_score']:.2f}(raw={rec['contour_halo']['raw_halo_score']:.2f})")
    if rec.get("enclosed_pocket") and rec["enclosed_pocket"]["flagged"]:
        sub_parts.append(f"pockets={rec['enclosed_pocket']['count']}")
    if rec.get("floating_speck") and rec["floating_speck"]["flagged"]:
        sub_parts.append(f"specks={rec['floating_speck']['count']}")
    draw.text((pad, 31), "  |  ".join(sub_parts), fill=(184, 198, 216), font=f_sub)

    targets = collect_zoom_targets(rec)

    # Panel 1: Full final crop with thin color-coded indicator boxes
    x1, y1 = pad, hdr_h
    draw.text((x1, y1 + 4), "FULL FINAL CROP (512px) — indicator boxes", fill=(215, 224, 236), font=f_lbl)
    left_im = rgb.resize((pw, ph), Image.Resampling.LANCZOS)
    canvas.paste(left_im, (x1, y1 + lbl_h))
    scale = pw / float(orig_w)
    # Draw ALL speck/pocket/halo boxes thinly on overview
    if rec.get("floating_speck") and rec["floating_speck"]["flagged"]:
        for sp in rec["floating_speck"]["components"][:20]:
            b = sp["bbox"]
            draw.rectangle([
                x1 + int(b[0] * scale) - 2,
                y1 + lbl_h + int(b[1] * scale) - 2,
                x1 + int(b[2] * scale) + 2,
                y1 + lbl_h + int(b[3] * scale) + 2,
            ], outline=COLORS["FLOATING_SPECK"], width=1)
    if rec.get("enclosed_pocket") and rec["enclosed_pocket"]["flagged"]:
        for pk in rec["enclosed_pocket"]["pockets"][:20]:
            b = pk["bbox"]
            draw.rectangle([
                x1 + int(b[0] * scale) - 2,
                y1 + lbl_h + int(b[1] * scale) - 2,
                x1 + int(b[2] * scale) + 2,
                y1 + lbl_h + int(b[3] * scale) + 2,
            ], outline=COLORS["ENCLOSED_POCKET"], width=1)
    if rec.get("contour_halo") and rec["contour_halo"]["flagged"]:
        for hs in rec["contour_halo"].get("hotspots", [])[:2]:
            b = hs["bbox"]
            draw.rectangle([
                x1 + int(b[0] * scale),
                y1 + lbl_h + int(b[1] * scale),
                x1 + int(b[2] * scale),
                y1 + lbl_h + int(b[3] * scale),
            ], outline=COLORS["CONTOUR_HALO"], width=1)

    # Panel 2: 2x2 grid of 3x-4x nearest-neighbor zoomed tiles
    x2, y2 = pad + (pw + pad), hdr_h
    draw.text((x2, y2 + 4), "ZOOMED DEFECT TILES (3x-4x NEAREST)", fill=(215, 224, 236), font=f_lbl)
    tile_w = (pw - 8) // 2
    tile_h = (ph - 8) // 2
    draw.rectangle([x2, y2 + lbl_h, x2 + pw, y2 + lbl_h + ph], fill=(10, 12, 16))
    for ti in range(4):
        tx = x2 + (ti % 2) * (tile_w + 8)
        ty = y2 + lbl_h + (ti // 2) * (tile_h + 8)
        if ti < len(targets):
            t = targets[ti]
            bx0t, by0t, bx1t, by1t = [int(v) for v in t["bbox"]]
            bw_t = max(1, bx1t - bx0t)
            bh_t = max(1, by1t - by0t)
            cx_t, cy_t = (bx0t + bx1t) // 2, (by0t + by1t) // 2
            # Choose source window: ~64x64 for tiny specks/pockets (4x), larger for halos/big holes
            if max(bw_t, bh_t) <= 40:
                src_sz = 64
                zlabel = "4x"
            elif max(bw_t, bh_t) <= 84:
                src_sz = 84
                zlabel = "3x"
            else:
                src_sz = min(256, max(128, int(max(bw_t, bh_t) * 1.25)))
                zlabel = f"{tile_w / src_sz:.1f}x"
            sx0 = max(0, min(orig_w - src_sz, cx_t - src_sz // 2))
            sy0 = max(0, min(orig_h - src_sz, cy_t - src_sz // 2))
            sx1 = sx0 + src_sz
            sy1 = sy0 + src_sz
            zoom_im = rgb.crop((sx0, sy0, sx1, sy1)).resize((tile_w, tile_h), Image.Resampling.NEAREST)
            canvas.paste(zoom_im, (tx, ty))
            # Draw exact target bbox inside zoomed tile
            zs = tile_w / float(src_sz)
            rx0_z = tx + int(round((bx0t - sx0) * zs))
            ry0_z = ty + int(round((by0t - sy0) * zs))
            rx1_z = tx + int(round((bx1t - sx0) * zs))
            ry1_z = ty + int(round((by1t - sy0) * zs))
            draw.rectangle([rx0_z - 1, ry0_z - 1, rx1_z + 1, ry1_z + 1], outline=t["color"], width=1)
            draw.rectangle([tx, ty, tx + tile_w, ty + 18], fill=(14, 16, 22))
            lbl_s = f"{zlabel} {t['label']}"
            if len(lbl_s) > 40:
                lbl_s = lbl_s[:38] + ".."
            draw.text((tx + 3, ty + 3), lbl_s, fill=t["color"], font=f_tiny)
            draw.rectangle([tx - 1, ty - 1, tx + tile_w, ty + tile_h], outline=(62, 70, 86), width=1)
        else:
            draw.rectangle([tx, ty, tx + tile_w, ty + tile_h], fill=(18, 21, 28), outline=(45, 52, 66), width=1)
            draw.text((tx + 12, ty + tile_h // 2 - 6), "(no additional target)", fill=(90, 100, 118), font=f_tiny)

    # Panel 3: Stage 1 raw sheet slot context (+40px pad)
    x3, y3 = pad + 2 * (pw + pad), hdr_h
    draw.text((x3, y3 + 4), f"STAGE 1 RAW CONTEXT (+40px pad, {raw_crop.width}x{raw_crop.height})", fill=(215, 224, 236), font=f_lbl)
    draw.rectangle([x3, y3 + lbl_h, x3 + pw, y3 + lbl_h + ph], fill=(10, 12, 16), outline=(62, 70, 86), width=1)
    rc = raw_crop.copy()
    rc.thumbnail((pw, ph), Image.Resampling.LANCZOS)
    ox = x3 + (pw - rc.width) // 2
    oy = y3 + lbl_h + (ph - rc.height) // 2
    canvas.paste(rc, (ox, oy))
    # Draw slot_bbox inside raw context
    rscale = rc.width / float(raw_crop.width)
    draw.rectangle([
        ox + int((bx0 - rx0) * rscale),
        oy + int((by0 - ry0) * rscale),
        ox + int((bx1 - rx0) * rscale),
        oy + int((by1 - ry0) * rscale),
    ], outline=(52, 211, 153), width=1)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(".png.tmp")
    canvas.save(tmp, format="PNG", pnginfo=None, compress_level=6)
    tmp.replace(out_path)


def make_check7_dbc214_board(audit: dict[str, Any], out_path: Path) -> None:
    dbc_recs = sorted(
        [r for r in audit["all_crops"] if r["source_sheet"] == "Gemini_Generated_Image_dbc214ccf291d9ef.png"],
        key=lambda r: r["crop_id"],
    )
    b1_recs = sorted(
        [r for r in audit["all_crops"] if r["source_sheet"] == "Gemini_Generated_Image_bbc13d7d17b2f321.png"],
        key=lambda r: r["crop_id"],
    )
    assert len(dbc_recs) == 8 and len(b1_recs) == 8
    cols = 4
    tw = 340
    pad = 14
    card_h = 44 + tw
    top_hdr = 74
    sec_h = 38
    cw = pad + cols * (tw + pad)
    ch = top_hdr + pad + sec_h + pad + 2 * (card_h + pad) + sec_h + pad + 2 * (card_h + pad)
    canvas = Image.new("RGB", (cw, ch), (15, 17, 22))
    draw = ImageDraw.Draw(canvas)
    f_t = load_font(22, bold=True)
    f_s = load_font(14, bold=False)
    f_sec = load_font(16, bold=True)
    f_c = load_font(11, bold=True)

    draw.text((pad, 12), "Check 7 Style Comparison: dbc214ccf291d9ef (n=8) vs Base Sheet #1 bbc13d7d17b2f321 (n=8)", fill=(244, 247, 252), font=f_t)
    draw.text((pad, 44), "dbc214 median: fg_sat=0.5171 (+0.2565 vs B1), ink_luma=51.22, stroke=0.4191   |   Base #1 median: fg_sat=0.2606, ink_luma=50.52, stroke=0.5266", fill=(185, 200, 218), font=f_s)

    def draw_group(y_start: int, title: str, color: tuple[int, int, int], recs: list[dict[str, Any]]) -> int:
        draw.rectangle([pad, y_start, cw - pad, y_start + sec_h], fill=(30, 36, 48), outline=color, width=2)
        draw.text((pad + 12, y_start + 10), title, fill=color, font=f_sec)
        y = y_start + sec_h + pad
        for i, r in enumerate(recs):
            cx = pad + (i % cols) * (tw + pad)
            cy = y + (i // cols) * (card_h + pad)
            sm = r["style_metrics"]
            draw.rectangle([cx, cy, cx + tw, cy + card_h], fill=(24, 28, 36), outline=(66, 74, 90), width=1)
            lbl = f"{r['crop_id'].split('__')[1]} | {r['bg_hex']} | sat={sm['fg_saturation_median']:.2f} ink={sm['dark_ink_luma_median']}"
            draw.text((cx + 6, cy + 6), lbl, fill=(238, 242, 248), font=f_c)
            lbl2 = f"strk={sm['stroke_pixel_fraction']:.2f} halo={sm['halo_score']:.1f} flags={','.join(r['flags']) or 'NONE'}"
            draw.text((cx + 6, cy + 23), lbl2, fill=(180, 195, 215), font=f_c)
            with Image.open(FINAL_DIR / f"{r['crop_id']}.png") as im:
                canvas.paste(im.convert("RGB").resize((tw, tw), Image.Resampling.LANCZOS), (cx, cy + 44))
        return y + 2 * (card_h + pad)

    y_next = draw_group(top_hdr + pad, "TOP — Gemini_Generated_Image_dbc214ccf291d9ef.png (ALL 8 CROPS)", (250, 204, 21), dbc_recs)
    draw_group(y_next, "BOTTOM — Base Sheet #1 Gemini_Generated_Image_bbc13d7d17b2f321.png (ALL 8 CROPS)", (96, 165, 250), b1_recs)
    tmp = out_path.with_suffix(".jpg.tmp")
    canvas.save(tmp, format="JPEG", quality=92, optimize=True)
    tmp.replace(out_path)


def make_check7_chibi_board(audit: dict[str, Any], out_path: Path) -> None:
    recs = sorted(
        [r for r in audit["all_crops"] if r["source_sheet"] == "Chibi Character Pose Reference Sheet.png"],
        key=lambda r: r["crop_id"],
    )
    assert len(recs) == 28
    cols = 7
    rows = 4
    tw = 230
    pad = 12
    card_h = 34 + tw
    top_hdr = 74
    # Bottom edge zoom comparison strip: 6 representative chibi crops + Golden Anchor
    zoom_h = 190
    cw = pad + cols * (tw + pad)
    ch = top_hdr + pad + rows * (card_h + pad) + 40 + zoom_h + pad
    canvas = Image.new("RGB", (cw, ch), (15, 17, 22))
    draw = ImageDraw.Draw(canvas)
    f_t = load_font(22, bold=True)
    f_s = load_font(14, bold=False)
    f_c = load_font(10, bold=True)
    f_sec = load_font(16, bold=True)

    draw.text((pad, 12), "Check 7 Chibi Character Pose Reference Sheet.png (ALL 28 CROPS) vs Golden Anchor", fill=(244, 247, 252), font=f_t)
    draw.text((pad, 44), "20/28 flagged in pre-scan (median halo=55.96, ink_luma=61.91 vs B1=50.52). Bottom strip: 2x edge crops vs Golden Anchor.", fill=(185, 200, 218), font=f_s)

    y = top_hdr + pad
    for i, r in enumerate(recs):
        cx = pad + (i % cols) * (tw + pad)
        cy = y + (i // cols) * (card_h + pad)
        ocol = (250, 204, 21) if r["flags"] else (52, 211, 153)
        draw.rectangle([cx, cy, cx + tw, cy + card_h], fill=(24, 28, 36), outline=ocol, width=2)
        slot = r["crop_id"].split("__")[1]
        hs = r["contour_halo"]["halo_score"]
        fl = ",".join(f[:4] for f in r["flags"]) or "CLN"
        draw.text((cx + 5, cy + 5), f"{slot} | {r['bg_hex']} | h={hs:.1f}", fill=(240, 244, 250), font=f_c)
        draw.text((cx + 5, cy + 19), f"fl={fl} ink={r['style_metrics']['dark_ink_luma_median']}", fill=ocol, font=f_c)
        with Image.open(FINAL_DIR / f"{r['crop_id']}.png") as im:
            canvas.paste(im.convert("RGB").resize((tw, tw), Image.Resampling.LANCZOS), (cx, cy + 34))

    y_sec = y + rows * (card_h + pad)
    draw.rectangle([pad, y_sec, cw - pad, y_sec + 32], fill=(30, 36, 48), outline=(96, 165, 250), width=2)
    draw.text((pad + 10, y_sec + 7), "2x EDGE CONTOUR COMPARISON: 6 Representative Chibi Crops vs Golden Anchor (far right)", fill=(147, 197, 253), font=f_sec)

    rep_ids = [
        "chibi_character_pose_reference_sheet__p01_back",
        "chibi_character_pose_reference_sheet__p01_front",
        "chibi_character_pose_reference_sheet__p03_front",
        "chibi_character_pose_reference_sheet__p08_front",
        "chibi_character_pose_reference_sheet__p11_front",
        "chibi_character_pose_reference_sheet__p13_front",
        "gemini_bbc13d7d17b2f321__r1_c08",
    ]
    by_id = {r["crop_id"]: r for r in audit["all_crops"]}
    yz = y_sec + 40
    for i, cid in enumerate(rep_ids):
        cx = pad + i * (tw + pad)
        r = by_id[cid]
        hs_list = r["contour_halo"].get("hotspots", [])
        if cid == "gemini_bbc13d7d17b2f321__r1_c08":
            sx, sy = 420, 220
            title = "GOLDEN ANCHOR r1_c08"
            tcol = (52, 211, 153)
        else:
            sx = hs_list[0]["cx"] - 57 if hs_list else 450
            sy = hs_list[0]["cy"] - 40 if hs_list else 300
            title = f"{cid.split('__')[1]} 2x h={r['contour_halo']['halo_score']:.1f}"
            tcol = (250, 204, 21)
        sx = max(0, min(1024 - 115, sx))
        sy = max(0, min(1024 - 80, sy))
        with Image.open(FINAL_DIR / f"{cid}.png") as im:
            patch = im.convert("RGB").crop((sx, sy, sx + 115, sy + 80)).resize((tw, 160), Image.Resampling.NEAREST)
        draw.rectangle([cx, yz, cx + tw, yz + zoom_h], fill=(24, 28, 36), outline=tcol, width=2)
        draw.text((cx + 6, yz + 6), title, fill=tcol, font=f_c)
        canvas.paste(patch, (cx, yz + 26))

    tmp = out_path.with_suffix(".jpg.tmp")
    canvas.save(tmp, format="JPEG", quality=92, optimize=True)
    tmp.replace(out_path)


def main() -> int:
    for d in (AUDIT_DIR, ZOOMS_DIR, PHASE7_DIR / "tier1_hex", PHASE7_DIR / "tier2_reslice", PHASE7_DIR / "normalized", PHASE7_DIR / "verify_strips"):
        d.mkdir(parents=True, exist_ok=True)

    snap_before = {
        "raw": snapshot_dir(RAW_DIR),
        "stage3": snapshot_dir(STAGE3_PNG_DIR),
        "final": snapshot_dir(FINAL_DIR),
    }

    audit = json.loads(PRESCAN_AUDIT_PATH.read_text(encoding="utf-8"))
    flagged = audit["flagged_crops"]
    flagged_by_id = {r["crop_id"]: r for r in flagged}

    # Verify batches partition ALL 75 flagged crops exactly (no gaps, no overlaps)
    seen: list[str] = []
    for bname, ids in BATCHES.items():
        seen.extend(ids)
    assert len(seen) == len(set(seen)), "Duplicate crop_id across batches!"
    assert set(seen) == set(flagged_by_id.keys()), (
        f"Batch mismatch! missing={set(flagged_by_id) - set(seen)}, extra={set(seen) - set(flagged_by_id)}"
    )
    print(f"[PREP] Verified 6 non-overlapping batches covering exact {len(seen)} flagged crops.")

    sheet_cache: dict[str, Image.Image] = {}
    for cid in sorted(flagged_by_id.keys()):
        rec = flagged_by_id[cid]
        meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
        out_p = ZOOMS_DIR / f"{cid}_inspect.png"
        make_inspect_png(rec, meta, sheet_cache, out_p)

    dbc_board = AUDIT_DIR / "check7_dbc214_vs_base1.jpg"
    chibi_board = AUDIT_DIR / "check7_chibi_sheet_28.jpg"
    make_check7_dbc214_board(audit, dbc_board)
    make_check7_chibi_board(audit, chibi_board)

    # Save batch manifest with objective metrics (NO preliminary bias!)
    golden = json.loads(GOLDEN_ANCHORS_PATH.read_text(encoding="utf-8"))["anchors"]
    manifest_batches: dict[str, list[dict[str, Any]]] = {}
    for bname, ids in BATCHES.items():
        rows = []
        for cid in ids:
            rec = flagged_by_id[cid]
            rows.append({
                "crop_id": cid,
                "audit_group": rec["audit_group"],
                "sheet_type": rec["sheet_type"],
                "source_sheet": rec["source_sheet"],
                "bg_hex": rec["bg_hex"],
                "flags": rec["flags"],
                "final_png": str(FINAL_DIR / f"{cid}.png"),
                "inspect_png": str(ZOOMS_DIR / f"{cid}_inspect.png"),
                "floating_speck": rec["floating_speck"] if rec["floating_speck"] and rec["floating_speck"]["flagged"] else None,
                "enclosed_pocket": rec["enclosed_pocket"] if rec["enclosed_pocket"] and rec["enclosed_pocket"]["flagged"] else None,
                "contour_halo": rec["contour_halo"] if rec["contour_halo"] and rec["contour_halo"]["flagged"] else None,
            })
        manifest_batches[bname] = rows

    write_json_atomic(AUDIT_DIR / "audit_batches.json", {
        "golden_anchor_character": golden["anchor_character"]["crop_path"],
        "golden_anchor_framing": golden["anchor_framing"]["crop_path"],
        "check7_dbc214_board": str(dbc_board),
        "check7_chibi_board": str(chibi_board),
        "total_flagged": len(seen),
        "batches": manifest_batches,
    })

    snap_after = {
        "raw": snapshot_dir(RAW_DIR),
        "stage3": snapshot_dir(STAGE3_PNG_DIR),
        "final": snapshot_dir(FINAL_DIR),
    }
    assert snap_before == snap_after, f"READ-ONLY VIOLATION: {snap_before} != {snap_after}"
    print(f"[PREP] Generated {len(seen)} _inspect.png packs + 2 Check 7 boards. READ-ONLY GUARD: PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
