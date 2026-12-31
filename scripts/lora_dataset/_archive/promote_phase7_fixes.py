"""Atomic promotion of Phase 2 (43 PNGs + 1 synced TXT), 400-pair verification sweep,
dataset_summary.json refresh, and 04_caption_spotcheck.html regeneration.

Pure Python 3.12+ stdlib + Pillow.
ZERO image-generator calls.
NEVER modifies shows/_forges/lora_dataset_raw/ or qa/phase1_before_snapshots/.
"""

from __future__ import annotations

import json
import os
import shutil
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from export_stage5_final import (
    ADVISORY_PATH,
    AUDIT_PATH,
    BATCHES_DIR,
    FINAL_DIR,
    HTML_SPOTCHECK_PATH,
    RECOMMENDED_REPEAT_WEIGHT,
    STAGE3_PNG_DIR,
    SUMMARY_PATH,
    _write_text_atomic,
    build_spotcheck_html,
    sha256_file,
    word_stats,
)
from prepare_stage5_batches import scan_png_forbidden_chunks, write_json_atomic
from verify_captions_lint import lint_one_caption

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_raw"
WORK_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work"
STAGE3_META_DIR = WORK_DIR / "stage3_meta"
QA_DIR = WORK_DIR / "qa"

PHASE1_STATE_PATH = WORK_DIR / "phase6_defect_fixes" / "state.json"
PHASE1_SNAPSHOTS_DIR = QA_DIR / "phase1_before_snapshots"

PHASE7_DIR = WORK_DIR / "phase7_micro_fixes"
PHASE7_STATE_PATH = PHASE7_DIR / "state.json"
PHASE7_NORMALIZED_DIR = PHASE7_DIR / "normalized"
PHASE2_SNAPSHOTS_DIR = QA_DIR / "phase2_before_snapshots"
PHASE2_AUDIT_PATH = QA_DIR / "phase2_defect_fix_audit.json"

SYNCED_TXT_CID = "chibi_character_pose_reference_sheet__p13_front"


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


def atomic_copy_file(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(f".{dst.name}.tmp")
    shutil.copyfile(src, tmp)
    tmp.replace(dst)


def load_batch_metadata() -> tuple[dict[str, dict[str, Any]], dict[str, str]]:
    manifest = json.loads((BATCHES_DIR / "manifest_batches.json").read_text(encoding="utf-8"))
    meta_by_id: dict[str, dict[str, Any]] = {}
    crop_batch: dict[str, str] = {}
    for b in manifest["batches"]:
        bid = b["batch_id"]
        b_meta = json.loads((BATCHES_DIR / bid / "batch_meta.json").read_text(encoding="utf-8"))
        for c in b_meta["crops"]:
            cid = c["crop_id"]
            assert cid not in meta_by_id, f"Duplicate crop_id in batch_meta: {cid}"
            meta_by_id[cid] = c
            crop_batch[cid] = bid
    assert len(meta_by_id) == 400, f"Expected 400 batch_meta entries, got {len(meta_by_id)}"
    return meta_by_id, crop_batch


def validate_png_strict(png_path: Path, exp_w: int, exp_h: int) -> tuple[int, int]:
    assert png_path.is_file() and png_path.stat().st_size > 0, f"Missing/empty PNG: {png_path}"
    chunks = scan_png_forbidden_chunks(png_path)
    assert not chunks, f"Forbidden PNG chunks in {png_path}: {chunks}"
    with Image.open(png_path) as im:
        info_keys = sorted(im.info.keys())
        assert not info_keys, f"PIL im.info keys in {png_path}: {info_keys}"
        assert im.mode == "RGB", f"Mode {im.mode} != RGB in {png_path}"
        w, h = im.size
        assert (w, h) == (exp_w, exp_h), f"Size {(w, h)} != {(exp_w, exp_h)} in {png_path}"
        im.load()
    return w, h


def main() -> int:
    # ------------------------------------------------------------------
    # 1. Pre-flight assertions & read-only directory snapshots
    # ------------------------------------------------------------------
    raw_before = snapshot_dir(RAW_DIR)
    raw_non_hidden = sum(1 for p in RAW_DIR.iterdir() if p.is_file() and not p.name.startswith("."))
    assert raw_non_hidden == 36, f"Expected 36 raw files, got {raw_non_hidden}"
    p1_snap_before = snapshot_dir(PHASE1_SNAPSHOTS_DIR)

    p7_state = json.loads(PHASE7_STATE_PATH.read_text(encoding="utf-8"))
    locked_ids = sorted(cid for cid, st in p7_state["crops"].items() if st.get("status") == "LOCKED_PASS")
    escalated_ids = sorted(cid for cid, st in p7_state["crops"].items() if st.get("status") == "ESCALATED")
    pending_ids = sorted(
        cid for cid, st in p7_state["crops"].items() if st.get("status") not in ("LOCKED_PASS", "ESCALATED")
    )
    assert len(locked_ids) == 43, f"Expected 43 LOCKED_PASS in state.json, got {len(locked_ids)}"
    assert not escalated_ids, f"Unexpected escalated crops: {escalated_ids}"
    assert not pending_ids, f"Unexpected pending crops: {pending_ids}"

    norm_pngs = sorted(p.stem for p in PHASE7_NORMALIZED_DIR.glob("*.png"))
    norm_txts = sorted(p.stem for p in PHASE7_NORMALIZED_DIR.glob("*.txt"))
    assert norm_pngs == locked_ids, (
        f"1:1 mismatch between normalized/*.png ({len(norm_pngs)}) and LOCKED_PASS ({len(locked_ids)})"
    )
    assert norm_txts == [SYNCED_TXT_CID], f"Expected exactly [{SYNCED_TXT_CID}] txt, got {norm_txts}"

    batch_meta_by_id, crop_batch = load_batch_metadata()

    # Pre-validate all 43 staged PNGs + 1 staged TXT before modifying anything
    for cid in locked_ids:
        s3m = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
        validate_png_strict(PHASE7_NORMALIZED_DIR / f"{cid}.png", int(s3m["output_width"]), int(s3m["output_height"]))

    staged_txt_path = PHASE7_NORMALIZED_DIR / f"{SYNCED_TXT_CID}.txt"
    staged_txt_raw = staged_txt_path.read_text(encoding="utf-8").strip()
    assert "\n" not in staged_txt_raw and "\r" not in staged_txt_raw, "Staged caption has internal newline"
    assert staged_txt_raw.startswith("BTIMELINE2D. "), "Staged caption missing BTIMELINE2D. prefix"
    staged_errs, staged_wc = lint_one_caption(staged_txt_raw, batch_meta_by_id[SYNCED_TXT_CID])
    assert not staged_errs, f"Staged caption lint failed: {staged_errs}"

    # ------------------------------------------------------------------
    # 2. Idempotent pre-promotion snapshots in qa/phase2_before_snapshots/
    # ------------------------------------------------------------------
    PHASE2_SNAPSHOTS_DIR.mkdir(parents=True, exist_ok=True)
    snap_png_created = 0
    for cid in locked_ids:
        dst_snap = PHASE2_SNAPSHOTS_DIR / f"{cid}.png"
        if not dst_snap.exists():
            atomic_copy_file(FINAL_DIR / f"{cid}.png", dst_snap)
            snap_png_created += 1

    snap_txt_created = 0
    dst_txt_snap = PHASE2_SNAPSHOTS_DIR / f"{SYNCED_TXT_CID}.txt"
    if not dst_txt_snap.exists():
        atomic_copy_file(FINAL_DIR / f"{SYNCED_TXT_CID}.txt", dst_txt_snap)
        snap_txt_created += 1

    snap_pngs = list(PHASE2_SNAPSHOTS_DIR.glob("*.png"))
    snap_txts = list(PHASE2_SNAPSHOTS_DIR.glob("*.txt"))
    assert len(snap_pngs) == 43, f"Expected 43 snapshot PNGs, got {len(snap_pngs)}"
    assert len(snap_txts) == 1 and snap_txts[0].stem == SYNCED_TXT_CID, (
        f"Expected 1 snapshot TXT ({SYNCED_TXT_CID}), got {[p.name for p in snap_txts]}"
    )

    # ------------------------------------------------------------------
    # 3. Atomic promotion (43 PNGs -> stage3_processed & final, 1 TXT -> final)
    # ------------------------------------------------------------------
    for cid in locked_ids:
        src_png = PHASE7_NORMALIZED_DIR / f"{cid}.png"
        atomic_copy_file(src_png, STAGE3_PNG_DIR / f"{cid}.png")
        atomic_copy_file(src_png, FINAL_DIR / f"{cid}.png")

    _write_text_atomic(FINAL_DIR / f"{SYNCED_TXT_CID}.txt", staged_txt_raw + "\n")

    # ------------------------------------------------------------------
    # 4. Complete 400-pair final verification sweep on lora_dataset_final/
    # ------------------------------------------------------------------
    final_pngs = sorted(FINAL_DIR.glob("*.png"))
    final_txts = sorted(FINAL_DIR.glob("*.txt"))
    png_stems = {p.stem for p in final_pngs}
    txt_stems = {p.stem for p in final_txts}
    expected_stems = set(batch_meta_by_id.keys())

    assert len(final_pngs) == 400 and len(final_txts) == 400, (
        f"Count mismatch: png={len(final_pngs)} txt={len(final_txts)}"
    )
    assert png_stems == expected_stems and txt_stems == expected_stems, (
        f"Orphan mismatch: png-txt={len(png_stems - txt_stems)} txt-png={len(txt_stems - png_stems)}"
    )

    p1_state = json.loads(PHASE1_STATE_PATH.read_text(encoding="utf-8"))
    p1_fixed_set = {cid for cid, st in p1_state["crops"].items() if st.get("status") != "NO_ACTION"}
    p2_promoted_set = set(locked_ids)

    stage5_audit = json.loads(AUDIT_PATH.read_text(encoding="utf-8"))
    stage5_fixed_set = set(stage5_audit.get("fixed_crop_ids") or [])
    advisory_list = json.loads(ADVISORY_PATH.read_text(encoding="utf-8")) if ADVISORY_PATH.is_file() else []
    advisory_by_id = {entry["crop_id"]: entry for entry in advisory_list}

    sha_ok = 0
    forbidden_chunks_found = 0
    pil_info_keys_found = 0
    lint_errors_found = 0
    style_leaks_found = 0
    trigger_ok = 0
    newline_ok = 0
    empty_files = 0

    overall_lengths: list[int] = []
    lengths_by_sheet: dict[str, list[int]] = defaultdict(list)
    sheet_counts: Counter[str] = Counter()
    bg_counts: Counter[str] = Counter()
    view_counts: Counter[str] = Counter()
    res_counts: Counter[str] = Counter()
    spotcheck_items: list[dict[str, Any]] = []

    approved_ids = sorted(expected_stems)
    for cid in approved_ids:
        src_png = STAGE3_PNG_DIR / f"{cid}.png"
        dst_png = FINAL_DIR / f"{cid}.png"
        dst_txt = FINAL_DIR / f"{cid}.txt"
        s3m = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
        bm = batch_meta_by_id[cid]

        if dst_png.stat().st_size == 0 or dst_txt.stat().st_size == 0:
            empty_files += 1
            raise AssertionError(f"Empty export file for {cid}")

        if sha256_file(src_png) == sha256_file(dst_png):
            sha_ok += 1
        else:
            raise AssertionError(f"SHA-256 mismatch between stage3_processed and final for {cid}")

        exp_w, exp_h = int(s3m["output_width"]), int(s3m["output_height"])
        chunks = scan_png_forbidden_chunks(dst_png)
        if chunks:
            forbidden_chunks_found += len(chunks)
            raise AssertionError(f"Forbidden chunks in {cid}: {chunks}")

        with Image.open(dst_png) as im:
            info_keys = sorted(im.info.keys())
            if info_keys:
                pil_info_keys_found += len(info_keys)
                raise AssertionError(f"PIL im.info keys in {cid}: {info_keys}")
            assert im.mode == "RGB", f"Mode {im.mode} != RGB for {cid}"
            w, h = im.size
            assert (w, h) == (exp_w, exp_h), f"Size {(w, h)} != {(exp_w, exp_h)} for {cid}"

        raw_txt = dst_txt.read_text(encoding="utf-8")
        assert raw_txt.endswith("\n") and raw_txt.count("\n") == 1 and "\r" not in raw_txt, (
            f"Bad newline structure in {cid}.txt"
        )
        newline_ok += 1
        cap = raw_txt[:-1]
        assert cap.startswith("BTIMELINE2D. "), f"Missing BTIMELINE2D. prefix in {cid}.txt"
        trigger_ok += 1

        errs, wcount = lint_one_caption(cap, bm)
        if errs:
            lint_errors_found += len(errs)
            for e in errs:
                if "STYLE_LEAK" in e:
                    style_leaks_found += 1
            raise AssertionError(f"Caption lint failed for {cid}: {errs}")

        st = bm["sheet_type"]
        bg = bm.get("bg_color_name") or "unknown"
        vh = bm.get("view_hint")
        vh_label = str(vh) if vh is not None else "None"
        res_label = f"{w}x{h}"

        overall_lengths.append(wcount)
        lengths_by_sheet[st].append(wcount)
        sheet_counts[st] += 1
        bg_counts[bg] += 1
        view_counts[vh_label] += 1
        res_counts[res_label] += 1

        adv = advisory_by_id.get(cid)
        rounds_used = 1
        if cid in p2_promoted_set:
            rounds_used = int(p7_state["crops"][cid].get("rounds_used", 1))
        elif cid in p1_fixed_set:
            rounds_used = int(p1_state["crops"][cid].get("rounds_used", 1))

        tags: list[str] = []
        if cid in p1_fixed_set:
            tags.append(f"P1_PROMOTED ({p1_state['crops'][cid].get('tier', '').split('_')[0]})")
        if cid in p2_promoted_set:
            tags.append(f"P2_PROMOTED ({p7_state['crops'][cid].get('tier', '').split('_')[0]})")
        if cid == SYNCED_TXT_CID:
            tags.append("P2_CAPTION_SYNCED")
        note_parts = []
        if tags:
            note_parts.append(" | ".join(tags))
        if adv and adv.get("notes"):
            note_parts.append(adv["notes"])

        spotcheck_items.append(
            {
                "crop_id": cid,
                "batch_id": crop_batch[cid],
                "sheet_type": st,
                "bg_color_name": bg,
                "view_hint": vh,
                "width": w,
                "height": h,
                "word_count": wcount,
                "caption": cap,
                "fixed": (cid in stage5_fixed_set) or (cid in p1_fixed_set) or (cid in p2_promoted_set),
                "rounds_used": rounds_used,
                "defect_codes": (adv["defect_codes"] if adv else []) + (["PHASE2_PROMOTED"] if cid in p2_promoted_set else []),
                "defect_note": " — ".join(note_parts),
            }
        )

    assert res_counts["1024x1024"] == 376 and res_counts["1344x768"] == 24, (
        f"Unexpected resolution counts: {dict(res_counts)}"
    )

    # ------------------------------------------------------------------
    # 5. Refresh dataset_summary.json & 04_caption_spotcheck.html
    # ------------------------------------------------------------------
    ts = now_iso()
    summary: dict[str, Any] = {
        "generated_at": ts,
        "trigger_token": "BTIMELINE2D.",
        "total_crops": len(approved_ids),
        "total_png_files": len(final_pngs),
        "total_txt_files": len(final_txts),
        "stale_files_removed": 0,
        "verification_sweep": {
            "exact_1to1_pairing": True,
            "sha256_byte_identical_count": sha_ok,
            "forbidden_png_chunks_found": forbidden_chunks_found,
            "pil_metadata_keys_found": pil_info_keys_found,
            "style_word_leaks_found": style_leaks_found,
            "trigger_prefix_pass_pct": round(100.0 * trigger_ok / len(approved_ids), 2),
            "lint_errors_found": lint_errors_found,
            "empty_files_found": empty_files,
            "internal_newlines_found": len(approved_ids) - newline_ok,
        },
        "word_length_stats": {
            "overall": word_stats(overall_lengths),
            "by_sheet_type": {st: word_stats(lengths_by_sheet[st]) for st in sorted(lengths_by_sheet)},
        },
        "breakdowns": {
            "sheet_type": dict(sorted(sheet_counts.items())),
            "bg_color_name": dict(sorted(bg_counts.items())),
            "view_hint": dict(sorted(view_counts.items())),
            "resolution": dict(sorted(res_counts.items())),
        },
        "recommended_repeat_weight": RECOMMENDED_REPEAT_WEIGHT,
        "effective_weighted_samples_estimate": sum(
            sheet_counts[st] * RECOMMENDED_REPEAT_WEIGHT.get(st, 1) for st in sheet_counts
        ),
        "advisory_image_defects_path": str(ADVISORY_PATH),
        "advisory_image_defect_count": len(advisory_list),
        "phase2_promotion": {
            "promoted_at": ts,
            "promoted_png_count": len(locked_ids),
            "promoted_txt_count": 1,
            "promoted_txt_ids": [SYNCED_TXT_CID],
            "before_snapshots_dir": str(PHASE2_SNAPSHOTS_DIR),
            "audit_json_path": str(PHASE2_AUDIT_PATH),
            "phase1_promoted_count": len(p1_fixed_set),
            "phase2_p1_overlap_count": len(p1_fixed_set & p2_promoted_set),
        },
    }
    write_json_atomic(SUMMARY_PATH, summary)

    spotcheck_html = build_spotcheck_html(spotcheck_items, summary, stage5_audit)
    _write_text_atomic(HTML_SPOTCHECK_PATH, spotcheck_html)

    # Verify untouched guards
    raw_after = snapshot_dir(RAW_DIR)
    p1_snap_after = snapshot_dir(PHASE1_SNAPSHOTS_DIR)
    assert raw_before == raw_after, f"RAW DIR MODIFIED! before={raw_before} after={raw_after}"
    assert p1_snap_before == p1_snap_after, (
        f"PHASE1 SNAPSHOTS MODIFIED! before={p1_snap_before} after={p1_snap_after}"
    )

    print("[PHASE 2 PROMOTION & 400-PAIR VERIFICATION OK]")
    print(f"  Snapshots created: {snap_png_created} PNG + {snap_txt_created} TXT (total in phase2_before_snapshots: {len(snap_pngs)} PNG + {len(snap_txts)} TXT)")
    print(f"  Promoted:          43 PNG (-> stage3_processed & final) + 1 TXT ({SYNCED_TXT_CID}.txt, wc={staged_wc}, lint=0)")
    print(f"  Pairing:           {len(final_pngs)} PNG + {len(final_txts)} TXT (1:1 exact, 0 orphans, 0 empty)")
    print(f"  SHA-256 identical: {sha_ok}/400")
    print(f"  Resolution:        1024x1024={res_counts['1024x1024']} | 1344x768={res_counts['1344x768']}")
    print(f"  PNG hygiene:       forbidden_chunks={forbidden_chunks_found} | pil_info_keys={pil_info_keys_found}")
    print(f"  Caption lint:      {trigger_ok}/400 BTIMELINE2D. | internal_nl=0 | lint_errors={lint_errors_found} | style_leaks={style_leaks_found}")
    print(f"  Word stats:        {summary['word_length_stats']['overall']}")
    print(f"  Untouched guards:  lora_dataset_raw={raw_non_hidden} files (unchanged) | phase1_before_snapshots={p1_snap_after['file_count']} files (unchanged)")
    print(f"  Updated summary:   {SUMMARY_PATH}")
    print(f"  Updated spotcheck: {HTML_SPOTCHECK_PATH} ({HTML_SPOTCHECK_PATH.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
