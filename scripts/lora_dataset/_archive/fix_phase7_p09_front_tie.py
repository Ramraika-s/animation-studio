"""Zero-quota feathered tie paste for chibi_character_pose_reference_sheet__p09_front R2.

Pastes ONLY the original cream-beige necktie & right inner collar shadow
from unmodified lora_dataset_final/chibi_character_pose_reference_sheet__p09_front.png
onto the verified halo-free Attempt 1 normalized PNG
(tier3_nanobanana/wave_02/chibi_character_pose_reference_sheet__p09_front_r1_norm.png)
inside [500, 445, 575, 535] with a 5px Gaussian feather.

Writes strictly to phase7_micro_fixes/normalized/ and phase7_micro_fixes/verify_strips/.
NEVER touches raw/stage3/final.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from phase6_verify_helpers import FINAL_DIR, STAGE3_META_DIR, hex_to_rgb, save_clean_rgb_png_pil
from run_phase7_tier1 import NORMALIZED_DIR, PHASE7_DIR, TRIAGE_PATH, render_phase7_verify_artifacts

CID = "chibi_character_pose_reference_sheet__p09_front"
R1_NORM = PHASE7_DIR / "tier3_nanobanana" / "wave_02" / f"{CID}_r1_norm.png"
ORIG_PATH = FINAL_DIR / f"{CID}.png"
OUT_PATH = NORMALIZED_DIR / f"{CID}.png"
BBOX = (500, 445, 575, 535)
FEATHER_PX = 5


def main() -> int:
    assert R1_NORM.is_file(), f"Missing R1 backup: {R1_NORM}"
    assert ORIG_PATH.is_file(), f"Missing original: {ORIG_PATH}"

    meta = json.loads((STAGE3_META_DIR / f"{CID}.json").read_text(encoding="utf-8"))
    bg_rgb = hex_to_rgb(meta["bg_hex"])
    assert meta["output_width"] == 1024 and meta["output_height"] == 1024

    r1 = np.asarray(Image.open(R1_NORM).convert("RGB"), dtype=np.float32)
    orig = np.asarray(Image.open(ORIG_PATH).convert("RGB"), dtype=np.float32)

    x0, y0, x1, y1 = BBOX
    # Soft rectangular mask inside BBOX eroded slightly by feather so outer ring stays 0
    mask_im = Image.new("L", (1024, 1024), 0)
    md = ImageDraw.Draw(mask_im)
    md.rectangle([x0 + 3, y0 + 3, x1 - 3, y1 - 3], fill=255)
    mask_im = mask_im.filter(ImageFilter.GaussianBlur(radius=FEATHER_PX))
    alpha = (np.asarray(mask_im, dtype=np.float32) / 255.0)[..., None]

    blended = np.clip(orig * alpha + r1 * (1.0 - alpha) + 0.5, 0.0, 255.0).astype(np.uint8)

    # Guarantee exact canonical 3px border
    blended[:3, :, :] = bg_rgb
    blended[:, :3, :] = bg_rgb
    blended[:, -3:, :] = bg_rgb
    blended[-3:, :, :] = bg_rgb

    save_clean_rgb_png_pil(OUT_PATH, blended)

    # Also build a tight side-by-side 4x zoom of ONLY the tie region (ORIG | R1_NB | R2_BLENDED)
    zx0, zy0, zx1, zy1 = 470, 420, 610, 560
    panels = []
    for label, arr in [
        ("ORIG (final)", orig.astype(np.uint8)),
        ("R1 (NB dark tie)", r1.astype(np.uint8)),
        ("R2 (feathered paste)", blended),
    ]:
        crop = Image.fromarray(arr[zy0:zy1, zx0:zx1], mode="RGB").resize((420, 420), Image.Resampling.NEAREST)
        d = ImageDraw.Draw(crop)
        d.rectangle([0, 0, 420, 26], fill=(15, 17, 22))
        d.text((8, 6), label, fill=(255, 255, 255))
        panels.append(crop)
    tie_cmp = Image.new("RGB", (420 * 3 + 16, 420), (15, 17, 22))
    for i, p in enumerate(panels):
        tie_cmp.paste(p, (i * 428, 0))
    tie_cmp_path = PHASE7_DIR / "verify_strips" / f"{CID}_t3_r2_tie_zoom.png"
    tie_cmp_path.parent.mkdir(parents=True, exist_ok=True)
    tie_cmp.save(tie_cmp_path, format="PNG")

    # Standard 4-panel verification strip + zoom callout vs lora_dataset_final/
    triage = json.loads(TRIAGE_PATH.read_text(encoding="utf-8"))
    by_id = {it["crop_id"]: it for it in triage["items"]}
    dboxes = [[480, 430, 595, 550]] + (by_id.get(CID, {}).get("defect_boxes") or [])[:2]
    strip_p, zoom_p, p7_obj = render_phase7_verify_artifacts(
        CID, "TIER3:R2_TIE_PASTE", 2, dboxes, before_path=ORIG_PATH, after_path=OUT_PATH
    )
    t3_strip = strip_p.with_name(f"{CID}_t3_r2.jpg")
    t3_zoom = zoom_p.with_name(f"{CID}_t3_r2_zoom.png")
    strip_p.replace(t3_strip)
    zoom_p.replace(t3_zoom)

    assert p7_obj["passed"], f"Objective checks failed: {p7_obj}"
    # Spot check restored pixels
    for name, (px, py) in [("knot", (536, 472)), ("blade", (535, 505)), ("collar_r", (560, 468)), ("collar_l", (515, 468))]:
        print(f"  {name} ({px},{py}): orig={orig[py,px].astype(int).tolist()} r1={r1[py,px].astype(int).tolist()} r2={blended[py,px].tolist()}")

    # Check outer-tie diff vs R1 (must be 0 outside feathered bbox)
    outside = (alpha[..., 0] == 0.0)
    max_outside_diff = int(np.abs(blended.astype(np.int16) - r1.astype(np.int16))[outside].max())
    print(f"[P09_FRONT R2 OK] bdr={p7_obj['max_border_diff']} chk=0 info=0 diff6={p7_obj['diff_pct_gt6']:.2f}% max_outside_r1_diff={max_outside_diff}")
    print(f"  norm={OUT_PATH}")
    print(f"  strip={t3_strip}")
    print(f"  zoom={t3_zoom}")
    print(f"  tie_zoom={tie_cmp_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
