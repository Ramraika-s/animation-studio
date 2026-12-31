"""Build weighted Google Colab dataset bundle & zip archive for FLUX.2-klein-base-4B LoRA.

Organizes all 400 locked pairs from shows/_forges/lora_dataset_final/ into 5 sheet_type
subfolders with ZERO PNG duplication, writes dataset/manifest.json and
dataset/dataset_config.toml, and packs + strictly verifies:
  shows/_forges/lora_dataset_work/colab_package/btimeline2d_flux2_klein_4b_dataset_v1.zip

Strictly LOCAL build only. ZERO modifications to lora_dataset_raw/,
stage3_processed/, or lora_dataset_final/.
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import shutil
import sys
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from export_stage5_final import FINAL_DIR, STAGE3_PNG_DIR, SUMMARY_PATH, sha256_file
from prepare_stage5_batches import scan_png_forbidden_chunks, write_json_atomic

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_raw"
WORK_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work"
STAGE3_META_DIR = WORK_DIR / "stage3_meta"

PACKAGE_DIR = WORK_DIR / "colab_package"
DATASET_DIR = PACKAGE_DIR / "dataset"
ZIP_PATH = PACKAGE_DIR / "btimeline2d_flux2_klein_4b_dataset_v1.zip"

TRIGGER_TOKEN = "BTIMELINE2D."
LORA_NAME = "btimeline2d_flux2_klein_4b_v1"
REFERENCE_CROP_REL = "base_row_8/gemini_bbc13d7d17b2f321__r1_c08.png"
EFFECTIVE_BATCH_SIZE = 4
TRAIN_EPOCHS = 16

REPEAT_WEIGHTS: dict[str, int] = {
    "env_2x2_painted": 4,
    "grid_3x2_framing": 3,
    "grid_4x2_isolated": 2,
    "base_row_8": 1,
    "dynamic_pairs_14": 1,
}

FOLDER_ORDER = [
    "env_2x2_painted",
    "grid_3x2_framing",
    "grid_4x2_isolated",
    "base_row_8",
    "dynamic_pairs_14",
]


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


def scan_png_bytes_forbidden_chunks(data: bytes) -> list[str]:
    """Scan PNG binary chunks directly from in-memory bytes for forbidden metadata."""
    forbidden = {b"tEXt", b"iTXt", b"zTXt", b"eXIf", b"iCCP", b"caBX"}
    assert data[:8] == b"\x89PNG\r\n\x1a\n", "Invalid PNG signature"
    found: list[str] = []
    pos = 8
    n = len(data)
    while pos + 8 <= n:
        length = int.from_bytes(data[pos : pos + 4], "big")
        ctype = data[pos + 4 : pos + 8]
        if ctype in forbidden:
            found.append(ctype.decode("ascii", errors="replace"))
        pos += 12 + length
        if ctype == b"IEND":
            break
    return found


def build_dataset_config_toml() -> str:
    lines = [
        "# Active template for kohya-ss/musubi-tuner (FLUX.2-klein-base-4B)",
        "# Paths assume dataset zip is unpacked to /content/work/dataset/ on Colab NVMe.",
        "# Cell 4 writes the active runtime copy with batch_size matched to GPU VRAM (4 on 80GB+, 2 on 40GB).",
        "",
        "[general]",
        "resolution = [1024, 1024]",
        'caption_extension = ".txt"',
        f"batch_size = {EFFECTIVE_BATCH_SIZE}",
        "enable_bucket = true",
        "bucket_no_upscale = true",
        "",
    ]
    for st in FOLDER_ORDER:
        lines.extend(
            [
                "[[datasets]]",
                f'image_directory = "/content/work/dataset/{st}"',
                f'cache_directory = "/content/work/cache/{st}"',
                f"num_repeats = {REPEAT_WEIGHTS[st]}",
                "",
            ]
        )
    return "\n".join(lines)


def main() -> int:
    # 1. Read-only BEFORE snapshots
    raw_before = snapshot_dir(RAW_DIR)
    stage3_before = snapshot_dir(STAGE3_PNG_DIR)
    final_before = snapshot_dir(FINAL_DIR)

    raw_non_hidden = sum(1 for p in RAW_DIR.iterdir() if p.is_file() and not p.name.startswith("."))
    assert raw_non_hidden == 36, f"Expected 36 raw files, got {raw_non_hidden}"
    assert stage3_before["file_count"] == 400, f"Expected 400 stage3 files, got {stage3_before['file_count']}"

    summary = json.loads(SUMMARY_PATH.read_text(encoding="utf-8"))
    assert summary["total_crops"] == 400, f"Unexpected dataset_summary total_crops={summary['total_crops']}"
    expected_sheet_counts: dict[str, int] = summary["breakdowns"]["sheet_type"]

    final_pngs = sorted(FINAL_DIR.glob("*.png"))
    final_txts = sorted(FINAL_DIR.glob("*.txt"))
    assert len(final_pngs) == 400 and len(final_txts) == 400, (
        f"Expected 400 PNG + 400 TXT, got {len(final_pngs)} PNG + {len(final_txts)} TXT"
    )
    png_stems = [p.stem for p in final_pngs]
    txt_stems = [p.stem for p in final_txts]
    assert png_stems == txt_stems, "PNG/TXT stem mismatch in lora_dataset_final/"

    # 2. Rebuild colab_package/dataset/ cleanly (zero PNG duplication)
    PACKAGE_DIR.mkdir(parents=True, exist_ok=True)
    if DATASET_DIR.exists():
        shutil.rmtree(DATASET_DIR)
    DATASET_DIR.mkdir(parents=True, exist_ok=True)
    for st in FOLDER_ORDER:
        (DATASET_DIR / st).mkdir(parents=True, exist_ok=True)

    folder_counts: Counter[str] = Counter()
    manifest_files: list[dict[str, Any]] = []
    source_hashes: dict[str, str] = {}
    uncompressed_bytes = 0

    for cid in png_stems:
        meta_path = STAGE3_META_DIR / f"{cid}.json"
        assert meta_path.is_file(), f"Missing stage3_meta for {cid}"
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        st = meta["sheet_type"]
        assert st in REPEAT_WEIGHTS, f"Unknown sheet_type {st} for {cid}"

        src_png = FINAL_DIR / f"{cid}.png"
        src_txt = FINAL_DIR / f"{cid}.txt"
        dst_png = DATASET_DIR / st / f"{cid}.png"
        dst_txt = DATASET_DIR / st / f"{cid}.txt"

        shutil.copyfile(src_png, dst_png)
        shutil.copyfile(src_txt, dst_txt)

        png_sha = sha256_file(src_png)
        txt_sha = sha256_file(src_txt)
        png_rel = f"{st}/{cid}.png"
        txt_rel = f"{st}/{cid}.txt"
        source_hashes[png_rel] = png_sha
        source_hashes[txt_rel] = txt_sha

        assert not scan_png_forbidden_chunks(dst_png), f"Forbidden PNG chunks in {cid}"
        with Image.open(dst_png) as im:
            assert im.mode == "RGB", f"Non-RGB mode {im.mode} in {cid}"
            assert len(im.info) == 0, f"PIL info keys {list(im.info.keys())} in {cid}"
            w, h = im.size

        assert (w, h) == (int(meta["output_width"]), int(meta["output_height"])), (
            f"Size mismatch for {cid}: {(w, h)} vs {(meta['output_width'], meta['output_height'])}"
        )

        folder_counts[st] += 1
        uncompressed_bytes += dst_png.stat().st_size + dst_txt.stat().st_size
        manifest_files.append(
            {
                "crop_id": cid,
                "sheet_type": st,
                "num_repeats": REPEAT_WEIGHTS[st],
                "png_relpath": png_rel,
                "txt_relpath": txt_rel,
                "png_sha256": png_sha,
                "txt_sha256": txt_sha,
                "width": w,
                "height": h,
                "bg_hex": meta.get("bg_hex"),
                "bg_color_name": meta.get("bg_color_name"),
            }
        )

    # Cross-check exact per-folder counts against dataset_summary.json
    assert dict(sorted(folder_counts.items())) == dict(sorted(expected_sheet_counts.items())), (
        f"Folder count mismatch vs dataset_summary.json: {dict(folder_counts)} vs {expected_sheet_counts}"
    )
    assert sum(folder_counts.values()) == 400
    assert (DATASET_DIR / REFERENCE_CROP_REL).is_file(), f"Missing reference crop {REFERENCE_CROP_REL}"

    weighted_counts = {st: int(folder_counts[st]) * REPEAT_WEIGHTS[st] for st in FOLDER_ORDER}
    effective_weighted = sum(weighted_counts.values())
    assert effective_weighted % EFFECTIVE_BATCH_SIZE == 0, (
        f"Weighted sample count {effective_weighted} not divisible by batch size {EFFECTIVE_BATCH_SIZE}"
    )
    steps_per_epoch = effective_weighted // EFFECTIVE_BATCH_SIZE
    total_steps_16 = steps_per_epoch * TRAIN_EPOCHS

    # 3. Write dataset/manifest.json and dataset/dataset_config.toml
    manifest: dict[str, Any] = {
        "generated_at": now_iso(),
        "trigger": TRIGGER_TOKEN,
        "lora_name": LORA_NAME,
        "reference_crop": REFERENCE_CROP_REL,
        "total_unique_pairs": 400,
        "effective_weighted_samples_per_epoch": effective_weighted,
        "effective_batch_size": EFFECTIVE_BATCH_SIZE,
        "train_epochs": TRAIN_EPOCHS,
        "steps_per_epoch": steps_per_epoch,
        "total_steps_16_epochs": total_steps_16,
        "repeat_weights": {st: REPEAT_WEIGHTS[st] for st in FOLDER_ORDER},
        "per_folder_counts": {st: int(folder_counts[st]) for st in FOLDER_ORDER},
        "per_folder_weighted_counts": weighted_counts,
        "files": manifest_files,
    }
    manifest_path = DATASET_DIR / "manifest.json"
    write_json_atomic(manifest_path, manifest)

    toml_path = DATASET_DIR / "dataset_config.toml"
    toml_tmp = toml_path.with_suffix(".toml.tmp")
    toml_tmp.write_text(build_dataset_config_toml(), encoding="utf-8", newline="\n")
    toml_tmp.replace(toml_path)

    uncompressed_bytes += manifest_path.stat().st_size + toml_path.stat().st_size

    # 4. Build zip atomically (ZIP_STORED for PNG, ZIP_DEFLATED level 6 for text/json/toml)
    all_files = sorted(p for p in DATASET_DIR.rglob("*") if p.is_file())
    assert len(all_files) == 802, f"Expected 802 files (400 PNG + 400 TXT + manifest + toml), got {len(all_files)}"

    tmp_zip = ZIP_PATH.with_suffix(".zip.tmp")
    if tmp_zip.exists():
        tmp_zip.unlink()

    with zipfile.ZipFile(tmp_zip, mode="w", allowZip64=True) as zf:
        for fp in all_files:
            arcname = fp.relative_to(DATASET_DIR).as_posix()
            ctype = zipfile.ZIP_STORED if fp.suffix.lower() == ".png" else zipfile.ZIP_DEFLATED
            clevel = None if ctype == zipfile.ZIP_STORED else 6
            zf.write(fp, arcname=arcname, compress_type=ctype, compresslevel=clevel)
    tmp_zip.replace(ZIP_PATH)

    # 5. Strictly verify the built zip archive directly from zip entries
    with zipfile.ZipFile(ZIP_PATH, mode="r") as zf:
        names = sorted(zf.namelist())
        assert len(names) == 802, f"Expected 802 zip entries, got {len(names)}"
        png_entries = [n for n in names if n.endswith(".png")]
        txt_entries = [n for n in names if n.endswith(".txt")]
        other_entries = sorted(n for n in names if not (n.endswith(".png") or n.endswith(".txt")))
        assert len(png_entries) == 400, f"Zip PNG count {len(png_entries)} != 400"
        assert len(txt_entries) == 400, f"Zip TXT count {len(txt_entries)} != 400"
        assert other_entries == ["dataset_config.toml", "manifest.json"], f"Stray zip entries: {other_entries}"

        for rel in png_entries + txt_entries:
            raw = zf.read(rel)
            got_sha = hashlib.sha256(raw).hexdigest()
            assert got_sha == source_hashes[rel], f"Zip SHA-256 mismatch for {rel}"
            if rel.endswith(".png"):
                fchunks = scan_png_bytes_forbidden_chunks(raw)
                assert not fchunks, f"Forbidden chunks in zipped {rel}: {fchunks}"
                with Image.open(io.BytesIO(raw)) as im:
                    assert im.mode == "RGB", f"Non-RGB mode in zipped {rel}: {im.mode}"
                    assert len(im.info) == 0, f"PIL info keys in zipped {rel}: {list(im.info.keys())}"

    # 6. Read-only AFTER guard assertions
    raw_after = snapshot_dir(RAW_DIR)
    stage3_after = snapshot_dir(STAGE3_PNG_DIR)
    final_after = snapshot_dir(FINAL_DIR)
    assert raw_before == raw_after, f"lora_dataset_raw modified! {raw_before} vs {raw_after}"
    assert stage3_before == stage3_after, f"stage3_processed modified! {stage3_before} vs {stage3_after}"
    assert final_before == final_after, f"lora_dataset_final modified! {final_before} vs {final_after}"

    zip_bytes = ZIP_PATH.stat().st_size
    print("[COLAB BUNDLE OK]")
    print("  Per-folder counts (unique pairs x repeats = weighted):")
    for st in FOLDER_ORDER:
        print(f"    {st:20s}: {folder_counts[st]:3d} x {REPEAT_WEIGHTS[st]} = {weighted_counts[st]:3d}")
    print(f"  Total unique pairs:  400")
    print(f"  Weighted per epoch:  {effective_weighted}  ({steps_per_epoch} steps/epoch @ eff_batch={EFFECTIVE_BATCH_SIZE})")
    print(f"  Total steps (16 ep): {total_steps_16}")
    print(f"  Reference crop:      {REFERENCE_CROP_REL}")
    print(f"  Uncompressed size:   {uncompressed_bytes:,} bytes ({uncompressed_bytes / (1024 * 1024):.2f} MiB)")
    print(f"  Zip archive size:    {zip_bytes:,} bytes ({zip_bytes / (1024 * 1024):.2f} MiB)")
    print(f"  Zip path:            {ZIP_PATH}")
    print(f"  Manifest path:       {manifest_path}")
    print(f"  TOML path:           {toml_path}")
    print("  Zip verification:    400 PNG + 400 TXT + manifest.json + dataset_config.toml | 100% SHA-256 match | 0 chunks/info | 0 stray")
    print(f"  Read-only guards:    raw={raw_non_hidden} | stage3=400 | final=400 PNG + 400 TXT (0 mutations)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
