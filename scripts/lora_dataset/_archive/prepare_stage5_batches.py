"""Pre-flight verification and resumable batch partitioning for Stage 5 LoRA captioning.

Uses only Python 3.12+ stdlib + Pillow (no OpenCV) so it runs identically in both
system python3 and .venv-lora/bin/python. Never modifies raw sheets or Stage 3 PNGs.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from collections import Counter
from pathlib import Path
from typing import Any

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
STAGE3_PNG_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work" / "stage3_processed"
STAGE3_META_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work" / "stage3_meta"
REJECT_LIST_PATH = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work" / "qa" / "reject_list.txt"
BATCHES_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work" / "stage5_batches"

FORBIDDEN_PNG_CHUNKS = {b"tEXt", b"iTXt", b"zTXt", b"eXIf", b"iCCP", b"caBX"}
SKIPPED_SHEETS = ("overview_char-1", "overview_char-2")

REQUIRED_CREAM_OVERRIDES = (
    "gemini_8f4343d74b5b861f__p01_front",
    "gemini_d795b56b9988ce89__p09_front",
)

PILOT_BATCH_00_IDS = [
    "chibi_character_pose_reference_sheet__p01_back",
    "chibi_character_pose_reference_sheet__p06_back",
    "gemini_491bfee47c9ede3b__r1_c01",
    "gemini_8f4343d74b5b861f__p01_front",
    "chibi_historical_stories_in_six_scenes__r1_c01",
    "chibi_historical_stories_in_six_scenes__r2_c03",
    "gemini_2fe14637b908bca4__r2_c04",
    "gemini_6cdf44fbd5683c6d__r2_c01",
    "gemini_7278025804f0a109__panel_03",
    "gemini_812a2538fbcd9c42__panel_01",
]


def load_reject_list(path: Path) -> list[str]:
    if not path.is_file():
        return []
    rejected: list[str] = []
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        cleaned = raw_line.split("#", 1)[0].strip()
        if cleaned:
            rejected.append(cleaned)
    return rejected


def scan_png_forbidden_chunks(path: Path) -> list[str]:
    issues: list[str] = []
    with path.open("rb") as f:
        sig = f.read(8)
        if sig != b"\x89PNG\r\n\x1a\n":
            return ["invalid_png_signature"]
        while True:
            length_bytes = f.read(4)
            if len(length_bytes) < 4:
                break
            length = int.from_bytes(length_bytes, "big")
            ctype = f.read(4)
            if len(ctype) < 4:
                issues.append("truncated_chunk_header")
                break
            if ctype in FORBIDDEN_PNG_CHUNKS:
                issues.append(f"chunk:{ctype.decode('ascii', errors='replace')}")
            f.seek(length + 4, os.SEEK_CUR)
            if ctype == b"IEND":
                break
    return sorted(set(issues))


def write_json_atomic(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    tmp.replace(path)


def make_inspection_thumbs(records: list[dict[str, Any]], thumbs_dir: Path, long_edge: int = 768) -> int:
    from PIL import Image

    if long_edge < 768:
        raise ValueError(f"Inspection thumbnail long edge must be >= 768px (got {long_edge}).")
    thumbs_dir.mkdir(parents=True, exist_ok=True)
    created = 0
    for rec in records:
        src = Path(rec["stage3_image_path"])
        dst = thumbs_dir / f"{rec['crop_id']}.png"
        if dst.is_file():
            continue
        with Image.open(src) as im:
            rgb = im.convert("RGB")
            w, h = rgb.size
            scale = long_edge / float(max(w, h))
            if scale < 1.0:
                new_size = (max(1, int(round(w * scale))), max(1, int(round(h * scale))))
                rgb = rgb.resize(new_size, Image.Resampling.LANCZOS)
            rgb.save(dst, format="PNG", pnginfo=None, compress_level=6)
            created += 1
    return created


def main() -> int:
    parser = argparse.ArgumentParser(description="Pre-flight check and partition Stage 3 crops into Stage 5 batches.")
    parser.add_argument("--make-thumbs", action="store_true", help="Create read-only 768px inspection previews.")
    parser.add_argument("--long-edge", type=int, default=768, help="Long edge px for optional inspection previews.")
    args = parser.parse_args()

    png_paths = sorted(STAGE3_PNG_DIR.glob("*.png"))
    meta_paths = sorted(STAGE3_META_DIR.glob("*.json"))

    png_by_id = {p.stem: p for p in png_paths}
    meta_by_id = {m.stem: m for m in meta_paths}

    missing_meta = sorted(set(png_by_id) - set(meta_by_id))
    missing_png = sorted(set(meta_by_id) - set(png_by_id))
    if missing_meta or missing_png:
        print(f"ERROR: PNG/JSON mismatch. missing_meta={missing_meta}, missing_png={missing_png}", file=sys.stderr)
        return 1

    print(f"[PREFLIGHT] Stage 3 PNGs: {len(png_by_id)}  |  Stage 3 meta JSONs: {len(meta_by_id)}  (1:1 OK)")

    rejected = set(load_reject_list(REJECT_LIST_PATH))
    active_ids = sorted(cid for cid in png_by_id if cid not in rejected)
    print(f"[PREFLIGHT] Reject list entries: {len(rejected)}  |  Active crops: {len(active_ids)}")

    # Ensure skipped overview sheets are not present.
    skipped_hits = [cid for cid in active_ids if any(s in cid for s in SKIPPED_SHEETS)]
    if skipped_hits:
        print(f"ERROR: Skipped overview sheets found in active crops: {skipped_hits}", file=sys.stderr)
        return 1
    print(f"[PREFLIGHT] Skipped sheets check ({', '.join(SKIPPED_SHEETS)}): 0 found (OK)")

    # Load metadata & verify manual overrides + raw PNG chunks.
    meta_records: dict[str, dict[str, Any]] = {}
    png_meta_leaks: dict[str, list[str]] = {}
    for cid in active_ids:
        with meta_by_id[cid].open("r", encoding="utf-8") as f:
            raw_meta = json.load(f)
        if raw_meta.get("crop_id") != cid:
            print(f"ERROR: crop_id mismatch in {meta_by_id[cid]}: {raw_meta.get('crop_id')}", file=sys.stderr)
            return 1
        png_path = png_by_id[cid].resolve()
        chunks = scan_png_forbidden_chunks(png_path)
        if chunks:
            png_meta_leaks[cid] = chunks

        meta_records[cid] = {
            "crop_id": cid,
            "stage3_image_path": str(png_path),
            "sheet_type": raw_meta["sheet_type"],
            "view_hint": raw_meta.get("view_hint"),
            "bg_color_name": raw_meta.get("bg_color_name"),
            "bg_hex": raw_meta.get("bg_hex"),
            "framing_edge_bottom_expected": bool(raw_meta.get("framing_edge_bottom_expected", False)),
            "anchored_bottom": bool(raw_meta.get("anchored_bottom", False)),
            "override_applied": bool(raw_meta.get("override_applied", False)),
            "output_width": int(raw_meta["output_width"]),
            "output_height": int(raw_meta["output_height"]),
            "source_filename": raw_meta.get("source_filename"),
        }

    if png_meta_leaks:
        print(f"ERROR: Forbidden PNG metadata chunks found in {len(png_meta_leaks)} files:", file=sys.stderr)
        for cid, issues in list(png_meta_leaks.items())[:10]:
            print(f"  {cid}: {issues}", file=sys.stderr)
        return 1
    print(f"[PREFLIGHT] PNG metadata chunk check: 0 leaks across {len(active_ids)} PNGs (OK)")

    # Verify required manual override warm-cream metadata.
    for ov_id in REQUIRED_CREAM_OVERRIDES:
        if ov_id not in meta_records:
            print(f"ERROR: Required override crop missing: {ov_id}", file=sys.stderr)
            return 1
        rec = meta_records[ov_id]
        if not (
            rec["override_applied"] is True
            and rec["bg_hex"] == "#F2EDE4"
            and rec["bg_color_name"] == "flat solid warm cream background"
        ):
            print(f"ERROR: Override metadata mismatch for {ov_id}: {rec}", file=sys.stderr)
            return 1
        print(
            f"[PREFLIGHT] Override verified: {ov_id} -> "
            f"override_applied={rec['override_applied']}, bg_hex={rec['bg_hex']}, bg_color_name={rec['bg_color_name']!r}"
        )

    # Validate Pilot Batch 0 selection.
    missing_pilot = [cid for cid in PILOT_BATCH_00_IDS if cid not in meta_records]
    if missing_pilot:
        print(f"ERROR: Pilot Batch 0 IDs missing: {missing_pilot}", file=sys.stderr)
        return 1
    if len(set(PILOT_BATCH_00_IDS)) != 10:
        print("ERROR: Pilot Batch 0 must contain exactly 10 unique crop IDs.", file=sys.stderr)
        return 1

    pilot_set = set(PILOT_BATCH_00_IDS)
    remaining_ids = sorted(cid for cid in active_ids if cid not in pilot_set)

    # Partition remaining crops across 20 balanced batches (batch_01 .. batch_20).
    num_remaining_batches = 20
    q, r = divmod(len(remaining_ids), num_remaining_batches)
    # Give the first r batches (q + 1) crops and the rest q crops.
    # For 390 crops: 10 batches of 20 + 10 batches of 19 = 390.
    batches: dict[str, list[str]] = {"batch_00": list(PILOT_BATCH_00_IDS)}
    cursor = 0
    for i in range(num_remaining_batches):
        size = q + (1 if i < r else 0)
        batch_id = f"batch_{i + 1:02d}"
        batches[batch_id] = remaining_ids[cursor : cursor + size]
        cursor += size

    all_batched = [cid for ids in batches.values() for cid in ids]
    if len(all_batched) != len(set(all_batched)):
        print("ERROR: Duplicate crop IDs detected across batches.", file=sys.stderr)
        return 1
    if set(all_batched) != set(active_ids):
        print("ERROR: Batched crop set does not match active Stage 3 crops.", file=sys.stderr)
        return 1

    # Write batch_meta.json for each batch + manifest_batches.json.
    BATCHES_DIR.mkdir(parents=True, exist_ok=True)
    batch_summaries: list[dict[str, Any]] = []
    for batch_id, cids in batches.items():
        b_dir = BATCHES_DIR / batch_id
        b_dir.mkdir(parents=True, exist_ok=True)
        items = [meta_records[cid] for cid in cids]
        batch_meta = {
            "batch_id": batch_id,
            "is_pilot": batch_id == "batch_00",
            "crop_count": len(items),
            "sheet_type_counts": dict(Counter(x["sheet_type"] for x in items)),
            "bg_color_counts": dict(Counter(x["bg_color_name"] for x in items)),
            "view_hint_counts": dict(Counter(str(x["view_hint"]) for x in items)),
            "crops": items,
        }
        write_json_atomic(b_dir / "batch_meta.json", batch_meta)
        batch_summaries.append(
            {
                "batch_id": batch_id,
                "is_pilot": batch_id == "batch_00",
                "crop_count": len(items),
                "sheet_type_counts": batch_meta["sheet_type_counts"],
            }
        )

    manifest = {
        "total_stage3_pngs": len(png_by_id),
        "total_stage3_metas": len(meta_by_id),
        "rejected_count": len(rejected),
        "total_active_crops": len(active_ids),
        "total_batches": len(batches),
        "pilot_batch_id": "batch_00",
        "sheet_type_totals": dict(Counter(meta_records[cid]["sheet_type"] for cid in active_ids)),
        "bg_color_totals": dict(Counter(meta_records[cid]["bg_color_name"] for cid in active_ids)),
        "view_hint_totals": dict(Counter(str(meta_records[cid]["view_hint"]) for cid in active_ids)),
        "resolution_totals": dict(
            Counter(f"{meta_records[cid]['output_width']}x{meta_records[cid]['output_height']}" for cid in active_ids)
        ),
        "override_count": sum(1 for cid in active_ids if meta_records[cid]["override_applied"]),
        "batches": batch_summaries,
    }
    write_json_atomic(BATCHES_DIR / "manifest_batches.json", manifest)

    print(
        f"[PREFLIGHT] Batches written: batch_00={len(batches['batch_00'])}, "
        f"batch_01..batch_20={len(remaining_ids)} (sizes: {q + 1}x{r}, {q}x{num_remaining_batches - r}), "
        f"total={len(all_batched)} unique crops"
    )
    print(f"[PREFLIGHT] Manifest: {BATCHES_DIR / 'manifest_batches.json'}")
    print(f"[PREFLIGHT] Pilot batch_00 sheet_types: {dict(Counter(meta_records[c]['sheet_type'] for c in batches['batch_00']))}")
    print(f"[PREFLIGHT] Pilot batch_00 bg_colors:   {dict(Counter(meta_records[c]['bg_color_name'] for c in batches['batch_00']))}")
    print(f"[PREFLIGHT] Pilot batch_00 view_hints:  {dict(Counter(str(meta_records[c]['view_hint']) for c in batches['batch_00']))}")

    if args.make_thumbs:
        thumbs_dir = BATCHES_DIR / "_inspect_thumbs"
        created = make_inspection_thumbs([meta_records[cid] for cid in active_ids], thumbs_dir, long_edge=args.long_edge)
        print(f"[PREFLIGHT] Created {created} read-only inspection previews ({args.long_edge}px long edge) in {thumbs_dir}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
