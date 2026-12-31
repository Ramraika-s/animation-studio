"""Verifier A: Deterministic Python linter for Stage 5 LoRA captions.

Uses Python 3.12+ stdlib only (no external dependencies).
Exit code 0 iff failed_count == 0; exit code 1 otherwise.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

TRIGGER_PREFIX = "BTIMELINE2D. "
MIN_TOTAL_WORDS = 16
MAX_ISOLATED_WORDS = 52
MAX_ENV_WORDS = 60
MIN_BODY_WORDS = 15

SOLID_BACKDROPS = (
    "flat solid sage-grey background",
    "flat solid warm cream background",
    "flat solid light cool grey background",
)

# Production Asset Forge backdrop hygiene (empirically verified post-Phase 4B):
# #8FA89B sage-grey leaks dark floor shadows under boots during FLUX.2-klein generation.
FORBIDDEN_FORGE_BACKDROP_HEX = frozenset({"#8fa89b"})
FORBIDDEN_FORGE_BACKDROP_TERMS = (
    r"#8fa89b",
    r"sage-grey",
    r"sage grey",
    r"sage_grey",
    r"sage-gray",
    r"sage gray",
)
FORBIDDEN_FORGE_BACKDROP_RES = [
    (term, re.compile(rf"(?<![a-z0-9]){term}(?![a-z0-9])", flags=re.IGNORECASE))
    for term in FORBIDDEN_FORGE_BACKDROP_TERMS
]
PRODUCTION_WARM_CREAM_HEX = "#F2EDE4"
PRODUCTION_COOL_GREY_HEX = "#DDE2E5"
PRODUCTION_WARM_CREAM_PHRASE = "flat solid warm cream background"
PRODUCTION_COOL_GREY_PHRASE = "flat solid light cool grey background"

# Empirically verified stray-shadow guard (Option A test):
# Asking for literal "dark oval shadow(s)" causes FLUX.2-klein to paint stray black coaster discs
# across empty floors. Use grounded wording like "standing firmly on the floor" instead.
FORBIDDEN_STRAY_SHADOW_TERMS = (
    r"dark oval shadow",
    r"dark oval shadows",
    r"oval shadows",
    r"oval shadow under",
)
FORBIDDEN_STRAY_SHADOW_RES = [
    (term, re.compile(rf"(?<![a-z0-9]){term}(?![a-z0-9])", flags=re.IGNORECASE))
    for term in FORBIDDEN_STRAY_SHADOW_TERMS
]


def find_forbidden_shadow_hits(prompt: str) -> list[str]:
    """Return list of forbidden literal oval-shadow phrases found in a forge prompt."""
    return sorted({term for term, rx in FORBIDDEN_STRAY_SHADOW_RES if rx.search(prompt)})


def find_forbidden_backdrop_hits(prompt: str, bg_hex: str | None = None) -> list[str]:
    """Return list of forbidden sage-grey backdrop tokens found in bg_hex or prompt."""
    hits: list[str] = []
    if bg_hex and bg_hex.strip().lower() in FORBIDDEN_FORGE_BACKDROP_HEX:
        hits.append(bg_hex.strip().upper())
    for term, rx in FORBIDDEN_FORGE_BACKDROP_RES:
        if rx.search(prompt):
            hits.append(term)
    return sorted(set(hits))

CHARACTER_ISOLATED_FRAMING = (
    "full-body",
    "knee-up shot",
    "medium waist-up shot",
    "medium close-up bust shot",
    "extreme close-up portrait",
    "isolated object",
    "isolated animal",
    "isolated vehicle",
)

ENV_FRAMING = (
    "wide establishing shot",
    "medium wide shot",
    "close over-the-shoulder shot",
)

ISOLATED_ONLY_FRAMING = (
    "isolated object",
    "isolated animal",
    "isolated vehicle",
)

CANONICAL_ANGLES = (
    "front view",
    "back view",
    "side profile facing left",
    "side profile facing right",
    "three-quarter front view",
    "three-quarter back view",
    "low angle looking up",
    "high angle looking down",
    "over-the-shoulder rear view",
)

BACK_ANGLES = (
    "back view",
    "three-quarter back view",
    "over-the-shoulder rear view",
)

FRONT_ANGLES = (
    "front view",
    "three-quarter front view",
)

GLANCE_BACK_PHRASES = (
    "looking back over",
    "glancing back over",
    "head turned in profile",
)

META_OPENER_RE = re.compile(
    r"^(?:this\s+image|the\s+image|an?\s+image|image\s+of|depicts?|depicting|shows?|showing|"
    r"features?|featuring|illustrates?|portrays?|a\s+picture\s+of|here\s+is)\b",
    flags=re.IGNORECASE,
)

# Strict style-leak banlist (case-insensitive word-boundary regexes checked on body after BTIMELINE2D.).
STYLE_LEAK_TERMS = [
    r"cartoonish",
    r"cartoon",
    r"chibi",
    r"anime",
    r"2d",
    r"cel-shaded",
    r"cel shaded",
    r"cel shading",
    r"cel-shading",
    r"hand-drawn",
    r"hand drawn",
    r"ink",
    r"inked",
    r"inking",
    r"outline",
    r"outlines",
    r"outlined",
    r"line art",
    r"lineart",
    r"line-art",
    r"vector",
    r"illustration",
    r"illustrated",
    r"illustrative",
    r"drawing",
    r"drawn",
    r"sketch",
    r"sketched",
    r"sketchy",
    r"noseless",
    r"dot eyes",
    r"black dot",
    r"bead eyes",
    r"beady eyes",
    r"comic",
    r"comics",
    r"clipart",
    r"clip art",
    r"digital art",
    r"flat shading",
    r"flat-shaded",
    r"flat-colored",
    r"flat colored",
    r"stylized",
    r"stylised",
    r"minimalist",
    r"painting",
    r"painted",
    r"animated",
    r"animation",
    r"character sheet",
    r"turnaround",
    r"sprite",
    r"reference sheet",
    r"asset",
    r"assets",
    r"sticker",
    r"doodle",
    r"manga",
    r"manhwa",
    r"storybook style",
]

STYLE_LEAK_RES = [(term, re.compile(rf"\b{term}\b", flags=re.IGNORECASE)) for term in STYLE_LEAK_TERMS]

BACK_FACE_HALLUCINATION_TERMS = [
    r"smiling",
    r"smile",
    r"grinning",
    r"grin",
    r"frowning",
    r"frown",
    r"squinting",
    r"eyes closed",
    r"closed eyes",
    r"open mouth",
    r"smirk",
    r"smirking",
    r"eyebrows",
    r"eyebrow",
    r"wide white shocked eyes",
    r"shocked eyes",
    r"wide eyes",
    r"blushing",
    r"mustache",
    r"moustache",
    r"facial expression",
]

BACK_FACE_RES = [(term, re.compile(rf"\b{term}\b", flags=re.IGNORECASE)) for term in BACK_FACE_HALLUCINATION_TERMS]


def _has_phrase(text_lower: str, phrase: str) -> bool:
    return bool(re.search(rf"(?<![a-z0-9]){re.escape(phrase)}(?![a-z0-9])", text_lower))


def lint_one_caption(caption: Any, crop_meta: dict[str, Any]) -> tuple[list[str], int]:
    errors: list[str] = []
    if not isinstance(caption, str):
        return ["NOT_STRING"], 0

    if not caption:
        return ["EMPTY_CAPTION"], 0

    # Check raw whitespace / single-line / formatting hygiene before stripping.
    if caption != caption.strip():
        errors.append("LEADING_OR_TRAILING_WHITESPACE")
    if any(ch in caption for ch in ("\n", "\r", "\t")):
        errors.append("MULTILINE_OR_TAB")
    if "  " in caption:
        errors.append("DOUBLE_SPACE")
    if any(ch in caption for ch in ("`", "*", "_", '"', "\u201c", "\u201d")):
        errors.append("FORBIDDEN_MARKDOWN_OR_QUOTE")

    # Exact prefix check.
    if not caption.startswith(TRIGGER_PREFIX):
        errors.append("BAD_PREFIX")
        body = re.sub(r"^\s*btimeline2d\.?\s*", "", caption, flags=re.IGNORECASE)
    else:
        body = caption[len(TRIGGER_PREFIX) :]

    if not caption.rstrip().endswith("."):
        errors.append("MISSING_TRAILING_PERIOD")

    # Check for duplicate trigger inside body.
    if "btimeline2d" in body.lower():
        errors.append("DUPLICATE_TRIGGER")

    sheet_type = crop_meta.get("sheet_type", "")
    is_env = sheet_type == "env_2x2_painted"
    max_words = MAX_ENV_WORDS if is_env else MAX_ISOLATED_WORDS

    total_words = len(caption.split())
    body_words = len(body.split())
    if total_words < MIN_TOTAL_WORDS or total_words > max_words:
        errors.append(f"WORD_COUNT_OUT_OF_RANGE:{total_words}(limit={MIN_TOTAL_WORDS}-{max_words})")
    if body_words < MIN_BODY_WORDS:
        errors.append(f"BODY_TOO_SHORT:{body_words}")

    # Meta-opener check.
    m_meta = META_OPENER_RE.search(body.lstrip())
    if m_meta:
        errors.append(f"META_OPENER:{m_meta.group(0)}")

    # Strict style-leak banlist.
    leaks: list[str] = []
    for term, rx in STYLE_LEAK_RES:
        if rx.search(body):
            leaks.append(term)
    if leaks:
        errors.append(f"STYLE_LEAK:{','.join(sorted(set(leaks)))}")

    body_lower = body.lower()
    bg_name = (crop_meta.get("bg_color_name") or "").strip().lower()
    view_hint = crop_meta.get("view_hint")
    framing_edge_bottom = bool(crop_meta.get("framing_edge_bottom_expected", False))

    # Backdrop consistency.
    if is_env:
        if "flat solid" in body_lower:
            errors.append("ENV_CONTAINS_FLAT_SOLID")
    else:
        expected_phrase = f"on a {bg_name}"
        if not bg_name.startswith("flat solid ") or expected_phrase not in body_lower:
            errors.append(f"BACKDROP_MISSING:{expected_phrase}")
        for other_bg in SOLID_BACKDROPS:
            if other_bg != bg_name and other_bg in body_lower:
                errors.append(f"WRONG_BACKDROP:{other_bg}")

    # Canonical framing phrase compliance.
    if is_env:
        if not any(_has_phrase(body_lower, p) for p in ENV_FRAMING):
            errors.append("MISSING_CANONICAL_ENV_FRAMING")
        bad_iso = [p for p in ISOLATED_ONLY_FRAMING if _has_phrase(body_lower, p)]
        if bad_iso:
            errors.append(f"ENV_HAS_ISOLATED_FRAMING:{','.join(bad_iso)}")
    else:
        if not any(_has_phrase(body_lower, p) for p in CHARACTER_ISOLATED_FRAMING):
            errors.append("MISSING_CANONICAL_FRAMING")
        is_bottom_cropped = bool(crop_meta["anchored_bottom"]) if "anchored_bottom" in crop_meta else framing_edge_bottom
        if is_bottom_cropped and _has_phrase(body_lower, "full-body"):
            errors.append("FRAMING_CUTOFF_CONFLICTS_FULL_BODY")

    # Canonical camera-angle phrase compliance.
    matched_angles = [p for p in CANONICAL_ANGLES if _has_phrase(body_lower, p)]
    if not matched_angles:
        errors.append("MISSING_CANONICAL_ANGLE")

    if view_hint == "back":
        if not any(_has_phrase(body_lower, p) for p in BACK_ANGLES):
            errors.append("BACK_HINT_MISSING_BACK_ANGLE")
        bad_front = [p for p in FRONT_ANGLES if _has_phrase(body_lower, p)]
        if bad_front:
            errors.append(f"BACK_HINT_CONFLICTS_FRONT:{','.join(bad_front)}")
    elif view_hint == "front":
        bad_back = [p for p in ("back view", "over-the-shoulder rear view") if _has_phrase(body_lower, p)]
        if bad_back:
            errors.append(f"FRONT_HINT_CONFLICTS_BACK:{','.join(bad_back)}")

    # Back-view face-hallucination guard.
    is_back_view = (view_hint == "back") or any(_has_phrase(body_lower, p) for p in BACK_ANGLES)
    has_glance_back = any(p in body_lower for p in GLANCE_BACK_PHRASES)
    if is_back_view and not has_glance_back:
        face_hits: list[str] = []
        for term, rx in BACK_FACE_RES:
            if rx.search(body):
                face_hits.append(term)
        if face_hits:
            errors.append(f"BACK_VIEW_FACE_HALLUCINATION:{','.join(sorted(set(face_hits)))}")

    return errors, total_words


def load_captions_map(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if isinstance(data, dict) and isinstance(data.get("captions"), dict):
        return data["captions"]
    if isinstance(data, dict):
        return data
    raise ValueError(f"Expected JSON object mapping crop_id -> caption in {path}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Verifier A deterministic linter for Stage 5 LoRA captions.")
    parser.add_argument("--captions", type=Path, required=True, help="Path to captions JSON file.")
    parser.add_argument("--batch-meta", type=Path, required=True, help="Path to batch_meta.json file.")
    parser.add_argument("--out", type=Path, default=None, help="Optional output path for lint report JSON.")
    args = parser.parse_args()

    captions_map = load_captions_map(args.captions)
    with args.batch_meta.open("r", encoding="utf-8") as f:
        batch_meta = json.load(f)

    batch_id = batch_meta.get("batch_id", args.batch_meta.parent.name)
    crops = batch_meta["crops"]
    expected_ids = [c["crop_id"] for c in crops]
    expected_set = set(expected_ids)
    actual_set = set(captions_map.keys())

    extra_ids = sorted(actual_set - expected_set)
    results: dict[str, dict[str, Any]] = {}
    passed_count = 0
    failed_count = 0

    for crop_meta in crops:
        cid = crop_meta["crop_id"]
        if cid not in captions_map:
            results[cid] = {"status": "FAIL", "word_count": 0, "errors": ["MISSING_KEY"]}
            failed_count += 1
            continue
        errors, wc = lint_one_caption(captions_map[cid], crop_meta)
        status = "PASS" if not errors else "FAIL"
        if status == "PASS":
            passed_count += 1
        else:
            failed_count += 1
        results[cid] = {"status": status, "word_count": wc, "errors": errors}

    for eid in extra_ids:
        results[eid] = {"status": "FAIL", "word_count": 0, "errors": ["UNEXPECTED_EXTRA_KEY"]}
        failed_count += 1

    report = {
        "batch_id": batch_id,
        "total": len(expected_ids),
        "passed_count": passed_count,
        "failed_count": failed_count,
        "extra_keys": extra_ids,
        "results": results,
    }

    if args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        tmp = args.out.with_suffix(args.out.suffix + ".tmp")
        with tmp.open("w", encoding="utf-8") as f:
            json.dump(report, f, indent=2, ensure_ascii=False)
            f.write("\n")
        tmp.replace(args.out)

    print(f"[VERIFIER A] {batch_id}: PASS={passed_count}/{len(expected_ids)}  FAIL={failed_count}  extra={len(extra_ids)}")
    for cid, res in results.items():
        if res["status"] == "FAIL":
            print(f"  FAIL {cid} (wc={res['word_count']}): {res['errors']}")

    return 0 if failed_count == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
