"""Surgical pure-CPU Tier 2 post-processor: outer olive/sage fringe defringe + thin horizontal stub eraser + bottom-seam clean.

Runs in ~2s with Python 3.12+ stdlib + Pillow + numpy (zero OpenCV, zero GPU, zero rembg).
NEVER modifies raw sheets, stage3_processed/, or lora_dataset_final/.
"""

from __future__ import annotations

import json
import sys
from collections import deque
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import (
    NORMALIZED_DIR,
    STAGE3_META_DIR,
    hex_to_rgb,
    load_state,
    render_4panel_strip,
    save_clean_rgb_png_pil,
)

# Exact-hex local clean boxes for specific stubborn tiny sage/guide-line residue pixels (x0, y0, x1, y1 in 1024x1024).
# Inside each box, ONLY pixels matching raw sage-green / dark-sage guide tone (or detached tiny non-ink smudges) are replaced with bg_hex.
SURGICAL_BOXES: dict[str, list[tuple[int, int, int, int, str]]] = {
    "gemini_cc01e918ff3a3cea__p03_back": [
        # Right of raised sleeve/wrist horizontal dark line (~y=330..450, x=600..900)
        (600, 320, 960, 520, "sage_or_thin_h"),
        # Right of maroon waist sash short squiggly line
        (640, 520, 960, 660, "sage_or_thin_h"),
    ],
    "gemini_cc01e918ff3a3cea__p14_front": [
        # Top-right hair spike line
        (590, 120, 920, 260, "thin_h_only"),
        # Long horizontal line around coiled rope & waist
        (100, 500, 920, 720, "sage_line"),
        # Long horizontal line right of planted foot/toes
        (520, 820, 960, 950, "sage_line"),
    ],
    "gemini_d795b56b9988ce89__p07_back": [
        # Narrow gap between torso/red sash and viewer-right inner forearm/wrist
        (560, 470, 690, 640, "sage_patch"),
    ],
    "gemini_bead73d88f86a989__r1_c05": [
        # Narrow gap between right wrist cuff and left edge of white kilt waist
        (350, 580, 440, 680, "sage_patch"),
    ],
    "gemini_c2ad618b20781dc7__r1_c03": [
        # Faint pale sage translucent smudge outside top-left white hair lock (~10 o'clock)
        (290, 160, 420, 280, "sage_patch"),
        (560, 120, 700, 240, "sage_patch"),
    ],
    "gemini_cc01e918ff3a3cea__p01_back": [
        # Narrow gap below spyglass eyepiece between right hair lock and raised sleeve cuff
        (540, 380, 650, 460, "sage_line"),
    ],
    "gemini_86a4902bf674d565__p01_front": [
        # Narrow gap between viewer-left gauntlet/wrist and belted waist/red surcoat
        (310, 460, 430, 570, "sage_line"),
    ],
    "gemini_86a4902bf674d565__p04_back": [
        # Horizontal dark sage whisker protruding rightward off viewer-right middle finger tip
        (720, 280, 920, 460, "sage_line"),
    ],
    "gemini_9a6fa7b886a98b27__p08_back": [
        # Tiny horizontal dash between left hand/basket handle knuckles and brown tunic skirt
        (350, 580, 460, 680, "sage_line"),
    ],
    "gemini_8f4343d74b5b861f__p04_back": [
        # Narrow gap between lower-right hair curve/ear and raised yellow sleeve
        (560, 330, 690, 440, "sage_patch"),
    ],
}


def exterior_bg_mask(arr: np.ndarray, bg_rgb: tuple[int, int, int], tol: int = 3, anchored_bottom: bool = False) -> np.ndarray:
    h, w, _ = arr.shape
    bg = np.asarray(bg_rgb, dtype=np.int16)
    is_bg = np.max(np.abs(arr.astype(np.int16) - bg[None, None, :]), axis=2) <= tol
    mask = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    def _seed(y: int, x: int) -> None:
        if is_bg[y, x] and not mask[y, x]:
            mask[y, x] = True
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
        if y > 0 and is_bg[y - 1, x] and not mask[y - 1, x]:
            mask[y - 1, x] = True; q.append((y - 1, x))
        if y + 1 < h and is_bg[y + 1, x] and not mask[y + 1, x]:
            mask[y + 1, x] = True; q.append((y + 1, x))
        if x > 0 and is_bg[y, x - 1] and not mask[y, x - 1]:
            mask[y, x - 1] = True; q.append((y, x - 1))
        if x + 1 < w and is_bg[y, x + 1] and not mask[y, x + 1]:
            mask[y, x + 1] = True; q.append((y, x + 1))
    return mask


def dilate_bool(m: np.ndarray, steps: int = 1) -> np.ndarray:
    out = m.copy()
    for _ in range(steps):
        n = out.copy()
        n[1:, :] |= out[:-1, :]
        n[:-1, :] |= out[1:, :]
        n[:, 1:] |= out[:, :-1]
        n[:, :-1] |= out[:, 1:]
        out = n
    return out


def remove_outer_olive_fringe(arr: np.ndarray, bg_rgb: tuple[int, int, int], bg_hex: str, anchored_bottom: bool, steps: int = 3) -> tuple[np.ndarray, int]:
    """Strip 1-3px sage/olive-tinted keying fringe hugging exterior ink lines without hurting interior pixels."""
    out = arr.copy()
    h, w, _ = out.shape
    bg_u8 = np.asarray(bg_rgb, dtype=np.uint8)
    total_mod = 0
    is_sage_bg = bg_hex.upper() == "#8FA89B"

    for _ in range(steps):
        ext = exterior_bg_mask(out, bg_rgb, tol=3, anchored_bottom=anchored_bottom)
        ring = (~ext) & dilate_bool(ext, steps=1)
        if anchored_bottom:
            ring[-6:, :] = False
        if not np.any(ring):
            break
        px = out[ring].astype(np.float32)
        r, g, b = px[:, 0], px[:, 1], px[:, 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b

        # Detect olive/sage green contamination hugging the outer boundary.
        if is_sage_bg:
            # On sage-grey #8FA89B, darker raw-sage halo pixels have strong G-R & G>B and mid luminance.
            sage_fringe = (g - r >= 12) & (g - b >= 4) & (luma > 46) & (luma < 152)
            # Also neutral-dark AA pixels with tiny greenish bias get neutralized cleanly.
            dark_tint = (luma <= 46) & (g > r + 2) & (g > b)
            erase_local = sage_fringe
        else:
            # On warm cream #F2EDE4 or cool grey #DDE2E5, ANY greenish edge pixel is raw-sage contamination!
            sage_fringe = ((g - r >= 4) & (g >= b - 1) & (luma > 42)) | ((g - r >= 8) & (luma > 32))
            # Soft mottled grey-sage AA pixels very close to background tone.
            dist_bg = np.sqrt((r - bg_rgb[0]) ** 2 + (g - bg_rgb[1]) ** 2 + (b - bg_rgb[2]) ** 2)
            soft_rim = (dist_bg < 55) & (g >= r) & (luma > 100)
            dark_tint = (luma <= 42) & (g > r + 2) & (g > b)
            erase_local = sage_fringe | soft_rim

        ry, rx = np.where(ring)
        if np.any(erase_local):
            ey, ex = ry[erase_local], rx[erase_local]
            out[ey, ex] = bg_u8
            total_mod += int(erase_local.sum())
        if np.any(dark_tint):
            dy, dx = ry[dark_tint], rx[dark_tint]
            # Neutralize olive ink edge to crisp dark charcoal ink without thinning silhouette.
            c_min = np.minimum(np.minimum(out[dy, dx, 0], out[dy, dx, 1]), out[dy, dx, 2])
            out[dy, dx, 0] = c_min
            out[dy, dx, 1] = c_min
            out[dy, dx, 2] = c_min
            total_mod += int(dark_tint.sum())
        if not np.any(erase_local) and not np.any(dark_tint):
            break

    return out, total_mod


def apply_surgical_boxes(arr: np.ndarray, crop_id: str, bg_rgb: tuple[int, int, int]) -> tuple[np.ndarray, int]:
    boxes = SURGICAL_BOXES.get(crop_id)
    if not boxes:
        return arr, 0
    out = arr.copy()
    bg_u8 = np.asarray(bg_rgb, dtype=np.uint8)
    bg_i = np.asarray(bg_rgb, dtype=np.int16)
    h, w, _ = out.shape
    changed = 0

    for x0, y0, x1, y1, mode in boxes:
        bx0, by0, bx1, by1 = max(0, x0), max(0, y0), min(w, x1), min(h, y1)
        patch = out[by0:by1, bx0:bx1].astype(np.int16)
        r, g, b = patch[..., 0], patch[..., 1], patch[..., 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        is_bg = np.max(np.abs(patch - bg_i[None, None, :]), axis=2) <= 4
        fg = ~is_bg

        erase = np.zeros(fg.shape, dtype=bool)
        if mode in ("sage_patch", "sage_line", "sage_or_thin_h"):
            # Greenish raw sage residue (both lighter & darker guide-line shades).
            sage_m = fg & (g - r >= 10) & (g - b >= 2) & (luma > 42) & (luma < 175)
            erase |= sage_m
        if mode in ("thin_h_only", "sage_or_thin_h", "sage_line"):
            # Thin horizontal protrusion: fg pixel whose vertical neighbors 4px up AND 4px down are bg!
            ph, pw = fg.shape
            bg_pad = np.pad(is_bg, ((5, 5), (0, 0)), mode="constant", constant_values=True)
            above_bg = bg_pad[0:ph, :] | bg_pad[1:ph+1, :] | bg_pad[2:ph+2, :]
            below_bg = bg_pad[8:ph+8, :] | bg_pad[9:ph+9, :] | bg_pad[10:ph+10, :]
            thin_h = fg & above_bg & below_bg & (luma > 42 if mode == "sage_line" else True)
            erase |= thin_h

        if np.any(erase):
            # Also clear 1px fringe directly touching erased guide line only if pale/greenish.
            e_dil = dilate_bool(erase, steps=1) & fg & (luma > 55) & ((g - r >= 4) | (np.max(np.abs(patch - bg_i[None, None, :]), axis=2) < 40))
            full_e = erase | e_dil
            out[by0:by1, bx0:bx1][full_e] = bg_u8
            changed += int(full_e.sum())
    return out, changed


def main() -> int:
    state = load_state()
    pending_t2 = sorted(
        c for c, v in state["crops"].items()
        if v["tier"] == "TIER2_RESLICE_RAW" and v["status"] != "LOCKED_PASS"
    )
    print(f"=== Surgical Tier 2 Post-Process Defringe ({len(pending_t2)} pending Tier 2 crops) ===")
    for cid in pending_t2:
        meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
        bg_hex = meta["bg_hex"]
        bg_rgb = hex_to_rgb(bg_hex)
        anchored = bool(meta.get("anchored_bottom", False))
        p = NORMALIZED_DIR / f"{cid}.png"
        with Image.open(p) as im:
            arr = np.asarray(im.convert("RGB"), dtype=np.uint8)

        arr, n_box = apply_surgical_boxes(arr, cid, bg_rgb)
        arr, n_fr = remove_outer_olive_fringe(arr, bg_rgb, bg_hex, anchored_bottom=anchored, steps=4)

        if anchored:
            # Clean any 2-4px notched bottom edge fringe by extending row -6 cleanly down to bottom.
            arr[-5:, :, :] = arr[-6:-5, :, :]

        save_clean_rgb_png_pil(p, arr)
        rnd = 2 if cid in ("gemini_cc01e918ff3a3cea__p03_back", "gemini_cc01e918ff3a3cea__p06_back", "gemini_cc01e918ff3a3cea__p06_front", "gemini_cc01e918ff3a3cea__p14_front", "gemini_d795b56b9988ce89__p07_back", "gemini_d795b56b9988ce89__p10_back", "gemini_d8a2f5941d789d68__r2_c01", "gemini_e7daf5490388711f__r1_c02") else 3
        strip_p, obj = render_4panel_strip(cid, "TIER2:defringe", rnd, after_path=p)
        print(f"  [OK] {cid:38s} | box={n_box:4d}px fringe={n_fr:4d}px | obj={'OK' if obj['passed'] else 'FAIL'} diff={obj['diff_pct_gt6']:.2f}% -> {strip_p.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
