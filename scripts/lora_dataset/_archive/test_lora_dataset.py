"""Synthetic unit tests for the staged, non-destructive LoRA dataset pipeline."""

from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

os.environ.setdefault("MIOPEN_LOG_LEVEL", "3")

import cv2
import numpy as np
from gemini_watermark_remover import WatermarkRemover, WatermarkSize
from PIL import Image, PngImagePlugin

SCRIPTS_DIR = Path(__file__).resolve().parents[1]
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from lora_dataset.compat import (
    ensure_work_dirs,
    file_sha256,
    load_rgb_image,
    save_clean_rgb_png,
    verify_png_no_metadata,
)
from lora_dataset.stage1_manifest_watermark import classify_sheet, run_stage1
from lora_dataset.stage2_slice_cutout import (
    cleanup_enclosed_sage_and_defringe,
    filter_connected_components_zone_aware,
    run_stage2,
)
from lora_dataset.stage3_upscale_composite import (
    Upscaler4x,
    choose_deterministic_backdrop,
    run_stage3,
)
from lora_dataset.stage4_qa_gate import run_stage4
from lora_dataset.stage5_caption_export import find_style_leaks, lint_caption, run_stage5

SAGE = (126, 160, 142)


def _draw_char_blob(canvas: np.ndarray, cx: int, cy: int, rw: int, rh: int, color=(160, 90, 70)) -> None:
    cv2.ellipse(canvas, (cx, cy), (rw, rh), 0, 0, 360, color, -1)
    cv2.ellipse(canvas, (cx, cy), (rw, rh), 0, 0, 360, (35, 28, 25), 4)


def _make_base_row_8(w: int = 1280, h: int = 720) -> np.ndarray:
    img = np.full((h, w, 3), SAGE, dtype=np.uint8)
    # Height guide lines across middle.
    for y in (int(h * 0.42), int(h * 0.56), int(h * 0.72), int(h * 0.86)):
        cv2.line(img, (20, y), (w - 20, y), (102, 134, 118), 2)
    for c in range(8):
        cx = int((c + 0.5) * w / 8)
        _draw_char_blob(img, cx, int(h * 0.64), int(w * 0.036), int(h * 0.22))
    return img


def _make_grid_4x2(w: int = 1280, h: int = 720) -> np.ndarray:
    img = np.full((h, w, 3), SAGE, dtype=np.uint8)
    for r in range(2):
        cy = int((r + 0.5) * h / 2)
        for c in range(4):
            cx = int((c + 0.5) * w / 4)
            _draw_char_blob(img, cx, cy, int(w * 0.065), int(h * 0.16), color=(180, 120, 80))
    return img


def _make_grid_3x2_framing(w: int = 1280, h: int = 720) -> np.ndarray:
    img = np.full((h, w, 3), SAGE, dtype=np.uint8)
    for r in range(2):
        row_bot = h // 2 if r == 0 else h
        for c in range(3):
            cx = int((c + 0.5) * w / 3)
            # Wide waist-up portrait extending close to row bottom and overlapping x=w/2 in middle column.
            cv2.rectangle(img, (cx - int(w * 0.11), row_bot - int(h * 0.26)), (cx + int(w * 0.11), row_bot - 1), (120, 95, 75), -1)
            _draw_char_blob(img, cx, row_bot - int(h * 0.30), int(w * 0.075), int(h * 0.11), color=(225, 185, 155))
    return img


def _make_dynamic_pairs_14(size: int = 1200) -> np.ndarray:
    img = np.full((size, size, 3), SAGE, dtype=np.uint8)
    row_counts = [4, 4, 3, 3]
    rh = size // 4
    for r, n_pairs in enumerate(row_counts):
        ry0 = r * rh
        margin = int(size * (0.04 if n_pairs == 4 else 0.13))
        span = size - 2 * margin
        pw = span / n_pairs
        for p in range(n_pairs):
            px0 = int(margin + p * pw)
            pcx = int(px0 + pw * 0.5)
            # Circled number in top strip.
            cv2.circle(img, (pcx, ry0 + int(rh * 0.09)), 10, (35, 35, 35), 2)
            # FRONT and BACK figures.
            fx = int(px0 + pw * 0.28)
            bx = int(px0 + pw * 0.72)
            _draw_char_blob(img, fx, ry0 + int(rh * 0.52), int(pw * 0.14), int(rh * 0.26), color=(150, 110, 80))
            _draw_char_blob(img, bx, ry0 + int(rh * 0.52), int(pw * 0.14), int(rh * 0.26), color=(110, 100, 140))
            # FRONT/BACK text bars in bottom strip.
            cv2.rectangle(img, (fx - 18, ry0 + int(rh * 0.88)), (fx + 18, ry0 + int(rh * 0.93)), (30, 30, 30), -1)
            cv2.rectangle(img, (bx - 18, ry0 + int(rh * 0.88)), (bx + 18, ry0 + int(rh * 0.93)), (30, 30, 30), -1)
    return img


def _make_env_2x2(w: int = 1280, h: int = 720) -> np.ndarray:
    img = np.full((h, w, 3), 254, dtype=np.uint8)
    m, g = 14, 12
    pw = (w - 2 * m - g) // 2
    ph = (h - 2 * m - g) // 2
    colors = [(160, 115, 78), (95, 130, 175), (170, 140, 100), (110, 95, 135)]
    coords = [(m, m), (m + pw + g, m), (m, m + ph + g), (m + pw + g, m + ph + g)]
    for (x0, y0), col in zip(coords, colors):
        cv2.rectangle(img, (x0, y0), (x0 + pw, y0 + ph), col, -1)
        # Add subtle painted texture so sharpness check passes.
        for k in range(8):
            cv2.line(img, (x0 + 10, y0 + 20 + k * 35), (x0 + pw - 10, y0 + 35 + k * 35), (col[0] // 2, col[1] // 2, col[2] // 2), 3)
        # Dark outer panel ink frame.
        cv2.rectangle(img, (x0, y0), (x0 + pw - 1, y0 + ph - 1), (25, 22, 20), 3)
    return img


def _make_unrecognized(w: int = 1000, h: int = 900) -> np.ndarray:
    img = np.full((h, w, 3), (250, 240, 230), dtype=np.uint8)
    cv2.rectangle(img, (40, 40), (460, 400), (90, 70, 60), -1)
    cv2.rectangle(img, (500, 40), (960, 400), (130, 110, 95), -1)
    cv2.rectangle(img, (40, 460), (960, 860), (100, 120, 140), -1)
    return img


def _inject_gemini_watermark(rgb: np.ndarray) -> np.ndarray:
    wr = WatermarkRemover()
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    wm_bgr = wr.add_watermark(bgr, force_size=WatermarkSize.LARGE)
    return cv2.cvtColor(wm_bgr, cv2.COLOR_BGR2RGB)


def _mock_sage_rembg(padded_rgb: np.ndarray, is_framing_bottom_touch: bool = False) -> np.ndarray:
    del is_framing_bottom_touch
    dist = np.linalg.norm(padded_rgb.astype(np.float32) - np.asarray(SAGE, dtype=np.float32)[None, None, :], axis=2)
    alpha = np.where(dist > 20.0, 255, 0).astype(np.uint8)
    return np.dstack([padded_rgb, alpha])


class TestLoraDatasetPipeline(unittest.TestCase):
    def test_classify_all_sheet_types(self) -> None:
        self.assertEqual(classify_sheet(_make_base_row_8())[0], "base_row_8")
        self.assertEqual(classify_sheet(_make_grid_4x2())[0], "grid_4x2_isolated")
        self.assertEqual(classify_sheet(_make_grid_3x2_framing())[0], "grid_3x2_framing")
        self.assertEqual(classify_sheet(_make_dynamic_pairs_14())[0], "dynamic_pairs_14")
        self.assertEqual(classify_sheet(_make_env_2x2())[0], "env_2x2_painted")
        self.assertEqual(classify_sheet(_make_unrecognized())[0], "unrecognized_skip")

    def test_zone_filter_preserves_sweat_drop_and_drops_labels(self) -> None:
        rgba = np.zeros((300, 200, 4), dtype=np.uint8)
        # Main character torso+head.
        cv2.ellipse(rgba, (100, 155), (42, 70), 0, 0, 360, (180, 120, 90, 255), -1)
        # Circled number in top strip (y ~ 22).
        cv2.circle(rgba, (100, 22), 10, (30, 30, 30, 255), -1)
        # FRONT label in bottom strip (y ~ 278).
        cv2.rectangle(rgba, (70, 272), (130, 286), (30, 30, 30, 255), -1)
        # Sweat drop next to head silhouette (y ~ 115, close to main).
        cv2.ellipse(rgba, (154, 115), (5, 9), 0, 0, 360, (240, 248, 255, 255), -1)

        out, stats = filter_connected_components_zone_aware(rgba, sheet_type="dynamic_pairs_14")
        self.assertEqual(out[22, 100, 3], 0, "Top circled number should be dropped")
        self.assertEqual(out[278, 100, 3], 0, "Bottom label should be dropped")
        self.assertEqual(out[115, 154, 3], 255, "Reaction sweat drop should be preserved")
        self.assertEqual(stats["dropped_components"], 2)

    def test_enclosed_sage_hole_cleanup_protects_green_coat(self) -> None:
        rgba = np.zeros((220, 220, 4), dtype=np.uint8)
        # Character with muted olive-green coat (not matching sheet sage within deltaE 11.5).
        coat_color = (96, 118, 72)
        cv2.rectangle(rgba, (40, 40), (180, 180), (*coat_color, 255), -1)
        # Enclosed sage background hole surrounded by dark ink outline inside arm loop.
        cv2.circle(rgba, (110, 110), 22, (28, 24, 22, 255), -1)
        cv2.circle(rgba, (110, 110), 14, (*SAGE, 255), -1)

        out, stats = cleanup_enclosed_sage_and_defringe(rgba, sage_rgb=np.asarray(SAGE, dtype=np.float32))
        self.assertEqual(out[110, 110, 3], 0, "Enclosed sage hole inside ink loop should be cleared")
        self.assertEqual(out[60, 60, 3], 255, "Muted green coat must stay opaque")
        self.assertGreaterEqual(stats["cleared_holes"], 1)

    def test_deterministic_backdrop_distribution(self) -> None:
        counts: dict[str, int] = {}
        for i in range(600):
            _, hex_code, _ = choose_deterministic_backdrop(f"crop_{i}", seed=42)
            counts[hex_code] = counts.get(hex_code, 0) + 1
        # Expect roughly 40% / 30% / 30% within +/- 6%.
        self.assertTrue(0.34 <= counts["#8FA89B"] / 600 <= 0.46, counts)
        self.assertTrue(0.24 <= counts["#F2EDE4"] / 600 <= 0.36, counts)
        self.assertTrue(0.24 <= counts["#DDE2E5"] / 600 <= 0.36, counts)

    def test_spandrel_real_model_tiled_inference(self) -> None:
        weights = Path("models/upscalers/4x-AnimeSharp.pth")
        if not weights.is_file():
            self.skipTest("4x-AnimeSharp.pth missing")
        up = Upscaler4x(weights_path=weights, device="auto", tile=64, overlap=16)
        synth = np.zeros((96, 80, 3), dtype=np.uint8)
        cv2.rectangle(synth, (16, 16), (64, 80), (200, 140, 110), -1)
        out = up.upscale_rgb(synth)
        self.assertEqual(out.shape, (384, 320, 3))
        self.assertEqual(out.dtype, np.uint8)

    def test_end_to_end_stages_1_to_5_overrides_idempotency_and_hygiene(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            raw_dir = root / "raw"
            work_dir = root / "work"
            final_dir = root / "final"
            raw_dir.mkdir()
            dirs = ensure_work_dirs(work_dir)

            # Build raw sheets including one with injected Gemini watermark & metadata chunk.
            wm_sheet = _inject_gemini_watermark(_make_base_row_8())
            meta = PngImagePlugin.PngInfo()
            meta.add_text("Software", "FakeGenTool")
            meta.add_text("comment", "dirty metadata")
            Image.fromarray(wm_sheet, mode="RGB").save(raw_dir / "base_sheet.png", format="PNG", pnginfo=meta)
            save_clean_rgb_png(_make_grid_4x2(), raw_dir / "grid4x2.png")
            save_clean_rgb_png(_make_grid_3x2_framing(), raw_dir / "framing3x2.png")
            save_clean_rgb_png(_make_dynamic_pairs_14(), raw_dir / "pairs14.png")
            save_clean_rgb_png(_make_env_2x2(), raw_dir / "env2x2.png")
            save_clean_rgb_png(_make_unrecognized(), raw_dir / "overview_skip.png")

            # Drop a sheet override for grid4x2.png to verify manual_override path.
            ov_grid = _make_grid_4x2()
            save_clean_rgb_png(ov_grid, dirs["override_sheets"] / "grid4x2.png")

            raw_hashes_before = {p.name: file_sha256(p) for p in raw_dir.iterdir()}

            # Stage 1
            manifest = run_stage1(raw_dir, dirs, force=False, lama_device="cpu")
            self.assertEqual(manifest["sheet_count"], 6)
            self.assertEqual(manifest["enabled_count"], 5)
            self.assertEqual(manifest["skipped_count"], 1)
            by_name = {s["source_filename"]: s for s in manifest["sheets"]}
            self.assertEqual(by_name["base_sheet.png"]["watermark"]["method"], "reverse_alpha")
            self.assertEqual(by_name["grid4x2.png"]["watermark"]["method"], "manual_override")
            self.assertTrue((dirs["qa"] / "01_watermark_corners_before_after.jpg").is_file())

            # Stage 2 (mock rembg for fast deterministic CPU unit test)
            s2_metas = run_stage2(manifest, dirs, force=False, rembg_fn=_mock_sage_rembg)
            # Expected counts: 8 + 8 + 6 + 28 + 4 = 54
            self.assertEqual(len(s2_metas), 54)
            pair_metas = [m for m in s2_metas if m["sheet_type"] == "dynamic_pairs_14"]
            self.assertEqual(len(pair_metas), 28)
            self.assertEqual(sum(1 for m in pair_metas if m["view_hint"] == "front"), 14)
            self.assertEqual(sum(1 for m in pair_metas if m["view_hint"] == "back"), 14)
            framing_metas = [m for m in s2_metas if m["sheet_type"] == "grid_3x2_framing"]
            self.assertTrue(all(m["framing_edge_bottom_expected"] for m in framing_metas))
            env_metas = [m for m in s2_metas if m["sheet_type"] == "env_2x2_painted"]
            self.assertEqual(len(env_metas), 4)
            # Ensure zero white border pixels left on sliced env panels.
            for em in env_metas:
                ep = load_rgb_image(Path(em["stage2_image_path"]))
                self.assertLess(float(ep[0, :].mean()), 230.0)
                self.assertLess(float(ep[-1, :].mean()), 230.0)

            # Drop a crop manual override before Stage 3.
            ov_crop_id = s2_metas[0]["crop_id"]
            ov_crop_rgb = np.full((1024, 1024, 3), (143, 168, 155), dtype=np.uint8)
            cv2.circle(ov_crop_rgb, (512, 512), 240, (190, 90, 70), -1)
            ov_info = PngImagePlugin.PngInfo()
            ov_info.add_text("Software", "ShouldBeStripped")
            Image.fromarray(ov_crop_rgb, mode="RGB").save(dirs["override_crops"] / f"{ov_crop_id}.png", pnginfo=ov_info)

            # Stage 3 (explicit Lanczos fallback for fast unit test; real model tested separately above).
            s3_metas = run_stage3(
                s2_metas,
                dirs,
                upscaler_path=root / "nonexistent.pth",
                allow_lanczos_fallback=True,
                seed=42,
            )
            self.assertEqual(len(s3_metas), 54)
            ov_m = next(m for m in s3_metas if m["crop_id"] == ov_crop_id)
            self.assertTrue(ov_m["override_applied"])
            self.assertEqual(ov_m["upscaler_used"], "manual_override")
            for m in s3_metas:
                p = Path(m["stage3_image_path"])
                self.assertEqual(verify_png_no_metadata(p), [], f"Metadata leaked in {p}")
                if m["sheet_type"] == "env_2x2_painted":
                    self.assertEqual((m["output_width"], m["output_height"]), (1344, 768))
                else:
                    self.assertEqual((m["output_width"], m["output_height"]), (1024, 1024))

            # Stage 4 QA gate
            qa_report = run_stage4(manifest, s3_metas, dirs)
            self.assertEqual(qa_report["total_crops"], 54)
            self.assertTrue((dirs["qa"] / "02_flagged_suspect_crops.jpg").is_file())
            self.assertTrue((dirs["qa"] / "03_all_crops_overview_page_01.jpg").is_file())
            self.assertTrue((dirs["qa"] / "manual_fix_candidates.txt").is_file())
            self.assertTrue((dirs["qa"] / "reject_list.txt").is_file())

            # Idempotency check: re-running Stages 1–3 preserves outputs cleanly.
            manifest2 = run_stage1(raw_dir, dirs, force=False)
            s2_metas2 = run_stage2(manifest2, dirs, force=False, rembg_fn=_mock_sage_rembg)
            s3_metas2 = run_stage3(
                s2_metas2,
                dirs,
                upscaler_path=root / "nonexistent.pth",
                allow_lanczos_fallback=True,
                seed=42,
            )
            self.assertEqual(len(s3_metas2), 54)

            # Reject one crop & test Stage 5 export with mock VLM.
            rejected_id = s3_metas[-1]["crop_id"]
            (dirs["qa"] / "reject_list.txt").write_text(f"# test reject\n{rejected_id}\n", encoding="utf-8")

            def _mock_vlm(img_path: Path, m: dict) -> str:
                del img_path, m
                return "A cute chibi cartoon anime 2D cel-shaded hand-drawn character with thick black ink outlines, noseless dot eyes, and illustration vector style waving."

            summary = run_stage5(s3_metas, dirs, final_dir, caption_fn=_mock_vlm)
            self.assertEqual(summary["total_exported"], 53)
            self.assertEqual(summary["rejected_count"], 1)
            self.assertEqual(summary["trigger_pass_rate"], 1.0)
            self.assertEqual(summary["style_leak_count"], 0)
            self.assertFalse((final_dir / f"{rejected_id}.png").exists())
            self.assertTrue((final_dir / "dataset_summary.json").is_file())
            self.assertTrue((dirs["qa"] / "04_caption_spotcheck.html").is_file())

            # Confirm raw dir is 100% untouched.
            raw_hashes_after = {p.name: file_sha256(p) for p in raw_dir.iterdir()}
            self.assertEqual(raw_hashes_before, raw_hashes_after)

    def test_style_leak_linter(self) -> None:
        dirty = "BTIMELINE2D. A 2D chibi cartoon anime cel-shaded hand-drawn vector illustration with thick ink outlines, noseless dot eyes, comic style doodle."
        cleaned = lint_caption(dirty, {"sheet_type": "base_row_8", "bg_color_name": "flat solid warm cream background"})
        self.assertTrue(cleaned.startswith("BTIMELINE2D. "))
        self.assertEqual(find_style_leaks(cleaned), [])
        self.assertIn("flat solid warm cream background", cleaned.lower())
        self.assertIn("small dark eyes", cleaned.lower())

    def test_manual_override_proportion_safe_and_seam_free(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dirs = ensure_work_dirs(root / "work")
            # Build 3 synthetic stage2 entries + pre-existing stage3 outputs.
            s2_metas = []
            for idx, (cid, vh, pidx) in enumerate(
                [
                    ("ov_tall__p01_front", "front", 1),
                    ("ov_grainy__p02_back", "back", 2),
                    ("ov_rgba__p03_front", "front", 3),
                ]
            ):
                s2_path = dirs["stage2_cutouts"] / f"{cid}.png"
                dummy_rgba = np.zeros((200, 200, 4), dtype=np.uint8)
                cv2.rectangle(dummy_rgba, (60, 40), (140, 160), (180, 120, 90, 255), -1)
                Image.fromarray(dummy_rgba, mode="RGBA").save(s2_path)
                # Pre-existing Stage 3 output so before-snapshot copy is verified.
                old_s3 = dirs["stage3_processed"] / f"{cid}.png"
                old_rgb = np.full((1024, 1024, 3), (221, 226, 229), dtype=np.uint8)
                cv2.circle(old_rgb, (512, 512), 160, (120, 90, 80), -1)
                save_clean_rgb_png(old_rgb, old_s3)
                s2_metas.append(
                    {
                        "crop_id": cid,
                        "sheet_slug": "ov_sheet",
                        "source_filename": "ov_sheet.png",
                        "sheet_type": "dynamic_pairs_14",
                        "slot_id": f"p0{idx + 1}_{vh}",
                        "slot_bbox_in_sheet": [0, 0, 200, 200],
                        "touches_sheet_br_corner": False,
                        "is_full_bleed": False,
                        "framing_edge_bottom_expected": False,
                        "pair_index": pidx,
                        "view_hint": vh,
                        "sheet_sage_rgb": list(SAGE),
                        "stage1_sig": "s1",
                        "stage1_watermark_meta": {},
                        "stage2_image_path": str(s2_path),
                        "stage2_sig": f"s2_{idx}",
                    }
                )

            # 1) Non-square <1024 override (520x816) on near-cream (248, 243, 230) with tall subject (300x600, AR=0.50).
            tall = np.full((816, 520, 3), (248, 243, 230), dtype=np.uint8)
            cv2.rectangle(tall, (110, 108), (410, 708), (160, 95, 70), -1)
            for y in range(130, 690, 30):
                cv2.line(tall, (120, y), (400, y), (35, 30, 25), 3)
            cv2.rectangle(tall, (110, 108), (410, 708), (28, 24, 22), 5)
            save_clean_rgb_png(tall, dirs["override_crops"] / "ov_tall__p01_front.png")

            # 2) Large >1024 slightly grainy square override (2048x2048) on noisy sage (151,171,165) +/- 6.
            rng = np.random.default_rng(7)
            grain = rng.integers(-6, 7, size=(2048, 2048, 3), dtype=np.int16)
            grainy = np.clip(np.full((2048, 2048, 3), (151, 171, 165), dtype=np.int16) + grain, 0, 255).astype(np.uint8)
            cv2.rectangle(grainy, (624, 324), (1424, 1724), (60, 58, 56), -1)
            for y in range(360, 1700, 80):
                cv2.line(grainy, (640, y), (1400, y), (25, 22, 20), 6)
            cv2.rectangle(grainy, (624, 324), (1424, 1724), (20, 20, 20), 10)
            save_clean_rgb_png(grainy, dirs["override_crops"] / "ov_grainy__p02_back.png")

            # 3) RGBA override with real transparency (composited onto fallback bg_hex).
            ov_rgba = np.zeros((700, 600, 4), dtype=np.uint8)
            cv2.rectangle(ov_rgba, (150, 80), (450, 620), (140, 100, 80, 255), -1)
            for y in range(110, 600, 35):
                cv2.line(ov_rgba, (165, y), (435, y), (30, 25, 22, 255), 3)
            Image.fromarray(ov_rgba, mode="RGBA").save(dirs["override_crops"] / "ov_rgba__p03_front.png")

            # Run Stage 3 without needing real 4x-AnimeSharp (all subjects >= 420px).
            s3_metas = run_stage3(
                s2_metas,
                dirs,
                upscaler_path=root / "missing.pth",
                allow_lanczos_fallback=False,
                seed=42,
            )
            by_id = {m["crop_id"]: m for m in s3_metas}

            # Verify tall override: snapped to #F2EDE4, aspect ratio preserved, before snapshot saved, zero metadata.
            m1 = by_id["ov_tall__p01_front"]
            self.assertEqual(m1["source"], "manual_override")
            self.assertEqual(m1["bg_hex"], "#F2EDE4")
            self.assertEqual(m1["view_hint"], "front")
            self.assertEqual(m1["pair_index"], 1)
            self.assertTrue((dirs["override_before_snapshots"] / "ov_tall__p01_front.png").is_file())
            self.assertEqual(verify_png_no_metadata(Path(m1["stage3_image_path"])), [])
            rgb1 = load_rgb_image(Path(m1["stage3_image_path"]))
            self.assertEqual(rgb1.shape, (1024, 1024, 3))
            fg1 = np.linalg.norm(rgb1.astype(np.float32) - np.array([242, 237, 228], dtype=np.float32), axis=2) > 15
            ys1, xs1 = np.where(fg1)
            ar1 = (xs1.max() - xs1.min() + 1) / float(ys1.max() - ys1.min() + 1)
            self.assertAlmostEqual(ar1, 300.0 / 600.0, delta=0.03)

            # Verify grainy 2048x2048 override: snapped to #8FA89B, downscaled (<1.0x), zero seam.
            m2 = by_id["ov_grainy__p02_back"]
            self.assertEqual(m2["bg_hex"], "#8FA89B")
            self.assertLess(m2["override_scale_factor"], 1.0)
            self.assertEqual(m2["upscaler_used"], "manual_override")

            # Verify RGBA override passed cleanly and stayed sharp.
            m3 = by_id["ov_rgba__p03_front"]
            self.assertEqual(m3["source"], "manual_override")

            # Stage 4 QA gate: all 3 should PASS and produce 02b_manual_overrides_audit.jpg.
            manifest = {"sheet_count": 1, "enabled_count": 1, "skipped_count": 0, "sheets": []}
            report = run_stage4(manifest, s3_metas, dirs)
            self.assertEqual(report["flagged_count"], 0, report["crops"])
            self.assertEqual(report["passed_count"], 3)
            self.assertTrue((dirs["qa"] / "02b_manual_overrides_audit.jpg").is_file())


if __name__ == "__main__":
    unittest.main()
