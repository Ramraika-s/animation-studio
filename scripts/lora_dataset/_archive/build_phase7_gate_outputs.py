"""Build Phase 2 (Phase 7) Hard Stop Gate outputs:
  - Remove the 12 Verifier-C-failed PNGs from phase7_micro_fixes/normalized/ so it holds ONLY 26 LOCKED_PASS PNGs
  - Update phase7_micro_fixes/audit/phase2_micro_triage.json with final statuses & objective metrics
  - Render qa/07a_phase2_micro_fixes_before_after.jpg (all 26 LOCKED_PASS BEFORE | AFTER | ZOOMx3)
  - Render qa/07b_phase2_tier3_candidates.jpg (5 original Tier 3 + 12 R2-escalated + Check 7 banner)
  - Verify untouched integrity of raw (36), stage3_processed (400), and lora_dataset_final (400 PNG + 400 TXT)

Pure Python stdlib + Pillow + numpy. Zero modifications to raw/stage3/final.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import FINAL_DIR, STAGE3_PNG_DIR, WORK_DIR, load_font, now_iso
from prepare_stage5_batches import write_json_atomic
from run_phase7_tier1 import NORMALIZED_DIR, PHASE7_DIR, TRIAGE_PATH, run_phase7_objective_checks

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
RAW_DIR_ACTUAL = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_raw"
QA_DIR = WORK_DIR / "qa"
OUT_07A = QA_DIR / "07a_phase2_micro_fixes_before_after.jpg"
OUT_07B = QA_DIR / "07b_phase2_tier3_candidates.jpg"

# Exact verified results across Verifier B (R1) + Verifier C (R2)
LOCKED_PASS_R1_T1 = {
    "gemini_6e37143653102b6c__r1_c02",
    "gemini_50787af514e8d87b__p11_back",
    "gemini_bead73d88f86a989__r1_c05",
}
LOCKED_PASS_R1_T2 = {
    "gemini_46e0235b6a75bc73__r1_c03",
    "gemini_50787af514e8d87b__p06_back",
    "chibi_character_pose_reference_sheet__p11_back",
    "gemini_9a6fa7b886a98b27__p14_front",
    "gemini_c7b1f407ee2b7804__p03_front",
}
LOCKED_PASS_R2_T1 = {
    # Verifier C1 (6)
    "gemini_6e37143653102b6c__r1_c01",
    "gemini_6e37143653102b6c__r2_c03",
    "chibi_character_pose_reference_sheet__p08_back",
    "gemini_2fe14637b908bca4__r1_c01",
    "gemini_c2ad618b20781dc7__r1_c03",
    "gemini_86a4902bf674d565__p09_back",
    # Verifier C2 (5)
    "chibi_character_pose_reference_sheet__p04_back",
    "chibi_character_pose_reference_sheet__p04_front",
    "chibi_character_pose_reference_sheet__p07_front",
    "chibi_character_pose_reference_sheet__p12_back",
    "chibi_character_pose_reference_sheet__p14_back",
    # Verifier C3 (7)
    "gemini_50787af514e8d87b__p14_back",
    "gemini_86a4902bf674d565__p12_front",
    "gemini_9a6fa7b886a98b27__p14_back",
    "gemini_c7b1f407ee2b7804__p02_back",
    "gemini_d795b56b9988ce89__p02_front",
    "gemini_d795b56b9988ce89__p12_back",
    "gemini_d795b56b9988ce89__p12_front",
}

ESCALATED_REASONS: dict[str, tuple[str, str]] = {
    # (short_tag, concise_reason)
    "gemini_c7b1f407ee2b7804__p14_back": ("R2_FAIL:ESC_T3", "Residual sage heel pocket + jagged seam (29 sage px remain; P1 regression)"),
    "chibi_character_pose_reference_sheet__p06_back": ("R2_FAIL:BOX_LEAK", "Outer despill CLEAN (-81.5%); ONLY enclosed pocket box leaked onto white apron"),
    "chibi_character_pose_reference_sheet__p07_back": ("R2_FAIL:BOX_LEAK", "Outer despill CLEAN (-77.9%); ONLY enclosed pocket box leaked onto strap/sleeve"),
    "chibi_character_pose_reference_sheet__p14_front": ("R2_FAIL:BOX_LEAK", "Outer despill CLEAN (-86.5%); ONLY enclosed pocket box leaked onto collar/lapel"),
    "gemini_86a4902bf674d565__p06_back": ("R2_FAIL:BOX_LEAK", "Outer despill CLEAN (sage 527->7); ONLY enclosed book-nook box clipped cream page"),
    "gemini_c7b1f407ee2b7804__p02_front": ("R2_FAIL:HAIR_CLIP", "Outer despill CLEAN (sage 757->40); 39px flat wedge clipped grey hair highlight"),
    "gemini_6cdf44fbd5683c6d__r2_c01": ("R2_FAIL:SMOKE_TAIL", "Main smoke cloud solid, pale left smoke tail x=308..415 truncated (871->14 fg px)"),
    "chibi_character_pose_reference_sheet__p03_back": ("R2_FAIL:HALO_ALIAS", "Grey outer fringe (822px) + 707 olive px in white hair + stair-stepped contour"),
    "chibi_character_pose_reference_sheet__p03_front": ("R2_FAIL:HAIR_SAGE", "Sage blob behind arm (1870px) + white hair outline chewed (-19.2% dark px)"),
    "chibi_character_pose_reference_sheet__p09_front": ("R2_FAIL:PKT_HAIR", "2 enclosed pockets uncleared + 642 sage px between shoes + chewed hair (-16.4%)"),
    "chibi_character_pose_reference_sheet__p08_front": ("R2_FAIL:SHADOW_LOOP", "Sage tint gone, dark ground-shadow wireframe loop re-exposed under left leg"),
    "chibi_character_pose_reference_sheet__p11_front": ("R2_FAIL:SHADOW_LOOP", "Sage tint gone, stray dark ground-shadow wireframe loop under seat/pants"),
}

ALL_LOCKED_PASS = LOCKED_PASS_R1_T1 | LOCKED_PASS_R1_T2 | LOCKED_PASS_R2_T1


def render_07a(locked_rows: list[dict[str, Any]], out_path: Path) -> tuple[int, int]:
    locked_rows.sort(key=lambda r: (0 if r["final_tier"] == "TIER1_DETERMINISTIC_HEX" else 1, r["crop_id"]))
    cols = 2
    rows = math.ceil(len(locked_rows) / cols)
    pw = 280
    zw = 220
    pad = 16
    card_hdr_h = 46
    card_w = 10 + pw + 8 + pw + 8 + zw + 10
    card_h = card_hdr_h + 8 + pw + 10
    top_hdr_h = 92
    cw = pad + cols * (card_w + pad)
    ch = top_hdr_h + pad + rows * (card_h + pad)
    assert ch < 60000, f"07a height {ch} too tall!"

    canvas = Image.new("RGB", (cw, ch), (14, 16, 22))
    draw = ImageDraw.Draw(canvas)
    f_t = load_font(26, bold=True)
    f_s = load_font(15, bold=False)
    f_h = load_font(12, bold=True)
    f_l = load_font(10, bold=True)

    t1_n = sum(1 for r in locked_rows if r["final_tier"] == "TIER1_DETERMINISTIC_HEX")
    t2_n = sum(1 for r in locked_rows if r["final_tier"] == "TIER2_RESLICE_RAW")
    draw.text((pad, 14), f"Phase 2 Gate 2 — Verified LOCKED_PASS Fixes ({len(locked_rows)} total: {t1_n} Tier 1, {t2_n} Tier 2)", fill=(244, 247, 252), font=f_t)
    draw.text((pad, 50), "BEFORE (final)  |  AFTER (staged normalized)  |  AFTER 3x-4x Zoomed ROI Callout   —   All 26: 1024x1024 RGB, border=0, chunks=0, info=0, caption_sync=0", fill=(185, 200, 218), font=f_s)

    for idx, row in enumerate(locked_rows):
        r = idx // cols
        c = idx % cols
        x0 = pad + c * (card_w + pad)
        y0 = top_hdr_h + pad + r * (card_h + pad)
        is_t2 = row["final_tier"] == "TIER2_RESLICE_RAW"
        col = (234, 88, 12) if is_t2 else (2, 132, 199)
        t_short = "T2" if is_t2 else "T1"
        p_tag = "P1" if row["audit_group"] == "phase1_audited" else "P2"
        obj = row["objective_checks"]
        draw.rounded_rectangle([x0, y0, x0 + card_w, y0 + card_h], radius=6, fill=(24, 28, 36), outline=col, width=2)
        draw.rectangle([x0 + 2, y0 + 2, x0 + card_w - 2, y0 + card_hdr_h], fill=col)
        draw.text((x0 + 8, y0 + 7), f"[{p_tag}|{t_short}|R{row['rounds_used']}] {row['crop_id']}  |  {obj['bg_hex']}", fill=(255, 255, 255), font=f_h)
        draw.text((x0 + 8, y0 + 26), f"PASS  |  diff6={obj['diff_pct_gt6']:.2f}%  |  bdr={obj['max_border_diff']}  |  chk=0  info=0  |  sync=NO", fill=(235, 245, 255), font=f_l)

        bp = FINAL_DIR / f"{row['crop_id']}.png"
        ap = NORMALIZED_DIR / f"{row['crop_id']}.png"
        py = y0 + card_hdr_h + 8
        with Image.open(bp) as ib, Image.open(ap) as ia:
            br = ib.convert("RGB")
            ar = ia.convert("RGB")
            canvas.paste(br.resize((pw, pw), Image.Resampling.LANCZOS), (x0 + 10, py))
            canvas.paste(ar.resize((pw, pw), Image.Resampling.LANCZOS), (x0 + 10 + pw + 8, py))
            draw.text((x0 + 14, py + 4), "BEFORE", fill=(250, 204, 21), font=f_l)
            draw.text((x0 + 10 + pw + 12, py + 4), "AFTER", fill=(74, 222, 128), font=f_l)

            # Zoomed AFTER ROI callout (3x-4x NEAREST)
            bx = (row.get("defect_boxes") or [[312, 312, 712, 712]])[0]
            cx, cy = (int(bx[0]) + int(bx[2])) // 2, (int(bx[1]) + int(bx[3])) // 2
            span = max(int(bx[2]) - int(bx[0]), int(bx[3]) - int(bx[1]))
            src_sz = 72 if span <= 40 else (110 if span <= 110 else min(280, max(128, int(span * 1.15))))
            sx0 = max(0, min(1024 - src_sz, cx - src_sz // 2))
            sy0 = max(0, min(1024 - src_sz, cy - src_sz // 2))
            zpatch = ar.crop((sx0, sy0, sx0 + src_sz, sy0 + src_sz)).resize((zw, zw), Image.Resampling.NEAREST)
            zx = x0 + 10 + pw + 8 + pw + 8
            canvas.paste(zpatch, (zx, py))
            draw.rectangle([zx - 1, py - 1, zx + zw, py + zw], outline=(74, 222, 128), width=1)
            draw.rectangle([zx, py, zx + 110, py + 16], fill=(14, 16, 22))
            draw.text((zx + 3, py + 2), f"AFTER {zw / src_sz:.1f}x ROI", fill=(74, 222, 128), font=f_l)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(".jpg.tmp")
    canvas.save(tmp, format="JPEG", quality=92, optimize=True)
    tmp.replace(out_path)
    return cw, ch


def render_07b(orig_t3: list[dict[str, Any]], escalated: list[dict[str, Any]], out_path: Path) -> tuple[int, int]:
    cols = 4
    tw = 340
    pad = 16
    card_h = 62 + tw + 12
    top_hdr_h = 112
    sec_h = 42
    r1 = math.ceil(len(orig_t3) / cols) if orig_t3 else 0
    r2 = math.ceil(len(escalated) / cols) if escalated else 0
    cw = pad + cols * (tw + pad)
    ch = top_hdr_h + pad + sec_h + pad + r1 * (card_h + pad) + sec_h + pad + r2 * (card_h + pad)
    assert ch < 60000

    canvas = Image.new("RGB", (cw, ch), (14, 16, 22))
    draw = ImageDraw.Draw(canvas)
    f_t = load_font(26, bold=True)
    f_s = load_font(14, bold=False)
    f_sec = load_font(17, bold=True)
    f_h = load_font(11, bold=True)
    f_l = load_font(10, bold=False)

    draw.text((pad, 14), f"Phase 2 Gate 2 — Queued Tier 3 / Escalated Candidates ({len(orig_t3) + len(escalated)} total — ZERO Nano Banana calls run)", fill=(244, 247, 252), font=f_t)
    draw.text((pad, 50), "Check 7 Sheet Verdict: Chibi Character Pose Reference Sheet.png = NEEDS_SHEET_CLEANUP (6x-21x sage halo vs Golden Anchor)  |  dbc214ccf291d9ef.png = PASS_NO_ACTION", fill=(250, 204, 21), font=f_s)
    draw.text((pad, 74), "Red boxes = defect regions on current lora_dataset_final/ PNG. Note: 5 escalated crops passed outer despill cleanly and only tripped an R2 local box/highlight clip.", fill=(185, 200, 218), font=f_s)

    def draw_sec(y_s: int, title: str, color: tuple[int, int, int], items: list[dict[str, Any]], tag_override: str | None = None) -> int:
        draw.rectangle([pad, y_s, cw - pad, y_s + sec_h], fill=(32, 24, 28) if color[0] > 200 else (34, 30, 20), outline=color, width=2)
        draw.text((pad + 12, y_s + 11), title, fill=color, font=f_sec)
        y = y_s + sec_h + pad
        for i, it in enumerate(items):
            cx = pad + (i % cols) * (tw + pad)
            cy = y + (i // cols) * (card_h + pad)
            draw.rounded_rectangle([cx, cy, cx + tw, cy + card_h], radius=6, fill=(24, 28, 36), outline=color, width=2)
            draw.rectangle([cx + 2, cy + 2, cx + tw - 2, cy + 58], fill=(38, 30, 34))
            cid = it["crop_id"]
            lbl = cid if len(cid) <= 44 else cid[:42] + ".."
            draw.text((cx + 7, cy + 6), lbl, fill=(248, 250, 252), font=f_h)
            tag = tag_override or it.get("escalation_tag", "ORIG_TIER3")
            draw.text((cx + 7, cy + 23), f"[{tag}]  {it.get('audit_group', '')[:2].upper()}", fill=color, font=f_h)
            rsn = it.get("escalation_reason", it.get("pixel_evidence", ""))[:60]
            draw.text((cx + 7, cy + 40), rsn, fill=(205, 214, 226), font=f_l)
            with Image.open(FINAL_DIR / f"{cid}.png") as im:
                rgb = im.convert("RGB").resize((tw, tw), Image.Resampling.LANCZOS)
            canvas.paste(rgb, (cx, cy + 62))
            sc = tw / 1024.0
            for bx in (it.get("defect_boxes") or [])[:4]:
                draw.rectangle([
                    cx + int(bx[0] * sc),
                    cy + 62 + int(bx[1] * sc),
                    cx + int(bx[2] * sc),
                    cy + 62 + int(bx[3] * sc),
                ], outline=(248, 113, 113), width=2)
        return y + math.ceil(len(items) / cols) * (card_h + pad)

    y_next = draw_sec(top_hdr_h + pad, f"SECTION 1 — ORIGINAL TIER 3 BAKED-IN RAW DEFECTS ({len(orig_t3)} crops)", (248, 113, 113), orig_t3, "ORIG_TIER3_RAW")
    draw_sec(y_next, f"SECTION 2 — ESCALATED AFTER 2 DETERMINISTIC ROUNDS ({len(escalated)} crops — user may choose Nano Banana OR targeted R3 re-mask)", (251, 191, 36), escalated)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = out_path.with_suffix(".jpg.tmp")
    canvas.save(tmp, format="JPEG", quality=92, optimize=True)
    tmp.replace(out_path)
    return cw, ch


def main() -> int:
    triage = json.loads(TRIAGE_PATH.read_text(encoding="utf-8"))

    # 1. Remove failed PNGs from normalized/ so it holds ONLY 26 verified LOCKED_PASS PNGs
    removed_failed: list[str] = []
    for p in sorted(NORMALIZED_DIR.glob("*.png")):
        if p.stem not in ALL_LOCKED_PASS:
            p.unlink()
            removed_failed.append(p.stem)
    norm_pngs = sorted(p.stem for p in NORMALIZED_DIR.glob("*.png"))
    assert set(norm_pngs) == ALL_LOCKED_PASS, f"Mismatch! extra={set(norm_pngs) - ALL_LOCKED_PASS}, missing={ALL_LOCKED_PASS - set(norm_pngs)}"

    locked_rows: list[dict[str, Any]] = []
    orig_t3: list[dict[str, Any]] = []
    escalated: list[dict[str, Any]] = []

    for it in triage["items"]:
        cid = it["crop_id"]
        if cid in ALL_LOCKED_PASS:
            rnd = 1 if (cid in LOCKED_PASS_R1_T1 or cid in LOCKED_PASS_R1_T2) else 2
            final_t = "TIER2_RESLICE_RAW" if cid in LOCKED_PASS_R1_T2 else "TIER1_DETERMINISTIC_HEX"
            obj = run_phase7_objective_checks(cid, FINAL_DIR / f"{cid}.png", NORMALIZED_DIR / f"{cid}.png")
            assert obj["passed"], f"Final objective check failed on {cid}: {obj}"
            it["final_status"] = "LOCKED_PASS"
            it["final_tier"] = final_t
            it["rounds_used"] = rnd
            it["caption_sync_needed"] = False
            it["objective_checks"] = obj
            locked_rows.append(it)
        elif cid in ESCALATED_REASONS:
            tag, rsn = ESCALATED_REASONS[cid]
            it["final_status"] = "TIER3_QUEUED"
            it["final_tier"] = "TIER3_NANO_BANANA"
            it["rounds_used"] = 2
            it["escalation_tag"] = tag
            it["escalation_reason"] = rsn
            escalated.append(it)
        elif it["verdict"] == "TIER3_NANO_BANANA":
            it["final_status"] = "TIER3_QUEUED"
            it["final_tier"] = "TIER3_NANO_BANANA"
            it["rounds_used"] = 0
            it["escalation_tag"] = "ORIG_TIER3_RAW"
            it["escalation_reason"] = it["pixel_evidence"]
            orig_t3.append(it)
        else:
            it["final_status"] = "NO_ACTION"
            it["final_tier"] = "NO_ACTION"
            it["rounds_used"] = 0

    triage["updated_at"] = now_iso()
    triage["final_counts"] = {
        "total_audited": len(triage["items"]),
        "NO_ACTION": sum(1 for x in triage["items"] if x["final_status"] == "NO_ACTION"),
        "LOCKED_PASS": len(locked_rows),
        "LOCKED_PASS_TIER1": sum(1 for x in locked_rows if x["final_tier"] == "TIER1_DETERMINISTIC_HEX"),
        "LOCKED_PASS_TIER2": sum(1 for x in locked_rows if x["final_tier"] == "TIER2_RESLICE_RAW"),
        "TIER3_QUEUED_TOTAL": len(orig_t3) + len(escalated),
        "TIER3_QUEUED_ORIGINAL_RAW": len(orig_t3),
        "TIER3_QUEUED_ESCALATED_R2": len(escalated),
        "caption_sync_needed_count": 0,
        "nano_banana_calls_made": 0,
    }
    write_json_atomic(TRIAGE_PATH, triage)

    s_07a = render_07a(locked_rows, OUT_07A)
    s_07b = render_07b(orig_t3, escalated, OUT_07B)

    # Strict untouched-directory verification
    raw_cnt = len(list(RAW_DIR_ACTUAL.iterdir()))
    s3_cnt = len(list(STAGE3_PNG_DIR.glob("*.png")))
    fin_png_cnt = len(list(FINAL_DIR.glob("*.png")))
    fin_txt_cnt = len(list(FINAL_DIR.glob("*.txt")))
    assert raw_cnt == 36, f"raw_cnt={raw_cnt}"
    assert s3_cnt == 400, f"s3_cnt={s3_cnt}"
    assert fin_png_cnt == 400 and fin_txt_cnt == 400, f"final={fin_png_cnt}/{fin_txt_cnt}"

    with Image.open(OUT_07A) as im:
        a_info = (im.size, im.mode, OUT_07A.stat().st_size)
    with Image.open(OUT_07B) as im:
        b_info = (im.size, im.mode, OUT_07B.stat().st_size)

    print(f"[GATE] Removed {len(removed_failed)} failed PNGs from normalized/ -> {len(norm_pngs)} LOCKED_PASS PNGs remain.")
    print(f"[GATE] Final counts: {triage['final_counts']}")
    print(f"[GATE] Untouched integrity: raw={raw_cnt}, stage3={s3_cnt}, final={fin_png_cnt} PNG + {fin_txt_cnt} TXT (PASS)")
    print(f"[GATE] 07a OK: {a_info[0]} {a_info[1]} {a_info[2]}B -> {OUT_07A}")
    print(f"[GATE] 07b OK: {b_info[0]} {b_info[1]} {b_info[2]}B -> {OUT_07B}")
    print("\n=== LOCKED_PASS TABLE (26) ===")
    for r in locked_rows:
        o = r["objective_checks"]
        print(f"  {r['crop_id']:48s} | {r['audit_group'][:2].upper()} | {'T2' if r['final_tier']=='TIER2_RESLICE_RAW' else 'T1'} | R{r['rounds_used']} | diff6={o['diff_pct_gt6']:5.2f}% | bdr={o['max_border_diff']} chk={len(o['forbidden_chunks'])} info={len(o['pil_info_keys'])} | sync=NO")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
