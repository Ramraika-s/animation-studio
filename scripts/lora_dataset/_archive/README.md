# Archived `scripts/lora_dataset/` Training & Diagnostic Builders (v1)

Non-active LoRA dataset preparation, Phase 6/7 defect-fix scripts, completed diagnostic notebook builders, pose-engine benchmark builders, and the standalone v1 dataset builder/test (`build_lora_dataset.py`, `test_lora_dataset.py`) were **moved** here (zero deletions) during the post-Phase 4 Stage B consolidation.

## Kept Active in `scripts/lora_dataset/`
- `build_colab_forge_notebook.py` — Generates the lean production-only Colab Pro (`A100`/`L4`, pure `bf16`) `BTIMELINE2D.` Asset Forge notebook and `forge_job_example.json`.
- `verify_captions_lint.py` — Shared `BTIMELINE2D.` trigger/style-leak/backdrop-hygiene deterministic linter imported by `build_colab_forge_notebook.py`.
- `__init__.py` — Python package marker.

## Archived Categories (For Future `v2` LoRA Retraining)
- **Diagnostic & Benchmark Builders:** `build_kaggle_diag_notebook.py`, `build_colab_diag_notebook.py`, `build_pose_bench_notebook.py`, `build_colab_notebook.py`, `build_colab_bundle.py`, `build_option_a_test_notebook.py` (Option A whole-scene flat-stage proof: `Ep 08 @ 0.90` base + `0.80` `--ci` room-lock beat proven, promoted to production `build_colab_forge_notebook.py`).
- **Stage 1–5 Dataset Prep & Captions:** `compat.py`, `stage1_manifest_watermark.py`, `stage2_slice_cutout.py`, `stage3_upscale_composite.py`, `stage4_qa_gate.py`, `stage5_batch_ops.py`, `stage5_caption_export.py`, `prepare_stage5_batches.py`, `export_stage5_final.py`, `build_lora_dataset.py`, `test_lora_dataset.py`.
- **Phase 6/7 Dataset Repair & Prescan:** `phase6_*`, `run_phase6_*`, `prepare_phase6_*`, `build_phase6_*`, `normalize_phase6_*`, `phase7_*` / `run_phase7_*`, `prepare_phase7_*`, `build_phase7_*`, `normalize_phase7_*`, `fix_phase7_*`, `promote_phase7_fixes.py`, `prescan_dataset_400.py`.

To restore any script for future `v2` LoRA retraining, move the needed files back up one level (`scripts/lora_dataset/`), and place `build_lora_dataset.py` in `scripts/` and `test_lora_dataset.py` in `scripts/tests/`.
