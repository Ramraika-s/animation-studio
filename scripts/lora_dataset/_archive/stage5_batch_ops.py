"""Batch state, gold example locking, and progress helper for Stage 5 LoRA captioning.

Uses Python 3.12+ stdlib only.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
BATCHES_DIR = WORKSPACE_ROOT / "shows" / "_forges" / "lora_dataset_work" / "stage5_batches"


def read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def write_json_atomic(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    tmp.replace(path)


def cmd_lock_gold() -> int:
    b0_dir = BATCHES_DIR / "batch_00"
    locked = read_json(b0_dir / "batch_locked.json")
    meta = read_json(b0_dir / "batch_meta.json")
    meta_by_id = {c["crop_id"]: c for c in meta["crops"]}

    examples: list[dict[str, Any]] = []
    for cid, cap in locked["captions"].items():
        m = meta_by_id[cid]
        examples.append(
            {
                "crop_id": cid,
                "sheet_type": m["sheet_type"],
                "view_hint": m.get("view_hint"),
                "bg_color_name": m.get("bg_color_name"),
                "framing_edge_bottom_expected": bool(m.get("framing_edge_bottom_expected", False)),
                "word_count": len(cap.split()),
                "caption": cap,
            }
        )

    gold = {
        "source_batch": "batch_00",
        "locked_at": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "trigger_prefix": "BTIMELINE2D. ",
        "word_limits": {
            "min_total_words": 16,
            "max_isolated_words": 52,
            "max_env_words": 60,
        },
        "canonical_framing_phrases": {
            "character_and_isolated": [
                "full-body",
                "knee-up shot",
                "medium waist-up shot",
                "medium close-up bust shot",
                "extreme close-up portrait",
                "isolated object",
                "isolated animal",
                "isolated vehicle",
            ],
            "env_2x2_painted": [
                "wide establishing shot",
                "medium wide shot",
                "close over-the-shoulder shot",
            ],
        },
        "canonical_camera_angle_phrases": [
            "front view",
            "back view",
            "side profile facing left",
            "side profile facing right",
            "three-quarter front view",
            "three-quarter back view",
            "low angle looking up",
            "high angle looking down",
            "over-the-shoulder rear view",
        ],
        "gold_examples": examples,
    }
    out_path = BATCHES_DIR / "gold_examples.json"
    write_json_atomic(out_path, gold)
    print(f"[GOLD] Locked {len(examples)} approved Pilot Batch 0 captions -> {out_path}")
    return 0


def _discover_rounds(batch_dir: Path) -> list[int]:
    rounds: set[int] = set()
    for p in batch_dir.glob("captions_r*.json"):
        m = re.match(r"^captions_r(\d+)\.json$", p.name)
        if m:
            rounds.add(int(m.group(1)))
    return sorted(rounds)


def cmd_lock_batch(batch_id: str) -> int:
    b_dir = BATCHES_DIR / batch_id
    if not b_dir.is_dir():
        print(f"ERROR: Batch directory not found: {b_dir}", file=sys.stderr)
        return 1

    meta = read_json(b_dir / "batch_meta.json")
    expected_ids = [c["crop_id"] for c in meta["crops"]]
    total = len(expected_ids)

    rounds = _discover_rounds(b_dir)
    if not rounds:
        print(f"ERROR: No captions_r*.json found in {b_dir}", file=sys.stderr)
        return 1
    max_round = max(rounds)

    latest_caps_path = b_dir / f"captions_r{max_round}.json"
    latest_lint_path = b_dir / f"lint_report_r{max_round}.json"
    if not latest_lint_path.is_file():
        print(f"ERROR: Missing latest lint report: {latest_lint_path}", file=sys.stderr)
        return 1

    latest_caps_raw = read_json(latest_caps_path)
    latest_caps = latest_caps_raw.get("captions", latest_caps_raw)
    latest_lint = read_json(latest_lint_path)
    if latest_lint.get("failed_count") != 0 or latest_lint.get("passed_count") != total:
        print(
            f"ERROR: Latest lint report {latest_lint_path.name} not clean: "
            f"PASS={latest_lint.get('passed_count')}/{total}, FAIL={latest_lint.get('failed_count')}",
            file=sys.stderr,
        )
        return 1

    # Gather visual verifier reports across rounds 1..max_round.
    verify_reports: dict[int, dict[str, Any]] = {}
    for r in rounds:
        vp = b_dir / f"verify_report_r{r}.json"
        if not vp.is_file():
            print(f"ERROR: Missing verify report for round {r}: {vp}", file=sys.stderr)
            return 1
        verify_reports[r] = read_json(vp)

    # Track latest visual status per crop_id across rounds in order.
    latest_visual_status: dict[str, tuple[int, str]] = {}
    for r in rounds:
        res_map = verify_reports[r].get("results", {})
        for cid, entry in res_map.items():
            latest_visual_status[cid] = (r, entry.get("status", "UNKNOWN"))

    unverified_or_failed: list[str] = []
    for cid in expected_ids:
        if cid not in latest_caps:
            unverified_or_failed.append(f"{cid}:MISSING_CAPTION")
        elif cid not in latest_visual_status:
            unverified_or_failed.append(f"{cid}:NEVER_VISUALLY_VERIFIED")
        else:
            r_seen, st = latest_visual_status[cid]
            if st != "PASS":
                unverified_or_failed.append(f"{cid}:LATEST_R{r_seen}={st}")

    if unverified_or_failed:
        print(f"ERROR: Cannot lock {batch_id}; unverified/failing crops: {unverified_or_failed}", file=sys.stderr)
        return 1

    lint_r1 = read_json(b_dir / "lint_report_r1.json") if (b_dir / "lint_report_r1.json").is_file() else latest_lint
    ver_r1 = verify_reports[1]
    ver_r1_res = ver_r1.get("results", {})
    lint_r1_res = lint_r1.get("results", {})

    r1_b_pass = sum(1 for cid in expected_ids if ver_r1_res.get(cid, {}).get("status") == "PASS")
    r1_b_fail = total - r1_b_pass

    fixed_ids = sorted(
        cid
        for cid in expected_ids
        if lint_r1_res.get(cid, {}).get("status") != "PASS" or ver_r1_res.get(cid, {}).get("status") != "PASS"
    )

    locked_payload = {
        "batch_id": batch_id,
        "is_pilot": bool(meta.get("is_pilot", False)),
        "locked_at": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
        "rounds_used": max_round,
        "total_crops": total,
        "verifier_a_r1_pass_count": int(lint_r1.get("passed_count", 0)),
        f"verifier_a_r{max_round}_pass_count": int(latest_lint.get("passed_count", 0)),
        "verifier_b_r1_pass_count": r1_b_pass,
        "verifier_b_r1_fail_count": r1_b_fail,
        "fixed_crop_ids": fixed_ids,
        "escalated_crop_ids": [],
        "captions": {cid: latest_caps[cid] for cid in expected_ids},
    }
    if max_round >= 2:
        for r in range(2, max_round + 1):
            rr = verify_reports[r].get("results", {})
            locked_payload[f"verifier_c_r{r}_pass_count"] = sum(1 for v in rr.values() if v.get("status") == "PASS")
            locked_payload[f"verifier_c_r{r}_fail_count"] = sum(1 for v in rr.values() if v.get("status") != "PASS")

    out_path = b_dir / "batch_locked.json"
    write_json_atomic(out_path, locked_payload)
    print(
        f"[LOCKED] {batch_id}: {total}/{total} crops | rounds={max_round} | "
        f"R1 VerifierA={lint_r1.get('passed_count')}/{total} | R1 VerifierB={r1_b_pass}/{total} | "
        f"fixed={len(fixed_ids)} -> {out_path}"
    )
    return 0


def cmd_progress() -> int:
    manifest = read_json(BATCHES_DIR / "manifest_batches.json")
    locked_crops = 0
    total_crops = 0
    locked_batches: list[str] = []
    pending_batches: list[str] = []
    r1_pass_sum = 0
    fixed_sum = 0
    for b in manifest["batches"]:
        bid = b["batch_id"]
        cnt = int(b["crop_count"])
        total_crops += cnt
        lp = BATCHES_DIR / bid / "batch_locked.json"
        if lp.is_file():
            data = read_json(lp)
            locked_batches.append(bid)
            locked_crops += int(data["total_crops"])
            r1_pass_sum += int(data["verifier_b_r1_pass_count"])
            fixed_sum += len(data.get("fixed_crop_ids", []))
        else:
            pending_batches.append(bid)
    rate = (100.0 * r1_pass_sum / locked_crops) if locked_crops else 0.0
    print(
        f"[PROGRESS] Locked batches: {len(locked_batches)}/{len(manifest['batches'])} "
        f"({locked_crops}/{total_crops} crops) | R1 VerifierB pass: {r1_pass_sum}/{locked_crops} ({rate:.1f}%) | "
        f"total fixed: {fixed_sum} | pending: {pending_batches}"
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Stage 5 batch state helper.")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("lock-gold", help="Lock approved Pilot Batch 0 captions as gold_examples.json.")
    p_lock = sub.add_parser("lock-batch", help="Verify and lock a batch into batch_locked.json.")
    p_lock.add_argument("--batch", required=True, help="Batch ID, e.g. batch_01")
    sub.add_parser("progress", help="Print Stage 5 batch progress summary.")
    args = parser.parse_args()

    if args.cmd == "lock-gold":
        return cmd_lock_gold()
    if args.cmd == "lock-batch":
        return cmd_lock_batch(args.batch)
    if args.cmd == "progress":
        return cmd_progress()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
