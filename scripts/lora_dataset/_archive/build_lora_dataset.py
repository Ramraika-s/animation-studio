#!/usr/bin/env python3
"""CLI entry point for the staged, non-destructive LoRA dataset pipeline."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

# Keep ROCm/MIOpen console logs quiet and avoid per-shape autotuning hangs before torch is imported.
os.environ.setdefault("MIOPEN_LOG_LEVEL", "3")
os.environ.setdefault("MIOPEN_FIND_MODE", "2")

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from lora_dataset.compat import ensure_work_dirs, read_json
from lora_dataset.stage1_manifest_watermark import run_stage1
from lora_dataset.stage2_slice_cutout import run_stage2
from lora_dataset.stage3_upscale_composite import DEFAULT_UPSCALER_PATH, run_stage3
from lora_dataset.stage4_qa_gate import run_stage4
from lora_dataset.stage5_caption_export import run_stage5


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Staged, non-destructive LoRA dataset preprocessing & captioning pipeline."
    )
    parser.add_argument(
        "--up-to-stage",
        type=int,
        choices=[1, 2, 3, 4],
        default=4,
        help="Run stages 1 through N and stop (default: 4, hard stop at visual QA gate).",
    )
    parser.add_argument(
        "--stage",
        type=int,
        choices=[5],
        default=None,
        help="Explicitly run Stage 5 (Qwen3.5-4B captioning & export to lora_dataset_final/).",
    )
    parser.add_argument("--raw-dir", type=Path, default=Path("shows/_forges/lora_dataset_raw"))
    parser.add_argument("--work-dir", type=Path, default=Path("shows/_forges/lora_dataset_work"))
    parser.add_argument("--final-dir", type=Path, default=Path("shows/_forges/lora_dataset_final"))
    parser.add_argument("--upscaler-path", type=Path, default=DEFAULT_UPSCALER_PATH)
    parser.add_argument("--allow-lanczos-fallback", action="store_true", default=False)
    parser.add_argument("--device", choices=["auto", "cuda", "cpu"], default="auto")
    parser.add_argument("--tile", type=int, default=384, help="Fixed padded tile size for 4x-AnimeSharp (default: 384).")
    parser.add_argument("--overlap", type=int, default=32, help="Tile overlap in pixels for 4x-AnimeSharp (default: 32).")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--force", action="store_true", default=False)
    parser.add_argument("--vlm-port", type=int, default=8091)
    parser.add_argument("--vlm-url", type=str, default=None)
    return parser.parse_args(argv)


def _load_stage3_metas(stage3_meta_dir: Path) -> list[dict]:
    metas = []
    for mp in sorted(stage3_meta_dir.glob("*.json")):
        metas.append(read_json(mp))
    return metas


def _print_stage4_hard_stop_summary(manifest: dict, qa_report: dict, dirs: dict[str, Path]) -> None:
    arts = qa_report["qa_artifacts"]
    print("\n" + "=" * 76)
    print("STAGE 4 VISUAL QA GATE — HARD STOP (Stage 5 NOT run)")
    print("=" * 76)
    print(f"Raw sheets scanned : {manifest['sheet_count']}  (enabled={manifest['enabled_count']}, skipped={manifest['skipped_count']})")
    print(f"Total crops built  : {qa_report['total_crops']}")
    print(f"Auto-passed QA     : {qa_report['passed_count']}")
    print(f"Flagged / suspect  : {qa_report['flagged_count']}")
    print("-" * 76)
    print("QA Contact Sheets & Reports:")
    print(f"  1. Watermark corners : {arts['watermark_corners_sheet']}")
    print(f"  2. Flagged crops     : {arts['flagged_suspect_sheet']}")
    if arts.get("manual_overrides_audit_sheet"):
        print(f"  2b. Overrides audit  : {arts['manual_overrides_audit_sheet']}")
    for p in arts["overview_pages"]:
        print(f"  3. Overview page     : {p}")
    print(f"  4. Fix candidates    : {arts['manual_fix_candidates']}")
    print(f"  5. Reject list       : {arts['reject_list']}")
    print(f"  6. Full QA JSON      : {dirs['qa'] / 'qa_report.json'}")
    print("-" * 76)
    print("Next steps:")
    print("  Option A (fix any flagged sheets/crops):")
    print(f"    - Drop fixed sheets into : {dirs['override_sheets']}")
    print(f"    - Drop fixed crops  into : {dirs['override_crops']}")
    print("    - Re-run: .venv-lora/bin/python scripts/build_lora_dataset.py --up-to-stage 4")
    print("  Option B (exclude unwanted crops):")
    print(f"    - Add crop_id lines to   : {arts['reject_list']}")
    print("  Option C (approve & caption/export):")
    print("    - Run   : .venv-lora/bin/python scripts/build_lora_dataset.py --stage 5")
    print("=" * 76 + "\n")


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    dirs = ensure_work_dirs(args.work_dir)

    if args.stage == 5:
        stage3_metas = _load_stage3_metas(dirs["stage3_meta"])
        if not stage3_metas:
            raise RuntimeError(
                f"No Stage 3 metadata found in {dirs['stage3_meta']}. "
                "Run --up-to-stage 4 and complete Visual QA first."
            )
        run_stage5(
            stage3_metas=stage3_metas,
            dirs=dirs,
            final_dir=args.final_dir,
            vlm_port=args.vlm_port,
            vlm_url=args.vlm_url,
            force=args.force,
        )
        return 0

    manifest = run_stage1(
        raw_dir=args.raw_dir,
        dirs=dirs,
        force=args.force,
        lama_device="cpu",
    )
    if args.up_to_stage < 2:
        return 0

    stage2_metas = run_stage2(
        manifest=manifest,
        dirs=dirs,
        force=args.force,
    )
    if args.up_to_stage < 3:
        return 0

    stage3_metas = run_stage3(
        stage2_metas=stage2_metas,
        dirs=dirs,
        upscaler_path=args.upscaler_path,
        device=args.device,
        allow_lanczos_fallback=args.allow_lanczos_fallback,
        seed=args.seed,
        force=args.force,
        tile=args.tile,
        overlap=args.overlap,
    )
    if args.up_to_stage < 4:
        return 0

    qa_report = run_stage4(
        manifest=manifest,
        stage3_metas=stage3_metas,
        dirs=dirs,
    )
    _print_stage4_hard_stop_summary(manifest, qa_report, dirs)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
