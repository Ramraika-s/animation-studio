"""Update Phase 7 state.json for final 4 verified crops and build Gate 2 outputs.

Produces:
  - shows/_forges/lora_dataset_work/qa/07c_phase2_final_before_after.jpg
  - shows/_forges/lora_dataset_work/qa/phase2_defect_fix_audit.json

Strictly READ-ONLY on lora_dataset_raw/, stage3_processed/, and lora_dataset_final/.
"""

from __future__ import annotations

import json
import math
import sys
from collections import Counter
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
    STAGE3_PNG_DIR,
    WORK_DIR,
    WORKSPACE_ROOT,
    hex_to_rgb,
    load_font,
    now_iso,
)
from prepare_stage5_batches import scan_png_forbidden_chunks, write_json_atomic

RAW_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_raw"

PHASE7_DIR = WORK_DIR / "phase7_micro_fixes"
STATE_PATH = PHASE7_DIR / "state.json"
TRIAGE_PATH = PHASE7_DIR / "audit" / "phase2_micro_triage.json"
NORMALIZED_DIR = PHASE7_DIR / "normalized"
ESCALATIONS_DIR = PHASE7_DIR / "escalations"

OUT_SHEET_PATH = WORK_DIR / "qa" / "07c_phase2_final_before_after.jpg"
OUT_AUDIT_PATH = WORK_DIR / "qa" / "phase2_defect_fix_audit.json"


def verify_png_strict(png_path: Path, crop_id: str) -> dict[str, Any]:
    meta = json.loads((STAGE3_META_DIR / f"{crop_id}.json").read_text(encoding="utf-8"))
    exp_w, exp_h = int(meta["output_width"]), int(meta["output_height"])
    bg_hex = meta["bg_hex"]
    bg_rgb = np.array(hex_to_rgb(bg_hex), dtype=np.int16)
    exempt_bottom = bool(meta.get("anchored_bottom", False))

    forbidden = scan_png_forbidden_chunks(png_path)
    with Image.open(png_path) as im:
        mode = im.mode
        w, h = im.size
        info_keys = sorted(im.info.keys())
        arr = np.asarray(im, dtype=np.int16)

    border_diffs = [
        int(np.abs(arr[0, :, :] - bg_rgb).max()),
        int(np.abs(arr[:, 0, :] - bg_rgb).max()),
        int(np.abs(arr[:, -1, :] - bg_rgb).max()),
    ]
    if not exempt_bottom:
        border_diffs.append(int(np.abs(arr[-1, :, :] - bg_rgb).max()))
    max_border_diff = max(border_diffs)

    assert (w, h) == (exp_w, exp_h), f"{crop_id}: size {(w, h)} != {(exp_w, exp_h)}"
    assert mode == "RGB", f"{crop_id}: mode {mode} != RGB"
    assert not forbidden, f"{crop_id}: forbidden chunks {forbidden}"
    assert not info_keys, f"{crop_id}: PIL info keys {info_keys}"
    assert max_border_diff == 0, f"{crop_id}: max_border_diff={max_border_diff}"

    with Image.open(FINAL_DIR / f"{crop_id}.png") as im_b:
        b_arr = np.asarray(im_b.convert("RGB"), dtype=np.int16)
    dmax = np.abs(arr - b_arr).max(axis=2)
    diff_gt6 = round(float((dmax > 6).mean() * 100.0), 3)
    diff_gt0 = round(float((dmax > 0).mean() * 100.0), 3)

    return {
        "passed": True,
        "resolution": f"{w}x{h}",
        "mode": mode,
        "forbidden_chunks": forbidden,
        "pil_info_keys": info_keys,
        "bg_hex": bg_hex,
        "exempt_bottom": exempt_bottom,
        "max_border_diff": max_border_diff,
        "border_ok": True,
        "diff_pct_gt6": diff_gt6,
        "diff_pct_gt0": diff_gt0,
    }


def main() -> int:
    state = json.loads(STATE_PATH.read_text(encoding="utf-8"))
    triage = json.loads(TRIAGE_PATH.read_text(encoding="utf-8"))
    ts = now_iso()

    # Record verified final 4 crops (idempotent if re-run)
    final_four = {
        "chibi_character_pose_reference_sheet__p09_front": {
            "round": 2,
            "verifier": "Verifier_C_r2_tie_paste",
            "status": "PASS",
            "advisory": (
                "R2 0-quota feathered tie paste [500,445,575,535] seamless (diff=0 at knot/shaft/collar); "
                "sage halo dropped 7022->0 px; shoe gap cleared. Minor sub-visual note: enclosed pocket "
                "[416,370,438,396] median [244,240,229] (+2/+3/+1 vs #F2EDE4), 0 greenish px."
            ),
        },
        "chibi_character_pose_reference_sheet__p06_back": {
            "round": 1,
            "verifier": "Verifier_B_w3",
            "status": "PASS",
            "advisory": (
                "Halo and both enclosed gaps cleanly neutralized; minor uniform brightness lift "
                "(nondark core median dRGB=[+11,+13,+14], hues tightly locked within ~1-4 deg)."
            ),
        },
        "chibi_character_pose_reference_sheet__p08_front": {
            "round": 1,
            "verifier": "Verifier_B_w3",
            "status": "PASS",
            "advisory": (
                "14,139 halo px & bottom ground shadow cleanly removed; minor highlight lift "
                "(nondark core median dRGB=[+6,+4,+2]); hair/face/book/hands faithfully preserved."
            ),
        },
        "chibi_character_pose_reference_sheet__p11_front": {
            "round": 1,
            "verifier": "Verifier_B_w3",
            "status": "PASS",
            "advisory": (
                "Reference-grade pass: 14,980 halo px & ground shadow removed; core signed median "
                "dRGB=[0,0,-1], zero interior drift."
            ),
        },
    }

    for cid, rec in final_four.items():
        st = state["crops"][cid]
        if st.get("status") != "LOCKED_PASS":
            obj = verify_png_strict(NORMALIZED_DIR / f"{cid}.png", cid)
            st["status"] = "LOCKED_PASS"
            st["tier"] = "TIER3_NANO_BANANA"
            st["attempts"] = rec["round"]
            st["rounds_used"] = rec["round"]
            st["objective_checks"] = obj
            hist = st.setdefault("verify_history", [])
            hist.append(
                {
                    "round": rec["round"],
                    "verifier": rec["verifier"],
                    "status": rec["status"],
                    "advisory": rec["advisory"],
                }
            )
            st.pop("last_error", None)
            st["updated_at"] = ts

    state.pop("paused_reason", None)
    state["updated_at"] = ts
    write_json_atomic(STATE_PATH, state)

    # Strict 1:1 check between normalized/*.png and LOCKED_PASS in state.json
    norm_pngs = sorted(p.stem for p in NORMALIZED_DIR.glob("*.png"))
    norm_txts = sorted(p.stem for p in NORMALIZED_DIR.glob("*.txt"))
    locked_ids = sorted(cid for cid, st in state["crops"].items() if st.get("status") == "LOCKED_PASS")
    escalated_ids = sorted(cid for cid, st in state["crops"].items() if st.get("status") == "ESCALATED")
    pending_ids = sorted(cid for cid, st in state["crops"].items() if st.get("status") not in ("LOCKED_PASS", "ESCALATED"))

    assert norm_pngs == locked_ids, (
        f"1:1 mismatch! normalized_pngs={len(norm_pngs)} locked_ids={len(locked_ids)} "
        f"extra={set(norm_pngs)-set(locked_ids)} missing={set(locked_ids)-set(norm_pngs)}"
    )
    assert not pending_ids, f"Unresolved pending crops remain: {pending_ids}"

    # Verify every single normalized PNG meets clean-export hygiene + border=0
    tier_counts: Counter[str] = Counter()
    group_counts: Counter[str] = Counter()
    caption_synced_ids: list[str] = []
    t1_r1_pass = t1_r2_pass = t1_r3_pass = 0
    t2_r1_pass = 0
    t3_r1_pass = t3_r2_pass = 0
    locked_rows: list[dict[str, Any]] = []
    tier_transitions: Counter[str] = Counter()

    for cid in locked_ids:
        st = state["crops"][cid]
        norm_p = NORMALIZED_DIR / f"{cid}.png"
        obj = verify_png_strict(norm_p, cid)
        st["objective_checks"] = obj
        tier = st["tier"]
        orig_v = st.get("original_verdict", tier)
        if orig_v != tier:
            tier_transitions[f"{orig_v}->{tier}"] += 1
        tier_counts[tier] += 1
        group_counts[st.get("audit_group", "unknown")] += 1

        ru = int(st.get("rounds_used", 1))
        if tier == "TIER1_DETERMINISTIC_HEX":
            if ru == 1:
                t1_r1_pass += 1
            elif ru == 2:
                t1_r2_pass += 1
            else:
                t1_r3_pass += 1
        elif tier == "TIER2_RESLICE_RAW":
            t2_r1_pass += 1
        elif tier == "TIER3_NANO_BANANA":
            if ru == 1:
                t3_r1_pass += 1
            else:
                t3_r2_pass += 1

        if st.get("caption_synced"):
            caption_synced_ids.append(cid)

        locked_rows.append(
            {
                "crop_id": cid,
                "tier": tier,
                "original_verdict": orig_v,
                "audit_group": st.get("audit_group", "unknown"),
                "rounds_used": ru,
                "caption_synced": bool(st.get("caption_synced", False)),
                "before_path": str(FINAL_DIR / f"{cid}.png"),
                "after_path": str(norm_p),
                "objective_checks": obj,
            }
        )

    # Save refreshed objective checks in state.json
    write_json_atomic(STATE_PATH, state)

    # Sort contact sheet cleanly by final tier then crop_id
    t_rank = {"TIER1_DETERMINISTIC_HEX": 0, "TIER2_RESLICE_RAW": 1, "TIER3_NANO_BANANA": 2}
    locked_rows.sort(key=lambda r: (t_rank.get(r["tier"], 9), r["crop_id"]))

    # Render high-res side-by-side BEFORE | AFTER contact sheet (3 pairs per row)
    cols = 3
    pw = 340
    ph = 340
    pair_gap = 8
    pair_pad = 12
    card_w = pair_pad * 2 + pw * 2 + pair_gap
    card_hdr_h = 34
    card_h = card_hdr_h + ph + pair_pad
    pad = 18
    top_hdr_h = 98
    rows = max(1, math.ceil(len(locked_rows) / cols))
    cw = pad + cols * (card_w + pad)
    ch = top_hdr_h + pad + rows * (card_h + pad)
    assert ch < 60000, f"Contact sheet height {ch} exceeds JPEG limit"

    canvas = Image.new("RGB", (cw, ch), (15, 17, 22))
    draw = ImageDraw.Draw(canvas)
    f_title = load_font(28, bold=True)
    f_sub = load_font(17, bold=False)
    f_card = load_font(13, bold=True)

    no_action_items = [it for it in triage["items"] if it.get("verdict") == "NO_ACTION"]
    no_action_p2 = sum(1 for it in no_action_items if it.get("audit_group") == "phase2_unaudited")
    no_action_p1 = sum(1 for it in no_action_items if it.get("audit_group") == "phase1_audited")

    draw.text(
        (pad, 14),
        f"Phase 2 Gate 2 — Verified Fixes BEFORE | AFTER  ({len(locked_rows)} LOCKED_PASS, {len(escalated_ids)} ESCALATED)",
        fill=(242, 245, 250),
        font=f_title,
    )
    draw.text(
        (pad, 54),
        f"NO_ACTION={len(no_action_items)} (P2={no_action_p2}, P1={no_action_p1})  |  "
        f"TIER1={tier_counts['TIER1_DETERMINISTIC_HEX']}  |  "
        f"TIER2={tier_counts['TIER2_RESLICE_RAW']}  |  "
        f"TIER3={tier_counts['TIER3_NANO_BANANA']}  |  "
        f"CAPTION_SYNCED={len(caption_synced_ids)}  |  "
        f"100% bdr=0 chk=0 info=0",
        fill=(180, 194, 212),
        font=f_sub,
    )

    tier_colors = {
        "TIER1_DETERMINISTIC_HEX": (2, 119, 189),
        "TIER2_RESLICE_RAW": (239, 108, 0),
        "TIER3_NANO_BANANA": (198, 40, 40),
    }

    for idx, row in enumerate(locked_rows):
        r = idx // cols
        c = idx % cols
        x0 = pad + c * (card_w + pad)
        y0 = top_hdr_h + pad + r * (card_h + pad)
        t_col = tier_colors.get(row["tier"], (90, 100, 120))
        t_short = row["tier"].split("_")[0]
        sync_tag = "YES" if row["caption_synced"] else "NO"
        d6 = row["objective_checks"]["diff_pct_gt6"]

        draw.rounded_rectangle([x0, y0, x0 + card_w, y0 + card_h], radius=6, fill=(24, 28, 36), outline=t_col, width=3)
        draw.rectangle([x0 + 2, y0 + 2, x0 + card_w - 2, y0 + card_hdr_h - 2], fill=t_col)
        hdr = f"{row['crop_id']} | {t_short} | R{row['rounds_used']} | d6={d6:.1f}% | SYNC:{sync_tag}"
        draw.text((x0 + 8, y0 + 9), hdr, fill=(255, 255, 255), font=f_card)

        for pi, key in enumerate(("before_path", "after_path")):
            px = x0 + pair_pad + pi * (pw + pair_gap)
            py = y0 + card_hdr_h + 2
            with Image.open(row[key]) as im:
                rgb = im.convert("RGB")
                rgb.thumbnail((pw, ph), Image.Resampling.LANCZOS)
                ox = px + (pw - rgb.width) // 2
                oy = py + (ph - rgb.height) // 2
                canvas.paste(rgb, (ox, oy))

    OUT_SHEET_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp_jpg = OUT_SHEET_PATH.with_suffix(".jpg.tmp")
    canvas.save(tmp_jpg, format="JPEG", quality=92, optimize=True)
    tmp_jpg.replace(OUT_SHEET_PATH)
    # PIL re-open verify
    with Image.open(OUT_SHEET_PATH) as chk_im:
        chk_im.load()
        sheet_w, sheet_h = chk_im.size

    # Verify untouched integrity
    raw_count = sum(1 for p in RAW_DIR.iterdir() if p.is_file() and not p.name.startswith("."))
    stage3_png_count = len(list(STAGE3_PNG_DIR.glob("*.png")))
    final_png_count = len(list(FINAL_DIR.glob("*.png")))
    final_txt_count = len(list(FINAL_DIR.glob("*.txt")))

    assert raw_count == 36, f"lora_dataset_raw changed! count={raw_count}"
    assert stage3_png_count == 400, f"stage3_processed changed! count={stage3_png_count}"
    assert final_png_count == 400, f"lora_dataset_final PNG changed! count={final_png_count}"
    assert final_txt_count == 400, f"lora_dataset_final TXT changed! count={final_txt_count}"

    escalations = []
    for cid in escalated_ids:
        pkt_dir = ESCALATIONS_DIR / cid
        escalations.append(
            {
                "crop_id": cid,
                "packet_dir": str(pkt_dir),
                "advisory_report": str(pkt_dir / "advisory_report.md"),
                "comparison_strip": str(pkt_dir / "comparison_strip.jpg"),
            }
        )

    audit = {
        "generated_at": ts,
        "phase": "phase2_micro_fixes_gate2",
        "total_dataset_crops": 400,
        "total_prescan_flagged": len(triage["items"]),
        "no_action_count": len(no_action_items),
        "no_action_breakdown": {
            "phase2_unaudited": no_action_p2,
            "phase1_audited": no_action_p1,
        },
        "queued_fix_count": len(state["crops"]),
        "locked_pass_count": len(locked_rows),
        "escalation_count": len(escalated_ids),
        "pending_count": len(pending_ids),
        "normalized_png_count": len(norm_pngs),
        "normalized_txt_count": len(norm_txts),
        "final_tier_counts": dict(sorted(tier_counts.items())),
        "audit_group_counts": dict(sorted(group_counts.items())),
        "tier_transitions": dict(sorted(tier_transitions.items())),
        "pass_round_breakdown": {
            "TIER1_DETERMINISTIC_HEX": {"r1": t1_r1_pass, "r2": t1_r2_pass, "r3": t1_r3_pass},
            "TIER2_RESLICE_RAW": {"r1": t2_r1_pass},
            "TIER3_NANO_BANANA": {"r1": t3_r1_pass, "r2_0quota_tie_paste": t3_r2_pass},
        },
        "wave_breakdown": {
            "wave_01_tier3": 5,
            "wave_02_tier3": 4,
            "wave_03_tier3": 3,
        },
        "caption_sync_count": len(caption_synced_ids),
        "caption_synced_crop_ids": sorted(caption_synced_ids),
        "caption_sync_details": {
            "chibi_character_pose_reference_sheet__p13_front": {
                "change": "tiny sweat drops -> a tiny sweat drop",
                "word_count": 51,
                "lint_errors": 0,
                "visual_sync_verified": True,
                "note": (
                    "Pre-existing leg asymmetry (tall dark boot/stocking on back leg vs bare skin "
                    "above short ankle boot on front leg) inherited identically from BEFORE."
                ),
            }
        },
        "advisory_notes": {
            "chibi_character_pose_reference_sheet__p06_back": (
                "Minor uniform exposure lift (nondark core median dRGB=[+11,+13,+14]), hues locked ~1-4 deg."
            ),
            "chibi_character_pose_reference_sheet__p08_front": (
                "Minor highlight lift (nondark core median dRGB=[+6,+4,+2]), 14,139 halo px removed."
            ),
            "chibi_character_pose_reference_sheet__p09_front": (
                "R2 0-quota feathered tie paste [500,445,575,535] (diff=0 vs orig); enclosed pocket "
                "[416,370,438,396] median [244,240,229] (+2/+3/+1 vs #F2EDE4), 0 greenish px."
            ),
            "chibi_character_pose_reference_sheet__p11_front": (
                "Reference-grade pass: 14,980 halo px removed, core signed median dRGB=[0,0,-1]."
            ),
        },
        "check7_sheet_verdicts": {
            "Gemini_Generated_Image_dbc214ccf291d9ef.png": "PASS_NO_ACTION",
            "Chibi Character Pose Reference Sheet.png": (
                "NEEDS_SHEET_CLEANUP (20 light-backed crops cleaned; 8 #8FA89B-backed crops left untouched)"
            ),
        },
        "escalations": escalations,
        "untouched_verification": {
            "lora_dataset_raw_file_count": raw_count,
            "stage3_processed_png_count": stage3_png_count,
            "lora_dataset_final_png_count": final_png_count,
            "lora_dataset_final_txt_count": final_txt_count,
        },
        "contact_sheet_path": str(OUT_SHEET_PATH),
        "contact_sheet_dimensions": f"{sheet_w}x{sheet_h}",
        "contact_sheet_size_kb": OUT_SHEET_PATH.stat().st_size // 1024,
        "items": locked_rows,
    }
    write_json_atomic(OUT_AUDIT_PATH, audit)

    print("[PHASE 2 GATE 2 OUTPUTS OK]")
    print(f"  LOCKED_PASS={len(locked_rows)} | ESCALATED={len(escalated_ids)} | PENDING={len(pending_ids)} | NO_ACTION={len(no_action_items)}")
    print(f"  Tiers: T1={tier_counts['TIER1_DETERMINISTIC_HEX']} T2={tier_counts['TIER2_RESLICE_RAW']} T3={tier_counts['TIER3_NANO_BANANA']}")
    print(f"  1:1 normalized PNGs={len(norm_pngs)}, TXTs={len(norm_txts)} | caption_synced={caption_synced_ids}")
    print(f"  Untouched: raw={raw_count} stage3={stage3_png_count} final_png={final_png_count} final_txt={final_txt_count}")
    print(f"  Sheet: {OUT_SHEET_PATH} ({sheet_w}x{sheet_h}px, {OUT_SHEET_PATH.stat().st_size // 1024} KB)")
    print(f"  Audit: {OUT_AUDIT_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
