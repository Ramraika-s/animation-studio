"""Atomic final export, whole-dataset verification sweep, audit JSON, and HTML spotcheck gallery for Stage 5.

Uses only Python 3.12+ stdlib + Pillow (no OpenCV) so it runs identically in both
system python3 and .venv-lora/bin/python. Never modifies raw sheets or Stage 3 PNGs.
"""

from __future__ import annotations

import hashlib
import html
import json
import re
import shutil
import statistics
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from prepare_stage5_batches import scan_png_forbidden_chunks, write_json_atomic
from verify_captions_lint import lint_one_caption

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
STAGE3_PNG_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work" / "stage3_processed"
BATCHES_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work" / "stage5_batches"
QA_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work" / "qa"
FINAL_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_final"

ESCALATION_PATH = QA_DIR / "caption_human_escalation.json"
ADVISORY_PATH = QA_DIR / "stage5_image_defects_advisory.json"
AUDIT_PATH = QA_DIR / "stage5_verification_audit.json"
HTML_SPOTCHECK_PATH = QA_DIR / "04_caption_spotcheck.html"
SUMMARY_PATH = FINAL_DIR / "dataset_summary.json"

RECOMMENDED_REPEAT_WEIGHT = {
    "env_2x2_painted": 3,
    "grid_3x2_framing": 3,
    "grid_4x2_isolated": 2,
    "base_row_8": 1,
    "dynamic_pairs_14": 1,
}


def read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def word_stats(lengths: list[int]) -> dict[str, Any]:
    if not lengths:
        return {"count": 0, "min": 0, "max": 0, "mean": 0.0, "median": 0.0}
    return {
        "count": len(lengths),
        "min": min(lengths),
        "max": max(lengths),
        "mean": round(statistics.mean(lengths), 2),
        "median": round(float(statistics.median(lengths)), 2),
    }


def _write_text_atomic(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    tmp.replace(path)


def collect_advisory_defects(manifest_batches: list[dict[str, Any]], meta_by_id: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    # Seed with existing advisory records so manually curated Batch 05 CROP_CONTAMINATION / EDGE_CLIP entries are preserved.
    by_crop: dict[str, dict[str, Any]] = {}
    if ADVISORY_PATH.is_file():
        existing = read_json(ADVISORY_PATH)
        if isinstance(existing, list):
            for entry in existing:
                cid = entry.get("crop_id")
                if cid and entry.get("notes"):
                    by_crop[cid] = {
                        "batch_id": entry.get("batch_id", ""),
                        "crop_id": cid,
                        "defect_codes": list(entry.get("defect_codes") or []),
                        "notes": str(entry["notes"]).strip(),
                        "stage3_image_path": entry.get(
                            "stage3_image_path",
                            str(STAGE3_PNG_DIR / f"{cid}.png"),
                        ),
                    }

    # Walk all batch verify reports in round order; record latest non-empty image_defect_notes per crop.
    for b in manifest_batches:
        bid = b["batch_id"]
        b_dir = BATCHES_DIR / bid
        verify_files: list[tuple[int, Path]] = []
        for vp in b_dir.glob("verify_report_r*.json"):
            m = re.match(r"^verify_report_r(\d+)\.json$", vp.name)
            if m:
                verify_files.append((int(m.group(1)), vp))
        verify_files.sort()

        for rnd, vp in verify_files:
            rep = read_json(vp)
            res_map = rep.get("results", {})
            for cid, entry in res_map.items():
                note = str(entry.get("image_defect_notes") or "").strip()
                if not note:
                    continue
                if cid in by_crop:
                    # Keep major pre-existing tags (e.g., CROP_CONTAMINATION, EDGE_CLIP) while updating if a richer note exists.
                    existing_codes = set(by_crop[cid].get("defect_codes") or [])
                    if existing_codes & {"CROP_CONTAMINATION", "EDGE_CLIP"}:
                        if note not in by_crop[cid]["notes"] and rnd > 1:
                            by_crop[cid]["notes"] = f"{by_crop[cid]['notes']} | R{rnd}: {note}"
                        continue
                codes = list(by_crop.get(cid, {}).get("defect_codes") or [])
                if not codes:
                    # Classify heuristically from note text for easy triage.
                    low = note.lower()
                    if any(k in low for k in ("adjacent", "floating", "speck", "fragment", "contaminat", "ghosting")):
                        codes.append("CROP_CONTAMINATION" if "adjacent" in low or "fragment" in low else "MINOR_SOURCE_ARTIFACT")
                    elif any(k in low for k in ("clip", "truncat", "cut off", "flat-clipped")):
                        codes.append("EDGE_CLIP")
                    else:
                        codes.append("MINOR_SOURCE_ARTIFACT")
                by_crop[cid] = {
                    "batch_id": bid,
                    "crop_id": cid,
                    "defect_codes": sorted(set(codes)),
                    "notes": note,
                    "stage3_image_path": meta_by_id.get(cid, {}).get(
                        "stage3_image_path",
                        str(STAGE3_PNG_DIR / f"{cid}.png"),
                    ),
                }

    return sorted(by_crop.values(), key=lambda x: (x["batch_id"], x["crop_id"]))


def build_spotcheck_html(
    items: list[dict[str, Any]],
    summary: dict[str, Any],
    audit: dict[str, Any],
) -> str:
    sheet_types = sorted({it["sheet_type"] for it in items})
    options_html = "\n".join(
        f'          <option value="{html.escape(st)}">{html.escape(st)} ({sum(1 for x in items if x["sheet_type"] == st)})</option>'
        for st in sheet_types
    )

    cards_json = json.dumps(items, ensure_ascii=False).replace("</", "<\\/")

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Stage 5 LoRA Caption Spotcheck — {summary["total_crops"]} Crops</title>
  <style>
    :root {{
      --bg: #111318;
      --panel: #1a1e26;
      --card: #1f242f;
      --border: #2f3747;
      --text: #e8ecf2;
      --muted: #98a2b3;
      --accent: #6aa9ff;
      --fixed-border: #f59e0b;
      --fixed-bg: #2a2417;
      --defect-bg: #2d1b1e;
      --defect-border: #ef4444;
      --ok: #22c55e;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
    }}
    header {{
      position: sticky;
      top: 0;
      z-index: 20;
      background: rgba(17, 19, 24, 0.96);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--border);
      padding: 14px 20px;
    }}
    .title-row {{
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 12px 20px;
      margin-bottom: 10px;
    }}
    h1 {{
      margin: 0;
      font-size: 18px;
      font-weight: 650;
    }}
    .stats {{
      color: var(--muted);
      font-size: 13px;
    }}
    .stats b {{ color: var(--text); }}
    .controls {{
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
    }}
    select, input[type="search"], label.toggle {{
      background: var(--panel);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 7px 10px;
      font-size: 13px;
    }}
    input[type="search"] {{
      min-width: 240px;
      flex: 1 1 240px;
      max-width: 420px;
    }}
    label.toggle {{
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      user-select: none;
    }}
    .count-pill {{
      margin-left: auto;
      font-size: 13px;
      color: var(--accent);
      font-weight: 600;
    }}
    main {{
      padding: 18px 20px 48px;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
      gap: 16px;
    }}
    .card {{
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }}
    .card.fixed {{
      border-color: var(--fixed-border);
      background: var(--fixed-bg);
    }}
    .thumb-wrap {{
      background: #0d0f14;
      aspect-ratio: 1 / 1;
      display: flex;
      align-items: center;
      justify-content: center;
      border-bottom: 1px solid var(--border);
      overflow: hidden;
    }}
    .thumb-wrap.wide {{
      aspect-ratio: 16 / 9;
    }}
    .thumb-wrap img {{
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
    }}
    .meta {{
      padding: 10px 12px 12px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }}
    .crop-id {{
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      color: var(--accent);
      word-break: break-all;
    }}
    .badges {{
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }}
    .badge {{
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 999px;
      background: #283041;
      color: #d0d7e3;
      border: 1px solid #39445b;
    }}
    .badge.fixed-b {{
      background: rgba(245, 158, 11, 0.2);
      border-color: var(--fixed-border);
      color: #fcd34d;
      font-weight: 600;
    }}
    .badge.defect-b {{
      background: rgba(239, 68, 68, 0.2);
      border-color: var(--defect-border);
      color: #fca5a5;
      font-weight: 600;
    }}
    .caption {{
      font-size: 13px;
      color: var(--text);
      white-space: normal;
    }}
    .defect-note {{
      font-size: 12px;
      background: var(--defect-bg);
      border: 1px solid var(--defect-border);
      border-radius: 8px;
      padding: 6px 8px;
      color: #fecaca;
    }}
    .empty {{
      grid-column: 1 / -1;
      text-align: center;
      color: var(--muted);
      padding: 60px 20px;
    }}
  </style>
</head>
<body>
  <header>
    <div class="title-row">
      <h1>Stage 5 LoRA Caption Spotcheck</h1>
      <div class="stats">
        <b>{summary["total_crops"]}</b> crops &nbsp;·&nbsp;
        R1 Verifier B pass: <b>{audit["overall"]["verifier_b_r1_pass_count"]}/{audit["overall"]["total_crops"]} ({audit["overall"]["verifier_b_r1_pass_rate_pct"]}%)</b> &nbsp;·&nbsp;
        Fixed &amp; re-verified: <b>{audit["overall"]["total_fixed_crops"]}</b> &nbsp;·&nbsp;
        Escalations: <b>{audit["overall"]["escalation_count"]}</b> &nbsp;·&nbsp;
        Image-defect advisories: <b>{audit["overall"]["advisory_image_defect_count"]}</b> &nbsp;·&nbsp;
        Words avg: <b>{summary["word_length_stats"]["overall"]["mean"]}</b>
      </div>
    </div>
    <div class="controls">
      <select id="sheetFilter">
        <option value="">All sheet types ({summary["total_crops"]})</option>
{options_html}
      </select>
      <label class="toggle"><input type="checkbox" id="fixedOnly" /> Fixed &amp; Re-verified Only</label>
      <label class="toggle"><input type="checkbox" id="defectOnly" /> Has Image Defect Note</label>
      <input type="search" id="searchBox" placeholder="Search crop_id, caption, or defect note..." />
      <span class="count-pill" id="visibleCount"></span>
    </div>
  </header>
  <main id="grid"></main>
  <script>
    const DATA = {cards_json};
    const grid = document.getElementById("grid");
    const sheetFilter = document.getElementById("sheetFilter");
    const fixedOnly = document.getElementById("fixedOnly");
    const defectOnly = document.getElementById("defectOnly");
    const searchBox = document.getElementById("searchBox");
    const visibleCount = document.getElementById("visibleCount");

    function esc(s) {{
      return String(s).replace(/[&<>"']/g, c => ({{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}}[c]));
    }}

    function render() {{
      const st = sheetFilter.value;
      const fo = fixedOnly.checked;
      const dof = defectOnly.checked;
      const q = searchBox.value.trim().toLowerCase();

      const filtered = DATA.filter(it => {{
        if (st && it.sheet_type !== st) return false;
        if (fo && !it.fixed) return false;
        if (dof && !it.defect_note) return false;
        if (q) {{
          const hay = (it.crop_id + " " + it.batch_id + " " + it.caption + " " + (it.defect_note || "") + " " + (it.defect_codes || []).join(" ")).toLowerCase();
          if (!hay.includes(q)) return false;
        }}
        return true;
      }});

      visibleCount.textContent = filtered.length + " / " + DATA.length + " shown";
      if (!filtered.length) {{
        grid.innerHTML = '<div class="empty">No crops match the current filter.</div>';
        return;
      }}

      grid.innerHTML = filtered.map(it => {{
        const wide = it.width > it.height ? " wide" : "";
        const fixedCls = it.fixed ? " fixed" : "";
        const viewLabel = it.view_hint ? it.view_hint : "none";
        const badges = [
          `<span class="badge">${{esc(it.batch_id)}}</span>`,
          `<span class="badge">${{esc(it.sheet_type)}}</span>`,
          `<span class="badge">${{esc(it.width)}}×${{esc(it.height)}}</span>`,
          `<span class="badge">${{it.word_count}}w</span>`,
          `<span class="badge">view: ${{esc(viewLabel)}}</span>`,
        ];
        if (it.fixed) badges.push(`<span class="badge fixed-b">Fixed (R${{it.rounds_used}})</span>`);
        if (it.defect_note) badges.push(`<span class="badge defect-b">${{esc((it.defect_codes || []).join(", ") || "DEFECT")}}</span>`);

        const noteHtml = it.defect_note
          ? `<div class="defect-note"><b>Advisory:</b> ${{esc(it.defect_note)}}</div>`
          : "";

        return `
          <article class="card${{fixedCls}}">
            <div class="thumb-wrap${{wide}}">
              <img src="../../lora_dataset_final/${{esc(it.crop_id)}}.png" alt="${{esc(it.crop_id)}}" loading="lazy" />
            </div>
            <div class="meta">
              <div class="crop-id">${{esc(it.crop_id)}}</div>
              <div class="badges">${{badges.join("")}}</div>
              <div class="caption">${{esc(it.caption)}}</div>
              ${{noteHtml}}
            </div>
          </article>`;
      }}).join("");
    }}

    sheetFilter.addEventListener("change", render);
    fixedOnly.addEventListener("change", render);
    defectOnly.addEventListener("change", render);
    searchBox.addEventListener("input", render);
    render();
  </script>
</body>
</html>
"""


def main() -> int:
    # 1. Gate: check escalation list.
    escalations: list[Any] = []
    if ESCALATION_PATH.is_file():
        esc_data = read_json(ESCALATION_PATH)
        if isinstance(esc_data, list):
            escalations = esc_data
        elif isinstance(esc_data, dict):
            escalations = list(esc_data.get("escalations") or esc_data.get("items") or [])
    if escalations:
        print(f"ERROR: Found {len(escalations)} unresolved escalation(s) in {ESCALATION_PATH}. Stopping before export.", file=sys.stderr)
        return 1

    manifest = read_json(BATCHES_DIR / "manifest_batches.json")
    manifest_batches = manifest["batches"]

    # 2. Gate: verify every single batch is locked and assemble all 400 crops.
    meta_by_id: dict[str, dict[str, Any]] = {}
    caption_by_id: dict[str, str] = {}
    crop_batch: dict[str, str] = {}
    fixed_set: set[str] = set()
    rounds_by_crop: dict[str, int] = {}
    batch_audits: list[dict[str, Any]] = []

    total_expected = 0
    total_a_r1_pass = 0
    total_b_r1_pass = 0
    total_reverification_rounds = 0

    for b in manifest_batches:
        bid = b["batch_id"]
        b_dir = BATCHES_DIR / bid
        locked_path = b_dir / "batch_locked.json"
        if not locked_path.is_file():
            print(f"ERROR: Batch not locked: {bid} (missing {locked_path})", file=sys.stderr)
            return 1

        b_meta = read_json(b_dir / "batch_meta.json")
        locked = read_json(locked_path)
        expected_ids = [c["crop_id"] for c in b_meta["crops"]]
        total_expected += len(expected_ids)

        if locked.get("escalated_crop_ids"):
            print(f"ERROR: Batch {bid} has escalated crops: {locked['escalated_crop_ids']}", file=sys.stderr)
            return 1
        if locked.get("total_crops") != len(expected_ids):
            print(f"ERROR: Batch {bid} crop count mismatch: locked={locked.get('total_crops')} meta={len(expected_ids)}", file=sys.stderr)
            return 1

        for c in b_meta["crops"]:
            cid = c["crop_id"]
            if cid in meta_by_id:
                print(f"ERROR: Duplicate crop_id across batches: {cid}", file=sys.stderr)
                return 1
            meta_by_id[cid] = c
            crop_batch[cid] = bid
            rounds_by_crop[cid] = int(locked.get("rounds_used", 1))

        caps = locked["captions"]
        if set(caps.keys()) != set(expected_ids):
            print(f"ERROR: Batch {bid} caption keys do not match batch_meta.", file=sys.stderr)
            return 1
        for cid, cap in caps.items():
            caption_by_id[cid] = cap

        b_fixed = sorted(locked.get("fixed_crop_ids") or [])
        fixed_set.update(b_fixed)
        b_rounds = int(locked.get("rounds_used", 1))
        total_reverification_rounds += max(0, b_rounds - 1)
        b_a_r1 = int(locked.get("verifier_a_r1_pass_count", len(expected_ids)))
        b_b_r1 = int(locked.get("verifier_b_r1_pass_count", 0))
        total_a_r1_pass += b_a_r1
        total_b_r1_pass += b_b_r1

        batch_audits.append(
            {
                "batch_id": bid,
                "is_pilot": bool(locked.get("is_pilot", False)),
                "total_crops": len(expected_ids),
                "rounds_used": b_rounds,
                "reverification_rounds": max(0, b_rounds - 1),
                "verifier_a_r1_pass_count": b_a_r1,
                "verifier_b_r1_pass_count": b_b_r1,
                "verifier_b_r1_fail_count": len(expected_ids) - b_b_r1,
                "verifier_b_r1_pass_rate_pct": round(100.0 * b_b_r1 / len(expected_ids), 2),
                "fixed_count": len(b_fixed),
                "fixed_crop_ids": b_fixed,
                "escalated_crop_ids": [],
            }
        )

    if len(caption_by_id) != 400 or total_expected != 400:
        print(f"ERROR: Expected exactly 400 locked crops, got {len(caption_by_id)} (meta total {total_expected}).", file=sys.stderr)
        return 1

    # 3. Pre-export lint check on all 400 captions.
    lint_errors: dict[str, list[str]] = {}
    for cid in sorted(caption_by_id):
        errs, _ = lint_one_caption(caption_by_id[cid], meta_by_id[cid])
        if errs:
            lint_errors[cid] = errs
    if lint_errors:
        print(f"ERROR: Pre-export lint failed for {len(lint_errors)} crop(s): {list(lint_errors.items())[:5]}", file=sys.stderr)
        return 1

    # 4. Aggregate advisory Stage 3 image defects across all 21 batches.
    advisory_list = collect_advisory_defects(manifest_batches, meta_by_id)
    advisory_by_id = {entry["crop_id"]: entry for entry in advisory_list}
    write_json_atomic(ADVISORY_PATH, advisory_list)

    # 5. Atomic export to shows/_forges/lora_dataset_final/.
    FINAL_DIR.mkdir(parents=True, exist_ok=True)
    approved_ids = sorted(caption_by_id.keys())
    approved_set = set(approved_ids)

    removed_stale = 0
    for p in list(FINAL_DIR.iterdir()):
        if p.suffix.lower() in (".png", ".txt") and p.stem not in approved_set:
            p.unlink()
            removed_stale += 1

    for cid in approved_ids:
        src_png = STAGE3_PNG_DIR / f"{cid}.png"
        dst_png = FINAL_DIR / f"{cid}.png"
        dst_txt = FINAL_DIR / f"{cid}.txt"
        if not src_png.is_file():
            print(f"ERROR: Missing Stage 3 source PNG: {src_png}", file=sys.stderr)
            return 1
        tmp_png = FINAL_DIR / f".{cid}.png.tmp"
        shutil.copyfile(src_png, tmp_png)
        tmp_png.replace(dst_png)
        _write_text_atomic(dst_txt, caption_by_id[cid] + "\n")

    # 6. Whole-dataset verification sweep on exported files.
    final_pngs = sorted(FINAL_DIR.glob("*.png"))
    final_txts = sorted(FINAL_DIR.glob("*.txt"))
    png_stems = {p.stem for p in final_pngs}
    txt_stems = {p.stem for p in final_txts}

    if len(final_pngs) != 400 or len(final_txts) != 400 or png_stems != approved_set or txt_stems != approved_set:
        print(
            f"ERROR: Export pairing mismatch: png={len(final_pngs)} txt={len(final_txts)} "
            f"png_orphans={len(png_stems - txt_stems)} txt_orphans={len(txt_stems - png_stems)}",
            file=sys.stderr,
        )
        return 1

    png_chunk_issues: dict[str, list[str]] = {}
    pil_info_issues: dict[str, list[str]] = {}
    sha_mismatches: list[str] = []
    txt_issues: dict[str, list[str]] = {}

    overall_lengths: list[int] = []
    lengths_by_sheet: dict[str, list[int]] = defaultdict(list)
    sheet_counts: Counter[str] = Counter()
    bg_counts: Counter[str] = Counter()
    view_counts: Counter[str] = Counter()
    res_counts: Counter[str] = Counter()

    spotcheck_items: list[dict[str, Any]] = []

    for cid in approved_ids:
        src_png = STAGE3_PNG_DIR / f"{cid}.png"
        dst_png = FINAL_DIR / f"{cid}.png"
        dst_txt = FINAL_DIR / f"{cid}.txt"

        if dst_png.stat().st_size == 0 or dst_txt.stat().st_size == 0:
            txt_issues[cid] = ["EMPTY_EXPORT_FILE"]
            continue

        if sha256_file(src_png) != sha256_file(dst_png):
            sha_mismatches.append(cid)

        chunks = scan_png_forbidden_chunks(dst_png)
        if chunks:
            png_chunk_issues[cid] = chunks

        with Image.open(dst_png) as im:
            info_keys = sorted(k for k in im.info.keys() if k not in ("dpi",))
            if info_keys:
                pil_info_issues[cid] = info_keys
            w, h = im.size

        raw_txt = dst_txt.read_text(encoding="utf-8")
        if not raw_txt.endswith("\n") or raw_txt.count("\n") != 1:
            txt_issues.setdefault(cid, []).append("BAD_NEWLINE_STRUCTURE")
        cap = raw_txt[:-1] if raw_txt.endswith("\n") else raw_txt
        if not cap.startswith("BTIMELINE2D. "):
            txt_issues.setdefault(cid, []).append("MISSING_TRIGGER_PREFIX")
        errs, wcount = lint_one_caption(cap, meta_by_id[cid])
        if errs:
            txt_issues.setdefault(cid, []).extend(errs)

        st = meta_by_id[cid]["sheet_type"]
        bg = meta_by_id[cid].get("bg_color_name") or "unknown"
        vh = meta_by_id[cid].get("view_hint")
        vh_label = str(vh) if vh is not None else "None"
        res_label = f"{w}x{h}"

        overall_lengths.append(wcount)
        lengths_by_sheet[st].append(wcount)
        sheet_counts[st] += 1
        bg_counts[bg] += 1
        view_counts[vh_label] += 1
        res_counts[res_label] += 1

        adv = advisory_by_id.get(cid)
        spotcheck_items.append(
            {
                "crop_id": cid,
                "batch_id": crop_batch[cid],
                "sheet_type": st,
                "bg_color_name": bg,
                "view_hint": vh,
                "width": w,
                "height": h,
                "word_count": wcount,
                "caption": cap,
                "fixed": cid in fixed_set,
                "rounds_used": rounds_by_crop[cid],
                "defect_codes": adv["defect_codes"] if adv else [],
                "defect_note": adv["notes"] if adv else "",
            }
        )

    if sha_mismatches or png_chunk_issues or pil_info_issues or txt_issues:
        print(
            f"ERROR: Post-export sweep failed! sha_mismatches={len(sha_mismatches)} "
            f"png_chunk_issues={len(png_chunk_issues)} pil_info_issues={len(pil_info_issues)} "
            f"txt_issues={len(txt_issues)}",
            file=sys.stderr,
        )
        return 1

    now_iso = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")

    # 7. Write dataset_summary.json, stage5_verification_audit.json, and 04_caption_spotcheck.html.
    summary: dict[str, Any] = {
        "generated_at": now_iso,
        "trigger_token": "BTIMELINE2D.",
        "total_crops": len(approved_ids),
        "total_png_files": len(final_pngs),
        "total_txt_files": len(final_txts),
        "stale_files_removed": removed_stale,
        "verification_sweep": {
            "exact_1to1_pairing": True,
            "sha256_byte_identical_count": len(approved_ids),
            "forbidden_png_chunks_found": 0,
            "pil_metadata_keys_found": 0,
            "style_word_leaks_found": 0,
            "trigger_prefix_pass_pct": 100.0,
            "lint_errors_found": 0,
        },
        "word_length_stats": {
            "overall": word_stats(overall_lengths),
            "by_sheet_type": {st: word_stats(lengths_by_sheet[st]) for st in sorted(lengths_by_sheet)},
        },
        "breakdowns": {
            "sheet_type": dict(sorted(sheet_counts.items())),
            "bg_color_name": dict(sorted(bg_counts.items())),
            "view_hint": dict(sorted(view_counts.items())),
            "resolution": dict(sorted(res_counts.items())),
        },
        "recommended_repeat_weight": RECOMMENDED_REPEAT_WEIGHT,
        "effective_weighted_samples_estimate": sum(
            sheet_counts[st] * RECOMMENDED_REPEAT_WEIGHT.get(st, 1) for st in sheet_counts
        ),
        "advisory_image_defects_path": str(ADVISORY_PATH),
        "advisory_image_defect_count": len(advisory_list),
    }
    write_json_atomic(SUMMARY_PATH, summary)

    major_defect_counts: Counter[str] = Counter()
    for entry in advisory_list:
        for code in entry.get("defect_codes") or []:
            major_defect_counts[code] += 1

    audit: dict[str, Any] = {
        "generated_at": now_iso,
        "total_batches": len(batch_audits),
        "overall": {
            "total_crops": len(approved_ids),
            "verifier_a_r1_pass_count": total_a_r1_pass,
            "verifier_a_r1_pass_rate_pct": round(100.0 * total_a_r1_pass / len(approved_ids), 2),
            "verifier_b_r1_pass_count": total_b_r1_pass,
            "verifier_b_r1_fail_count": len(approved_ids) - total_b_r1_pass,
            "verifier_b_r1_pass_rate_pct": round(100.0 * total_b_r1_pass / len(approved_ids), 2),
            "total_fixed_crops": len(fixed_set),
            "total_reverification_rounds": total_reverification_rounds,
            "escalation_count": 0,
            "advisory_image_defect_count": len(advisory_list),
            "advisory_defect_code_counts": dict(sorted(major_defect_counts.items())),
        },
        "fixed_crop_ids": sorted(fixed_set),
        "escalations": [],
        "batches": batch_audits,
    }
    write_json_atomic(AUDIT_PATH, audit)

    spotcheck_html = build_spotcheck_html(spotcheck_items, summary, audit)
    _write_text_atomic(HTML_SPOTCHECK_PATH, spotcheck_html)

    print(
        f"[EXPORT OK] {len(approved_ids)} PNG + {len(approved_ids)} TXT exported cleanly to {FINAL_DIR}\n"
        f"  R1 Verifier A: {total_a_r1_pass}/{len(approved_ids)} | "
        f"R1 Verifier B: {total_b_r1_pass}/{len(approved_ids)} ({audit['overall']['verifier_b_r1_pass_rate_pct']}%)\n"
        f"  Total fixed: {len(fixed_set)} | Re-verification rounds: {total_reverification_rounds} | Escalations: 0\n"
        f"  Word length overall: {summary['word_length_stats']['overall']}\n"
        f"  Advisory defects: {len(advisory_list)} -> {ADVISORY_PATH}\n"
        f"  Summary: {SUMMARY_PATH}\n"
        f"  Audit: {AUDIT_PATH}\n"
        f"  Spotcheck HTML: {HTML_SPOTCHECK_PATH}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
