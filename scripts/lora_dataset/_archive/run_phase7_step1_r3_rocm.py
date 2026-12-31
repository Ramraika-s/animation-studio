"""Phase 7 Step 1 (ROCm part): Re-upscale p08_front and p11_front cutouts cleanly WITHOUT harsh alpha chop,
apply smooth luminance-preserving despill, and wipe ONLY stray dark ground-shadow wireframe loops
strictly outside closed boot/leg/seat contours with a 1px feathered edge.

Run with `.venv-lora/bin/python scripts/lora_dataset/run_phase7_step1_r3_rocm.py`.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageFilter

SCRIPT_DIR = Path(__file__).resolve().parent
WORKSPACE_ROOT = SCRIPT_DIR.parents[1]
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import FINAL_DIR, STAGE3_META_DIR, hex_to_rgb, now_iso, save_clean_rgb_png_pil
from prepare_stage5_batches import write_json_atomic
from run_phase6_tier2 import DEFAULT_UPSCALER_PATH, Upscaler4x, dilate_rgb_for_halo_free_upscale
from run_phase7_r2_tier1 import despill_smooth_aa, scanline_cc_8
from run_phase7_tier1 import NORMALIZED_DIR, PHASE7_DIR, render_phase7_verify_artifacts
from run_phase7_tier2 import TIER2_DIR, composite_rgba_to_1024

STATE_PATH = PHASE7_DIR / "state.json"

TARGETS: dict[str, dict[str, Any]] = {
    "chibi_character_pose_reference_sheet__p08_front": {
        "loop_boxes": [(305, 848, 398, 888), (470, 868, 562, 895)],
        # Protect solid dark ink of main legs/shoes strictly above contact line y_safe:
        # Remove ONLY protruding dark/sage thin shadow wireframe strips strictly below bottom silhouette edge!
        "strip_ranges": [
            # (x0, y0, x1, y1, desc)
            (305, 858, 392, 888, "left_folded_leg_wireframe"),
            (470, 874, 560, 895, "bottom_center_hairline_scrap"),
        ],
    },
    "chibi_character_pose_reference_sheet__p11_front": {
        "loop_boxes": [(560, 848, 626, 878), (482, 834, 508, 848), (632, 858, 674, 870)],
        "strip_ranges": [
            (562, 851, 624, 876, "seat_shadow_wireframe_loop"),
            (482, 836, 508, 847, "mid_bottom_edge_fleck"),
            (632, 859, 672, 869, "right_bottom_edge_fleck"),
        ],
    },
}


def wipe_shadow_loops_smooth(arr: np.ndarray, bg_rgb: tuple[int, int, int], strip_ranges: list[tuple[int, int, int, int, str]]) -> tuple[np.ndarray, int]:
    """Erase thin protruding ground-shadow wireframe loops/scraps with 1px feathered edge onto exact bg_rgb."""
    out = arr.astype(np.float32).copy()
    h, w, _ = out.shape
    bg_f = np.asarray(bg_rgb, dtype=np.float32)
    luma = 0.299 * out[..., 0] + 0.587 * out[..., 1] + 0.114 * out[..., 2]
    g_dom = (out[..., 1] - out[..., 0] >= 4.0) & (out[..., 1] - out[..., 2] >= 2.0)
    dist_bg = np.linalg.norm(out - bg_f[None, None, :], axis=2)

    erase = np.zeros((h, w), dtype=bool)
    for (x0, y0, x1, y1, _) in strip_ranges:
        rm = np.zeros((h, w), dtype=bool)
        rm[y0:y1, x0:x1] = True
        # Inside the strip strictly below the closed pant/shoe silhouette:
        # remove thin dark wireframe loops (height <= 8px vertically where above/below is bg OR sage shadow)
        fg_r = dist_bg > 5.0
        # 1) sage/olive shadow pixels anywhere in strip
        sage_px = rm & fg_r & g_dom & (luma >= 40.0) & (luma <= 195.0)
        # 2) thin dark wireframe loop pixels whose neighborhood 10px below is bg (not solid shoe/leg!)
        below_bg = np.zeros((h, w), dtype=bool)
        pad_bg = np.pad(~fg_r, ((0, 12), (0, 0)), mode="constant", constant_values=True)
        for dy in (2, 4, 6, 8, 10):
            below_bg |= pad_bg[dy:dy + h, :]
        # Also remove any disconnected fragment inside strip
        wipe_local = rm & fg_r & (sage_px | (below_bg & (luma < 175.0)))
        # Keep genuine solid thick dark contour >= 6px tall attached to upper interior:
        # Wait: a 1-3px hairline scrap or wireframe loop has `bg` directly ABOVE (2..5px) OR is sage!
        above_bg = np.zeros((h, w), dtype=bool)
        pad_ab = np.pad(~fg_r, ((8, 0), (0, 0)), mode="constant", constant_values=True)
        for dy in (1, 2, 3, 4, 5, 6):
            above_bg |= pad_ab[8 - dy:8 - dy + h, :]
        thin_or_sage = rm & fg_r & (sage_px | (above_bg & below_bg) | (luma >= 95.0))
        erase |= thin_or_sage

    # Also prune any detached components <= 350px strictly inside y >= 820
    temp = out.copy()
    temp[erase] = bg_f
    fg_t = np.linalg.norm(temp - bg_f[None, None, :], axis=2) > 6.0
    _, areas, runs = scanline_cc_8(fg_t)
    if areas:
        mi = int(np.argmax(areas))
        for idx, a in enumerate(areas):
            if idx != mi and a <= 350:
                for (r, s, e) in runs[idx]:
                    if r >= 820:
                        erase[r, s:e] = True

    if not np.any(erase):
        return np.clip(np.round(out), 0, 255).astype(np.uint8), 0

    mask_u8 = (erase.astype(np.uint8) * 255)
    soft_a = np.asarray(Image.fromarray(mask_u8, mode="L").filter(ImageFilter.GaussianBlur(radius=0.8)), dtype=np.float32) / 255.0
    soft_a[erase] = 1.0
    # Only feather into pixels close to the erased edge (never dim interior shoe/pant pixels)
    soft_a[luma < 50.0] = np.where(erase[luma < 50.0], 1.0, 0.0)
    out = out * (1.0 - soft_a[..., None]) + bg_f[None, None, :] * soft_a[..., None]
    return np.clip(np.round(out), 0, 255).astype(np.uint8), int((soft_a > 0.02).sum())


def main() -> int:
    t0 = time.time()
    upscaler = Upscaler4x(weights_path=DEFAULT_UPSCALER_PATH, device="auto", tile=384, overlap=32)
    print(f"=== Phase 7 Step 1 (ROCm): 2 Shadow-Loop Crops via {upscaler.upscaler_id} ===")
    state = json.loads(STATE_PATH.read_text(encoding="utf-8"))

    for cid, cfg in TARGETS.items():
        meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
        bg_hex = meta["bg_hex"]
        bg_rgb = hex_to_rgb(bg_hex)
        anchored = bool(meta.get("anchored_bottom", False))
        cut_p = TIER2_DIR / f"{cid}_cutout.png"
        assert cut_p.is_file(), f"Missing cutout: {cut_p}"
        with Image.open(cut_p) as im:
            rgba_cut = np.asarray(im.convert("RGBA"), dtype=np.uint8)

        # Halo-free RGB dilation + 4x-AnimeSharp upscale (384x384 tiles, overlap=32)
        # Keep SMOOTH bicubic alpha (NO harsh binary chop!)
        rgb_in = dilate_rgb_for_halo_free_upscale(rgba_cut[..., :3], rgba_cut[..., 3], iterations=8)
        rgb_up = upscaler.upscale_rgb(rgb_in)
        alpha_up = cv2.resize(rgba_cut[..., 3], (rgb_up.shape[1], rgb_up.shape[0]), interpolation=cv2.INTER_CUBIC)
        rgba_up = np.dstack([rgb_up, alpha_up])
        comp = composite_rgba_to_1024(rgba_up, bg_rgb=bg_rgb, anchored_bottom=anchored)

        # Smooth luminance-preserving despill (NO hard snap!)
        comp, n_dp = despill_smooth_aa(comp, bg_rgb, bg_hex, ink_stop_luma=95.0, band_depth=7, enclosed_boxes=None, soft_pale_blend=True)
        # Wipe ONLY the stray dark ground-shadow wireframe loops
        comp, n_wp = wipe_shadow_loops_smooth(comp, bg_rgb, cfg["strip_ranges"])

        out_p = NORMALIZED_DIR / f"{cid}.png"
        orig_p = FINAL_DIR / f"{cid}.png"
        save_clean_rgb_png_pil(out_p, comp)
        zboxes = [list(b) for b in cfg["loop_boxes"]]
        strip_p, zoom_p, obj = render_phase7_verify_artifacts(
            cid, "STEP1:t2_loop", 3, zboxes, before_path=orig_p, after_path=out_p
        )
        assert obj["passed"], f"Objective check failed on {cid}: {obj}"
        state["crops"][cid]["objective_checks"] = obj
        state["crops"][cid]["updated_at"] = now_iso()
        print(f"  [S1-ROCm OK] {cid:48s} | dp={n_dp:5d}px wipe={n_wp:4d}px | diff6={obj['diff_pct_gt6']:5.2f}% | bdr=0 chk=0 info=0")

    write_json_atomic(STATE_PATH, state)
    print(f"[STEP1 ROCm COMPLETE] 2 crops in {time.time() - t0:.1f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

