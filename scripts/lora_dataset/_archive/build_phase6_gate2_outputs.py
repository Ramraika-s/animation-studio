"""Render Gate 2 high-resolution side-by-side BEFORE | AFTER contact sheet and audit JSON.

Uses Python 3.12+ stdlib + Pillow (zero OpenCV). NEVER modifies raw sheets,
stage3_processed/, or lora_dataset_final/.
"""

from __future__ import annotations

import json
import math
import sys
from collections import Counter
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import (
    ESCALATIONS_DIR,
    FINAL_DIR,
    NORMALIZED_DIR,
    STAGE3_PNG_DIR,
    WORK_DIR,
    load_font,
    load_state,
    load_triage_plan,
    now_iso,
)
from prepare_stage5_batches import write_json_atomic

OUT_SHEET_PATH = WORK_DIR / "qa" / "05b_phase1_fixes_before_after.jpg"
OUT_AUDIT_PATH = WORK_DIR / "qa" / "phase1_defect_fix_audit.json"


def main() -> int:
    plan = load_triage_plan()
    state = load_state()

    tier_counts: Counter[str] = Counter()
    r1_pass_by_tier: Counter[str] = Counter()
    r1_total_by_tier: Counter[str] = Counter()
    r2_pass_by_tier: Counter[str] = Counter()
    r2_total_by_tier: Counter[str] = Counter()
    locked_rows: list[dict[str, Any]] = []
    escalations: list[dict[str, Any]] = []
    caption_synced_ids: list[str] = []
    promoted_t1_t2: list[str] = []
    promoted_t2_t3: list[str] = []
    no_action_ids: list[str] = []

    for it in plan["items"]:
        cid = it["crop_id"]
        st = state["crops"][cid]
        orig_b = st.get("original_bucket", it["bucket"])
        final_t = st.get("tier", orig_b)
        status = st.get("status", "PENDING")

        if orig_b == "NO_ACTION":
            no_action_ids.append(cid)
            tier_counts["NO_ACTION"] += 1
            continue

        if orig_b == "TIER1_DETERMINISTIC_HEX" and final_t == "TIER2_RESLICE_RAW":
            promoted_t1_t2.append(cid)
        if orig_b == "TIER2_RESLICE_RAW" and final_t == "TIER3_NANO_BANANA":
            promoted_t2_t3.append(cid)

        tier_counts[final_t] += 1
        hist = st.get("verify_history") or []
        r1 = next((h for h in hist if h.get("round") == 1 and h.get("tier", "").startswith(final_t.split("_")[0])), None)
        if r1 is None and hist:
            r1 = hist[-1]
        if r1:
            r1_total_by_tier[final_t] += 1
            if r1.get("status") == "PASS":
                r1_pass_by_tier[final_t] += 1

        r2 = next((h for h in hist if h.get("round") == 2 and h.get("tier", "").startswith(final_t.split("_")[0])), None)
        if r2:
            r2_total_by_tier[final_t] += 1
            if r2.get("status") == "PASS":
                r2_pass_by_tier[final_t] += 1

        if st.get("caption_synced"):
            caption_synced_ids.append(cid)

        if status == "LOCKED_PASS":
            locked_rows.append(
                {
                    "crop_id": cid,
                    "tier": final_t,
                    "original_bucket": orig_b,
                    "rounds_used": int(st.get("rounds_used", 1)),
                    "caption_synced": bool(st.get("caption_synced", False)),
                    "before_path": str(STAGE3_PNG_DIR / f"{cid}.png"),
                    "after_path": str(NORMALIZED_DIR / f"{cid}.png"),
                    "objective_checks": st.get("objective_checks", {}),
                }
            )
        elif status == "ESCALATED":
            pkt_dir = ESCALATIONS_DIR / cid
            escalations.append(
                {
                    "crop_id": cid,
                    "tier": final_t,
                    "original_bucket": orig_b,
                    "packet_dir": str(pkt_dir),
                    "advisory_report": str(pkt_dir / "advisory_report.md"),
                    "comparison_strip": str(pkt_dir / "comparison_strip.jpg"),
                }
            )

    # Sort contact sheet cleanly by final tier then crop_id.
    t_rank = {"TIER1_DETERMINISTIC_HEX": 0, "TIER2_RESLICE_RAW": 1, "TIER3_NANO_BANANA": 2}
    locked_rows.sort(key=lambda r: (t_rank.get(r["tier"], 9), r["crop_id"]))

    # Render high-res side-by-side BEFORE | AFTER contact sheet (3 pairs per row).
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

    canvas = Image.new("RGB", (cw, ch), (15, 17, 22))
    draw = ImageDraw.Draw(canvas)
    f_title = load_font(28, bold=True)
    f_sub = load_font(17, bold=False)
    f_card = load_font(13, bold=True)

    draw.text(
        (pad, 14),
        f"Phase 6 Gate 2 — Verified Fixes BEFORE | AFTER  ({len(locked_rows)} LOCKED_PASS, {len(escalations)} ESCALATED)",
        fill=(242, 245, 250),
        font=f_title,
    )
    draw.text(
        (pad, 54),
        f"NO_ACTION={len(no_action_ids)}  |  TIER1={tier_counts['TIER1_DETERMINISTIC_HEX']}  |  "
        f"TIER2={tier_counts['TIER2_RESLICE_RAW']}  |  TIER3={tier_counts['TIER3_NANO_BANANA']}  |  "
        f"T1->T2={len(promoted_t1_t2)}  |  T2->T3={len(promoted_t2_t3)}  |  CAPTION_SYNCED={len(caption_synced_ids)}",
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

        draw.rounded_rectangle([x0, y0, x0 + card_w, y0 + card_h], radius=6, fill=(24, 28, 36), outline=t_col, width=3)
        draw.rectangle([x0 + 2, y0 + 2, x0 + card_w - 2, y0 + card_hdr_h - 2], fill=t_col)
        hdr = f"{row['crop_id']}  |  {t_short}  |  R{row['rounds_used']}  |  PASS  |  SYNC:{sync_tag}"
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

    audit = {
        "generated_at": now_iso(),
        "total_advisory_entries": len(plan["items"]),
        "no_action_count": len(no_action_ids),
        "no_action_crop_ids": sorted(no_action_ids),
        "queued_fix_count": len(plan["items"]) - len(no_action_ids),
        "locked_pass_count": len(locked_rows),
        "escalation_count": len(escalations),
        "pending_count": len(plan["items"]) - len(no_action_ids) - len(locked_rows) - len(escalations),
        "final_tier_counts": dict(sorted(tier_counts.items())),
        "promoted_tier1_to_tier2": sorted(promoted_t1_t2),
        "promoted_tier2_to_tier3": sorted(promoted_t2_t3),
        "r1_pass_by_tier": {
            t: {"passed": int(r1_pass_by_tier[t]), "total": int(r1_total_by_tier[t])}
            for t in sorted(r1_total_by_tier)
        },
        "r2_pass_by_tier": {
            t: {"passed": int(r2_pass_by_tier[t]), "total": int(r2_total_by_tier[t])}
            for t in sorted(r2_total_by_tier)
        },
        "caption_sync_count": len(caption_synced_ids),
        "caption_synced_crop_ids": sorted(caption_synced_ids),
        "escalations": escalations,
        "untouched_verification": {
            "stage3_processed_png_count": len(list(STAGE3_PNG_DIR.glob("*.png"))),
            "lora_dataset_final_png_count": len(list(FINAL_DIR.glob("*.png"))),
            "lora_dataset_final_txt_count": len(list(FINAL_DIR.glob("*.txt"))),
        },
        "contact_sheet_path": str(OUT_SHEET_PATH),
    }
    write_json_atomic(OUT_AUDIT_PATH, audit)

    print(f"[GATE 2 OUTPUTS OK]")
    print(f"  LOCKED_PASS={len(locked_rows)} | ESCALATED={len(escalations)} | PENDING={audit['pending_count']} | NO_ACTION={len(no_action_ids)}")
    print(f"  Contact sheet: {OUT_SHEET_PATH} ({canvas.size[0]}x{canvas.size[1]}px, {OUT_SHEET_PATH.stat().st_size // 1024} KB)")
    print(f"  Audit JSON:    {OUT_AUDIT_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
