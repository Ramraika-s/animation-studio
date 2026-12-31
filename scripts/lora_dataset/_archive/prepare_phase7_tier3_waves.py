"""Prepare persisted Tier 3 Nano Banana wave manifests (wave_01: 5 raw defects, wave_02: 4 escalated,
optional wave_03: any Step 1 fallback crops) inside phase7_micro_fixes/tier3_nanobanana/.

For gemini_6cdf44fbd5683c6d__r2_c01, extracts the untouched Stage 1 raw locomotive slot crop (+40px pad)
as Ref 2 alongside lora_dataset_final/<crop_id>.png as Ref 1.
Uses Python 3.12+ stdlib + Pillow (zero OpenCV). NEVER modifies raw/stage3/final.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import (
    FINAL_DIR,
    GOLDEN_ANCHORS_PATH,
    STAGE3_META_DIR,
    now_iso,
)
from prepare_stage5_batches import write_json_atomic
from run_phase7_tier1 import PHASE7_DIR

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
STAGE1_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work" / "stage1_clean_sheets"
TIER3_DIR = PHASE7_DIR / "tier3_nanobanana"
INPUTS_DIR = TIER3_DIR / "inputs"

WAVE_SPECS: dict[str, list[dict[str, Any]]] = {
    "wave_01": [
        {
            "crop_id": "gemini_cc01e918ff3a3cea__p13_back",
            "defect": (
                "Two baked-in faint horizontal ruled background grid line segments bleed straight through the translucent "
                "sheer cream veil hanging on the right side of her hair/back: a crisp horizontal grey line segment at "
                "[605,500,685,525] and a fainter horizontal segment higher up at [580,380,615,405]."
            ),
            "repair": (
                "Erase ONLY those two horizontal ruled grey grid line segments inside the translucent sheer veil "
                "([605,500,685,525] and [580,380,615,405]), restoring smooth clean veil translucency over her dark hair/back. "
                "Keep the rest of her hair, braid, teapot, pouring stream, teacup, bangles, teal gold-dotted sari, pose, and "
                "exact flat solid #8FA89B background 100% locked."
            ),
        },
        {
            "crop_id": "chibi_character_pose_reference_sheet__p01_back",
            "defect": (
                "Heavy blurred dark-olive/sage-tinted cutout halo wraps the entire outer silhouette against #DDE2E5 "
                "(helmet brim, shoulders, boots, coat/pouch, left fingertips), and the low-res outer ink contour is soft/blurry."
            ),
            "repair": (
                "Eliminate the entire blurred olive/sage outer contour halo cleanly onto exact flat solid #DDE2E5 and sharpen "
                "the outer dark-brown/charcoal ink linework cleanly to match Reference 2's crisp uniform vector-like BTIMELINE2D. "
                "contour quality. Keep the exact character pose, back-view helmet, uniform, pouches, boots, colors, and proportions 100% locked."
            ),
        },
        {
            "crop_id": "chibi_character_pose_reference_sheet__p01_front",
            "defect": (
                "Two defects on #DDE2E5: (1) a baked-in un-inked mottled khaki-tan triangular wedge protruding behind the left boot heel "
                "at [730,738,815,822]; (2) a heavy blurred olive/sage outer cutout halo wrapping the entire silhouette (helmet brim, "
                "shoulder/backpack, knees, ground hand, boots)."
            ),
            "repair": (
                "Completely remove the un-inked khaki-tan wedge protruding behind the left boot heel ([730,738,815,822]) so clean "
                "flat #DDE2E5 shows through cleanly, eliminate the entire blurred olive/sage outer halo around every edge, and sharpen "
                "the outer dark ink contour cleanly to match Reference 2's crisp BTIMELINE2D. line weight. Keep pose, face, helmet, uniform, "
                "hands, and boots 100% locked."
            ),
        },
        {
            "crop_id": "chibi_character_pose_reference_sheet__p06_front",
            "defect": (
                "Three compounded defects on #DDE2E5: (1) a phantom third brown rounded shoe/boot nub protruding downward beneath "
                "the bottom-left corner of the white red-cross medkit ([237,690,309,750]); (2) an unkeyed muted sage-green interior pocket "
                "trapped inside the medkit handle arch beneath her gripping fingers ([307,553,370,583]); (3) a heavy blurred olive/sage outer contour halo."
            ),
            "repair": (
                "Completely erase the phantom brown shoe nub hanging under the bottom-left corner of the medkit ([237,690,309,750]) onto flat #DDE2E5, "
                "cleanly fill the medkit handle interior opening ([307,553,370,583]) with exact flat #DDE2E5, and remove the entire blurred olive/sage outer "
                "halo so crisp dark ink outlines meet #DDE2E5 cleanly (matching Reference 2). Keep her real two legs/boots, nurse cap, apron, face, pose, "
                "and medkit red cross 100% locked."
            ),
        },
        {
            "crop_id": "chibi_character_pose_reference_sheet__p13_front",
            "defect": (
                "Four defects on #DDE2E5: (1) an extra weird beige/tan stump/glove blob stuck atop her viewer-right wrist above her splayed fingers "
                "([785,455,858,535]); (2) a mottled dark-grey/greenish painterly smudge/stain on her upper-right chest/collar/apron ([575,400,675,515]); "
                "(3) an outline-stripped faint pale smudge left of her hair ([375,300,410,326], below the clean outlined sweat drop); "
                "(4) a soft olive/sage outer contour halo."
            ),
            "repair": (
                "Remove the extra beige/tan stump on her right wrist ([785,455,858,535]) leaving only clean splayed fingers on flat #DDE2E5, "
                "clean the mottled grey/green stain off her chest/collar/apron ([575,400,675,515]) into smooth flat matching apron/shirt cel color, "
                "erase the faint outline-stripped smudge below the upper sweat drop ([375,300,410,326]) onto flat #DDE2E5 (keep the crisp outlined upper sweat drop "
                "and falling clipboard intact!), and eliminate the outer olive/sage halo cleanly to match Reference 2's crisp dark ink contour."
            ),
        },
    ],
    "wave_02": [
        {
            "crop_id": "chibi_character_pose_reference_sheet__p03_back",
            "defect": (
                "A prominent blurred grey/olive-sage outer cutout halo hugs the spiky white hair tips, concave hair notches, "
                "pointing hand, coat, and boots against #F2EDE4 cream, with soft washed sepia outer linework."
            ),
            "repair": (
                "Remove the entire blurred grey/olive-sage outer halo around the spiky white hair, body, hands, and boots cleanly onto exact flat solid #F2EDE4. "
                "Keep crisp, continuous, uniform dark-brown/charcoal closed outer ink outlines around EVERY white hair spike tip (ZERO chewed/missing outlines, "
                "ZERO floating ink dots!). Keep exact back-view pose, suit, white hair shape, pointing hand, and boots 100% locked."
            ),
        },
        {
            "crop_id": "chibi_character_pose_reference_sheet__p03_front",
            "defect": (
                "A noticeable olive/sage-green outer halo and residue wrap the spiky white hair tips and concave notches, pointing hand, "
                "raised fist, suit, and boots against #F2EDE4 cream (plus sage residue tucked near arm/ear)."
            ),
            "repair": (
                "Completely remove the entire olive/sage-green outer halo and any trapped sage residue behind the raised arm/ear and between shoes cleanly onto exact flat solid #F2EDE4. "
                "Keep crisp, continuous, uniform dark-brown/charcoal closed outer ink outlines around EVERY white hair spike tip (ZERO chewed/broken hair outlines, "
                "ZERO floating dots!). Keep exact face, mustache, expression, suit, hands, pose, and boots 100% locked."
            ),
        },
        {
            "crop_id": "chibi_character_pose_reference_sheet__p09_front",
            "defect": (
                "Three defects on #F2EDE4 cream: (1) unkeyed sage/grey enclosed pocket behind right ear/neck above raised shoulder ([416,370,438,396]); "
                "(2) unkeyed sage sliver/gap between lower pant legs and shoes ([517,754,538,874]); "
                "(3) prominent greenish-olive outer halo wrapping the spiky white hair contour and suit/boots."
            ),
            "repair": (
                "Fill both enclosed pockets ([416,370,438,396] behind ear/neck and [517,754,538,874] between lower legs/shoes) cleanly with exact flat solid #F2EDE4, "
                "and remove the entire greenish-olive outer halo around the spiky white hair, suit, and boots onto exact flat #F2EDE4 with crisp, continuous, closed dark ink outlines "
                "around every white hair spike (ZERO chewed hair tips, ZERO floating crumbs!). Keep pose, face, suit, hands, and boots 100% locked."
            ),
        },
        {
            "crop_id": "gemini_6cdf44fbd5683c6d__r2_c01",
            "use_stage1_raw_ref2": True,
            "defect": (
                "Chroma-keying punched out 57.4% of the billowing grey-white steam locomotive smoke plume above the smokestack and left cab "
                "([308,185,685,335]), shattering the smoke and pale left trailing tail into disconnected fragments and losing its continuous soft outline against #8FA89B."
            ),
            "repair": (
                "Using Reference 2 (the untouched Stage 1 raw sheet panel showing the COMPLETE intact billowing smoke plume) as the exact geometry guide, "
                "restore the FULL continuous billowing grey-white smoke plume emerging from the smokestack—including the ENTIRE pale trailing left smoke tail extending "
                "above the brass dome and cab (x=308..685) with its smooth soft curly dark outline and light grey shaded underside intact against exact flat solid #8FA89B. "
                "STRICTLY LOCK 100% of the locomotive body, cab, brass domes, bell, headlamp, wheels, connecting rods, and cowcatcher byte-faithful to Reference 1."
            ),
        },
    ],
}


def make_stage1_raw_crop(crop_id: str, pad: int = 40) -> Path:
    meta = json.loads((STAGE3_META_DIR / f"{crop_id}.json").read_text(encoding="utf-8"))
    slug = meta["sheet_slug"]
    sx0, sy0, sx1, sy1 = [int(v) for v in meta["slot_bbox_in_sheet"]]
    dst = INPUTS_DIR / f"{crop_id}_stage1_raw.png"
    dst.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(STAGE1_DIR / f"{slug}.png") as im:
        rgb = im.convert("RGB")
        sw, sh = rgb.size
        crop = rgb.crop((max(0, sx0 - pad), max(0, sy0 - pad), min(sw, sx1 + pad), min(sh, sy1 + pad)))
        crop.save(dst, format="PNG", pnginfo=None)
    return dst


def build_prompt(ref1_cid: str, ref2_label: str, bg_hex: str, bg_name: str, defect: str, repair: str, is_smoke: bool = False) -> str:
    if is_smoke:
        ref2_line = (
            f"Reference 2 ({ref2_label}) is the untouched original raw drawing showing the COMPLETE intact smoke plume shape; "
            f"copy ONLY the intact smoke plume silhouette, pale left tail, shading, and curly outline from Reference 2 onto Reference 1."
        )
    else:
        ref2_line = (
            f"Reference 2 ({ref2_label}) is provided ONLY as a clean BTIMELINE2D. style/consistency reference for crisp dark ink line weight, "
            f"flat cel shading, and zero-halo contour edges."
        )
    return (
        f"Make a STRICTLY LOCALIZED edit-in-place to Reference 1 ({ref1_cid}). "
        f"Reference 1 is the EXACT hard lock on pose, composition, framing, proportions, face, outfit, props, and colors. "
        f"{ref2_line}\n\n"
        f"EXACT DEFECT TO FIX: {defect}\n"
        f"REQUIRED SURGICAL REPAIR: {repair}\n\n"
        f"STRICT LOCKS (DO NOT CHANGE OUTSIDE THE REPAIR ZONE): "
        f"- Background: Exact flat solid matte {bg_name} ({bg_hex}) with ZERO gradients, ZERO textures, ZERO drop shadows, ZERO ground ovals, ZERO halos, and ZERO specks. "
        f"- Style lock: Crisp uniform dark-brown/charcoal ink outlines, flat muted historical cel colors, zero glossy 3D shading, zero painterly blur, zero jagged aliasing. "
        f"- Framing lock: Keep exact same scale, centering, and generous clean margin on all four sides as Reference 1."
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--extra-wave3", type=str, default="", help="Comma-separated crop_ids that failed Step 1")
    args = parser.parse_args()

    golden = json.loads(GOLDEN_ANCHORS_PATH.read_text(encoding="utf-8"))["anchors"]
    anchor_char_p = Path(golden["anchor_character"]["crop_path"])
    TIER3_DIR.mkdir(parents=True, exist_ok=True)
    INPUTS_DIR.mkdir(parents=True, exist_ok=True)

    for wname, specs in WAVE_SPECS.items():
        wdir = TIER3_DIR / wname
        wdir.mkdir(parents=True, exist_ok=True)
        items = []
        for sp in specs:
            cid = sp["crop_id"]
            meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
            bg_hex = meta["bg_hex"]
            bg_name = meta.get("bg_color_name", f"flat solid {bg_hex} background")
            ref1_p = FINAL_DIR / f"{cid}.png"
            if sp.get("use_stage1_raw_ref2"):
                ref2_p = make_stage1_raw_crop(cid, pad=40)
                ref2_lbl = f"stage1_raw_slot:{cid}"
                is_smoke = True
            else:
                ref2_p = anchor_char_p
                ref2_lbl = "golden_anchor_character:gemini_bbc13d7d17b2f321__r1_c08"
                is_smoke = False
            prompt = build_prompt(cid, ref2_lbl, bg_hex, bg_name, sp["defect"], sp["repair"], is_smoke=is_smoke)
            items.append({
                "crop_id": cid,
                "sheet_type": meta["sheet_type"],
                "bg_hex": bg_hex,
                "bg_color_name": bg_name,
                "anchored_bottom": bool(meta.get("anchored_bottom", False)),
                "preserve_framing": True,
                "ref1_path": str(ref1_p),
                "ref2_path": str(ref2_p),
                "ref2_label": ref2_lbl,
                "exact_defect_location": sp["defect"],
                "exact_fix_plan": sp["repair"],
                "prompt": prompt,
                "output_target": str(wdir / f"{cid}_r1_raw.png"),
            })
        out_json = TIER3_DIR / f"{wname}_prompts.json"
        write_json_atomic(out_json, {"wave": wname, "generated_at": now_iso(), "count": len(items), "items": items})
        print(f"[T3 PREP] Wrote {out_json.name} ({len(items)} crops)")

    if args.extra_wave3.strip():
        w3_ids = [x.strip() for x in args.extra_wave3.split(",") if x.strip()]
        triage = json.loads((PHASE7_DIR / "audit" / "phase2_micro_triage.json").read_text(encoding="utf-8"))
        by_id = {it["crop_id"]: it for it in triage["items"]}
        wdir = TIER3_DIR / "wave_03"
        wdir.mkdir(parents=True, exist_ok=True)
        items = []
        for cid in w3_ids:
            meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
            bg_hex = meta["bg_hex"]
            bg_name = meta.get("bg_color_name", f"flat solid {bg_hex} background")
            t_it = by_id[cid]
            defect = t_it.get("escalation_reason") or t_it.get("pixel_evidence")
            repair = t_it.get("fix_spec") or f"Remove contour halo / defect cleanly onto flat exact {bg_hex} with crisp smooth dark ink matching Reference 2."
            prompt = build_prompt(cid, "golden_anchor_character:gemini_bbc13d7d17b2f321__r1_c08", bg_hex, bg_name, defect, repair)
            items.append({
                "crop_id": cid,
                "sheet_type": meta["sheet_type"],
                "bg_hex": bg_hex,
                "bg_color_name": bg_name,
                "anchored_bottom": bool(meta.get("anchored_bottom", False)),
                "preserve_framing": True,
                "ref1_path": str(FINAL_DIR / f"{cid}.png"),
                "ref2_path": str(anchor_char_p),
                "ref2_label": "golden_anchor_character:gemini_bbc13d7d17b2f321__r1_c08",
                "exact_defect_location": defect,
                "exact_fix_plan": repair,
                "prompt": prompt,
                "output_target": str(wdir / f"{cid}_r1_raw.png"),
            })
        out_json = TIER3_DIR / "wave_03_prompts.json"
        write_json_atomic(out_json, {"wave": "wave_03", "generated_at": now_iso(), "count": len(items), "items": items})
        print(f"[T3 PREP] Wrote {out_json.name} ({len(items)} fallback crops)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

