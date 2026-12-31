"""Generate persisted Tier 3 Nano Banana wave prompt manifests (waves of 6) before invoking image-generator.

Uses Python 3.12+ stdlib + Pillow (zero OpenCV). NEVER modifies raw sheets, stage3_processed/,
or lora_dataset_final/.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from phase6_verify_helpers import (
    GOLDEN_ANCHORS_PATH,
    NORMALIZED_DIR,
    PHASE6_DIR,
    STAGE3_META_DIR,
    STAGE3_PNG_DIR,
    hex_to_rgb,
    load_state,
    load_triage_plan,
    now_iso,
)
from prepare_stage5_batches import write_json_atomic

TIER3_DIR = PHASE6_DIR / "tier3_nanobanana"
INPUTS_DIR = TIER3_DIR / "inputs"

# Crops that benefit from a pre-padded exact-hex canvas so Nano Banana has room to fix near-edge elements.
PRE_PAD_IDS = {
    "gemini_ef14f8f85336b9a7__r2_c01",
    "gemini_5a28daa499a692d8__r1_c02",
    "gemini_5a28daa499a692d8__r2_c02",
}


# Promoted Tier 2->3 crops whose Tier 2 normalized/ PNG already restored clipped/sweat-drop/ground-shadow geometry.
USE_NORMALIZED_REF1_IDS = {
    "gemini_50787af514e8d87b__p01_front",
    "gemini_50787af514e8d87b__p12_back",
    "gemini_86a4902bf674d565__p11_back",
    "gemini_9a6fa7b886a98b27__p12_front",
    "gemini_cc01e918ff3a3cea__p14_front",
    # Fallback if any Step 1 surgical crop fails Verifier B:
    "gemini_cc01e918ff3a3cea__p01_back",
    "gemini_e7daf5490388711f__r1_c02",
    "gemini_d795b56b9988ce89__p07_back",
    "gemini_bead73d88f86a989__r1_c05",
    "gemini_86a4902bf674d565__p12_back",
}

# Exact character-consistency overrides for specific crops.
CUSTOM_REPAIR_NOTES: dict[str, tuple[str, str]] = {
    "gemini_9a6fa7b886a98b27__p07_front": (
        "Asymmetric forearm armor baked into the raw sheet: anatomical right forearm (viewer's left, holding the spear) "
        "wears a brown leather bracer while anatomical left forearm (viewer's right) wears a bronze metal bracer. Also subtle outer contour halo.",
        "Recolor/restyle ONLY the anatomical right brown leather bracer (viewer's left, holding the spear) to match the bronze metal bracer "
        "on the anatomical left forearm (viewer's right), matching the matching bronze metal bracers visible on gemini_9a6fa7b886a98b27__p07_back. "
        "Also clean any subtle dark outer contour halo so crisp dark ink meets flat solid #8FA89B cleanly.",
    ),
}

# Crops where framing/scale should remain locked during normalization (spot-fixes & halo cleans).
PRESERVE_FRAMING_IDS = {
    "gemini_50787af514e8d87b__p01_front",
    "gemini_50787af514e8d87b__p12_back",
    "gemini_50787af514e8d87b__p14_front",
    "gemini_86a4902bf674d565__p01_front",
    "gemini_86a4902bf674d565__p04_back",
    "gemini_86a4902bf674d565__p11_back",
    "gemini_8f4343d74b5b861f__p04_back",
    "gemini_9a6fa7b886a98b27__p12_front",
    "gemini_9a6fa7b886a98b27__p12_back",
    "gemini_9a6fa7b886a98b27__p07_front",
    "gemini_9a6fa7b886a98b27__p09_back",
    "gemini_c7b1f407ee2b7804__p03_front",
    "gemini_c7b1f407ee2b7804__p13_front",
    "gemini_c7b1f407ee2b7804__p14_back",
    "gemini_cc01e918ff3a3cea__p14_front",
    "gemini_d795b56b9988ce89__p03_back",
    "gemini_d795b56b9988ce89__p08_front",
    "gemini_d795b56b9988ce89__p13_back",
    "gemini_d8a2f5941d789d68__r2_c03",
    "gemini_ef14f8f85336b9a7__r1_c01",
    "gemini_ef14f8f85336b9a7__r2_c02",
}


def make_prepadded_input(crop_id: str, bg_hex: str, margin: int = 96, anchored_bottom: bool = False) -> Path:
    src = STAGE3_PNG_DIR / f"{crop_id}.png"
    dst = INPUTS_DIR / f"{crop_id}_padded.png"
    dst.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        rgb = im.convert("RGB")
        w, h = rgb.size
        pad_bot = 0 if anchored_bottom else margin
        canvas = Image.new("RGB", (w + 2 * margin, h + margin + pad_bot), hex_to_rgb(bg_hex))
        canvas.paste(rgb, (margin, margin))
        canvas.save(dst, format="PNG", pnginfo=None)
    return dst


def pick_ref2(crop_id: str, sheet_type: str, golden: dict[str, Any], state: dict[str, Any]) -> tuple[Path, str]:
    # Prefer clean locked sibling crop of same character first.
    cand = None
    if crop_id.endswith("_front"):
        cand = crop_id[:-6] + "_back"
    elif crop_id.endswith("_back"):
        cand = crop_id[:-5] + "_front"
    if cand:
        if cand in state["crops"] and state["crops"][cand]["status"] == "LOCKED_PASS" and (NORMALIZED_DIR / f"{cand}.png").is_file():
            return NORMALIZED_DIR / f"{cand}.png", f"locked_clean_sibling:{cand}"
        if cand not in state["crops"] and (STAGE3_PNG_DIR / f"{cand}.png").is_file():
            return STAGE3_PNG_DIR / f"{cand}.png", f"spotless_stage3_sibling:{cand}"

    if sheet_type == "grid_3x2_framing":
        return Path(golden["anchor_framing"]["crop_path"]), "golden_anchor_framing"
    if sheet_type == "env_2x2_painted":
        return Path(golden["anchor_environment"]["crop_path"]), "golden_anchor_environment"
    return Path(golden["anchor_character"]["crop_path"]), "golden_anchor_character"


def build_prompt(it: dict[str, Any], ref2_label: str, state_entry: dict[str, Any]) -> tuple[str, str, str]:
    cid = it["crop_id"]
    bg_hex = it["bg_hex"]
    bg_name = it["bg_color_name"]

    # Prefer latest verifier failure instructions for promoted Tier 2->3 crops (NEVER stale Stage 1 re-extract text).
    if cid in CUSTOM_REPAIR_NOTES:
        loc, fix = CUSTOM_REPAIR_NOTES[cid]
    elif state_entry.get("status") == "PROMOTED_TIER3" and state_entry.get("verify_history"):
        last_fail = next(
            (h for h in reversed(state_entry["verify_history"]) if h.get("status") == "FAIL"),
            None,
        )
        if last_fail and (last_fail.get("error_summary") or last_fail.get("strict_instructions")):
            loc = last_fail.get("error_summary") or it["exact_defect_location"]
            fix = last_fail.get("strict_instructions") or it["exact_fix_plan"]
        else:
            loc, fix = it["exact_defect_location"], it["exact_fix_plan"]
    else:
        loc, fix = it["exact_defect_location"], it["exact_fix_plan"]

    is_framing = it["sheet_type"] == "grid_3x2_framing"
    framing_note = (
        "Keep the torso cropped cleanly flush to the bottom canvas edge, identical to Reference 1."
        if is_framing
        else "Keep generous clean margin around the entire subject on all four sides, identical to Reference 1."
    )
    if cid == "gemini_ef14f8f85336b9a7__r2_c01":
        framing_note = (
            "Keep the apron/dress waist cropped cleanly at the bottom frame edge, while raising or slightly curling "
            "her lowered anatomical left hand upward so all fingertips remain intact with crisp dark ink outlines inside the frame."
        )

    prompt = (
        f"Make a STRICTLY LOCALIZED edit-in-place to Reference 1 ({cid}). "
        f"Reference 1 is the EXACT hard lock on pose, composition, framing, proportions, face, outfit, props, and colors. "
        f"Reference 2 ({ref2_label}) is provided ONLY as a clean style/consistency reference for line weight, flat cel shading, and character design. "
        f"\n\nEXACT DEFECT TO FIX: {loc} "
        f"\nREQUIRED SURGICAL REPAIR: {fix} "
        f"\n\nSTRICT LOCKS (DO NOT CHANGE OUTSIDE THE REPAIR ZONE): "
        f"- Background: Preserve the EXACT flat solid matte {bg_name} ({bg_hex}) with ZERO gradients, ZERO textures, ZERO drop shadows, ZERO ground ovals, ZERO halos, and ZERO specks. "
        f"- Style lock: Match exact uniform dark-brown/black ink outline thickness, noseless dot-eye geometry (where eyes are visible), flat muted historical cel colors, zero glossy 3D shading, zero realistic noses, and zero painterly texture. "
        f"- Identity & region lock: Keep character identity, head shape, facial expression, hair, clothing colors/patterns, pose, hands, and all other props 100% unchanged outside the exact repair zone. "
        f"- {framing_note}"
    )
    return prompt, loc, fix


def main() -> int:
    import argparse
    parser = argparse.ArgumentParser(description="Prepare persisted Tier 3 Nano Banana wave manifests.")
    parser.add_argument("--start-wave", type=int, default=3, help="Starting wave number (keeps completed earlier waves).")
    parser.add_argument("--wave-size", type=int, default=5, help="Number of crops per wave.")
    args = parser.parse_args()

    TIER3_DIR.mkdir(parents=True, exist_ok=True)
    plan = load_triage_plan()
    state = load_state()
    golden = json.loads(GOLDEN_ANCHORS_PATH.read_text(encoding="utf-8"))["anchors"]

    t3_items = [
        it for it in plan["items"]
        if state["crops"][it["crop_id"]]["tier"] == "TIER3_NANO_BANANA"
        and state["crops"][it["crop_id"]]["status"] in ("PENDING", "PROMOTED_TIER3")
    ]
    wave_size = max(1, args.wave_size)
    num_waves = math.ceil(len(t3_items) / wave_size)

    # Clear only old unused manifests at or above start_wave before regenerating.
    for old_wp in TIER3_DIR.glob("wave_*_prompts.json"):
        try:
            wn = int(old_wp.name.split("_")[1])
            if wn >= args.start_wave:
                old_wp.unlink()
        except Exception:
            pass

    for w_idx in range(num_waves):
        w_num = args.start_wave + w_idx
        chunk = t3_items[w_idx * wave_size : (w_idx + 1) * wave_size]
        entries: list[dict[str, Any]] = []
        for it in chunk:
            cid = it["crop_id"]
            st_entry = state["crops"][cid]
            meta = json.loads((STAGE3_META_DIR / f"{cid}.json").read_text(encoding="utf-8"))
            anchored_bottom = bool(meta.get("anchored_bottom", False))
            if cid in PRE_PAD_IDS:
                ref1 = make_prepadded_input(cid, it["bg_hex"], margin=96, anchored_bottom=anchored_bottom)
            elif cid in USE_NORMALIZED_REF1_IDS and (NORMALIZED_DIR / f"{cid}.png").is_file():
                ref1 = NORMALIZED_DIR / f"{cid}.png"
            else:
                ref1 = STAGE3_PNG_DIR / f"{cid}.png"
            ref2, ref2_lbl = pick_ref2(cid, it["sheet_type"], golden, state)
            prompt_txt, loc_txt, fix_txt = build_prompt(it, ref2_lbl, st_entry)
            entries.append(
                {
                    "crop_id": cid,
                    "batch_id": it["batch_id"],
                    "sheet_type": it["sheet_type"],
                    "status_at_prep": st_entry["status"],
                    "bg_hex": it["bg_hex"],
                    "anchored_bottom": anchored_bottom,
                    "preserve_framing": cid in PRESERVE_FRAMING_IDS,
                    "ref1_path": str(ref1),
                    "ref2_path": str(ref2),
                    "ref2_label": ref2_lbl,
                    "exact_defect_location": loc_txt,
                    "exact_fix_plan": fix_txt,
                    "prompt": prompt_txt,
                    "output_target": str(TIER3_DIR / f"wave_{w_num:02d}" / f"{cid}_r1_raw.jpg"),
                }
            )
        wp = TIER3_DIR / f"wave_{w_num:02d}_prompts.json"
        write_json_atomic(wp, {"wave": f"wave_{w_num:02d}", "generated_at": now_iso(), "count": len(entries), "items": entries})
        print(f"Wrote {wp} ({len(entries)} crops)")

    print(f"[TIER3 PREP OK] {len(t3_items)} pending crops partitioned into {num_waves} wave(s) starting at wave_{args.start_wave:02d}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
