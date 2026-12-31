"""Stage 1: Sheet manifest auto-classification & non-destructive Gemini watermark removal."""

from __future__ import annotations

from collections import Counter
from pathlib import Path
from typing import Any, Optional

import cv2
import numpy as np
from gemini_watermark_remover import WatermarkRemover
from PIL import Image, ImageDraw, ImageFont

from .compat import (
    fast_file_sig,
    find_manual_override,
    list_raw_images,
    load_rgb_image,
    read_json,
    sample_border_median_rgb,
    save_clean_rgb_png,
    slugify_sheet_name,
    write_json,
)

VALID_SHEET_TYPES = (
    "base_row_8",
    "dynamic_pairs_14",
    "grid_4x2_isolated",
    "grid_3x2_framing",
    "env_2x2_painted",
    "unrecognized_skip",
)

EXPECTED_CROPS_PER_TYPE = {
    "base_row_8": 8,
    "dynamic_pairs_14": 28,
    "grid_4x2_isolated": 8,
    "grid_3x2_framing": 6,
    "env_2x2_painted": 4,
    "unrecognized_skip": 0,
}


def classify_sheet(rgb: np.ndarray) -> tuple[str, dict[str, Any]]:
    """Auto-classify a raw sheet into one of the 5 known layouts or unrecognized_skip."""
    h, w = rgb.shape[:2]
    ar = w / float(h)
    med = sample_border_median_rgb(rgb)
    is_sage = bool((med[1] > med[0] + 5.0) and (med[1] > med[2] + 2.0) and (110.0 < med[1] < 205.0))
    is_white_border = bool(med.min() > 240.0)

    metrics: dict[str, Any] = {
        "width": int(w),
        "height": int(h),
        "aspect_ratio": round(ar, 4),
        "border_median_rgb": [round(float(x), 1) for x in med],
        "is_sage_backdrop": is_sage,
        "is_white_border": is_white_border,
    }

    if not is_sage:
        h_band = rgb[int(h * 0.45) : max(int(h * 0.45) + 1, int(h * 0.55)), :, :].astype(np.float32)
        v_band = rgb[:, int(w * 0.45) : max(int(w * 0.45) + 1, int(w * 0.55)), :].astype(np.float32)
        h_row_std_min = float(h_band.std(axis=1).mean(axis=1).min())
        v_col_std_min = float(v_band.std(axis=0).mean(axis=1).min())
        has_center_cross = h_row_std_min < 12.0 and v_col_std_min < 12.0
        metrics.update(
            {
                "h_divider_std_min": round(h_row_std_min, 2),
                "v_divider_std_min": round(v_col_std_min, 2),
                "has_center_cross": has_center_cross,
            }
        )
        if ar > 1.5 and is_white_border and has_center_cross:
            return "env_2x2_painted", metrics
        return "unrecognized_skip", metrics

    if 0.92 <= ar <= 1.08:
        return "dynamic_pairs_14", metrics

    fg = (np.linalg.norm(rgb.astype(np.float32) - med[None, None, :], axis=2) > 25.0).astype(np.float32)
    y_proj = fg.mean(axis=1)
    x_proj = fg.mean(axis=0)
    top_mean = float(y_proj[int(h * 0.05) : max(int(h * 0.05) + 1, int(h * 0.35))].mean())
    mid_y_min = float(y_proj[int(h * 0.43) : max(int(h * 0.43) + 1, int(h * 0.57))].min())
    mid_x_min = float(x_proj[int(w * 0.46) : max(int(w * 0.46) + 1, int(w * 0.54))].min())
    metrics.update(
        {
            "top_fg_mean": round(top_mean, 4),
            "mid_y_fg_min": round(mid_y_min, 4),
            "mid_x_fg_min": round(mid_x_min, 4),
        }
    )

    if top_mean < 0.06:
        return "base_row_8", metrics
    if mid_x_min < 0.08:
        return "grid_4x2_isolated", metrics
    return "grid_3x2_framing", metrics


def _compute_ncc(a: np.ndarray, b: np.ndarray) -> float:
    ac = a.astype(np.float32) - float(a.mean())
    bc = b.astype(np.float32) - float(b.mean())
    denom = float(np.linalg.norm(ac) * np.linalg.norm(bc))
    if denom < 1e-6:
        return 0.0
    return float(np.sum(ac * bc) / denom)


def _sobel_mag(gray: np.ndarray) -> np.ndarray:
    g = gray.astype(np.float32)
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    return np.hypot(gx, gy)


def _alpha_reverse_blend_rgb(roi_rgb: np.ndarray, alpha_map: np.ndarray, gain_k: float) -> np.ndarray:
    alpha = np.clip(alpha_map * float(gain_k), 0.0, 0.96)[..., None]
    rec = (roi_rgb.astype(np.float32) - alpha * 255.0) / np.maximum(1.0 - alpha, 1e-4)
    return np.clip(rec, 0.0, 255.0).astype(np.uint8)


def _brightness_spike_ratio(roi_rgb: np.ndarray, alpha_map: np.ndarray) -> float:
    gray = roi_rgb.astype(np.float32).mean(axis=2)
    core = alpha_map > 0.25
    ring = (alpha_map > 0.0) & (alpha_map <= 0.05)
    if not np.any(core) or not np.any(ring):
        return 0.0
    ring_std = float(gray[ring].std()) + 4.0
    delta = max(0.0, float(gray[core].mean() - gray[ring].mean()))
    return delta / ring_std


class _LazySimpleLama:
    """Lazy wrapper around simple_lama_inpainting so it is only loaded if needed."""

    def __init__(self, device: str = "cpu") -> None:
        self._device = device
        self._model = None

    def inpaint(self, rgb_crop: np.ndarray, mask_u8: np.ndarray) -> np.ndarray:
        if self._model is None:
            import torch
            from simple_lama_inpainting import SimpleLama

            dev = torch.device(self._device)
            self._model = SimpleLama(device=dev)
        pil_img = Image.fromarray(rgb_crop, mode="RGB")
        pil_mask = Image.fromarray(mask_u8, mode="L")
        out_pil = self._model(pil_img, pil_mask)
        out = np.asarray(out_pil.convert("RGB"), dtype=np.uint8)
        # Ensure exact shape match in case LaMa pads internally.
        return out[: rgb_crop.shape[0], : rgb_crop.shape[1]]


def remove_sheet_watermark(
    rgb: np.ndarray,
    sheet_type: str,
    remover: WatermarkRemover,
    lama_helper: Optional[_LazySimpleLama] = None,
    override_path: Optional[Path] = None,
    anomaly_lama_threshold: float = 0.32,
    manual_flag_threshold: float = 0.22,
) -> tuple[np.ndarray, dict[str, Any]]:
    """Remove bottom-right Gemini visible sparkle watermark non-destructively."""
    h, w = rgb.shape[:2]

    if override_path is not None:
        ov_rgb = load_rgb_image(override_path)
        return ov_rgb, {
            "method": "manual_override",
            "override_file": override_path.name,
            "matched_slot": None,
            "alpha_gain_k": None,
            "ncc_before": 0.0,
            "gncc_before": 0.0,
            "ncc_after": 0.0,
            "gncc_after": 0.0,
            "brightness_spike_after": 0.0,
            "anomaly_score": 0.0,
            "overlap_foreground": False,
            "wm_bbox_xywh": [max(0, w - 160), max(0, h - 160), min(160, w), min(160, h)],
            "flag_for_manual_review": False,
        }

    amap_large = remover.alpha_map_large
    amap_small = remover.alpha_map_small
    if amap_large is None or amap_small is None:
        raise RuntimeError(
            "gemini_watermark_remover real alpha maps (bg_48.png / bg_96.png) failed to load."
        )

    candidates = [
        ("96@m64", amap_large, 96, 64),
        ("48@m32", amap_small, 48, 32),
        ("48@m96", amap_small, 48, 96),
    ]

    best: Optional[dict[str, Any]] = None
    for slot_label, amap, size_px, margin_px in candidates:
        x = w - margin_px - size_px
        y = h - margin_px - size_px
        if x < 0 or y < 0 or x + size_px > w or y + size_px > h:
            continue
        roi = rgb[y : y + size_px, x : x + size_px]
        gray = cv2.cvtColor(roi, cv2.COLOR_RGB2GRAY).astype(np.float32)
        ncc = _compute_ncc(gray, amap)
        gncc = _compute_ncc(_sobel_mag(gray), _sobel_mag(amap))
        score = max(ncc, 0.0) + 0.5 * max(gncc, 0.0)
        if best is None or score > best["detect_score"]:
            best = {
                "slot_label": slot_label,
                "amap": amap,
                "x": int(x),
                "y": int(y),
                "size": int(size_px),
                "ncc_before": ncc,
                "gncc_before": gncc,
                "detect_score": score,
            }

    if best is None or (best["ncc_before"] < 0.30 and best["gncc_before"] < 0.25):
        ncc_b = 0.0 if best is None else float(best["ncc_before"])
        gncc_b = 0.0 if best is None else float(best["gncc_before"])
        return rgb.copy(), {
            "method": "none_detected",
            "matched_slot": None if best is None else best["slot_label"],
            "alpha_gain_k": None,
            "ncc_before": round(ncc_b, 4),
            "gncc_before": round(gncc_b, 4),
            "ncc_after": round(ncc_b, 4),
            "gncc_after": round(gncc_b, 4),
            "brightness_spike_after": 0.0,
            "anomaly_score": 0.0,
            "overlap_foreground": False,
            "wm_bbox_xywh": [max(0, w - 160), max(0, h - 160), min(160, w), min(160, h)],
            "flag_for_manual_review": False,
        }

    x, y, s = best["x"], best["y"], best["size"]
    amap = best["amap"]
    amag = _sobel_mag(amap)
    roi_before = rgb[y : y + s, x : x + s]

    # Try exact gain k=1.0 first for the canonical 96@m64 slot.
    rec_1 = _alpha_reverse_blend_rgb(roi_before, amap, 1.0)
    gray_1 = cv2.cvtColor(rec_1, cv2.COLOR_RGB2GRAY).astype(np.float32)
    ncc_1 = _compute_ncc(gray_1, amap)
    gncc_1 = _compute_ncc(_sobel_mag(gray_1), amag)

    chosen_k = 1.0
    chosen_roi = rec_1
    chosen_ncc = ncc_1
    chosen_gncc = gncc_1

    need_gain_search = (best["slot_label"] != "96@m64") or (abs(ncc_1) >= 0.28) or (abs(gncc_1) >= 0.20)
    if need_gain_search:
        best_obj = abs(ncc_1) + 0.5 * abs(gncc_1)
        for k in np.arange(0.15, 1.36, 0.02):
            cand = _alpha_reverse_blend_rgb(roi_before, amap, float(k))
            g = cv2.cvtColor(cand, cv2.COLOR_RGB2GRAY).astype(np.float32)
            cn = _compute_ncc(g, amap)
            cg = _compute_ncc(_sobel_mag(g), amag)
            obj = abs(cn) + 0.5 * abs(cg)
            if obj < best_obj:
                best_obj = obj
                chosen_k = float(k)
                chosen_roi = cand
                chosen_ncc = cn
                chosen_gncc = cg

    method = "reverse_alpha"
    out = rgb.copy()
    out[y : y + s, x : x + s] = chosen_roi

    spike_after = _brightness_spike_ratio(chosen_roi, amap)
    anomaly_score = max(abs(chosen_ncc), abs(chosen_gncc))

    if sheet_type == "env_2x2_painted":
        overlap_fg = True
    else:
        sage_rgb = sample_border_median_rgb(rgb)
        roi_dist = np.linalg.norm(chosen_roi.astype(np.float32) - sage_rgb[None, None, :], axis=2)
        overlap_fg = bool((roi_dist > 25.0).mean() > 0.08)

    # Tight-masked LaMa fallback ONLY if clearly above threshold.
    if anomaly_score > anomaly_lama_threshold and lama_helper is not None:
        pad = 96
        cx0 = max(0, x - pad)
        cy0 = max(0, y - pad)
        cx1 = min(w, x + s + pad)
        cy1 = min(h, y + s + pad)
        local_rgb = out[cy0:cy1, cx0:cx1].copy()
        local_mask = np.zeros((cy1 - cy0, cx1 - cx0), dtype=np.uint8)
        sparkle_mask = (amap > 0.08).astype(np.uint8) * 255
        sparkle_mask = cv2.dilate(sparkle_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)), iterations=1)
        local_mask[y - cy0 : y - cy0 + s, x - cx0 : x - cx0 + s] = sparkle_mask
        inpainted = lama_helper.inpaint(local_rgb, local_mask)
        # Paste back strictly inside the tight mask so surrounding pixels remain untouched.
        m_bool = local_mask > 127
        local_rgb[m_bool] = inpainted[m_bool]
        out[cy0:cy1, cx0:cx1] = local_rgb
        roi_lama = out[y : y + s, x : x + s]
        gl = cv2.cvtColor(roi_lama, cv2.COLOR_RGB2GRAY).astype(np.float32)
        chosen_ncc = _compute_ncc(gl, amap)
        chosen_gncc = _compute_ncc(_sobel_mag(gl), amag)
        spike_after = _brightness_spike_ratio(roi_lama, amap)
        anomaly_score = max(abs(chosen_ncc), abs(chosen_gncc))
        method = "lama_fallback"

    flag_manual = bool(overlap_fg and (method == "lama_fallback" or anomaly_score > manual_flag_threshold))

    return out, {
        "method": method,
        "matched_slot": best["slot_label"],
        "alpha_gain_k": round(chosen_k, 3),
        "ncc_before": round(float(best["ncc_before"]), 4),
        "gncc_before": round(float(best["gncc_before"]), 4),
        "ncc_after": round(float(chosen_ncc), 4),
        "gncc_after": round(float(chosen_gncc), 4),
        "brightness_spike_after": round(float(spike_after), 3),
        "anomaly_score": round(float(anomaly_score), 4),
        "overlap_foreground": overlap_fg,
        "wm_bbox_xywh": [x, y, s, s],
        "flag_for_manual_review": flag_manual,
    }


def _load_font(size: int = 16) -> ImageFont.ImageFont:
    candidates = [
        "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/liberation-sans/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ]
    for c in candidates:
        if Path(c).is_file():
            try:
                return ImageFont.truetype(c, size)
            except OSError:
                pass
    return ImageFont.load_default()


def build_watermark_qa_sheet(entries: list[dict[str, Any]], out_path: Path) -> None:
    """Generate 4x zoomed side-by-side BEFORE | AFTER | DIFF_HEATMAP corner comparison sheet."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    panel_px = 320
    header_h = 34
    gap = 8
    row_h = header_h + panel_px + gap
    sheet_w = panel_px * 3 + gap * 4
    font = _load_font(15)
    font_small = _load_font(13)

    if not entries:
        canvas = Image.new("RGB", (sheet_w, 120), (24, 26, 30))
        d = ImageDraw.Draw(canvas)
        d.text((20, 48), "No active sheets to compare.", fill=(220, 220, 220), font=font)
        canvas.save(out_path, format="JPEG", quality=92)
        return

    sheet_h = gap + len(entries) * row_h
    canvas = Image.new("RGB", (sheet_w, sheet_h), (18, 20, 24))
    draw = ImageDraw.Draw(canvas)

    for idx, item in enumerate(entries):
        raw_path = Path(item["raw_path"])
        clean_path = Path(item["clean_path"])
        wm = item["watermark"]
        raw_rgb = load_rgb_image(raw_path)
        clean_rgb = load_rgb_image(clean_path)

        rh, rw = raw_rgb.shape[:2]
        ch, cw = clean_rgb.shape[:2]
        bx, by, bw, bh = wm.get("wm_bbox_xywh", [max(0, rw - 160), max(0, rh - 160), 96, 96])
        # Extract bottom-right crop sized around watermark with generous context (220x220 or full if tiny).
        crop_side = 220
        rx1, ry1 = rw, rh
        rx0 = max(0, min(rw - crop_side, bx - 48))
        ry0 = max(0, min(rh - crop_side, by - 48))
        cx1, cy1 = cw, ch
        cx0 = max(0, min(cw - crop_side, bx - 48))
        cy0 = max(0, min(ch - crop_side, by - 48))

        before_crop = raw_rgb[ry0:ry1, rx0:rx1]
        after_crop = clean_rgb[cy0:cy1, cx0:cx1]
        if before_crop.shape != after_crop.shape:
            after_crop = cv2.resize(after_crop, (before_crop.shape[1], before_crop.shape[0]), interpolation=cv2.INTER_AREA)

        diff = np.abs(after_crop.astype(np.float32) - before_crop.astype(np.float32))
        diff_gray = np.clip(diff.mean(axis=2) * 6.0, 0, 255).astype(np.uint8)
        heat_bgr = cv2.applyColorMap(diff_gray, cv2.COLORMAP_INFERNO)
        heat_rgb = cv2.cvtColor(heat_bgr, cv2.COLOR_BGR2RGB)

        def _zoom(arr: np.ndarray) -> Image.Image:
            return Image.fromarray(arr, mode="RGB").resize((panel_px, panel_px), Image.Resampling.NEAREST)

        y0 = gap + idx * row_h
        flagged = bool(wm.get("flag_for_manual_review"))
        hdr_color = (128, 32, 32) if flagged else (36, 44, 52)
        draw.rectangle([gap, y0, sheet_w - gap, y0 + header_h - 2], fill=hdr_color)

        status_tag = "FLAGGED" if flagged else "OK"
        hdr_text = (
            f"{item['source_filename']}  |  {wm['method']}  |  slot={wm.get('matched_slot') or 'n/a'}  |  "
            f"k={wm.get('alpha_gain_k')}  |  anomaly={wm['anomaly_score']:.3f}  |  "
            f"overlap={'Y' if wm.get('overlap_foreground') else 'N'}  |  {status_tag}"
        )
        draw.text((gap + 8, y0 + 8), hdr_text, fill=(245, 245, 245), font=font_small)

        py = y0 + header_h
        for col, (lbl, tile_img) in enumerate(
            [("BEFORE", _zoom(before_crop)), ("AFTER", _zoom(after_crop)), ("DIFF x6", _zoom(heat_rgb))]
        ):
            px = gap + col * (panel_px + gap)
            canvas.paste(tile_img, (px, py))
            draw.rectangle([px + 4, py + 4, px + 76, py + 24], fill=(0, 0, 0))
            draw.text((px + 9, py + 6), lbl, fill=(255, 235, 160), font=font_small)

    canvas.save(out_path, format="JPEG", quality=92)


def _print_manifest_summary(entries: list[dict[str, Any]]) -> None:
    counts = Counter(e["sheet_type"] for e in entries)
    print("\n=== Stage 1: Sheet Manifest Summary ===")
    print(f"{'Sheet Type':22s} {'Count':>5s}  {'Est. Crops':>10s}  Resolutions")
    print("-" * 74)
    total_sheets = 0
    total_crops = 0
    for stype in VALID_SHEET_TYPES:
        subset = [e for e in entries if e["sheet_type"] == stype]
        if not subset:
            continue
        res_counts = Counter(f"{e['width']}x{e['height']}" for e in subset)
        res_str = ", ".join(f"{k} ({v})" for k, v in sorted(res_counts.items()))
        est = sum(EXPECTED_CROPS_PER_TYPE.get(e["sheet_type"], 0) for e in subset if e.get("enabled", True))
        total_sheets += len(subset)
        total_crops += est
        print(f"{stype:22s} {len(subset):5d}  {est:10d}  {res_str}")
    print("-" * 74)
    print(f"{'TOTAL':22s} {total_sheets:5d}  {total_crops:10d}\n")


def run_stage1(
    raw_dir: Path,
    dirs: dict[str, Path],
    force: bool = False,
    lama_device: str = "cpu",
) -> dict[str, Any]:
    """Run Stage 1: manifest classification + non-destructive watermark removal + corner QA sheet."""
    manifest_path = dirs["work"] / "sheet_manifest.json"
    existing_by_name: dict[str, dict[str, Any]] = {}
    if manifest_path.is_file():
        old_data = read_json(manifest_path)
        for e in old_data.get("sheets", []):
            existing_by_name[e["source_filename"]] = e

    raw_files = list_raw_images(raw_dir)
    used_slugs: set[str] = set()
    entries: list[dict[str, Any]] = []
    remover = WatermarkRemover()
    lama_helper = _LazySimpleLama(device=lama_device)

    for raw_path in raw_files:
        fname = raw_path.name
        old = existing_by_name.get(fname, {})
        base_slug = old.get("sheet_slug") or slugify_sheet_name(fname)
        slug = base_slug
        suffix_i = 2
        while slug in used_slugs:
            slug = f"{base_slug}_{suffix_i}"
            suffix_i += 1
        used_slugs.add(slug)

        raw_sig = fast_file_sig(raw_path)
        override_path = find_manual_override(dirs["override_sheets"], fname)
        override_sig = fast_file_sig(override_path) if override_path else "none"

        clean_path = dirs["stage1_sheets"] / f"{slug}.png"
        meta_path = dirs["stage1_meta"] / f"{slug}.json"

        # Preserve user-edited sheet_type / enabled in sheet_manifest.json if present.
        if old and "sheet_type" in old and old["sheet_type"] in VALID_SHEET_TYPES and old.get("raw_sig") == raw_sig:
            sheet_type = old["sheet_type"]
            enabled = bool(old.get("enabled", sheet_type != "unrecognized_skip"))
            cls_metrics = old.get("classification_metrics", {})
            w = int(old.get("width", 0))
            h = int(old.get("height", 0))
        else:
            raw_rgb_probe = load_rgb_image(raw_path)
            h, w = raw_rgb_probe.shape[:2]
            auto_type, cls_metrics = classify_sheet(raw_rgb_probe)
            # If user manually changed sheet_type in manifest previously, keep their choice.
            if old and old.get("user_override_type") and old.get("sheet_type") in VALID_SHEET_TYPES:
                sheet_type = old["sheet_type"]
            else:
                sheet_type = auto_type
            enabled = bool(old.get("enabled", sheet_type != "unrecognized_skip")) if old and "user_override_type" in old else (sheet_type != "unrecognized_skip")

        if not enabled:
            entry = {
                "source_filename": fname,
                "sheet_slug": slug,
                "sheet_type": sheet_type,
                "enabled": False,
                "width": w,
                "height": h,
                "raw_sig": raw_sig,
                "override_sig": override_sig,
                "classification_metrics": cls_metrics,
                "watermark": None,
                "stage1_clean_path": None,
                "stage1_sig": None,
            }
            entries.append(entry)
            continue

        need_run = force or (not clean_path.is_file()) or (not meta_path.is_file())
        wm_meta: Optional[dict[str, Any]] = None
        if not need_run:
            saved_meta = read_json(meta_path)
            if (
                saved_meta.get("raw_sig") == raw_sig
                and saved_meta.get("override_sig") == override_sig
                and saved_meta.get("sheet_type") == sheet_type
            ):
                wm_meta = saved_meta["watermark"]
                stage1_sig = saved_meta["stage1_sig"]
            else:
                need_run = True

        if need_run:
            raw_rgb = load_rgb_image(raw_path)
            clean_rgb, wm_meta = remove_sheet_watermark(
                raw_rgb,
                sheet_type=sheet_type,
                remover=remover,
                lama_helper=lama_helper,
                override_path=override_path,
            )
            save_clean_rgb_png(clean_rgb, clean_path)
            stage1_sig = fast_file_sig(clean_path)
            write_json(
                meta_path,
                {
                    "source_filename": fname,
                    "sheet_slug": slug,
                    "sheet_type": sheet_type,
                    "raw_sig": raw_sig,
                    "override_sig": override_sig,
                    "stage1_sig": stage1_sig,
                    "watermark": wm_meta,
                },
            )
            print(
                f"  [S1] {fname:48s} -> {sheet_type:18s} "
                f"wm={wm_meta['method']:15s} anomaly={wm_meta['anomaly_score']:.3f}"
                + (" [FLAG]" if wm_meta["flag_for_manual_review"] else "")
            )
        else:
            print(f"  [S1] {fname:48s} -> cached ({wm_meta['method']})")

        entry = {
            "source_filename": fname,
            "sheet_slug": slug,
            "sheet_type": sheet_type,
            "enabled": True,
            "width": w,
            "height": h,
            "raw_sig": raw_sig,
            "override_sig": override_sig,
            "stage1_sig": stage1_sig,
            "classification_metrics": cls_metrics,
            "watermark": wm_meta,
            "stage1_clean_path": str(clean_path),
            "raw_path": str(raw_path),
            "clean_path": str(clean_path),
        }
        entries.append(entry)

    manifest = {
        "raw_dir": str(raw_dir),
        "sheet_count": len(entries),
        "enabled_count": sum(1 for e in entries if e.get("enabled")),
        "skipped_count": sum(1 for e in entries if not e.get("enabled")),
        "sheets": [
            {k: v for k, v in e.items() if k not in ("raw_path", "clean_path")}
            for e in entries
        ],
    }
    write_json(manifest_path, manifest)
    _print_manifest_summary(entries)

    qa_entries = [e for e in entries if e.get("enabled") and e.get("watermark") is not None]
    qa_corner_path = dirs["qa"] / "01_watermark_corners_before_after.jpg"
    build_watermark_qa_sheet(qa_entries, qa_corner_path)
    print(f"  [S1] Wrote corner QA sheet: {qa_corner_path}")

    return manifest
