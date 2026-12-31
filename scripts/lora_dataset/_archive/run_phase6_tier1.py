"""Phase 6 Tier 1: Deterministic exact-hex removal of detached stray islands on flat solid backdrops.

Uses Python 3.12+ stdlib + Pillow + numpy + scipy-free pure BFS connected components (zero OpenCV).
Leaves 100% of main subject pixels byte-identical.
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
    PHASE6_DIR,
    STAGE3_PNG_DIR,
    hex_to_rgb,
    load_state,
    load_triage_plan,
    now_iso,
    render_4panel_strip,
    save_clean_rgb_png_pil,
    save_state,
)
from prepare_stage5_batches import write_json_atomic

TIER1_DIR = PHASE6_DIR / "tier1_hex"


def connected_components_8(mask: np.ndarray) -> tuple[np.ndarray, list[dict[str, int]]]:
    h, w = mask.shape
    labels = np.zeros((h, w), dtype=np.int32)
    comps: list[dict[str, int]] = []
    cur = 0
    ys, xs = np.where(mask)
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if labels[sy, sx] != 0:
            continue
        cur += 1
        q = deque([(sy, sx)])
        labels[sy, sx] = cur
        area = 0
        x0 = x1 = sx
        y0 = y1 = sy
        while q:
            y, x = q.popleft()
            area += 1
            if x < x0:
                x0 = x
            if x > x1:
                x1 = x
            if y < y0:
                y0 = y
            if y > y1:
                y1 = y
            for ny in range(max(0, y - 1), min(h, y + 2)):
                for nx in range(max(0, x - 1), min(w, x + 2)):
                    if mask[ny, nx] and labels[ny, nx] == 0:
                        labels[ny, nx] = cur
                        q.append((ny, nx))
        comps.append({"label": cur, "area": area, "x0": x0, "y0": y0, "x1": x1, "y1": y1})
    return labels, comps


def clean_detached_islands(arr: np.ndarray, bg_rgb: tuple[int, int, int], tol: int = 4) -> tuple[np.ndarray, dict[str, Any]]:
    h, w, _ = arr.shape
    bg = np.asarray(bg_rgb, dtype=np.int16)
    diff = np.max(np.abs(arr.astype(np.int16) - bg[None, None, :]), axis=2)
    fg = diff > tol
    labels, comps = connected_components_8(fg)
    if not comps:
        raise RuntimeError("No foreground components found!")

    # Keep the largest component (main subject) completely untouched.
    main_comp = max(comps, key=lambda c: c["area"])
    main_lbl = main_comp["label"]
    main_area = main_comp["area"]
    main_mask = labels == main_lbl

    # Compute a 4px safety dilation around main subject so we NEVER touch its anti-aliased edge.
    protected = main_mask.copy()
    for _ in range(4):
        p = protected.copy()
        p[1:, :] |= protected[:-1, :]
        p[:-1, :] |= protected[1:, :]
        p[:, 1:] |= protected[:, :-1]
        p[:, :-1] |= protected[:, 1:]
        protected = p

    erase_mask = np.zeros((h, w), dtype=bool)
    removed: list[dict[str, int]] = []
    kept: list[dict[str, int]] = []

    for c in comps:
        if c["label"] == main_lbl:
            continue
        cm = labels == c["label"]
        touches_protected = bool(np.any(cm & protected))
        if c["area"] < 0.03 * main_area and not touches_protected:
            erase_mask |= cm
            removed.append(c)
        else:
            kept.append(c)

    if not np.any(erase_mask):
        return arr.copy(), {"removed_count": 0, "removed_pixels": 0, "kept_other": len(kept), "main_area": main_area}

    # Expand erase mask by 1px to catch soft AA pixels around the detached island (still respecting protected).
    exp = erase_mask.copy()
    exp[1:, :] |= erase_mask[:-1, :]
    exp[:-1, :] |= erase_mask[1:, :]
    exp[:, 1:] |= erase_mask[:, :-1]
    exp[:, :-1] |= erase_mask[:, 1:]
    exp &= ~protected

    out = arr.copy()
    out[exp] = np.asarray(bg_rgb, dtype=np.uint8)

    # Assert main subject pixels are 100% byte-identical.
    assert np.array_equal(out[main_mask], arr[main_mask]), "Main subject pixels modified!"
    return out, {
        "main_area": main_area,
        "removed_count": len(removed),
        "removed_pixels": int(exp.sum()),
        "removed_islands": removed,
        "kept_other_count": len(kept),
    }


def main() -> int:
    TIER1_DIR.mkdir(parents=True, exist_ok=True)
    plan = load_triage_plan()
    state = load_state()

    tier1_items = [it for it in plan["items"] if it["bucket"] == "TIER1_DETERMINISTIC_HEX"]
    print(f"=== Phase 6 Tier 1: Deterministic Exact-Hex Cleanup ({len(tier1_items)} crops) ===")

    manifest_rows: list[dict[str, Any]] = []
    for it in tier1_items:
        cid = it["crop_id"]
        if state["crops"][cid]["status"] == "LOCKED_PASS":
            print(f"  [SKIP LOCKED] {cid}")
            continue
        bg_hex = it["bg_hex"]
        bg_rgb = hex_to_rgb(bg_hex)
        src_path = STAGE3_PNG_DIR / f"{cid}.png"
        with Image.open(src_path) as im:
            arr = np.asarray(im.convert("RGB"), dtype=np.uint8)

        cleaned, stats = clean_detached_islands(arr, bg_rgb, tol=4)
        out_path = NORMALIZED_DIR / f"{cid}.png"
        save_clean_rgb_png_pil(out_path, cleaned)
        strip_path, obj = render_4panel_strip(cid, "TIER1", 1, after_path=out_path)

        print(
            f"  [TIER1 OK] {cid}: removed={stats['removed_count']} island(s) ({stats['removed_pixels']} px) | "
            f"obj_pass={obj['passed']} diff={obj['diff_pct_gt6']:.3f}% -> {strip_path.name}"
        )
        assert stats["removed_count"] >= 1, f"Expected >= 1 detached island removed on {cid}!"
        assert obj["passed"], f"Objective checks failed for {cid}: {obj}"

        state["crops"][cid]["attempts"] = 1
        state["crops"][cid]["objective_checks"] = obj
        state["crops"][cid]["updated_at"] = now_iso()

        manifest_rows.append(
            {
                "crop_id": cid,
                "bg_hex": bg_hex,
                "before_path": str(src_path),
                "after_path": str(out_path),
                "strip_path": str(strip_path),
                "stats": stats,
                "objective_checks": obj,
            }
        )

    save_state(state)
    write_json_atomic(TIER1_DIR / "tier1_manifest.json", {"generated_at": now_iso(), "items": manifest_rows})
    print(f"[TIER1 COMPLETE] {len(manifest_rows)} crops processed -> {TIER1_DIR / 'tier1_manifest.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
