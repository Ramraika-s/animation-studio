"""Stage 3 Override Normalizer for Phase 6 Tier 3 Nano Banana outputs.

Snaps border-connected background pixels seamlessly to exact canonical hex, preserves
1024x1024 (or 1344x768 for env_2x2_painted) with 10-12% breathing room (or bottom-anchored
for anchored_bottom framing portraits), skips rembg and 4x-AnimeSharp (LANCZOS only if resizing),
supports optional feathered local-patch blending onto original Stage 3 pixels, and strips
ALL PNG metadata / C2PA / EXIF chunks (pnginfo=None).

Uses Python 3.12+ stdlib + Pillow + numpy (zero OpenCV).
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import deque
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageFilter

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import (
    NORMALIZED_DIR,
    STAGE3_META_DIR,
    STAGE3_PNG_DIR,
    hex_to_rgb,
    render_4panel_strip,
    save_clean_rgb_png_pil,
)


def _border_connected_bg_weights(
    rgb: np.ndarray,
    target_bg_rgb: tuple[int, int, int],
    tol_snap: float = 16.0,
    tol_soft: float = 28.0,
    anchored_bottom: bool = False,
) -> np.ndarray:
    """Return float32 weight [0..1] for border-connected background pixels matching target_bg_rgb."""
    h, w, _ = rgb.shape
    target = np.asarray(target_bg_rgb, dtype=np.float32)
    dist = np.linalg.norm(rgb.astype(np.float32) - target[None, None, :], axis=2)

    # Also compute border median to handle slight uniform shift from Nano Banana.
    edges = [rgb[0:3, :].reshape(-1, 3), rgb[:, 0:3].reshape(-1, 3), rgb[:, -3:].reshape(-1, 3)]
    if not anchored_bottom:
        edges.append(rgb[-3:, :].reshape(-1, 3))
    border_px = np.concatenate(edges, axis=0).astype(np.float32)
    border_med = np.median(border_px, axis=0)
    use_ref = border_med if float(np.linalg.norm(border_med - target)) <= 18.0 else target

    dist_ref = np.linalg.norm(rgb.astype(np.float32) - use_ref[None, None, :], axis=2)
    cand = dist_ref <= tol_soft

    # 4-connected BFS flood-fill from exterior edges.
    bg_mask = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()

    def _seed(y: int, x: int) -> None:
        if cand[y, x] and not bg_mask[y, x]:
            bg_mask[y, x] = True
            q.append((y, x))

    for x in range(w):
        _seed(0, x)
        if not anchored_bottom:
            _seed(h - 1, x)
    for y in range(h):
        _seed(y, 0)
        _seed(y, w - 1)

    while q:
        y, x = q.popleft()
        if y > 0 and cand[y - 1, x] and not bg_mask[y - 1, x]:
            bg_mask[y - 1, x] = True
            q.append((y - 1, x))
        if y + 1 < h and cand[y + 1, x] and not bg_mask[y + 1, x]:
            bg_mask[y + 1, x] = True
            q.append((y + 1, x))
        if x > 0 and cand[y, x - 1] and not bg_mask[y, x - 1]:
            bg_mask[y, x - 1] = True
            q.append((y, x - 1))
        if x + 1 < w and cand[y, x + 1] and not bg_mask[y, x + 1]:
            bg_mask[y, x + 1] = True
            q.append((y, x + 1))

    w_bg = np.zeros((h, w), dtype=np.float32)
    # Full snap inside clean background; gentle ramp near ink edge so AA stays crisp without halos.
    ramp = np.clip((tol_soft - dist_ref) / max(1.0, tol_soft - tol_snap), 0.0, 1.0)
    w_bg[bg_mask] = np.where(dist_ref[bg_mask] <= tol_snap, 1.0, ramp[bg_mask])
    return w_bg


def _snap_to_hex(rgb: np.ndarray, bg_rgb: tuple[int, int, int], anchored_bottom: bool, tol_snap: float = 16.0, tol_soft: float = 28.0) -> tuple[np.ndarray, np.ndarray]:
    w_bg = _border_connected_bg_weights(rgb, bg_rgb, tol_snap=tol_snap, tol_soft=tol_soft, anchored_bottom=anchored_bottom)
    target = np.asarray(bg_rgb, dtype=np.float32)[None, None, :]
    snapped = np.clip(rgb.astype(np.float32) * (1.0 - w_bg[..., None]) + target * w_bg[..., None] + 0.5, 0.0, 255.0).astype(np.uint8)
    return snapped, w_bg


def normalize_nano_banana(
    crop_id: str,
    raw_gen_path: Path,
    round_num: int,
    preserve_framing: bool = False,
    local_blend_bbox: tuple[int, int, int, int] | None = None,
    feather_px: int = 10,
    tol_snap: float = 16.0,
    tol_soft: float = 28.0,
    out_path: Path | None = None,
) -> tuple[Path, Path, dict[str, Any]]:
    meta = json.loads((STAGE3_META_DIR / f"{crop_id}.json").read_text(encoding="utf-8"))
    is_env = meta["sheet_type"] == "env_2x2_painted"
    anchored_bottom = bool(meta.get("anchored_bottom", False))
    target_w = int(meta["output_width"])
    target_h = int(meta["output_height"])
    bg_hex = meta.get("bg_hex")

    with Image.open(raw_gen_path) as im_g:
        gen_rgb = np.asarray(im_g.convert("RGB"), dtype=np.uint8)

    if is_env:
        if gen_rgb.shape[1] != target_w or gen_rgb.shape[0] != target_h:
            gen_rgb = np.asarray(
                Image.fromarray(gen_rgb, mode="RGB").resize((target_w, target_h), Image.Resampling.LANCZOS),
                dtype=np.uint8,
            )
        final_arr = gen_rgb
    else:
        assert bg_hex, f"Missing bg_hex for isolated crop {crop_id}"
        bg_rgb = hex_to_rgb(bg_hex)

        # Resize directly to 1024x1024 first if preserving exact Stage 3 framing or local blending.
        if preserve_framing or local_blend_bbox is not None:
            if gen_rgb.shape[1] != target_w or gen_rgb.shape[0] != target_h:
                gen_rgb = np.asarray(
                    Image.fromarray(gen_rgb, mode="RGB").resize((target_w, target_h), Image.Resampling.LANCZOS),
                    dtype=np.uint8,
                )
            snapped, _ = _snap_to_hex(gen_rgb, bg_rgb, anchored_bottom=anchored_bottom, tol_snap=tol_snap, tol_soft=tol_soft)
            final_arr = snapped

            if local_blend_bbox is not None:
                x0, y0, x1, y1 = local_blend_bbox
                with Image.open(STAGE3_PNG_DIR / f"{crop_id}.png") as im_orig:
                    orig_arr = np.asarray(im_orig.convert("RGB"), dtype=np.uint8)
                mask = Image.new("L", (target_w, target_h), 0)
                mask_arr = np.zeros((target_h, target_w), dtype=np.uint8)
                mask_arr[max(0, y0) : min(target_h, y1), max(0, x0) : min(target_w, x1)] = 255
                mask = Image.fromarray(mask_arr, mode="L").filter(ImageFilter.GaussianBlur(radius=max(1, feather_px)))
                alpha = (np.asarray(mask, dtype=np.float32) / 255.0)[..., None]
                final_arr = np.clip(snapped.astype(np.float32) * alpha + orig_arr.astype(np.float32) * (1.0 - alpha) + 0.5, 0.0, 255.0).astype(np.uint8)
        else:
            # Standard Stage 3 Override Normalizer: snap background to exact canonical hex, fit subject cleanly with 10-12% breathing room.
            snapped, w_bg = _snap_to_hex(gen_rgb, bg_rgb, anchored_bottom=anchored_bottom, tol_snap=tol_snap, tol_soft=tol_soft)
            fg = w_bg < 0.5
            ys, xs = np.where(fg)
            if len(xs) == 0:
                final_arr = np.empty((target_h, target_w, 3), dtype=np.uint8)
                final_arr[:, :] = bg_rgb
            else:
                tx0, tx1 = int(xs.min()), int(xs.max()) + 1
                ty0, ty1 = int(ys.min()), int(ys.max()) + 1
                pad = 4
                cx0 = max(0, tx0 - pad)
                cy0 = max(0, ty0 - pad)
                cx1 = min(snapped.shape[1], tx1 + pad)
                cy1 = min(snapped.shape[0], ty1 if anchored_bottom else min(snapped.shape[0], ty1 + pad))
                sub = snapped[cy0:cy1, cx0:cx1]
                sh, sw = sub.shape[:2]
                if anchored_bottom:
                    max_w, max_h = 840, 896
                else:
                    max_w, max_h = 780, 780
                scale = min(max_w / float(sw), max_h / float(sh))
                nw = max(1, int(round(sw * scale)))
                nh = max(1, int(round(sh * scale)))
                if max(nw, nh) > 1024:
                    cs = 1024.0 / float(max(nw, nh))
                    nw, nh = max(1, int(round(nw * cs))), max(1, int(round(nh * cs)))
                sub_rs = np.asarray(
                    Image.fromarray(sub, mode="RGB").resize((nw, nh), Image.Resampling.LANCZOS),
                    dtype=np.uint8,
                )
                final_arr = np.empty((target_h, target_w, 3), dtype=np.uint8)
                final_arr[:, :] = bg_rgb
                px = (target_w - nw) // 2
                py = (target_h - nh) if anchored_bottom else ((target_h - nh) // 2)
                final_arr[py : py + nh, px : px + nw] = sub_rs

        # Guarantee strict border uniformity on outer 3px (top/left/right; bottom too unless anchored_bottom).
        final_arr[:3, :, :] = bg_rgb
        final_arr[:, :3, :] = bg_rgb
        final_arr[:, -3:, :] = bg_rgb
        if not anchored_bottom:
            final_arr[-3:, :, :] = bg_rgb

    dest = out_path or (NORMALIZED_DIR / f"{crop_id}.png")
    save_clean_rgb_png_pil(dest, final_arr)
    strip_path, obj = render_4panel_strip(crop_id, "TIER3", round_num, after_path=dest)
    return dest, strip_path, obj


def main() -> int:
    parser = argparse.ArgumentParser(description="Normalize a Tier 3 Nano Banana output (Stage 3 Override Normalizer).")
    parser.add_argument("--crop-id", required=True)
    parser.add_argument("--input", required=True)
    parser.add_argument("--round", type=int, default=1)
    parser.add_argument("--preserve-framing", action="store_true")
    parser.add_argument("--local-blend-bbox", default="", help="Optional x0,y0,x1,y1 feathered patch blend onto original.")
    parser.add_argument("--feather-px", type=int, default=10)
    parser.add_argument("--tol-snap", type=float, default=16.0)
    parser.add_argument("--tol-soft", type=float, default=28.0)
    parser.add_argument("--out", default="")
    args = parser.parse_args()

    bbox = None
    if args.local_blend_bbox:
        parts = [int(p.strip()) for p in args.local_blend_bbox.split(",")]
        assert len(parts) == 4, "--local-blend-bbox requires x0,y0,x1,y1"
        bbox = (parts[0], parts[1], parts[2], parts[3])

    out_p = Path(args.out) if args.out else None
    dest, strip_path, obj = normalize_nano_banana(
        crop_id=args.crop_id,
        raw_gen_path=Path(args.input),
        round_num=args.round,
        preserve_framing=args.preserve_framing,
        local_blend_bbox=bbox,
        feather_px=args.feather_px,
        tol_snap=args.tol_snap,
        tol_soft=args.tol_soft,
        out_path=out_p,
    )
    print(f"[T3 NORM] {args.crop_id} R{args.round} | obj_pass={obj['passed']} diff={obj['diff_pct_gt6']:.2f}% border={obj['max_border_diff']} -> {dest.name} | {strip_path.name}")
    return 0 if obj["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
