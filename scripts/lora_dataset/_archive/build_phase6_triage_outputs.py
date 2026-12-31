"""Merge 4 Phase 6 triage chunk JSONs into triage_plan.json and render 05a_triage_73_contact_sheet.jpg.

Uses Python 3.12+ stdlib + Pillow only (no OpenCV). NEVER modifies raw sheets,
stage3_processed/, or lora_dataset_final/.
"""

from __future__ import annotations

import json
import math
import sys
import textwrap
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
WORK_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work"
ADVISORY_PATH = WORK_DIR / "qa" / "stage5_image_defects_advisory.json"
PHASE6_DIR = WORK_DIR / "phase6_defect_fixes"
TRIAGE_DIR = PHASE6_DIR / "triage"
GOLDEN_PATH = TRIAGE_DIR / "golden_anchors.json"
OUT_PLAN_PATH = TRIAGE_DIR / "triage_plan.json"
OUT_SHEET_PATH = WORK_DIR / "qa" / "05a_triage_73_contact_sheet.jpg"

BUCKET_ORDER = (
    "NO_ACTION",
    "TIER1_DETERMINISTIC_HEX",
    "TIER2_RESLICE_RAW",
    "TIER3_NANO_BANANA",
)

BUCKET_STYLE: dict[str, dict[str, Any]] = {
    "NO_ACTION": {"tag": "NO_ACTION", "color": (46, 125, 50), "bg": (22, 34, 24)},
    "TIER1_DETERMINISTIC_HEX": {"tag": "TIER1", "color": (2, 119, 189), "bg": (18, 30, 40)},
    "TIER2_RESLICE_RAW": {"tag": "TIER2", "color": (239, 108, 0), "bg": (40, 28, 16)},
    "TIER3_NANO_BANANA": {"tag": "TIER3", "color": (198, 40, 40), "bg": (40, 20, 22)},
}


def load_font(size: int, bold: bool = False) -> ImageFont.ImageFont:
    candidates = (
        [
            "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Bold.ttf",
            "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Regular.ttf",
            "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    )
    for fp in candidates:
        if Path(fp).is_file():
            try:
                return ImageFont.truetype(fp, size=size)
            except OSError:
                pass
    return ImageFont.load_default()


def write_json_atomic(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    tmp.replace(path)


def main() -> int:
    advisory = json.loads(ADVISORY_PATH.read_text(encoding="utf-8"))
    golden = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))

    # Load all chunk manifests for metadata.
    meta_by_id: dict[str, dict[str, Any]] = {}
    for idx in range(1, 5):
        cp = TRIAGE_DIR / f"chunk_0{idx}.json"
        if not cp.is_file():
            raise FileNotFoundError(f"Missing chunk manifest: {cp}")
        cdata = json.loads(cp.read_text(encoding="utf-8"))
        for rec in cdata["crops"]:
            meta_by_id[rec["crop_id"]] = rec

    # Load all 4 triage result JSONs.
    triage_by_id: dict[str, dict[str, Any]] = {}
    for idx in range(1, 5):
        rp = TRIAGE_DIR / f"chunk_0{idx}_result.json"
        if not rp.is_file():
            raise FileNotFoundError(f"Missing chunk result: {rp}")
        rdata = json.loads(rp.read_text(encoding="utf-8"))
        if not isinstance(rdata, dict):
            raise ValueError(f"{rp} must be a JSON object mapping crop_id -> result")
        for cid, entry in rdata.items():
            if cid in triage_by_id:
                raise ValueError(f"Duplicate crop_id across chunk results: {cid}")
            triage_by_id[cid] = entry

    expected_ids = [x["crop_id"] for x in advisory]
    expected_set = set(expected_ids)
    got_set = set(triage_by_id.keys())
    if expected_set != got_set:
        raise ValueError(
            f"Crop ID mismatch: missing={sorted(expected_set - got_set)} extra={sorted(got_set - expected_set)}"
        )

    items: list[dict[str, Any]] = []
    bucket_counts: Counter[str] = Counter()
    validation_errors: list[str] = []

    for cid in expected_ids:
        meta = meta_by_id[cid]
        res = triage_by_id[cid]
        bucket = str(res.get("bucket") or "").strip()
        if bucket not in BUCKET_ORDER:
            validation_errors.append(f"{cid}: invalid bucket={bucket!r}")
            continue

        raw_ok = bool(res.get("raw_pixels_available", False))
        no_act_just = str(res.get("no_action_justification") or "").strip()
        if bucket == "NO_ACTION" and not no_act_just:
            validation_errors.append(f"{cid}: NO_ACTION missing no_action_justification")
        if bucket == "TIER2_RESLICE_RAW" and not raw_ok:
            validation_errors.append(f"{cid}: TIER2_RESLICE_RAW has raw_pixels_available=False")

        short_label = str(res.get("short_label") or "").strip()
        if not short_label:
            short_label = bucket
        bucket_counts[bucket] += 1

        items.append(
            {
                "crop_id": cid,
                "batch_id": meta["batch_id"],
                "sheet_type": meta["sheet_type"],
                "source_filename": meta["source_filename"],
                "slot_id": meta["slot_id"],
                "slot_bbox_in_sheet": meta["slot_bbox_in_sheet"],
                "bg_hex": meta.get("bg_hex"),
                "bg_color_name": meta.get("bg_color_name"),
                "view_hint": meta.get("view_hint"),
                "output_width": meta["output_width"],
                "output_height": meta["output_height"],
                "stage3_image_path": meta["stage3_image_path"],
                "raw_sheet_path": meta["raw_sheet_path"],
                "raw_context_path": meta["raw_context_path"],
                "advisory_defect_codes": meta["defect_codes"],
                "advisory_note": meta["advisory_note"],
                "bucket": bucket,
                "raw_pixels_available": raw_ok,
                "exact_defect_location": str(res.get("exact_defect_location") or "").strip(),
                "exact_fix_plan": str(res.get("exact_fix_plan") or "").strip(),
                "short_label": short_label[:48],
                "no_action_justification": no_act_just,
            }
        )

    if validation_errors:
        print("VALIDATION ERRORS:", file=sys.stderr)
        for err in validation_errors:
            print("  -", err, file=sys.stderr)
        return 1

    # Ordered bucket counts dictionary.
    ordered_counts = {b: int(bucket_counts.get(b, 0)) for b in BUCKET_ORDER}

    plan = {
        "generated_at": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "total_entries": len(items),
        "golden_anchors": golden["anchors"],
        "bucket_counts": ordered_counts,
        "items": items,
    }
    write_json_atomic(OUT_PLAN_PATH, plan)

    # Render contact sheet grouped/sorted by bucket so scanning is effortless.
    bucket_rank = {b: i for i, b in enumerate(BUCKET_ORDER)}
    sorted_items = sorted(items, key=lambda x: (bucket_rank[x["bucket"]], x["batch_id"], x["crop_id"]))

    cols = 6
    card_w = 380
    card_h = 456
    thumb_sz = 360
    pad = 16
    header_h = 112
    rows = math.ceil(len(sorted_items) / cols)
    canvas_w = pad + cols * (card_w + pad)
    canvas_h = header_h + pad + rows * (card_h + pad)

    canvas = Image.new("RGB", (canvas_w, canvas_h), (17, 19, 24))
    draw = ImageDraw.Draw(canvas)

    f_title = load_font(30, bold=True)
    f_sub = load_font(18, bold=False)
    f_tag = load_font(15, bold=True)
    f_id = load_font(13, bold=True)
    f_lbl = load_font(14, bold=False)

    draw.text(
        (pad, 16),
        f"Phase 6 Gate 1 — 73-Entry Advisory Defect Visual Triage  (Total: {len(items)})",
        fill=(240, 244, 248),
        font=f_title,
    )

    lx = pad
    ly = 62
    for b in BUCKET_ORDER:
        st = BUCKET_STYLE[b]
        cnt = ordered_counts[b]
        draw.rectangle([lx, ly, lx + 22, ly + 22], fill=st["color"], outline=(255, 255, 255), width=1)
        label = f"{st['tag']} ({b}): {cnt}"
        draw.text((lx + 30, ly + 1), label, fill=(225, 230, 238), font=f_sub)
        lx += int(draw.textlength(label, font=f_sub)) + 58

    for idx, it in enumerate(sorted_items):
        r = idx // cols
        c = idx % cols
        x0 = pad + c * (card_w + pad)
        y0 = header_h + pad + r * (card_h + pad)
        st = BUCKET_STYLE[it["bucket"]]
        col = st["color"]

        draw.rounded_rectangle([x0, y0, x0 + card_w, y0 + card_h], radius=8, fill=st["bg"], outline=col, width=4)
        # Top colored banner bar.
        draw.rectangle([x0 + 2, y0 + 2, x0 + card_w - 2, y0 + 30], fill=col)
        raw_tag = "  [RAW OK]" if it["raw_pixels_available"] else ""
        draw.text((x0 + 10, y0 + 7), f"[{st['tag']}]{raw_tag}   {it['batch_id']}", fill=(255, 255, 255), font=f_tag)

        # Thumbnail.
        tx = x0 + (card_w - thumb_sz) // 2
        ty = y0 + 36
        draw.rectangle([tx - 1, ty - 1, tx + thumb_sz, ty + thumb_sz], fill=(10, 12, 16), outline=(55, 62, 74))
        with Image.open(it["stage3_image_path"]) as im:
            rgb = im.convert("RGB")
            rgb.thumbnail((thumb_sz, thumb_sz), Image.Resampling.LANCZOS)
            ox = tx + (thumb_sz - rgb.width) // 2
            oy = ty + (thumb_sz - rgb.height) // 2
            canvas.paste(rgb, (ox, oy))

        # Crop ID and short defect label.
        cid_disp = it["crop_id"]
        if len(cid_disp) > 40:
            cid_disp = cid_disp[:18] + "..." + cid_disp[-19:]
        draw.text((x0 + 10, ty + thumb_sz + 6), cid_disp, fill=(138, 196, 255), font=f_id)

        wrapped = textwrap.wrap(it["short_label"], width=36)[:2]
        for li, line in enumerate(wrapped):
            draw.text((x0 + 10, ty + thumb_sz + 24 + li * 16), line, fill=(235, 238, 244), font=f_lbl)

    OUT_SHEET_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp_jpg = OUT_SHEET_PATH.with_suffix(".jpg.tmp")
    canvas.save(tmp_jpg, format="JPEG", quality=92, optimize=True)
    tmp_jpg.replace(OUT_SHEET_PATH)

    # Confirm JPG opens cleanly.
    with Image.open(OUT_SHEET_PATH) as check:
        w, h = check.size

    print(f"[TRIAGE MERGE OK] {len(items)} items -> {OUT_PLAN_PATH}")
    print(f"  Bucket counts: {ordered_counts}")
    print(f"  Contact sheet: {OUT_SHEET_PATH} ({w}x{h}px, {OUT_SHEET_PATH.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
