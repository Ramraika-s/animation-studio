"""Shared verification, 4-panel strip rendering, state ledger, and escalation packet helpers for Phase 6.

Uses Python 3.12+ stdlib + Pillow + numpy only (zero OpenCV).
NEVER modifies raw sheets, stage3_processed/, or lora_dataset_final/.
"""

from __future__ import annotations

import json
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageDraw, ImageFont

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from prepare_stage5_batches import scan_png_forbidden_chunks, write_json_atomic

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
WORK_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work"
STAGE3_PNG_DIR = WORK_DIR / "stage3_processed"
STAGE3_META_DIR = WORK_DIR / "stage3_meta"
FINAL_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_final"

PHASE6_DIR = WORK_DIR / "phase6_defect_fixes"
TRIAGE_PLAN_PATH = PHASE6_DIR / "triage" / "triage_plan.json"
GOLDEN_ANCHORS_PATH = PHASE6_DIR / "triage" / "golden_anchors.json"
NORMALIZED_DIR = PHASE6_DIR / "normalized"
VERIFY_STRIPS_DIR = PHASE6_DIR / "verify_strips"
ESCALATIONS_DIR = PHASE6_DIR / "escalations"
STATE_PATH = PHASE6_DIR / "state.json"


def hex_to_rgb(hex_code: str) -> tuple[int, int, int]:
    h = hex_code.strip().lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def load_font(size: int, bold: bool = False) -> ImageFont.ImageFont:
    candidates = (
        [
            "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Bold.ttf",
            "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Regular.ttf",
            "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    )
    for fp in candidates:
        if Path(fp).is_file():
            try:
                return ImageFont.truetype(fp, size=size)
            except OSError:
                pass
    return ImageFont.load_default()


def save_clean_rgb_png_pil(path: Path, arr: np.ndarray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".png.tmp")
    Image.fromarray(np.ascontiguousarray(arr, dtype=np.uint8), mode="RGB").save(
        tmp, format="PNG", pnginfo=None, compress_level=6
    )
    tmp.replace(path)


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def load_triage_plan() -> dict[str, Any]:
    return json.loads(TRIAGE_PLAN_PATH.read_text(encoding="utf-8"))


def load_triage_by_id() -> dict[str, dict[str, Any]]:
    plan = load_triage_plan()
    return {it["crop_id"]: it for it in plan["items"]}


def load_golden_anchor_path(sheet_type: str) -> Path:
    golden = json.loads(GOLDEN_ANCHORS_PATH.read_text(encoding="utf-8"))["anchors"]
    if sheet_type == "grid_3x2_framing":
        return Path(golden["anchor_framing"]["crop_path"])
    if sheet_type == "env_2x2_painted":
        return Path(golden["anchor_environment"]["crop_path"])
    return Path(golden["anchor_character"]["crop_path"])


def load_state() -> dict[str, Any]:
    if STATE_PATH.is_file():
        return json.loads(STATE_PATH.read_text(encoding="utf-8"))
    plan = load_triage_plan()
    crops: dict[str, Any] = {}
    for it in plan["items"]:
        cid = it["crop_id"]
        crops[cid] = {
            "crop_id": cid,
            "original_bucket": it["bucket"],
            "tier": it["bucket"],
            "status": "NO_ACTION" if it["bucket"] == "NO_ACTION" else "PENDING",
            "attempts": 0,
            "rounds_used": 0,
            "caption_sync_needed": False,
            "caption_synced": False,
            "objective_checks": {},
            "verify_history": [],
            "updated_at": now_iso(),
        }
    state = {"created_at": now_iso(), "updated_at": now_iso(), "crops": crops}
    write_json_atomic(STATE_PATH, state)
    return state


def save_state(state: dict[str, Any]) -> None:
    state["updated_at"] = now_iso()
    write_json_atomic(STATE_PATH, state)


def run_objective_checks(
    crop_id: str,
    after_path: Path | None = None,
) -> dict[str, Any]:
    meta = json.loads((STAGE3_META_DIR / f"{crop_id}.json").read_text(encoding="utf-8"))
    before_path = STAGE3_PNG_DIR / f"{crop_id}.png"
    after_p = after_path or (NORMALIZED_DIR / f"{crop_id}.png")
    exp_w = int(meta["output_width"])
    exp_h = int(meta["output_height"])
    bg_hex = meta.get("bg_hex")
    anchored_bottom = bool(meta.get("anchored_bottom", False))

    chunks = scan_png_forbidden_chunks(after_p)
    with Image.open(after_p) as im_a:
        info_keys = sorted(k for k in im_a.info.keys() if k != "dpi")
        w, h = im_a.size
        after_arr = np.asarray(im_a.convert("RGB"), dtype=np.uint8)
    with Image.open(before_path) as im_b:
        before_arr = np.asarray(im_b.convert("RGB"), dtype=np.uint8)

    res_ok = (w == exp_w and h == exp_h)
    border_ok = True
    max_border_diff = 0
    if bg_hex and meta.get("sheet_type") != "env_2x2_painted":
        target = np.asarray(hex_to_rgb(bg_hex), dtype=np.int16)
        strips = [
            after_arr[:3, :, :],
            after_arr[:, :3, :],
            after_arr[:, -3:, :],
        ]
        if not anchored_bottom:
            strips.append(after_arr[-3:, :, :])
        diffs = [int(np.max(np.abs(s.astype(np.int16) - target[None, None, :]))) for s in strips]
        max_border_diff = max(diffs)
        border_ok = max_border_diff <= 2

    if res_ok and before_arr.shape == after_arr.shape:
        delta = np.max(np.abs(after_arr.astype(np.int16) - before_arr.astype(np.int16)), axis=2)
        diff_pct = round(100.0 * float((delta > 6).mean()), 3)
        exact_diff_pct = round(100.0 * float((delta > 0).mean()), 3)
    else:
        diff_pct = -1.0
        exact_diff_pct = -1.0

    passed = res_ok and len(chunks) == 0 and len(info_keys) == 0 and border_ok
    return {
        "passed": passed,
        "resolution": f"{w}x{h}",
        "expected_resolution": f"{exp_w}x{exp_h}",
        "resolution_ok": res_ok,
        "forbidden_chunks": chunks,
        "pil_info_keys": info_keys,
        "bg_hex": bg_hex,
        "anchored_bottom": anchored_bottom,
        "max_border_diff": max_border_diff,
        "border_ok": border_ok,
        "diff_pct_gt6": diff_pct,
        "diff_pct_gt0": exact_diff_pct,
    }


def make_diff_heatmap(before_arr: np.ndarray, after_arr: np.ndarray, amp: float = 4.0) -> np.ndarray:
    """Create x4 amplified heatmap (dark slate background, bright warm glow on changed pixels)."""
    if before_arr.shape != after_arr.shape:
        out = np.full(after_arr.shape, (30, 10, 40), dtype=np.uint8)
        return out
    diff = np.abs(after_arr.astype(np.float32) - before_arr.astype(np.float32))
    mag = np.max(diff, axis=2)
    amp_mag = np.clip(mag * amp, 0.0, 255.0)
    norm = amp_mag / 255.0
    # Cool dark baseline -> cyan -> yellow -> red/magenta on stronger diffs.
    r = np.clip(18 + norm * 237.0, 0, 255)
    g = np.clip(22 + np.where(norm < 0.5, norm * 2.0 * 210.0, (1.0 - (norm - 0.5) * 2.0) * 190.0), 0, 255)
    b = np.clip(30 + np.where(norm < 0.25, norm * 4.0 * 180.0, np.maximum(0.0, 1.0 - norm) * 140.0), 0, 255)
    # Keep truly unchanged pixels subtle dark blue-grey so defects pop immediately.
    unchanged = mag == 0
    r[unchanged] = 16
    g[unchanged] = 19
    b[unchanged] = 26
    return np.stack([r, g, b], axis=2).astype(np.uint8)


def render_4panel_strip(
    crop_id: str,
    tier_label: str,
    round_num: int,
    after_path: Path | None = None,
    out_path: Path | None = None,
) -> tuple[Path, dict[str, Any]]:
    meta = json.loads((STAGE3_META_DIR / f"{crop_id}.json").read_text(encoding="utf-8"))
    before_path = STAGE3_PNG_DIR / f"{crop_id}.png"
    after_p = after_path or (NORMALIZED_DIR / f"{crop_id}.png")
    anchor_path = load_golden_anchor_path(meta["sheet_type"])
    obj = run_objective_checks(crop_id, after_p)

    with Image.open(before_path) as im_b:
        before_arr = np.asarray(im_b.convert("RGB"), dtype=np.uint8)
    with Image.open(after_p) as im_a:
        after_arr = np.asarray(im_a.convert("RGB"), dtype=np.uint8)
    with Image.open(anchor_path) as im_g:
        anchor_rgb = im_g.convert("RGB")

    diff_rgb = Image.fromarray(make_diff_heatmap(before_arr, after_arr, amp=4.0), mode="RGB")
    panels = [
        ("BEFORE (Stage 3)", Image.fromarray(before_arr, mode="RGB")),
        (f"AFTER ({tier_label} R{round_num})", Image.fromarray(after_arr, mode="RGB")),
        ("PIXEL DIFF (x4 amplified)", diff_rgb),
        (f"GOLDEN ANCHOR ({anchor_path.stem})", anchor_rgb),
    ]

    pw, ph = 512, 512
    pad = 14
    header_h = 58
    label_h = 28
    cw = pad + len(panels) * (pw + pad)
    ch = header_h + label_h + ph + pad

    canvas = Image.new("RGB", (cw, ch), (15, 17, 22))
    draw = ImageDraw.Draw(canvas)
    f_hdr = load_font(18, bold=True)
    f_lbl = load_font(14, bold=True)

    status_col = (56, 211, 108) if obj["passed"] else (248, 113, 113)
    hdr_txt = (
        f"{crop_id}  |  {tier_label}  |  R{round_num}  |  {obj['resolution']}  |  "
        f"CHUNKS={len(obj['forbidden_chunks'])}  |  BORDER={'OK' if obj['border_ok'] else 'FAIL('+str(obj['max_border_diff'])+')'}  |  "
        f"DIFF={obj['diff_pct_gt6']:.2f}%  |  BG={obj['bg_hex']}"
    )
    draw.rectangle([0, 0, cw, header_h - 4], fill=(24, 28, 36))
    draw.text((pad, 16), hdr_txt, fill=status_col, font=f_hdr)

    for i, (lbl, im) in enumerate(panels):
        x0 = pad + i * (pw + pad)
        y0 = header_h
        draw.text((x0, y0 + 5), lbl, fill=(215, 222, 232), font=f_lbl)
        draw.rectangle([x0 - 1, y0 + label_h - 1, x0 + pw, y0 + label_h + ph], fill=(8, 10, 14), outline=(60, 68, 84))
        thumb = im.copy()
        thumb.thumbnail((pw, ph), Image.Resampling.LANCZOS)
        ox = x0 + (pw - thumb.width) // 2
        oy = y0 + label_h + (ph - thumb.height) // 2
        canvas.paste(thumb, (ox, oy))

    strip_path = out_path or (VERIFY_STRIPS_DIR / f"{crop_id}_r{round_num}.jpg")
    strip_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = strip_path.with_suffix(".jpg.tmp")
    canvas.save(tmp, format="JPEG", quality=92, optimize=True)
    tmp.replace(strip_path)
    return strip_path, obj


def build_escalation_packet(
    crop_id: str,
    tier: str,
    attempt1_path: Path,
    attempt2_path: Path,
    verify_r1: dict[str, Any],
    verify_r2: dict[str, Any],
    triage_item: dict[str, Any],
) -> Path:
    pkt_dir = ESCALATIONS_DIR / crop_id
    pkt_dir.mkdir(parents=True, exist_ok=True)

    orig_src = STAGE3_PNG_DIR / f"{crop_id}.png"
    shutil.copyfile(orig_src, pkt_dir / "original.png")
    if attempt1_path.is_file():
        shutil.copyfile(attempt1_path, pkt_dir / "attempt_1.png")
    if attempt2_path.is_file():
        shutil.copyfile(attempt2_path, pkt_dir / "attempt_2.png")

    # Side-by-side comparison strip: original | attempt 1 | attempt 2 | anchor.
    anchor_path = load_golden_anchor_path(triage_item["sheet_type"])
    cols = [
        ("ORIGINAL (Stage 3)", orig_src),
        ("ATTEMPT 1", attempt1_path),
        ("ATTEMPT 2", attempt2_path),
        ("GOLDEN ANCHOR", anchor_path),
    ]
    pw, ph, pad, hdr_h, lbl_h = 460, 460, 12, 48, 26
    canvas = Image.new("RGB", (pad + len(cols) * (pw + pad), hdr_h + lbl_h + ph + pad), (24, 16, 18))
    draw = ImageDraw.Draw(canvas)
    f_hdr = load_font(18, bold=True)
    f_lbl = load_font(14, bold=True)
    draw.text((pad, 13), f"ESCALATION PACKET: {crop_id}  |  {tier}  |  FAILED AFTER 2 ATTEMPTS", fill=(252, 165, 165), font=f_hdr)
    for i, (lbl, p) in enumerate(cols):
        x0 = pad + i * (pw + pad)
        draw.text((x0, hdr_h + 4), lbl, fill=(235, 225, 225), font=f_lbl)
        if p.is_file():
            with Image.open(p) as im:
                rgb = im.convert("RGB")
                rgb.thumbnail((pw, ph), Image.Resampling.LANCZOS)
                ox = x0 + (pw - rgb.width) // 2
                oy = hdr_h + lbl_h + (ph - rgb.height) // 2
                canvas.paste(rgb, (ox, oy))
    canvas.save(pkt_dir / "comparison_strip.jpg", format="JPEG", quality=92)

    report_md = f"""# Human Escalation Packet — `{crop_id}`

- **Tier:** `{tier}`
- **Sheet type:** `{triage_item.get('sheet_type')}`
- **Background hex:** `{triage_item.get('bg_hex')}`
- **Source raw sheet:** `{triage_item.get('source_filename')}`
- **Original defect location:** {triage_item.get('exact_defect_location')}
- **Initial fix plan:** {triage_item.get('exact_fix_plan')}

## Verifier B (Attempt 1)
- **Status:** `{verify_r1.get('status')}`
- **Defect codes:** `{verify_r1.get('defect_codes')}`
- **Error summary:** {verify_r1.get('error_summary')}
- **Advisory:** {verify_r1.get('advisory')}
- **Strict instructions sent to Attempt 2:** {verify_r1.get('strict_instructions')}

## Verifier C (Attempt 2)
- **Status:** `{verify_r2.get('status')}`
- **Defect codes:** `{verify_r2.get('defect_codes')}`
- **Error summary:** {verify_r2.get('error_summary')}
- **Advisory:** {verify_r2.get('advisory')}
- **Recommended manual fix / re-prompt instructions:** {verify_r2.get('strict_instructions')}

## Files
- `original.png` — unmodified Stage 3 PNG
- `attempt_1.png` — normalized Attempt 1 output
- `attempt_2.png` — normalized Attempt 2 output
- `comparison_strip.jpg` — side-by-side comparison with Golden Style Anchor
"""
    (pkt_dir / "advisory_report.md").write_text(report_md, encoding="utf-8")
    return pkt_dir
