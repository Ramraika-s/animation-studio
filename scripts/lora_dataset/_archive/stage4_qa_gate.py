"""Stage 4: Automated visual QA gate, contact sheets, manual fix candidates, and hard stop."""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .compat import (
    delta_e_lab,
    load_image_preserve_alpha,
    load_rgb_image,
    rgb_to_cielab_float,
    verify_png_no_metadata,
    write_json,
)


def _load_font(size: int = 14) -> ImageFont.ImageFont:
    candidates = [
        "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/liberation-sans/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    ]
    for c in candidates:
        if Path(c).is_file():
            try:
                return ImageFont.truetype(c, size)
            except OSError:
                pass
    return ImageFont.load_default()


def _check_border_clipping(
    rgb: np.ndarray,
    bg_rgb: tuple[int, int, int],
    exempt_bottom: bool,
) -> tuple[bool, float, list[str]]:
    bg = np.asarray(bg_rgb, dtype=np.float32)
    edges = {
        "top": rgb[:2, :, :],
        "left": rgb[:, :2, :],
        "right": rgb[:, -2:, :],
    }
    if not exempt_bottom:
        edges["bottom"] = rgb[-2:, :, :]

    clipped_edges: list[str] = []
    worst_frac = 0.0
    for edge_name, strip in edges.items():
        dist = np.linalg.norm(strip.astype(np.float32) - bg[None, None, :], axis=2)
        frac = float((dist > 18.0).mean())
        worst_frac = max(worst_frac, frac)
        if frac > 0.015:
            clipped_edges.append(f"{edge_name}:{frac * 100:.1f}%")
    return len(clipped_edges) == 0, worst_frac, clipped_edges


def _check_sage_residue_and_holes(
    s2_rgba: np.ndarray,
    stage3_rgb: np.ndarray,
    bg_rgb: tuple[int, int, int] | None,
    bg_hex: str | None,
    sage_rgb_list: list[float],
) -> tuple[float, int, list[str]]:
    issues: list[str] = []
    alpha = s2_rgba[..., 3]
    lab = rgb_to_cielab_float(s2_rgba[..., :3])
    sage_lab = rgb_to_cielab_float(
        np.clip(np.asarray(sage_rgb_list, dtype=np.float32), 0, 255).astype(np.uint8).reshape(1, 1, 3)
    ).reshape(3)
    de = delta_e_lab(lab, sage_lab[None, None, :])
    l_chan = lab[..., 0]

    # Boundary halo check on the RENDERED Stage 3 image (only on non-sage backdrops where a green rim is visible).
    halo_frac = 0.0
    if bg_rgb is not None and bg_hex != "#8FA89B":
        bg_arr = np.asarray(bg_rgb, dtype=np.float32)
        fg = np.linalg.norm(stage3_rgb.astype(np.float32) - bg_arr[None, None, :], axis=2) > 16.0
        fg_u8 = fg.astype(np.uint8)
        k = np.ones((3, 3), dtype=np.uint8)
        ring = (cv2.dilate(fg_u8, k, iterations=1) > 0) & (~(cv2.erode(fg_u8, k, iterations=1) > 0))
        if np.any(ring):
            ring_rgb = stage3_rgb[ring]
            ring_lab = rgb_to_cielab_float(ring_rgb.reshape(-1, 1, 3)).reshape(-1, 3)
            bright = ring_lab[:, 0] > 42.0
            if np.any(bright):
                b_rgb = ring_rgb[bright].astype(np.float32)
                b_lab = ring_lab[bright]
                b_de = delta_e_lab(b_lab, sage_lab[None, :])
                is_green_rim = (b_de < 13.0) & (b_rgb[:, 1] > b_rgb[:, 0] + 6.0) & (b_rgb[:, 1] > b_rgb[:, 2] + 2.0)
                halo_frac = float(is_green_rim.mean())
                if halo_frac > 0.08:
                    issues.append(f"green_halo:{halo_frac * 100:.1f}%")

    # Trapped interior sage pocket check (surrounded by dark ink outline).
    cand = (alpha > 200) & (de < 11.5) & (l_chan > 45.0)
    trapped_px = 0
    if np.any(cand):
        num_cc, labels, stats, _ = cv2.connectedComponentsWithStats(cand.astype(np.uint8), connectivity=4)
        k_dil = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        for lbl in range(1, num_cc):
            area = int(stats[lbl, cv2.CC_STAT_AREA])
            if area <= 150:
                continue
            comp = labels == lbl
            outer = (cv2.dilate(comp.astype(np.uint8), k_dil, iterations=1) > 0) & (~comp)
            if np.any(outer):
                dark_frac = float((l_chan[outer] < 48.0).mean())
                if dark_frac >= 0.50:
                    trapped_px += area
    if trapped_px > 0:
        issues.append(f"trapped_sage:{trapped_px}px")
    return halo_frac, trapped_px, issues


def _check_stray_islands(
    s2_rgba: np.ndarray,
    sheet_type: str = "",
    view_hint: str | None = None,
) -> tuple[int, list[str]]:
    alpha = s2_rgba[..., 3]
    h, w = alpha.shape
    binary = (alpha >= 24).astype(np.uint8)
    num_cc, labels, stats, centroids = cv2.connectedComponentsWithStats(binary, connectivity=8)
    if num_cc <= 2:
        return 0, []

    main_lbl = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    main_area = int(stats[main_lbl, cv2.CC_STAT_AREA])
    dist_map = cv2.distanceTransform((labels != main_lbl).astype(np.uint8), cv2.DIST_L2, 3)
    is_pairs = sheet_type == "dynamic_pairs_14"

    stray_count = 0
    for lbl in range(1, num_cc):
        if lbl == main_lbl:
            continue
        area = int(stats[lbl, cv2.CC_STAT_AREA])
        if area < 20:
            continue
        bw = int(stats[lbl, cv2.CC_STAT_WIDTH])
        bh = int(stats[lbl, cv2.CC_STAT_HEIGHT])
        cx, cy = float(centroids[lbl][0]), float(centroids[lbl][1])
        d_main = float(dist_map[labels == lbl].min())
        in_text_strip = (cy < 0.14 * h or cy > 0.87 * h) and area < 0.08 * main_area
        in_pair_corner = False
        in_pair_bottom = False
        if is_pairs:
            if cy < 0.26 * h and area < 0.045 * main_area and (bh >= 30 or d_main > 0.07 * w):
                in_pair_corner = (
                    (view_hint == "front" and cx > 0.80 * w)
                    or (view_hint == "back" and cx < 0.20 * w)
                    or (view_hint is None and (cx < 0.18 * w or cx > 0.82 * w) and cy < 0.22 * h)
                )
            if cy > 0.81 * h and area < 0.06 * main_area and ((bw / max(1, bh) >= 1.5 and bh <= 28) or cy > 0.85 * h):
                in_pair_bottom = True
        too_far = d_main > 0.22 * w and area < 0.05 * main_area
        if in_text_strip or in_pair_corner or in_pair_bottom or too_far:
            stray_count += 1

    issues = [f"stray_islands:{stray_count}"] if stray_count > 0 else []
    return stray_count, issues


def evaluate_crop_qa(meta: dict[str, Any]) -> dict[str, Any]:
    """Run all 5 automated QA checks on a single Stage 3 processed image."""
    img_path = Path(meta["stage3_image_path"])
    rgb = load_rgb_image(img_path)
    h, w = rgb.shape[:2]
    is_env = bool(meta.get("is_full_bleed")) or meta["sheet_type"] == "env_2x2_painted"
    override_applied = (meta.get("source") == "manual_override") or bool(meta.get("override_applied"))

    reasons: list[str] = []
    severity = 0.0

    # Check 1: Unintended border clipping.
    clip_frac = 0.0
    if not is_env and meta.get("bg_rgb") is not None:
        clip_ok, clip_frac, clip_issues = _check_border_clipping(
            rgb,
            tuple(meta["bg_rgb"]),
            exempt_bottom=bool(meta.get("framing_edge_bottom_expected")),
        )
        if not clip_ok:
            reasons.extend([f"clip_{ci}" for ci in clip_issues])
            severity += 2.0 + min(3.0, clip_frac * 20.0)

    # Check 1b (Manual Override direct RGB checks): uniform outer border / zero seam & clean corners.
    border_seam_frac = 0.0
    corner_artifact_frac = 0.0
    if override_applied and not is_env and meta.get("bg_rgb") is not None:
        bg_arr = np.asarray(meta["bg_rgb"], dtype=np.float32)
        outer_frame = np.concatenate(
            [
                rgb[:8, :, :].reshape(-1, 3),
                rgb[-8:, :, :].reshape(-1, 3),
                rgb[:, :8, :].reshape(-1, 3),
                rgb[:, -8:, :].reshape(-1, 3),
            ],
            axis=0,
        ).astype(np.float32)
        outer_dist = np.linalg.norm(outer_frame - bg_arr[None, :], axis=1)
        border_seam_frac = float((outer_dist > 10.0).mean())
        outer_std = float(outer_frame.std(axis=0).max())
        if border_seam_frac > 0.005 or outer_std > 3.5:
            reasons.append(f"override_border_seam:{border_seam_frac * 100:.2f}%(std={outer_std:.1f})")
            severity += 2.5

        corners = [
            rgb[:64, :64],
            rgb[:64, -64:],
            rgb[-64:, :64],
            rgb[-64:, -64:],
        ]
        for c_patch in corners:
            c_dist = np.linalg.norm(c_patch.astype(np.float32) - bg_arr[None, None, :], axis=2)
            c_frac = float((c_dist > 18.0).mean())
            corner_artifact_frac = max(corner_artifact_frac, c_frac)
        if corner_artifact_frac > 0.005:
            reasons.append(f"override_corner_artifact:{corner_artifact_frac * 100:.2f}%")
            severity += 2.0

    # Check 2 & 4: Stage 2 cutout sage residue + stray disconnected islands (skipped for manual overrides).
    halo_frac = 0.0
    trapped_px = 0
    stray_count = 0
    if not is_env and not override_applied:
        s2_path = Path(meta["stage2_image_path"])
        if s2_path.is_file():
            s2_img = load_image_preserve_alpha(s2_path)
            if s2_img.ndim == 3 and s2_img.shape[2] == 4:
                if meta.get("sheet_sage_rgb"):
                    halo_frac, trapped_px, sage_issues = _check_sage_residue_and_holes(
                        s2_img,
                        rgb,
                        tuple(meta["bg_rgb"]) if meta.get("bg_rgb") is not None else None,
                        meta.get("bg_hex"),
                        meta["sheet_sage_rgb"],
                    )
                    reasons.extend(sage_issues)
                    if sage_issues:
                        severity += 1.5 + halo_frac * 5.0 + (1.0 if trapped_px > 0 else 0.0)
                stray_count, stray_issues = _check_stray_islands(
                    s2_img,
                    sheet_type=meta["sheet_type"],
                    view_hint=meta.get("view_hint"),
                )
                reasons.extend(stray_issues)
                if stray_issues:
                    severity += 1.5 + 0.4 * stray_count

    # Check 3: Corner watermark anomaly score (only for crop touching sheet BR corner).
    wm_meta = meta.get("stage1_watermark_meta") or {}
    wm_anomaly = 0.0
    if meta.get("touches_sheet_br_corner") and not override_applied:
        wm_anomaly = float(wm_meta.get("anomaly_score", 0.0))
        wm_method = wm_meta.get("method", "unknown")
        if wm_method == "lama_fallback":
            reasons.append(f"wm_lama_fallback:{wm_anomaly:.2f}")
            severity += 2.5
        elif wm_anomaly > 0.22 and wm_meta.get("overlap_foreground", False):
            reasons.append(f"wm_anomaly:{wm_anomaly:.2f}")
            severity += 2.0 + wm_anomaly * 3.0

    # Check 5: Resolution, aspect ratio, PNG metadata, and sharpness sanity.
    expected_w, expected_h = (1344, 768) if is_env else (1024, 1024)
    if (w, h) != (expected_w, expected_h):
        reasons.append(f"bad_res:{w}x{h}")
        severity += 4.0

    meta_issues = verify_png_no_metadata(img_path)
    if meta_issues:
        reasons.append(f"png_meta:{','.join(meta_issues[:3])}")
        severity += 4.0

    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    img_std = float(gray.std())
    lap_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    if img_std < 5.0:
        reasons.append(f"blank_or_flat:std={img_std:.1f}")
        severity += 5.0
    elif lap_var < 25.0:
        reasons.append(f"low_sharpness:lap={lap_var:.1f}")
        severity += 1.5

    return {
        "crop_id": meta["crop_id"],
        "source_filename": meta["source_filename"],
        "sheet_type": meta["sheet_type"],
        "view_hint": meta.get("view_hint"),
        "bg_hex": meta.get("bg_hex"),
        "bg_color_name": meta.get("bg_color_name"),
        "width": w,
        "height": h,
        "override_applied": override_applied,
        "touches_sheet_br_corner": bool(meta.get("touches_sheet_br_corner")),
        "status": "flagged" if reasons else "pass",
        "severity": round(float(severity), 3),
        "reasons": reasons,
        "metrics": {
            "clip_worst_frac": round(clip_frac, 4),
            "override_border_seam_frac": round(border_seam_frac, 5),
            "override_corner_artifact_frac": round(corner_artifact_frac, 5),
            "green_halo_frac": round(halo_frac, 4),
            "trapped_sage_px": int(trapped_px),
            "stray_islands": int(stray_count),
            "wm_anomaly_score": round(wm_anomaly, 4),
            "laplacian_var": round(lap_var, 2),
            "img_std": round(img_std, 2),
            "png_meta_issues": meta_issues,
        },
        "stage3_image_path": str(img_path),
    }


def _fit_thumbnail(img_path: Path, box_w: int, box_h: int) -> Image.Image:
    with Image.open(img_path) as im:
        rgb = im.convert("RGB")
        rgb.thumbnail((box_w, box_h), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (box_w, box_h), (32, 34, 38))
        px = (box_w - rgb.width) // 2
        py = (box_h - rgb.height) // 2
        canvas.paste(rgb, (px, py))
        return canvas


def _build_flagged_contact_sheet(flagged_items: list[dict[str, Any]], out_path: Path) -> None:
    font = _load_font(13)
    font_lg = _load_font(18)
    if not flagged_items:
        canvas = Image.new("RGB", (1100, 140), (24, 54, 36))
        d = ImageDraw.Draw(canvas)
        d.text((36, 56), "ALL CROPS PASSED AUTOMATED QA (0 FLAGGED)", fill=(225, 255, 232), font=font_lg)
        canvas.save(out_path, format="JPEG", quality=90)
        return

    cols = 4
    tile_w, tile_h = 360, 360
    hdr_h = 46
    gap = 10
    rows = math.ceil(len(flagged_items) / cols)
    sheet_w = cols * tile_w + (cols + 1) * gap
    sheet_h = 44 + rows * (tile_h + hdr_h + gap) + gap
    canvas = Image.new("RGB", (sheet_w, sheet_h), (18, 20, 24))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (gap, 12),
        f"FLAGGED / SUSPECT CROPS ({len(flagged_items)}) — sorted worst-first (labels on QA sheet ONLY)",
        fill=(255, 190, 190),
        font=font_lg,
    )

    for i, item in enumerate(flagged_items):
        r, c = divmod(i, cols)
        x0 = gap + c * (tile_w + gap)
        y0 = 44 + r * (tile_h + hdr_h + gap)
        draw.rectangle([x0, y0, x0 + tile_w, y0 + hdr_h - 2], fill=(120, 32, 32))
        cid = item["crop_id"]
        if len(cid) > 40:
            cid = cid[:37] + "..."
        reason_txt = ", ".join(item["reasons"])
        if len(reason_txt) > 46:
            reason_txt = reason_txt[:43] + "..."
        draw.text((x0 + 6, y0 + 5), f"#{i + 1} {cid}  (sev={item['severity']:.1f})", fill=(255, 245, 245), font=font)
        draw.text((x0 + 6, y0 + 24), reason_txt, fill=(255, 220, 175), font=font)
        thumb = _fit_thumbnail(Path(item["stage3_image_path"]), tile_w, tile_h)
        canvas.paste(thumb, (x0, y0 + hdr_h))

    canvas.save(out_path, format="JPEG", quality=90)


def _build_overview_pages(items: list[dict[str, Any]], qa_dir: Path) -> list[Path]:
    # Clean old overview pages so page counts never go stale.
    for old_p in qa_dir.glob("03_all_crops_overview_page_*.jpg"):
        old_p.unlink(missing_ok=True)

    font = _load_font(12)
    font_lg = _load_font(16)
    cols, rows = 6, 5
    per_page = cols * rows
    tile_w, tile_h = 280, 280
    hdr_h = 30
    gap = 8
    sheet_w = cols * tile_w + (cols + 1) * gap
    sheet_h = 38 + rows * (tile_h + hdr_h + gap) + gap
    total_pages = max(1, math.ceil(len(items) / per_page))
    written: list[Path] = []

    for page_idx in range(total_pages):
        chunk = items[page_idx * per_page : (page_idx + 1) * per_page]
        canvas = Image.new("RGB", (sheet_w, sheet_h), (18, 20, 24))
        draw = ImageDraw.Draw(canvas)
        draw.text(
            (gap, 10),
            f"ALL CROPS OVERVIEW — Page {page_idx + 1}/{total_pages}  ({len(items)} total crops)",
            fill=(235, 240, 245),
            font=font_lg,
        )
        for j, item in enumerate(chunk):
            global_num = page_idx * per_page + j + 1
            r, c = divmod(j, cols)
            x0 = gap + c * (tile_w + gap)
            y0 = 38 + r * (tile_h + hdr_h + gap)
            is_flag = item["status"] == "flagged"
            hdr_bg = (112, 34, 34) if is_flag else (34, 62, 46)
            draw.rectangle([x0, y0, x0 + tile_w, y0 + hdr_h - 2], fill=hdr_bg)
            short_id = item["crop_id"]
            if len(short_id) > 26:
                short_id = short_id[:12] + ".." + short_id[-12:]
            tag = "FLAG" if is_flag else "OK"
            draw.text((x0 + 5, y0 + 7), f"#{global_num:03d} [{tag}] {short_id}", fill=(245, 245, 245), font=font)
            thumb = _fit_thumbnail(Path(item["stage3_image_path"]), tile_w, tile_h)
            canvas.paste(thumb, (x0, y0 + hdr_h))

        out_p = qa_dir / f"03_all_crops_overview_page_{page_idx + 1:02d}.jpg"
        canvas.save(out_p, format="JPEG", quality=88)
        written.append(out_p)
    return written


def _write_manual_fix_candidates(
    manifest: dict[str, Any],
    flagged_items: list[dict[str, Any]],
    dirs: dict[str, Path],
) -> Path:
    lines = [
        "# Manual Fix Candidates — LoRA Dataset Pipeline (Stage 4 QA Gate)",
        "#",
        "# How to override a raw sheet (Stage 1 watermark corner fix):",
        f"#   Drop cleaned image with the SAME filename/stem into: {dirs['override_sheets']}",
        "#",
        "# How to override a single crop (Stage 3):",
        f"#   Drop cleaned image named <crop_id>.png into: {dirs['override_crops']}",
        "#",
        "# To exclude a crop from Stage 5 captioning instead of fixing it:",
        f"#   Add its <crop_id> (one per line) to: {dirs['qa'] / 'reject_list.txt'}",
        "#",
        "# Then re-run:  .venv-lora/bin/python scripts/build_lora_dataset.py --up-to-stage 4",
        "",
    ]

    wm_flagged_sheets = [
        s
        for s in manifest.get("sheets", [])
        if s.get("enabled") and (s.get("watermark") or {}).get("flag_for_manual_review")
    ]
    lines.append(f"## 1. Sheets with Flagged Watermark Corners ({len(wm_flagged_sheets)})")
    if wm_flagged_sheets:
        for s in wm_flagged_sheets:
            wm = s["watermark"]
            lines.append(
                f"- {s['source_filename']}  [method={wm['method']}, anomaly={wm['anomaly_score']:.3f}, overlap_fg={wm['overlap_foreground']}]"
            )
    else:
        lines.append("- (none)")
    lines.append("")

    skipped_sheets = [s for s in manifest.get("sheets", []) if not s.get("enabled")]
    lines.append(f"## 2. Unrecognized / Skipped Sheets ({len(skipped_sheets)})")
    if skipped_sheets:
        for s in skipped_sheets:
            lines.append(
                f"- {s['source_filename']}  [type={s['sheet_type']}, {s['width']}x{s['height']}] — skipped cleanly; edit sheet_manifest.json only if you want to slice manually"
            )
    else:
        lines.append("- (none)")
    lines.append("")

    lines.append(f"## 3. Flagged Crops ({len(flagged_items)}) — sorted worst-first")
    if flagged_items:
        for item in flagged_items:
            lines.append(
                f"- {item['crop_id']}  [sev={item['severity']:.2f}, sheet={item['source_filename']}] -> {', '.join(item['reasons'])}"
            )
    else:
        lines.append("- (none)")
    lines.append("")

    out_path = dirs["qa"] / "manual_fix_candidates.txt"
    out_path.write_text("\n".join(lines), encoding="utf-8")
    return out_path


def _build_manual_overrides_audit_sheet(
    items: list[dict[str, Any]],
    stage3_meta_by_id: dict[str, dict[str, Any]],
    dirs: dict[str, Path],
    out_path: Path,
) -> None:
    """High-res side-by-side OLD STAGE 3 | NEW OVERRIDE (1024x1024) audit contact sheet."""
    override_items = [i for i in items if i.get("override_applied")]
    if not override_items:
        return

    font = _load_font(14)
    font_sm = _load_font(13)
    font_lg = _load_font(18)
    tile = 440
    hdr_h = 38
    gap = 12
    row_h = hdr_h + tile + gap
    sheet_w = tile * 2 + gap * 3
    sheet_h = 48 + len(override_items) * row_h + gap
    canvas = Image.new("RGB", (sheet_w, sheet_h), (18, 20, 24))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (gap, 14),
        f"MANUAL OVERRIDES AUDIT ({len(override_items)}) — OLD STAGE 3  |  NEW OVERRIDE (1024x1024)",
        fill=(235, 242, 248),
        font=font_lg,
    )

    snap_dir = dirs.get("override_before_snapshots") or (dirs["qa"] / "override_before_snapshots")
    for idx, item in enumerate(override_items, start=1):
        cid = item["crop_id"]
        s3m = stage3_meta_by_id.get(cid, {})
        raw_sz = s3m.get("override_raw_size") or [0, 0]
        scale = float(s3m.get("override_scale_factor", 1.0))
        bg_hex = s3m.get("bg_hex") or "env"
        is_flag = item["status"] == "flagged"
        hdr_color = (120, 32, 32) if is_flag else (30, 74, 46)
        status_str = "PASS" if not is_flag else f"FLAG: {', '.join(item['reasons'])}"

        y0 = 48 + (idx - 1) * row_h
        draw.rectangle([gap, y0, sheet_w - gap, y0 + hdr_h - 2], fill=hdr_color)
        hdr_text = (
            f"#{idx:02d} {cid}  |  {raw_sz[0]}x{raw_sz[1]} -> {item['width']}x{item['height']}  |  "
            f"scale={scale:.2f}x  |  {bg_hex}  |  {status_str}"
        )
        draw.text((gap + 8, y0 + 10), hdr_text, fill=(248, 248, 248), font=font)

        py = y0 + hdr_h
        snap_path = snap_dir / f"{cid}.png"
        if snap_path.is_file():
            old_thumb = _fit_thumbnail(snap_path, tile, tile)
        else:
            old_thumb = Image.new("RGB", (tile, tile), (34, 36, 40))
            ImageDraw.Draw(old_thumb).text((120, tile // 2 - 8), "NO BEFORE SNAPSHOT", fill=(180, 180, 185), font=font_sm)
        new_thumb = _fit_thumbnail(Path(item["stage3_image_path"]), tile, tile)

        for col, (lbl, t_img) in enumerate(
            [("OLD STAGE 3", old_thumb), (f"NEW OVERRIDE ({item['width']}x{item['height']})", new_thumb)]
        ):
            px = gap + col * (tile + gap)
            canvas.paste(t_img, (px, py))
            badge_w = 112 if col == 0 else 210
            draw.rectangle([px + 6, py + 6, px + 6 + badge_w, py + 28], fill=(0, 0, 0))
            draw.text((px + 12, py + 9), lbl, fill=(255, 232, 160), font=font_sm)

    canvas.save(out_path, format="JPEG", quality=92)


def run_stage4(
    manifest: dict[str, Any],
    stage3_metas: list[dict[str, Any]],
    dirs: dict[str, Path],
) -> dict[str, Any]:
    """Run Stage 4 automated visual QA gate and generate all human-review QA artifacts."""
    print("=== Stage 4: Automated Visual QA Gate ===")
    items = [evaluate_crop_qa(m) for m in stage3_metas]
    stage3_meta_by_id = {m["crop_id"]: m for m in stage3_metas}
    flagged = sorted(
        [i for i in items if i["status"] == "flagged"],
        key=lambda x: (-x["severity"], x["crop_id"]),
    )
    passed = [i for i in items if i["status"] == "pass"]

    flagged_sheet_path = dirs["qa"] / "02_flagged_suspect_crops.jpg"
    _build_flagged_contact_sheet(flagged, flagged_sheet_path)
    audit_sheet_path = dirs["qa"] / "02b_manual_overrides_audit.jpg"
    has_overrides = any(i.get("override_applied") for i in items)
    if has_overrides:
        _build_manual_overrides_audit_sheet(items, stage3_meta_by_id, dirs, audit_sheet_path)
    overview_pages = _build_overview_pages(items, dirs["qa"])
    candidates_path = _write_manual_fix_candidates(manifest, flagged, dirs)

    # Create reject_list.txt ONLY if absent (never overwrite user edits).
    reject_path = dirs["qa"] / "reject_list.txt"
    if not reject_path.exists():
        reject_path.write_text(
            "# Add one crop_id per line to exclude from Stage 5 export\n",
            encoding="utf-8",
        )

    qa_artifacts: dict[str, Any] = {
        "watermark_corners_sheet": str(dirs["qa"] / "01_watermark_corners_before_after.jpg"),
        "flagged_suspect_sheet": str(flagged_sheet_path),
        "overview_pages": [str(p) for p in overview_pages],
        "manual_fix_candidates": str(candidates_path),
        "reject_list": str(reject_path),
    }
    if has_overrides:
        qa_artifacts["manual_overrides_audit_sheet"] = str(audit_sheet_path)

    report = {
        "total_crops": len(items),
        "passed_count": len(passed),
        "flagged_count": len(flagged),
        "override_count": sum(1 for i in items if i.get("override_applied")),
        "qa_artifacts": qa_artifacts,
        "crops": items,
    }
    write_json(dirs["qa"] / "qa_report.json", report)
    print(
        f"  [S4] Passed: {len(passed)}/{len(items)}  |  Flagged: {len(flagged)}  |  "
        f"Overrides audited: {report['override_count']}  |  Overview pages: {len(overview_pages)}"
    )
    return report
