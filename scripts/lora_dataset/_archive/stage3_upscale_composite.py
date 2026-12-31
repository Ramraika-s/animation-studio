"""Stage 3: 2D supersampled 4x-AnimeSharp upscaling, deterministic solid RGB backdrops & metadata strip."""

from __future__ import annotations

import hashlib
import os
import shutil
import time
from pathlib import Path
from typing import Any, Callable, Optional

os.environ.setdefault("MIOPEN_LOG_LEVEL", "3")
os.environ.setdefault("MIOPEN_FIND_MODE", "2")

import cv2
import numpy as np
from PIL import Image

from .compat import (
    fast_file_sig,
    find_manual_override,
    load_image_preserve_alpha,
    load_rgb_image,
    read_json,
    save_clean_rgb_png,
    write_json,
)

DEFAULT_UPSCALER_PATH = Path("models/upscalers/4x-AnimeSharp.pth")
UPSCALER_DOWNLOAD_URL = "https://huggingface.co/utnah/esrgan/resolve/main/4x-AnimeSharp.pth"
OVERRIDE_HANDLER_VERSION = 2

BACKDROP_PALETTE = [
    ("flat solid sage-grey background", "#8FA89B", (143, 168, 155), 0.40),
    ("flat solid warm cream background", "#F2EDE4", (242, 237, 228), 0.70),
    ("flat solid light cool grey background", "#DDE2E5", (221, 226, 229), 1.00),
]


def choose_deterministic_backdrop(crop_id: str, seed: int = 42) -> tuple[str, str, tuple[int, int, int]]:
    """Deterministically assign 40% sage-grey, 30% warm cream, 30% light cool grey."""
    digest = hashlib.sha256(f"{seed}:{crop_id}".encode("utf-8")).digest()
    u = int.from_bytes(digest[:8], "big") / float(1 << 64)
    for name, hex_code, rgb, upper in BACKDROP_PALETTE:
        if u < upper:
            return name, hex_code, rgb
    name, hex_code, rgb, _ = BACKDROP_PALETTE[-1]
    return name, hex_code, rgb


def dilate_rgb_for_halo_free_upscale(rgb: np.ndarray, alpha: np.ndarray, iterations: int = 16) -> np.ndarray:
    """Bleed foreground RGB outward into transparent regions to eliminate dark/green ESRGAN halos."""
    work = rgb.astype(np.float32).copy()
    valid = (alpha >= 128).astype(np.float32)
    if not np.any(valid > 0):
        return rgb.copy()

    # Compute neutral fallback mean from solid foreground pixels.
    mean_rgb = work[valid > 0].mean(axis=0)
    work[valid == 0] = mean_rgb

    kernel = np.ones((3, 3), dtype=np.float32)
    for _ in range(iterations):
        w_sum = cv2.filter2D(valid, cv2.CV_32F, kernel, borderType=cv2.BORDER_REPLICATE)
        need = (valid == 0) & (w_sum > 0)
        if not np.any(need):
            break
        for c in range(3):
            c_sum = cv2.filter2D(work[..., c] * valid, cv2.CV_32F, kernel, borderType=cv2.BORDER_REPLICATE)
            work[..., c][need] = c_sum[need] / np.maximum(w_sum[need], 1e-6)
        valid[need] = 1.0

    return np.clip(work, 0.0, 255.0).astype(np.uint8)


class Upscaler4x:
    """Tiled 4x ESRGAN upscaler loaded via spandrel (with ROCm fp16 + safe fp32 fallback)."""

    def __init__(
        self,
        weights_path: Path = DEFAULT_UPSCALER_PATH,
        device: str = "auto",
        allow_lanczos_fallback: bool = False,
        tile: int = 384,
        overlap: int = 32,
    ) -> None:
        self.weights_path = weights_path
        self.tile = int(tile)
        self.overlap = int(overlap)
        self.use_lanczos = False
        self.upscaler_id = "lanczos_4x_fallback"
        self._torch = None
        self._model = None
        self._device = "cpu"
        self._dtype = None

        if not weights_path.is_file():
            if not allow_lanczos_fallback:
                raise FileNotFoundError(
                    f"Upscaler weights not found: {weights_path}\n"
                    f"Download 4x-AnimeSharp.pth from:\n  {UPSCALER_DOWNLOAD_URL}\n"
                    f"Or pass --upscaler-path <path> or --allow-lanczos-fallback explicitly."
                )
            print(f"  [S3] WARNING: {weights_path} missing; using explicit Lanczos 4x fallback.")
            self.use_lanczos = True
            return

        import spandrel
        import torch
        from spandrel import ImageModelDescriptor

        self._torch = torch
        model = spandrel.ModelLoader().load_from_file(str(weights_path))
        if not isinstance(model, ImageModelDescriptor):
            raise TypeError(
                f"Expected ImageModelDescriptor from {weights_path}, got {type(model).__name__}"
            )
        if model.scale != 4:
            print(f"  [S3] NOTE: Loaded upscaler reports scale={model.scale}")
        self.scale = int(model.scale)
        model.eval()

        if device == "auto":
            chosen = "cuda" if torch.cuda.is_available() else "cpu"
        elif device == "cuda":
            if not torch.cuda.is_available():
                raise RuntimeError("--device cuda requested, but torch.cuda.is_available() is False.")
            chosen = "cuda"
        else:
            chosen = "cpu"

        self._device = chosen
        if chosen == "cuda":
            self._dtype = torch.float16
            self._model = model.to("cuda").half()
            self.upscaler_id = f"{weights_path.name}:cuda:fp16"
        else:
            self._dtype = torch.float32
            self._model = model.to("cpu").float()
            self.upscaler_id = f"{weights_path.name}:cpu:fp32"
        print(f"  [S3] Loaded {weights_path.name} via spandrel ({self.upscaler_id}, tile={tile}, overlap={overlap})")

    def _switch_to_fp32_fallback(self, reason: str) -> None:
        torch = self._torch
        assert torch is not None and self._model is not None
        print(f"  [S3] WARNING: {self._device} fp16 failed ({reason}); falling back to fp32.")
        try:
            self._model = self._model.float().to(self._device)
            self._dtype = torch.float32
            self.upscaler_id = f"{self.weights_path.name}:{self._device}:fp32"
        except RuntimeError:
            self._device = "cpu"
            self._model = self._model.float().to("cpu")
            self._dtype = torch.float32
            self.upscaler_id = f"{self.weights_path.name}:cpu:fp32"

    def upscale_rgb(self, rgb: np.ndarray) -> np.ndarray:
        """Upscale an HxWx3 uint8 RGB array by 4x using overlapping tiled inference."""
        h, w = rgb.shape[:2]
        if self.use_lanczos:
            return np.asarray(
                Image.fromarray(rgb, mode="RGB").resize((w * 4, h * 4), Image.Resampling.LANCZOS),
                dtype=np.uint8,
            )

        torch = self._torch
        assert torch is not None and self._model is not None

        def _run_tiled() -> np.ndarray:
            scale = self.scale
            out_h, out_w = h * scale, w * scale
            out_acc = np.zeros((out_h, out_w, 3), dtype=np.float32)
            weight_acc = np.zeros((out_h, out_w, 1), dtype=np.float32)

            tile = self.tile
            ov = min(self.overlap, tile // 4)
            stride = max(1, tile - ov)

            ys = list(range(0, max(1, h - tile), stride))
            if not ys or ys[-1] + tile < h:
                ys.append(max(0, h - tile))
            xs = list(range(0, max(1, w - tile), stride))
            if not xs or xs[-1] + tile < w:
                xs.append(max(0, w - tile))
            ys = sorted(set(ys))
            xs = sorted(set(xs))

            img_f = rgb.astype(np.float32) / 255.0

            with torch.no_grad():
                for y0 in ys:
                    y1 = min(h, y0 + tile)
                    th = y1 - y0
                    for x0 in xs:
                        x1 = min(w, x0 + tile)
                        tw = x1 - x0
                        patch = img_f[y0:y1, x0:x1]
                        if th < tile or tw < tile:
                            patch = cv2.copyMakeBorder(
                                patch,
                                0,
                                tile - th,
                                0,
                                tile - tw,
                                cv2.BORDER_REPLICATE,
                            )
                        inp = torch.from_numpy(patch).permute(2, 0, 1).unsqueeze(0).to(
                            device=self._device, dtype=self._dtype
                        )
                        pred = self._model(inp)
                        if self._device == "cuda":
                            torch.cuda.synchronize()
                        if not torch.isfinite(pred).all():
                            raise RuntimeError("Non-finite output tensor detected during upscale")
                        pred_np = (
                            pred[:, :, : th * scale, : tw * scale]
                            .squeeze(0)
                            .clamp(0.0, 1.0)
                            .float()
                            .cpu()
                            .permute(1, 2, 0)
                            .numpy()
                        )
                        # Linear feather weight along interior tile seams.
                        oh, ow = th * scale, tw * scale
                        wy = np.ones(oh, dtype=np.float32)
                        wx = np.ones(ow, dtype=np.float32)
                        ov_out = ov * scale
                        if ov_out > 0:
                            ramp = np.linspace(0.05, 1.0, ov_out, dtype=np.float32)
                            if y0 > 0:
                                wy[:ov_out] = np.minimum(wy[:ov_out], ramp)
                            if y1 < h:
                                wy[-ov_out:] = np.minimum(wy[-ov_out:], ramp[::-1])
                            if x0 > 0:
                                wx[:ov_out] = np.minimum(wx[:ov_out], ramp)
                            if x1 < w:
                                wx[-ov_out:] = np.minimum(wx[-ov_out:], ramp[::-1])
                        w_tile = (wy[:, None] * wx[None, :])[..., None]
                        oy0, oy1 = y0 * scale, y1 * scale
                        ox0, ox1 = x0 * scale, x1 * scale
                        out_acc[oy0:oy1, ox0:ox1] += pred_np * w_tile
                        weight_acc[oy0:oy1, ox0:ox1] += w_tile

            blended = out_acc / np.maximum(weight_acc, 1e-6)
            return np.clip(blended * 255.0 + 0.5, 0.0, 255.0).astype(np.uint8)

        try:
            res = _run_tiled()
        except RuntimeError as err:
            if self._device == "cuda" and self._dtype == torch.float16:
                self._switch_to_fp32_fallback(str(err))
                res = _run_tiled()
            else:
                raise
        finally:
            if self._device == "cuda":
                torch.cuda.empty_cache()
        return res


def _fit_resize_box(w: int, h: int, max_w: int, max_h: int) -> tuple[int, int]:
    scale = min(max_w / float(w), max_h / float(h))
    return max(1, int(round(w * scale))), max(1, int(round(h * scale)))


def _center_crop_to_aspect(rgb: np.ndarray, target_w: int, target_h: int) -> np.ndarray:
    """Minimal center-crop to match target aspect ratio without stretching or padding."""
    h, w = rgb.shape[:2]
    target_ar = target_w / float(target_h)
    cur_ar = w / float(h)
    if abs(cur_ar - target_ar) < 1e-3:
        return rgb
    if cur_ar > target_ar:
        new_w = int(round(h * target_ar))
        x0 = max(0, (w - new_w) // 2)
        return np.ascontiguousarray(rgb[:, x0 : x0 + new_w])
    new_h = int(round(w / target_ar))
    y0 = max(0, (h - new_h) // 2)
    return np.ascontiguousarray(rgb[y0 : y0 + new_h, :])


def _process_cutout_rgba(
    rgba: np.ndarray,
    upscaler: Upscaler4x,
    bg_rgb: tuple[int, int, int],
    framing_edge_bottom_expected: bool,
    canvas_size: int = 1024,
) -> tuple[np.ndarray, bool]:
    """Upscale RGBA cutout halo-free, supersample-downsample, and composite onto flat solid RGB."""
    alpha = rgba[..., 3]
    ys, xs = np.where(alpha > 8)
    if len(xs) == 0:
        canvas = np.empty((canvas_size, canvas_size, 3), dtype=np.uint8)
        canvas[:, :] = bg_rgb
        return canvas, False

    tx0, tx1 = int(xs.min()), int(xs.max()) + 1
    ty0, ty1 = int(ys.min()), int(ys.max()) + 1

    # Detect whether framing portrait genuinely terminates flush at the bottom torso cut.
    bottom_band = alpha[max(ty0, ty1 - 4) : ty1, tx0:tx1] > 24
    bottom_span_ratio = float(bottom_band.any(axis=0).mean()) if bottom_band.size else 0.0
    anchor_bottom = bool(framing_edge_bottom_expected and bottom_span_ratio >= 0.28)

    h, w = rgba.shape[:2]
    pad = 8
    x0 = max(0, tx0 - pad)
    x1 = min(w, tx1 + pad)
    y0 = max(0, ty0 - pad)
    y1 = min(h, ty1 if anchor_bottom else min(h, ty1 + pad))

    crop_rgba = np.ascontiguousarray(rgba[y0:y1, x0:x1])
    crop_rgb = crop_rgba[..., :3]
    crop_a = crop_rgba[..., 3]

    # Halo-free RGB preparation before 4x-AnimeSharp.
    dilated_rgb = dilate_rgb_for_halo_free_upscale(crop_rgb, crop_a, iterations=16)
    up_rgb = upscaler.upscale_rgb(dilated_rgb)
    up_h, up_w = up_rgb.shape[:2]

    # Clean 4x alpha upscale + slight threshold cleanup.
    up_a_pil = Image.fromarray(crop_a, mode="L").resize((up_w, up_h), Image.Resampling.LANCZOS)
    up_a = np.asarray(up_a_pil, dtype=np.uint8).copy()
    up_a[up_a < 10] = 0
    up_a[up_a > 245] = 255

    # Re-tighten to non-transparent bounds at 4x (with no extra bottom pad when bottom-anchored).
    uys, uxs = np.where(up_a > 8)
    if len(uxs) == 0:
        canvas = np.empty((canvas_size, canvas_size, 3), dtype=np.uint8)
        canvas[:, :] = bg_rgb
        return canvas, anchor_bottom
    ux0, ux1 = int(uxs.min()), int(uxs.max()) + 1
    uy0, uy1 = int(uys.min()), int(uys.max()) + 1
    tight_rgb = up_rgb[uy0:uy1, ux0:ux1]
    tight_a = up_a[uy0:uy1, ux0:ux1]

    if anchor_bottom:
        new_w, new_h = _fit_resize_box(tight_rgb.shape[1], tight_rgb.shape[0], max_w=840, max_h=896)
        pos_x = (canvas_size - new_w) // 2
        pos_y = canvas_size - new_h
    else:
        # ~12% breathing room on constraining axis (1024 * 0.76 ≈ 780).
        new_w, new_h = _fit_resize_box(tight_rgb.shape[1], tight_rgb.shape[0], max_w=780, max_h=780)
        pos_x = (canvas_size - new_w) // 2
        pos_y = (canvas_size - new_h) // 2

    ds_rgb = np.asarray(
        Image.fromarray(tight_rgb, mode="RGB").resize((new_w, new_h), Image.Resampling.LANCZOS),
        dtype=np.float32,
    )
    ds_a = (
        np.asarray(
            Image.fromarray(tight_a, mode="L").resize((new_w, new_h), Image.Resampling.LANCZOS),
            dtype=np.float32,
        )
        / 255.0
    )[..., None]

    canvas = np.empty((canvas_size, canvas_size, 3), dtype=np.float32)
    canvas[:, :] = np.asarray(bg_rgb, dtype=np.float32)
    patch = canvas[pos_y : pos_y + new_h, pos_x : pos_x + new_w]
    canvas[pos_y : pos_y + new_h, pos_x : pos_x + new_w] = ds_rgb * ds_a + patch * (1.0 - ds_a)
    return np.clip(canvas + 0.5, 0.0, 255.0).astype(np.uint8), anchor_bottom


def _process_env_panel(rgb: np.ndarray, upscaler: Upscaler4x, target_w: int = 1344, target_h: int = 768) -> np.ndarray:
    """Upscale 16:9 environment panel 4x with 4x-AnimeSharp and supersample to native 1344x768."""
    up_rgb = upscaler.upscale_rgb(rgb)
    cropped = _center_crop_to_aspect(up_rgb, target_w, target_h)
    out = np.asarray(
        Image.fromarray(cropped, mode="RGB").resize((target_w, target_h), Image.Resampling.LANCZOS),
        dtype=np.uint8,
    )
    return out


def _snap_override_background(
    border_med_rgb: np.ndarray,
    snap_threshold: float = 14.0,
) -> tuple[str, str, tuple[int, int, int]]:
    """Snap a sampled border RGB to the nearest canonical Stage 3 color if within threshold."""
    best_name = ""
    best_hex = ""
    best_rgb: tuple[int, int, int] = (0, 0, 0)
    best_dist = float("inf")
    med = np.asarray(border_med_rgb, dtype=np.float32)
    for name, hex_code, rgb_t, _ in BACKDROP_PALETTE:
        d = float(np.linalg.norm(med - np.asarray(rgb_t, dtype=np.float32)))
        if d < best_dist:
            best_name, best_hex, best_rgb, best_dist = name, hex_code, rgb_t, d
    if best_dist <= snap_threshold:
        return best_name, best_hex, best_rgb
    sampled = tuple(int(round(max(0.0, min(255.0, float(v))))) for v in med)
    hex_code = f"#{sampled[0]:02X}{sampled[1]:02X}{sampled[2]:02X}"
    return f"flat solid custom background ({hex_code})", hex_code, (sampled[0], sampled[1], sampled[2])


def _apply_manual_crop_override(
    ov_path: Path,
    is_env: bool,
    fallback_bg_rgb: Optional[tuple[int, int, int]],
    upscaler_factory: Optional[Callable[[], Upscaler4x]] = None,
) -> tuple[np.ndarray, dict[str, Any]]:
    """Proportion-safe, seam-free manual crop override normalizer (no rembg, no double-upscale)."""
    arr = load_image_preserve_alpha(ov_path)
    raw_h, raw_w = arr.shape[:2]

    if is_env:
        rgb = arr[..., :3] if arr.ndim == 3 and arr.shape[2] == 4 else arr
        if rgb.shape[1] == 1344 and rgb.shape[0] == 768:
            out_env = np.ascontiguousarray(rgb)
            sc = 1.0
        else:
            cropped = _center_crop_to_aspect(rgb, 1344, 768)
            sc = 1344.0 / float(max(1, cropped.shape[1]))
            out_env = np.asarray(
                Image.fromarray(cropped, mode="RGB").resize((1344, 768), Image.Resampling.LANCZOS),
                dtype=np.uint8,
            )
        return out_env, {
            "raw_size": [int(raw_w), int(raw_h)],
            "subject_bbox": [int(raw_w), int(raw_h)],
            "scale_factor": round(float(sc), 4),
            "bg_color_name": "painted environment scene",
            "bg_hex": None,
            "bg_rgb": None,
            "used_4x_upscaler": False,
        }

    # Composite RGBA onto fallback metadata background first if it has real transparency.
    if arr.ndim == 3 and arr.shape[2] == 4:
        comp_bg = fallback_bg_rgb if fallback_bg_rgb is not None else BACKDROP_PALETTE[0][2]
        if arr[..., 3].min() < 255:
            alpha = arr[..., 3:4].astype(np.float32) / 255.0
            bg_arr = np.full((raw_h, raw_w, 3), comp_bg, dtype=np.float32)
            rgb = np.clip(
                arr[..., :3].astype(np.float32) * alpha + bg_arr * (1.0 - alpha) + 0.5,
                0.0,
                255.0,
            ).astype(np.uint8)
        else:
            rgb = np.ascontiguousarray(arr[..., :3])
    else:
        rgb = np.ascontiguousarray(arr[..., :3])

    # Adaptive blurred border-connected flood-fill + AA-safe edge snapping.
    k = 9 if max(raw_h, raw_w) >= 2048 else 5
    blur = cv2.GaussianBlur(rgb, (k, k), 0).astype(np.float32)
    border = np.concatenate([blur[0, :], blur[-1, :], blur[:, 0], blur[:, -1]], axis=0)
    border_med = np.median(border, axis=0)
    p95 = float(np.percentile(np.linalg.norm(border - border_med[None, :], axis=1), 95))
    tol = max(12.0, min(32.0, p95 + 10.0))

    bg_name, bg_hex, target_bg_rgb = _snap_override_background(border_med, snap_threshold=14.0)

    dist_blur = np.linalg.norm(blur - border_med[None, None, :], axis=2)
    bg_cand = (dist_blur <= tol).astype(np.uint8)
    _, labels = cv2.connectedComponents(bg_cand, connectivity=4)
    edge_labels = np.unique(np.concatenate([labels[0, :], labels[-1, :], labels[:, 0], labels[:, -1]]))
    edge_labels = edge_labels[edge_labels != 0]
    bg_mask_coarse = np.isin(labels, edge_labels)

    k_ell = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    near_bg = cv2.dilate(bg_mask_coarse.astype(np.uint8), k_ell, iterations=1) > 0

    d_raw = np.linalg.norm(rgb.astype(np.float32) - border_med[None, None, :], axis=2)
    w_bg = np.zeros((raw_h, raw_w), dtype=np.float32)
    w_bg[bg_mask_coarse] = np.where(
        d_raw[bg_mask_coarse] <= tol + 4.0,
        1.0,
        np.clip((tol + 14.0 - d_raw[bg_mask_coarse]) / 10.0, 0.0, 1.0),
    )
    ring_only = near_bg & (~bg_mask_coarse)
    w_bg[ring_only] = np.clip((tol + 8.0 - d_raw[ring_only]) / 12.0, 0.0, 1.0)

    target_bg_f = np.asarray(target_bg_rgb, dtype=np.float32)[None, None, :]
    snapped_rgb = np.clip(
        rgb.astype(np.float32) * (1.0 - w_bg[..., None]) + target_bg_f * w_bg[..., None] + 0.5,
        0.0,
        255.0,
    ).astype(np.uint8)

    # Tight subject bounding box ignoring tiny grain speckles.
    fg_bin = (w_bg < 0.5).astype(np.uint8)
    num_cc, cc_labels, cc_stats, _ = cv2.connectedComponentsWithStats(fg_bin, connectivity=8)
    min_area = max(25, int(0.0005 * raw_h * raw_w))
    keep_fg = np.zeros((raw_h, raw_w), dtype=bool)
    for lbl in range(1, num_cc):
        if int(cc_stats[lbl, cv2.CC_STAT_AREA]) >= min_area:
            keep_fg |= cc_labels == lbl
    if not np.any(keep_fg):
        keep_fg = fg_bin > 0

    ys, xs = np.where(keep_fg)
    if len(xs) == 0:
        canvas = np.empty((1024, 1024, 3), dtype=np.uint8)
        canvas[:, :] = target_bg_rgb
        return canvas, {
            "raw_size": [int(raw_w), int(raw_h)],
            "subject_bbox": [0, 0],
            "scale_factor": 1.0,
            "bg_color_name": bg_name,
            "bg_hex": bg_hex,
            "bg_rgb": list(target_bg_rgb),
            "used_4x_upscaler": False,
        }

    tx0, tx1 = int(xs.min()), int(xs.max()) + 1
    ty0, ty1 = int(ys.min()), int(ys.max()) + 1
    bbox_w = tx1 - tx0
    bbox_h = ty1 - ty0

    pad = 4
    cx0 = max(0, tx0 - pad)
    cy0 = max(0, ty0 - pad)
    cx1 = min(raw_w, tx1 + pad)
    cy1 = min(raw_h, ty1 + pad)
    crop_rgb = np.ascontiguousarray(snapped_rgb[cy0:cy1, cx0:cx1])

    # Only invoke 4x-AnimeSharp if the subject crop is genuinely tiny (<420px).
    used_4x = False
    if max(bbox_w, bbox_h) < 420 and upscaler_factory is not None:
        up = upscaler_factory()
        crop_rgb = up.upscale_rgb(crop_rgb)
        used_4x = True
        scale_factor = 780.0 / float(max(1, max(bbox_w, bbox_h)))
        resize_scale = scale_factor / float(up.scale if hasattr(up, "scale") else 4)
    else:
        scale_factor = 780.0 / float(max(1, max(bbox_w, bbox_h)))
        resize_scale = scale_factor

    crop_h, crop_w = crop_rgb.shape[:2]
    new_w = max(1, int(round(crop_w * resize_scale)))
    new_h = max(1, int(round(crop_h * resize_scale)))
    if max(new_w, new_h) > 1024:
        clamp_s = 1024.0 / float(max(new_w, new_h))
        new_w = max(1, int(round(new_w * clamp_s)))
        new_h = max(1, int(round(new_h * clamp_s)))
        scale_factor *= clamp_s

    resized = np.asarray(
        Image.fromarray(crop_rgb, mode="RGB").resize((new_w, new_h), Image.Resampling.LANCZOS),
        dtype=np.uint8,
    )
    canvas = np.empty((1024, 1024, 3), dtype=np.uint8)
    canvas[:, :] = target_bg_rgb
    px = (1024 - new_w) // 2
    py = (1024 - new_h) // 2
    canvas[py : py + new_h, px : px + new_w] = resized

    return canvas, {
        "raw_size": [int(raw_w), int(raw_h)],
        "subject_bbox": [int(bbox_w), int(bbox_h)],
        "scale_factor": round(float(scale_factor), 4),
        "bg_color_name": bg_name,
        "bg_hex": bg_hex,
        "bg_rgb": list(target_bg_rgb),
        "used_4x_upscaler": used_4x,
    }


def run_stage3(
    stage2_metas: list[dict[str, Any]],
    dirs: dict[str, Path],
    upscaler_path: Path = DEFAULT_UPSCALER_PATH,
    device: str = "auto",
    allow_lanczos_fallback: bool = False,
    seed: int = 42,
    force: bool = False,
    tile: int = 384,
    overlap: int = 32,
) -> list[dict[str, Any]]:
    """Run Stage 3 across all Stage 2 crops (honoring manual_overrides/crops/ first)."""
    print("=== Stage 3: 4x-AnimeSharp Supersampling, Solid Backdrops & Metadata Strip ===")
    upscaler: Optional[Upscaler4x] = None
    out_metas: list[dict[str, Any]] = []
    cached_count = 0
    processed_count = 0
    override_count = 0
    override_table_rows: list[dict[str, Any]] = []
    t_stage3 = time.time()

    # Validate manual override drop-in filenames against dataset crop_ids.
    valid_ids = {m["crop_id"] for m in stage2_metas}
    ov_dir = dirs["override_crops"]
    if ov_dir.is_dir():
        ov_files = sorted(
            p for p in ov_dir.iterdir() if p.is_file() and p.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp")
        )
        if ov_files:
            matched = [p for p in ov_files if p.stem in valid_ids]
            unmatched = [p for p in ov_files if p.stem not in valid_ids]
            print(f"  [S3] Manual crop overrides: confirmed {len(matched)}/{len(ov_files)} match dataset crop_ids")
            for um in unmatched:
                print(f"  [S3] WARNING: Unmatched manual override file (ignored): {um.name}")

    def _get_upscaler() -> Upscaler4x:
        nonlocal upscaler
        if upscaler is None:
            upscaler = Upscaler4x(
                weights_path=upscaler_path,
                device=device,
                allow_lanczos_fallback=allow_lanczos_fallback,
                tile=tile,
                overlap=overlap,
            )
        return upscaler

    for idx, s2 in enumerate(stage2_metas, start=1):
        crop_id = s2["crop_id"]
        is_env = bool(s2.get("is_full_bleed")) or s2["sheet_type"] == "env_2x2_painted"
        stage2_sig = s2["stage2_sig"]
        ov_path = find_manual_override(dirs["override_crops"], crop_id)
        ov_sig = fast_file_sig(ov_path) if ov_path else "none"

        if is_env:
            seeded_bg_name, seeded_bg_hex, seeded_bg_rgb = "painted environment scene", None, None
        else:
            seeded_bg_name, seeded_bg_hex, seeded_bg_rgb = choose_deterministic_backdrop(crop_id, seed=seed)

        out_path = dirs["stage3_processed"] / f"{crop_id}.png"
        meta_path = dirs["stage3_meta"] / f"{crop_id}.json"

        # Fast idempotency check (overrides track OVERRIDE_HANDLER_VERSION separately so cached pipeline crops stay untouched).
        if not force and out_path.is_file() and meta_path.is_file():
            old_m = read_json(meta_path)
            if ov_path is not None:
                if (
                    old_m.get("override_applied") is True
                    and old_m.get("override_sig") == ov_sig
                    and old_m.get("stage2_sig") == stage2_sig
                    and old_m.get("override_handler_version") == OVERRIDE_HANDLER_VERSION
                ):
                    out_metas.append(old_m)
                    cached_count += 1
                    continue
            else:
                if (
                    not old_m.get("override_applied")
                    and old_m.get("stage2_sig") == stage2_sig
                    and old_m.get("override_sig") == "none"
                    and old_m.get("seed") == seed
                    and old_m.get("bg_hex") == seeded_bg_hex
                    and old_m.get("upscaler_weights") == str(upscaler_path)
                ):
                    out_metas.append(old_m)
                    cached_count += 1
                    continue

        if ov_path is not None:
            # Preserve pre-override Stage 3 image snapshot for side-by-side audit.
            snap_dir = dirs.get("override_before_snapshots") or (dirs["qa"] / "override_before_snapshots")
            snap_dir.mkdir(parents=True, exist_ok=True)
            snap_path = snap_dir / f"{crop_id}.png"
            if out_path.is_file() and not snap_path.is_file():
                shutil.copy2(out_path, snap_path)

            fallback_rgb = seeded_bg_rgb
            if meta_path.is_file():
                prev_m = read_json(meta_path)
                if prev_m.get("bg_rgb") is not None:
                    fallback_rgb = tuple(int(v) for v in prev_m["bg_rgb"])

            final_rgb, ov_info = _apply_manual_crop_override(
                ov_path,
                is_env=is_env,
                fallback_bg_rgb=fallback_rgb,
                upscaler_factory=_get_upscaler,
            )
            bg_name = ov_info["bg_color_name"]
            bg_hex = ov_info["bg_hex"]
            bg_rgb = tuple(ov_info["bg_rgb"]) if ov_info["bg_rgb"] is not None else None
            anchor_bottom = False
            upscaler_used = "manual_override_4x" if ov_info["used_4x_upscaler"] else "manual_override"
            override_applied = True
            source_tag = "manual_override"
            override_count += 1
            override_table_rows.append(
                {
                    "crop_id": crop_id,
                    "raw_size": f"{ov_info['raw_size'][0]}x{ov_info['raw_size'][1]}",
                    "bbox_size": f"{ov_info['subject_bbox'][0]}x{ov_info['subject_bbox'][1]}",
                    "scale_factor": ov_info["scale_factor"],
                    "final_size": f"{final_rgb.shape[1]}x{final_rgb.shape[0]}",
                    "bg_hex": bg_hex or "env",
                    "bg_name": bg_name,
                }
            )
            extra_meta: dict[str, Any] = {
                "source": source_tag,
                "override_handler_version": OVERRIDE_HANDLER_VERSION,
                "override_raw_size": ov_info["raw_size"],
                "override_subject_bbox": ov_info["subject_bbox"],
                "override_scale_factor": ov_info["scale_factor"],
                "before_snapshot_path": str(snap_path) if snap_path.is_file() else None,
            }
        else:
            bg_name, bg_hex, bg_rgb = seeded_bg_name, seeded_bg_hex, seeded_bg_rgb
            active_up = _get_upscaler()
            s2_img_path = Path(s2["stage2_image_path"])
            if is_env:
                rgb_in = load_rgb_image(s2_img_path)
                final_rgb = _process_env_panel(rgb_in, active_up, target_w=1344, target_h=768)
                anchor_bottom = False
            else:
                rgba_in = load_image_preserve_alpha(s2_img_path)
                if rgba_in.ndim != 3 or rgba_in.shape[2] != 4:
                    alpha_full = np.full(rgba_in.shape[:2] + (1,), 255, dtype=np.uint8)
                    rgba_in = np.concatenate([rgba_in[..., :3], alpha_full], axis=2)
                assert bg_rgb is not None
                final_rgb, anchor_bottom = _process_cutout_rgba(
                    rgba_in,
                    upscaler=active_up,
                    bg_rgb=bg_rgb,
                    framing_edge_bottom_expected=bool(s2.get("framing_edge_bottom_expected")),
                    canvas_size=1024,
                )
            upscaler_used = active_up.upscaler_id
            override_applied = False
            processed_count += 1
            extra_meta = {"source": "pipeline"}

        save_clean_rgb_png(final_rgb, out_path)
        meta = {
            **s2,
            **extra_meta,
            "stage3_image_path": str(out_path),
            "stage3_sig": fast_file_sig(out_path),
            "output_width": int(final_rgb.shape[1]),
            "output_height": int(final_rgb.shape[0]),
            "bg_color_name": bg_name,
            "bg_hex": bg_hex,
            "bg_rgb": list(bg_rgb) if bg_rgb is not None else None,
            "seed": seed,
            "anchored_bottom": bool(anchor_bottom),
            "override_applied": override_applied,
            "override_file": ov_path.name if ov_path else None,
            "override_sig": ov_sig,
            "upscaler_weights": str(upscaler_path),
            "upscaler_used": upscaler_used,
        }
        write_json(meta_path, meta)
        out_metas.append(meta)

        if (processed_count + override_count) % 15 == 0 or idx == len(stage2_metas):
            elapsed = time.time() - t_stage3
            print(
                f"  [S3] Progress: {idx}/{len(stage2_metas)} "
                f"(new={processed_count}, override={override_count}, cached={cached_count}, elapsed={elapsed:.1f}s)"
            )

    if override_table_rows:
        print("\n  [S3] Manual Override Processing Summary:")
        print(f"  {'crop_id':48s} {'raw WxH':>10s} {'bbox WxH':>10s} {'scale':>7s} {'final':>10s}  bg")
        print("  " + "-" * 116)
        for row in override_table_rows:
            print(
                f"  {row['crop_id']:48s} {row['raw_size']:>10s} {row['bbox_size']:>10s} "
                f"{row['scale_factor']:6.2f}x {row['final_size']:>10s}  {row['bg_hex']} ({row['bg_name']})"
            )
            if row["scale_factor"] > 1.5:
                print(
                    f"  [S3] WARNING: {row['crop_id']} scaled up by {row['scale_factor']:.2f}x (>1.5x); source may be noticeably smaller than target."
                )
        print()

    # Remove stale stage3 files whose crop_id is no longer in stage2_metas.
    for p in list(dirs["stage3_processed"].glob("*.png")):
        if p.stem not in valid_ids:
            p.unlink(missing_ok=True)
    for mp in list(dirs["stage3_meta"].glob("*.json")):
        if mp.stem not in valid_ids:
            mp.unlink(missing_ok=True)

    print(
        f"  [S3] Complete: {len(out_metas)} total (new={processed_count}, override={override_count}, cached={cached_count})\n"
    )
    return out_metas
