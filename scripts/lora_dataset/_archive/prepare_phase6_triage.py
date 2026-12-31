"""Prepare read-only raw-sheet context crops and 4 triage chunks for all 73 advisory defects.

Uses Python 3.12+ stdlib + Pillow only (no OpenCV). NEVER modifies raw sheets,
stage3_processed/, or lora_dataset_final/.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

from PIL import Image

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_raw"
WORK_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work"
STAGE3_META_DIR = WORK_DIR / "stage3_meta"
STAGE3_PNG_DIR = WORK_DIR / "stage3_processed"
FINAL_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_final"
ADVISORY_PATH = WORK_DIR / "qa" / "stage5_image_defects_advisory.json"

PHASE6_DIR = WORK_DIR / "phase6_defect_fixes"
TRIAGE_DIR = PHASE6_DIR / "triage"
RAW_CONTEXT_DIR = TRIAGE_DIR / "raw_context"

PAD_PX = 140
MAX_CONTEXT_LONG_EDGE = 1400


def write_json_atomic(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    tmp.replace(path)


def main() -> int:
    # Ensure full Phase 6 directory tree exists.
    for sub in (
        TRIAGE_DIR,
        RAW_CONTEXT_DIR,
        PHASE6_DIR / "tier1_hex",
        PHASE6_DIR / "tier2_reslice",
        PHASE6_DIR / "tier3_nanobanana",
        PHASE6_DIR / "normalized",
        PHASE6_DIR / "verify_strips",
        PHASE6_DIR / "escalations",
    ):
        sub.mkdir(parents=True, exist_ok=True)

    advisory: list[dict[str, Any]] = json.loads(ADVISORY_PATH.read_text(encoding="utf-8"))
    if len(advisory) != 73:
        print(f"WARNING: Expected 73 advisory entries, got {len(advisory)}", file=sys.stderr)

    # Cache open dimensions per raw sheet filename so each sheet is only opened once per run.
    records: list[dict[str, Any]] = []
    by_sheet: dict[str, list[dict[str, Any]]] = {}

    for entry in advisory:
        cid = entry["crop_id"]
        meta_path = STAGE3_META_DIR / f"{cid}.json"
        if not meta_path.is_file():
            raise FileNotFoundError(f"Missing stage3_meta for {cid}: {meta_path}")
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        src_fn = meta["source_filename"]
        raw_sheet_path = RAW_DIR / src_fn
        if not raw_sheet_path.is_file():
            raise FileNotFoundError(f"Missing raw sheet for {cid}: {raw_sheet_path}")

        stage3_path = STAGE3_PNG_DIR / f"{cid}.png"
        if not stage3_path.is_file():
            raise FileNotFoundError(f"Missing stage3 PNG for {cid}: {stage3_path}")

        txt_path = FINAL_DIR / f"{cid}.txt"
        caption = txt_path.read_text(encoding="utf-8").strip() if txt_path.is_file() else ""

        bbox = meta.get("slot_bbox_in_sheet")
        if not bbox or len(bbox) != 4:
            raise ValueError(f"Missing/invalid slot_bbox_in_sheet for {cid}: {bbox}")

        raw_ctx_path = RAW_CONTEXT_DIR / f"{cid}_raw.png"
        rec = {
            "crop_id": cid,
            "batch_id": entry.get("batch_id", ""),
            "defect_codes": list(entry.get("defect_codes") or []),
            "advisory_note": str(entry.get("notes") or "").strip(),
            "source_filename": src_fn,
            "sheet_slug": meta.get("sheet_slug", ""),
            "sheet_type": meta.get("sheet_type", ""),
            "slot_id": meta.get("slot_id", ""),
            "slot_bbox_in_sheet": [int(v) for v in bbox],
            "bg_hex": meta.get("bg_hex"),
            "bg_color_name": meta.get("bg_color_name"),
            "view_hint": meta.get("view_hint"),
            "output_width": int(meta.get("output_width", 1024)),
            "output_height": int(meta.get("output_height", 1024)),
            "anchored_bottom": bool(meta.get("anchored_bottom", False)),
            "stage3_image_path": str(stage3_path),
            "raw_sheet_path": str(raw_sheet_path),
            "raw_context_path": str(raw_ctx_path),
            "locked_caption": caption,
        }
        records.append(rec)
        by_sheet.setdefault(src_fn, []).append(rec)

    # Extract padded read-only context crops from untouched raw sheets.
    created_ctx = 0
    for src_fn, sheet_recs in sorted(by_sheet.items()):
        raw_sheet_path = RAW_DIR / src_fn
        with Image.open(raw_sheet_path) as sheet_im:
            sheet_rgb = sheet_im.convert("RGB")
            sw, sh = sheet_rgb.size
            for rec in sheet_recs:
                x1, y1, x2, y2 = rec["slot_bbox_in_sheet"]
                # Support both (x1, y1, x2, y2) and verify ordering.
                if x2 <= x1 or y2 <= y1:
                    raise ValueError(f"Invalid bbox ordering for {rec['crop_id']}: {rec['slot_bbox_in_sheet']}")
                cx1 = max(0, x1 - PAD_PX)
                cy1 = max(0, y1 - PAD_PX)
                cx2 = min(sw, x2 + PAD_PX)
                cy2 = min(sh, y2 + PAD_PX)
                rec["raw_context_bbox"] = [cx1, cy1, cx2, cy2]
                rec["raw_sheet_size"] = [sw, sh]

                out_path = Path(rec["raw_context_path"])
                crop = sheet_rgb.crop((cx1, cy1, cx2, cy2))
                cw, ch = crop.size
                if max(cw, ch) > MAX_CONTEXT_LONG_EDGE:
                    scale = MAX_CONTEXT_LONG_EDGE / float(max(cw, ch))
                    new_sz = (max(1, int(round(cw * scale))), max(1, int(round(ch * scale))))
                    crop = crop.resize(new_sz, Image.Resampling.LANCZOS)
                crop.save(out_path, format="PNG", pnginfo=None, compress_level=6)
                created_ctx += 1

    # Partition into 4 ordered chunks: 19, 18, 18, 18 = 73.
    slices = [
        ("chunk_01", records[0:19]),
        ("chunk_02", records[19:37]),
        ("chunk_03", records[37:55]),
        ("chunk_04", records[55:73]),
    ]
    seen: set[str] = set()
    for name, items in slices:
        for it in items:
            if it["crop_id"] in seen:
                raise RuntimeError(f"Duplicate crop_id in chunking: {it['crop_id']}")
            seen.add(it["crop_id"])
            if not Path(it["raw_context_path"]).is_file():
                raise RuntimeError(f"Missing raw_context PNG: {it['raw_context_path']}")
        write_json_atomic(
            TRIAGE_DIR / f"{name}.json",
            {"chunk_id": name, "crop_count": len(items), "crops": items},
        )
        print(f"Wrote {TRIAGE_DIR / (name + '.json')} ({len(items)} crops)")

    assert len(seen) == len(records), f"Unique count mismatch: {len(seen)} vs {len(records)}"
    print(f"[PREP OK] {len(records)} unique crops, {created_ctx} raw_context PNGs extracted from {len(by_sheet)} raw sheets.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
