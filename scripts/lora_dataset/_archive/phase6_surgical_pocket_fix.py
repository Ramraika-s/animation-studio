"""Deterministic surgical pocket/smudge cleanup on 5 eligible promoted Tier 2->3 crops.

Touches ONLY exact target pocket/smudge pixels (leaving 100% of character art untouched),
saves lossless metadata-free PNGs (pnginfo=None) to phase6_defect_fixes/normalized/<crop_id>.png,
and renders fresh 4-panel verification strips (`_r4.jpg`).

Uses Python 3.12+ stdlib + Pillow + numpy (zero OpenCV).
NEVER modifies raw sheets, stage3_processed/, or lora_dataset_final/.
"""

from __future__ import annotations

import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import (
    NORMALIZED_DIR,
    STAGE3_META_DIR,
    hex_to_rgb,
    render_4panel_strip,
    save_clean_rgb_png_pil,
)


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


def connected_components_in_mask(mask: np.ndarray, min_area: int = 5) -> list[np.ndarray]:
    h, w = mask.shape
    vis = np.zeros_like(mask)
    comps: list[np.ndarray] = []
    for y in range(h):
        for x in range(w):
            if mask[y, x] and not vis[y, x]:
                q = deque([(y, x)])
                vis[y, x] = True
                pts = []
                while q:
                    cy, cx = q.popleft()
                    pts.append((cy, cx))
                    for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not vis[ny, nx]:
                            vis[ny, nx] = True
                            q.append((ny, nx))
                if len(pts) >= min_area:
                    cm = np.zeros_like(mask)
                    for py, px in pts:
                        cm[py, px] = True
                    comps.append(cm)
    return comps


def fill_pocket_with_aa(arr: np.ndarray, roi_box: tuple[int, int, int, int], core_fn, bg_rgb: tuple[int, int, int], aa_fn) -> tuple[np.ndarray, int]:
    """Flood/select pocket inside roi_box (x0,y0,x1,y1), replace core + 1-2px non-ink AA edge with bg_rgb."""
    x0, y0, x1, y1 = roi_box
    out = arr.copy()
    roi = out[y0:y1, x0:x1].astype(np.int16)
    core = core_fn(roi)
    aa_cand = aa_fn(roi)
    # Grow 2px from core strictly into non-ink AA pixels so zero ink lines are thinned or damaged.
    grown = core.copy()
    for _ in range(2):
        nbr = dilate_bool(grown, steps=1) & (~grown) & aa_cand
        if not np.any(nbr):
            break
        grown |= nbr
    out[y0:y1, x0:x1][grown] = np.asarray(bg_rgb, dtype=np.uint8)
    return out, int(grown.sum())


def fix_86a4902b_p12_back(arr: np.ndarray, bg_rgb: tuple[int, int, int]) -> tuple[np.ndarray, int]:
    # Single bright-white/pale-mint enclosed triangle between viewer-right inner elbow and waist/skirt.
    # Probe box: x=505..575, y=600..675
    def core_fn(roi: np.ndarray) -> np.ndarray:
        r, g, b = roi[..., 0], roi[..., 1], roi[..., 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        # Pocket is bright white/pale grey-green surrounded by dark brown/black ink and purple dress (R>G, B>G).
        return (luma >= 140) & (g >= r - 2) & (g >= b - 8)

    def aa_fn(roi: np.ndarray) -> np.ndarray:
        r, g, b = roi[..., 0], roi[..., 1], roi[..., 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        return (luma > 55) & (g >= r - 4)

    return fill_pocket_with_aa(arr, (505, 600, 575, 675), core_fn, bg_rgb, aa_fn)


def fix_bead73d8_r1_c05(arr: np.ndarray, bg_rgb: tuple[int, int, int]) -> tuple[np.ndarray, int]:
    # Pocket 1: solid sage-green circle inside upper loop of viewer-right striped crook (635..690, 415..480)
    # Pocket 2: solid sage-green triangle between viewer-left inner arm and ribcage/waist (395..430, 530..590)
    # NEVER touch slate-blue wrist cuff (B > G).
    def core_fn(roi: np.ndarray) -> np.ndarray:
        r, g, b = roi[..., 0], roi[..., 1], roi[..., 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        return (g - r >= 10) & (g > b) & (luma > 65)

    def aa_fn(roi: np.ndarray) -> np.ndarray:
        r, g, b = roi[..., 0], roi[..., 1], roi[..., 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        return (luma > 52) & (g >= r + 2) & (g >= b - 2)

    out, n1 = fill_pocket_with_aa(arr, (635, 415, 690, 480), core_fn, bg_rgb, aa_fn)
    out, n2 = fill_pocket_with_aa(out, (395, 530, 430, 590), core_fn, bg_rgb, aa_fn)
    return out, n1 + n2


def fix_cc01e918_p01_back(arr: np.ndarray, bg_rgb: tuple[int, int, int]) -> tuple[np.ndarray, int]:
    # Single small pale mint/white pocket tucked in V-notch below lowest far-left wavy hair tip (350..375, 418..452)
    def core_fn(roi: np.ndarray) -> np.ndarray:
        r, g, b = roi[..., 0], roi[..., 1], roi[..., 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        return (luma > 95) & (g >= r)

    def aa_fn(roi: np.ndarray) -> np.ndarray:
        r, g, b = roi[..., 0], roi[..., 1], roi[..., 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        return (luma > 55) & (g >= r - 2)

    return fill_pocket_with_aa(arr, (350, 418, 375, 452), core_fn, bg_rgb, aa_fn)


def fix_e7daf549_r1_c02(arr: np.ndarray, bg_rgb: tuple[int, int, int]) -> tuple[np.ndarray, int]:
    # Two small sage-grey blobs strictly below the dark bottom parchment ink line left of brass inkpot:
    # (1) dark sage triangle right below notch (418..456, 712..744)
    # (2) mottled pale bluish-grey/sage specks between scroll bottom edge & upper-left inkpot neck (572..638, 672..710)
    bg_i = np.asarray(bg_rgb, dtype=np.int16)

    def core_fn(roi: np.ndarray) -> np.ndarray:
        r, g, b = roi[..., 0], roi[..., 1], roi[..., 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        not_bg = np.max(np.abs(roi - bg_i[None, None, :]), axis=2) > 4
        # Parchment is warm (R > G + 10, R > B + 20), brass inkpot is warm yellow-brown (R > B + 18).
        # Target blobs are cool sage/blue-grey (G >= R - 2 and B >= R - 10).
        return not_bg & (luma > 60) & (g >= r - 2) & (b >= r - 8)

    def aa_fn(roi: np.ndarray) -> np.ndarray:
        r, g, b = roi[..., 0], roi[..., 1], roi[..., 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        not_bg = np.max(np.abs(roi - bg_i[None, None, :]), axis=2) > 2
        return not_bg & (luma > 60) & (g >= r - 4) & (b >= r - 12)

    out, n1 = fill_pocket_with_aa(arr, (418, 712, 456, 744), core_fn, bg_rgb, aa_fn)
    out, n2 = fill_pocket_with_aa(out, (572, 672, 638, 710), core_fn, bg_rgb, aa_fn)
    return out, n1 + n2


def fix_d795b56b_p07_back(arr: np.ndarray, bg_rgb: tuple[int, int, int]) -> tuple[np.ndarray, int]:
    # Single narrow vertical sage wedge trapped between viewer-right inner forearm and tunic waist/hip:
    # Expand y=582..718 (still strictly below the intact teal armband at y<=567) AND remove the 1px
    # horizontal dark guide-line floating strictly inside that #DDE2E5 gap (above & below are bg).
    bg_i = np.asarray(bg_rgb, dtype=np.int16)

    def core_fn(roi: np.ndarray) -> np.ndarray:
        r, g, b = roi[..., 0], roi[..., 1], roi[..., 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        return (g - r >= 6) & (g >= b - 1) & (luma > 55)

    def aa_fn(roi: np.ndarray) -> np.ndarray:
        r, g, b = roi[..., 0], roi[..., 1], roi[..., 2]
        luma = 0.299 * r + 0.587 * g + 0.114 * b
        return (luma > 48) & (g >= r + 1) & (g >= b - 2)

    out, n1 = fill_pocket_with_aa(arr, (608, 582, 640, 718), core_fn, bg_rgb, aa_fn)
    # Remove thin horizontal guide-line stub inside the gap (y=624..648, x=614..633)
    y0, y1, x0, x1 = 624, 648, 614, 633
    patch = out[y0:y1, x0:x1].astype(np.int16)
    is_bg = np.max(np.abs(patch - bg_i[None, None, :]), axis=2) <= 4
    ph, pw = is_bg.shape
    bg_pad = np.pad(is_bg, ((3, 3), (0, 0)), mode="constant", constant_values=True)
    above = bg_pad[0:ph] | bg_pad[1:ph+1]
    below = bg_pad[5:ph+5] | bg_pad[6:ph+6]
    thin_h = (~is_bg) & above & below
    if np.any(thin_h):
        out[y0:y1, x0:x1][thin_h] = np.asarray(bg_rgb, dtype=np.uint8)
        n1 += int(thin_h.sum())
    return out, n1


FIXERS = {
    "gemini_86a4902bf674d565__p12_back": fix_86a4902b_p12_back,
    "gemini_bead73d88f86a989__r1_c05": fix_bead73d8_r1_c05,
    "gemini_cc01e918ff3a3cea__p01_back": fix_cc01e918_p01_back,
    "gemini_e7daf5490388711f__r1_c02": fix_e7daf549_r1_c02,
    "gemini_d795b56b9988ce89__p07_back": fix_d795b56b_p07_back,
}


def main() -> int:
    print(f"=== Phase 6 Step 1B: Surgical Pocket/Smudge Cleanup ({len(FIXERS)} crops) ===")
    probe_dir = NORMALIZED_DIR.parent / "tier2_reslice" / "_probe_after"
    probe_dir.mkdir(parents=True, exist_ok=True)
    for cid, fn in FIXERS.items():
        meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
        bg_hex = meta["bg_hex"]
        bg_rgb = hex_to_rgb(bg_hex)
        p = NORMALIZED_DIR / f"{cid}.png"
        with Image.open(p) as im:
            arr = np.asarray(im.convert("RGB"), dtype=np.uint8)
        fixed, n_px = fn(arr, bg_rgb)
        save_clean_rgb_png_pil(p, fixed)
        strip_p, obj = render_4panel_strip(cid, "TIER2:surgical", 4, after_path=p)
        print(f"  [OK] {cid:38s} | modified={n_px:4d}px | obj={'OK' if obj['passed'] else 'FAIL'} diff={obj['diff_pct_gt6']:.2f}% -> {strip_p.name}")

    # Save 3x zoomed after-probes for visual self-check before calling Verifier B
    zooms = [
        ("86a_p12b_tri_after", "gemini_86a4902bf674d565__p12_back", (480, 480, 720, 720)),
        ("bead_r1c05_crook_after", "gemini_bead73d88f86a989__r1_c05", (610, 405, 720, 520)),
        ("bead_r1c05_arm_after", "gemini_bead73d88f86a989__r1_c05", (360, 510, 455, 625)),
        ("cc01_p01b_hair_after", "gemini_cc01e918ff3a3cea__p01_back", (320, 390, 415, 495)),
        ("e7da_r1c02_bot_after", "gemini_e7daf5490388711f__r1_c02", (380, 650, 680, 790)),
        ("d795_p07b_gap_after", "gemini_d795b56b9988ce89__p07_back", (565, 530, 665, 740)),
    ]
    for name, cid, box in zooms:
        with Image.open(NORMALIZED_DIR / f"{cid}.png") as im:
            im.crop(box).resize(((box[2] - box[0]) * 3, (box[3] - box[1]) * 3), Image.Resampling.NEAREST).save(probe_dir / f"{name}.png")
    print(f"Saved zoomed after-probes to {probe_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
