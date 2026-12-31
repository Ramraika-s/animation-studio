"""Stage 5: Qwen3.5-4B content-only captioning, style-leak linting & final LoRA export."""

from __future__ import annotations

import base64
import html
import json
import os
import re
import signal
import subprocess
import time
import urllib.error
import urllib.request
from collections import Counter
from pathlib import Path
from typing import Any, Callable, Optional

from .compat import (
    load_rgb_image,
    save_clean_rgb_png,
    verify_png_no_metadata,
    write_json,
)

TRIGGER_PREFIX = "BTIMELINE2D."

FORBIDDEN_STYLE_PATTERNS: list[tuple[str, str]] = [
    (r"\bcartoonish\b", ""),
    (r"\bcartoon\b", ""),
    (r"\bchibi\b", ""),
    (r"\banime\b", ""),
    (r"\bcel[- ]shad(?:ed|ing)\b", ""),
    (r"\bhand[- ]drawn\b", ""),
    (r"\b(?:thick|black|inked|ink|bold|clean|dark)\s+outlines?\b", ""),
    (r"\boutlines?\b", ""),
    (r"\bvector\b", ""),
    (r"\billustrat(?:ion|ed|ive)\b", ""),
    (r"\bnoseless\b", ""),
    (r"\bdot eyes\b", "small dark eyes"),
    (r"\bcomic[- ]style\b", ""),
    (r"\bdoodle\b", ""),
    (r"\bline[- ]?art\b", ""),
    (r"\bflat art\b", ""),
    (r"\bstorybook style\b", ""),
    (r"\banimation style\b", ""),
    (r"\bmanhwa\b", ""),
    (r"\bmanga\b", ""),
    (r"\b2d\b", ""),
    (r"\bdrawn\b", "depicted"),
]

CaptionFn = Callable[[Path, dict[str, Any]], str]


def load_reject_list(reject_path: Path) -> set[str]:
    if not reject_path.is_file():
        return set()
    rejected: set[str] = set()
    for line in reject_path.read_text(encoding="utf-8").splitlines():
        cleaned = line.split("#", 1)[0].strip()
        if cleaned:
            rejected.add(cleaned)
    return rejected


def find_style_leaks(text: str) -> list[str]:
    body = text
    if body.startswith(TRIGGER_PREFIX):
        body = body[len(TRIGGER_PREFIX) :]
    leaks: list[str] = []
    for pattern, _ in FORBIDDEN_STYLE_PATTERNS:
        for m in re.finditer(pattern, body, flags=re.IGNORECASE):
            leaks.append(m.group(0))
    return leaks


def lint_caption(raw_caption: str, meta: dict[str, Any]) -> str:
    """Enforce exact BTIMELINE2D. trigger, strip style leaks, and guarantee backdrop grounding."""
    text = raw_caption.strip()
    # Strip markdown fences or surrounding quotes.
    text = re.sub(r"^```[a-zA-Z]*\s*|\s*```$", "", text).strip()
    text = text.strip("\"' ")

    # Remove any duplicate/mistyped leading trigger before re-adding canonically.
    text = re.sub(r"^(?:btimeline2d\.?\s*)+", "", text, flags=re.IGNORECASE).strip()

    # Deterministic style-leak scrubber.
    for pattern, repl in FORBIDDEN_STYLE_PATTERNS:
        text = re.sub(pattern, repl, text, flags=re.IGNORECASE)

    # Clean punctuation & article spacing artifacts.
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"\s+([,.;:])", r"\1", text)
    text = re.sub(r"([,;:])\s*([,.;:])", r"\2", text)
    text = re.sub(r"\b(?:in|of)\s+(?:a|an|the)?\s*style\b", "", text, flags=re.IGNORECASE)
    text = re.sub(r"\b(?:a|an)\s+(?=(?:figure|character|portrait|scene|person|man|woman|boy|girl)\b)", "a ", text, flags=re.IGNORECASE)
    text = re.sub(r"\b(?:an)\s+(?=[^aeiouAEIOU\s])", "a ", text)
    text = re.sub(r"\s+", " ", text).strip(" ,;")

    if not text:
        text = "A character portrait"
    if text[0].islower():
        text = text[0].upper() + text[1:]
    if not text.endswith("."):
        text += "."

    # Ensure ground-truth flat background phrase appears verbatim for cutouts.
    is_env = bool(meta.get("is_full_bleed")) or meta.get("sheet_type") == "env_2x2_painted"
    bg_name = meta.get("bg_color_name") or ""
    if not is_env and bg_name.startswith("flat solid ") and bg_name.lower() not in text.lower():
        text = text[:-1].rstrip(" ,;") + f", on a {bg_name}."

    return f"{TRIGGER_PREFIX} {text}"


def _build_vlm_prompt(meta: dict[str, Any]) -> str:
    is_env = bool(meta.get("is_full_bleed")) or meta.get("sheet_type") == "env_2x2_painted"
    hints = [f"sheet_type: {meta.get('sheet_type')}"]
    if meta.get("view_hint"):
        hints.append(f"view_hint: {meta['view_hint']} view (ground truth — do NOT contradict)")
    if meta.get("framing_edge_bottom_expected"):
        hints.append("framing_hint: close-up or medium bust/waist-up framing shot")
    if is_env:
        hints.append("background_hint: full painted environment scene (if no people are visible, write 'empty uninhabited scene')")
    else:
        hints.append(f"background_hint: {meta.get('bg_color_name')} (use this exact phrase)")

    return "\n".join(
        [
            "Write a FLUX.2-Klein Style LoRA training caption for this image.",
            "Ground-truth hints (trust these strictly):",
            *[f"- {h}" for h in hints],
            "",
            "Rules:",
            "1. Start immediately with: BTIMELINE2D.",
            "2. Write 1-2 concise natural prose sentences (15-45 words total).",
            "3. Describe ONLY content: framing (full-body, medium waist-up shot, close-up portrait, wide establishing scene), camera angle (front view, back view, side profile, three-quarter view, low angle, high angle, over-the-shoulder), subject/clothing/skin tone/prop, pose and facial expression (explicitly mention 'wide white shocked eyes and sweat drops' whenever comedic shock appears), and exact background.",
            "4. FORBIDDEN words (never describe art style or medium): cartoon, chibi, anime, 2D, cel-shaded, hand-drawn, ink outlines, vector, illustration, noseless, dot eyes, comic style, doodle, manga, manhwa, line art.",
            "5. Output ONLY the caption text — no quotes, no preamble, no explanation.",
        ]
    )


def _check_vlm_health(base_url: str, timeout: float = 2.0) -> bool:
    try:
        with urllib.request.urlopen(f"{base_url}/health", timeout=timeout) as resp:
            return resp.status == 200
    except Exception:
        return False


class LocalQwenVlmClient:
    """On-demand llama-server lifecycle wrapper for Qwen3.5-4B-UD-Q8_K_XL."""

    def __init__(
        self,
        server_bin: Path = Path("llama.cpp/build/bin/llama-server"),
        model_path: Path = Path("models/Qwen3.5-4B-UD-Q8_K_XL.gguf"),
        mmproj_path: Path = Path("models/mmproj-F16.gguf"),
        host: str = "127.0.0.1",
        port: int = 8091,
        base_url: Optional[str] = None,
        ctx_size: int = 4096,
    ) -> None:
        self.server_bin = server_bin
        self.model_path = model_path
        self.mmproj_path = mmproj_path
        self.host = host
        self.port = port
        self.base_url = (base_url or f"http://{host}:{port}").rstrip("/")
        self.ctx_size = ctx_size
        self._proc: Optional[subprocess.Popen[bytes]] = None
        self.reused = False

    def __enter__(self) -> "LocalQwenVlmClient":
        if _check_vlm_health(self.base_url):
            self.reused = True
            print(f"  [S5] Reusing running llama-server at {self.base_url}")
            return self

        for req in (self.server_bin, self.model_path, self.mmproj_path):
            if not req.is_file():
                raise FileNotFoundError(f"Required local VLM file missing: {req}")

        bin_dir = str(self.server_bin.resolve().parent)
        env = os.environ.copy()
        existing_ld = env.get("LD_LIBRARY_PATH", "")
        env["LD_LIBRARY_PATH"] = f"{bin_dir}:{existing_ld}" if existing_ld else bin_dir

        args = [
            str(self.server_bin),
            "-m",
            str(self.model_path),
            "--mmproj",
            str(self.mmproj_path),
            "--host",
            self.host,
            "--port",
            str(self.port),
            "--reasoning-budget",
            "0",
            "--ctx-size",
            str(self.ctx_size),
            "--no-warmup",
        ]
        print(f"  [S5] Starting local llama-server ({self.model_path.name}) on {self.base_url}...")
        self._proc = subprocess.Popen(
            args,
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        deadline = time.time() + 120.0
        while time.time() < deadline:
            if self._proc.poll() is not None:
                stderr_tail = (self._proc.stderr.read() if self._proc.stderr else b"").decode("utf-8", errors="replace")[-500:]
                raise RuntimeError(f"llama-server exited prematurely (code={self._proc.returncode}): {stderr_tail}")
            if _check_vlm_health(self.base_url):
                print(f"  [S5] llama-server ready at {self.base_url}")
                return self
            time.sleep(0.5)
        raise TimeoutError(f"Timed out waiting for llama-server at {self.base_url}")

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        if self._proc is None:
            return
        try:
            self._proc.send_signal(signal.SIGTERM)
            self._proc.wait(timeout=5)
        except Exception:
            try:
                self._proc.kill()
                self._proc.wait(timeout=3)
            except Exception:
                pass
        self._proc = None

    def caption(self, image_path: Path, meta: dict[str, Any]) -> str:
        img_b64 = base64.b64encode(image_path.read_bytes()).decode("ascii")
        payload = {
            "model": "local-vlm",
            "temperature": 0.15,
            "max_tokens": 160,
            "messages": [
                {
                    "role": "system",
                    "content": "You write crisp, factual, content-only image captions starting with BTIMELINE2D. Never describe artistic style or medium.",
                },
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": _build_vlm_prompt(meta)},
                        {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{img_b64}"}},
                    ],
                },
            ],
        }
        req = urllib.request.Request(
            f"{self.base_url}/v1/chat/completions",
            data=json.dumps(payload).encode("utf-8"),
            headers={"content-type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=180) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        return str(body["choices"][0]["message"]["content"]).strip()


def _write_spotcheck_html(samples: list[dict[str, Any]], out_path: Path) -> None:
    cards: list[str] = []
    for s in samples:
        rel_src = os.path.relpath(s["final_png"], start=out_path.parent)
        cap_escaped = html.escape(s["caption"])
        meta_line = f"{s['crop_id']} | {s['sheet_type']} | {s.get('view_hint') or 'n/a'} | {s.get('bg_hex') or 'env'}"
        cards.append(
            f"""
            <div class="card">
              <img src="{html.escape(rel_src)}" alt="{html.escape(s['crop_id'])}" loading="lazy" />
              <div class="meta">{html.escape(meta_line)}</div>
              <div class="cap">{cap_escaped}</div>
            </div>"""
        )

    doc = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>LoRA Dataset Caption Spotcheck</title>
  <style>
    body {{ font-family: system-ui, sans-serif; background: #121418; color: #eef2f5; margin: 20px; }}
    h1 {{ font-size: 20px; margin-bottom: 14px; }}
    .grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 14px; }}
    .card {{ background: #1d2128; border: 1px solid #303642; border-radius: 8px; overflow: hidden; }}
    .card img {{ width: 100%; height: 260px; object-fit: contain; background: #0f1114; display: block; }}
    .meta {{ padding: 6px 10px; font-size: 11px; color: #9db0c4; background: #171a20; border-top: 1px solid #2b313c; }}
    .cap {{ padding: 8px 10px; font-size: 13px; line-height: 1.4; }}
  </style>
</head>
<body>
  <h1>Stage 5 Caption Spotcheck ({len(samples)} sample pairs)</h1>
  <div class="grid">{''.join(cards)}</div>
</body>
</html>
"""
    out_path.write_text(doc, encoding="utf-8")


def run_stage5(
    stage3_metas: list[dict[str, Any]],
    dirs: dict[str, Path],
    final_dir: Path,
    vlm_port: int = 8091,
    vlm_url: Optional[str] = None,
    force: bool = False,
    caption_fn: Optional[CaptionFn] = None,
) -> dict[str, Any]:
    """Run Stage 5 captioning and final export into lora_dataset_final/."""
    print("=== Stage 5: Qwen3.5-4B Content-Only Captioning & Final Export ===")
    final_dir.mkdir(parents=True, exist_ok=True)
    rejected = load_reject_list(dirs["qa"] / "reject_list.txt")
    approved = [m for m in stage3_metas if m["crop_id"] not in rejected]
    print(f"  [S5] Approved crops: {len(approved)}  |  Rejected via reject_list.txt: {len(stage3_metas) - len(approved)}")

    # Clean stale exports in final_dir for rejected or removed crop_ids.
    approved_ids = {m["crop_id"] for m in approved}
    for p in list(final_dir.glob("*.png")) + list(final_dir.glob("*.txt")):
        if p.stem not in approved_ids:
            p.unlink(missing_ok=True)

    exported_records: list[dict[str, Any]] = []
    style_leak_total = 0
    trigger_ok_count = 0

    def _run_loop(active_caption_fn: CaptionFn) -> None:
        nonlocal style_leak_total, trigger_ok_count
        for idx, meta in enumerate(approved, start=1):
            crop_id = meta["crop_id"]
            src_png = Path(meta["stage3_image_path"])
            cap_cache = dirs["stage5_captions"] / f"{crop_id}.txt"
            if not force and cap_cache.is_file():
                final_cap = cap_cache.read_text(encoding="utf-8").strip()
            else:
                raw_cap = active_caption_fn(src_png, meta)
                final_cap = lint_caption(raw_cap, meta)
                cap_cache.write_text(final_cap + "\n", encoding="utf-8")

            leaks = find_style_leaks(final_cap)
            if leaks:
                # Re-lint once more cleanly if cache had stale leaks.
                final_cap = lint_caption(final_cap, meta)
                cap_cache.write_text(final_cap + "\n", encoding="utf-8")
                leaks = find_style_leaks(final_cap)
            style_leak_total += len(leaks)
            if final_cap.startswith(TRIGGER_PREFIX):
                trigger_ok_count += 1

            dst_png = final_dir / f"{crop_id}.png"
            dst_txt = final_dir / f"{crop_id}.txt"
            rgb = load_rgb_image(src_png)
            save_clean_rgb_png(rgb, dst_png)
            meta_issues = verify_png_no_metadata(dst_png)
            if meta_issues:
                raise RuntimeError(f"Metadata leak detected in final export {dst_png}: {meta_issues}")
            dst_txt.write_text(final_cap + "\n", encoding="utf-8")

            exported_records.append(
                {
                    "crop_id": crop_id,
                    "sheet_type": meta["sheet_type"],
                    "view_hint": meta.get("view_hint"),
                    "bg_hex": meta.get("bg_hex"),
                    "aspect_bucket": f"{meta['output_width']}x{meta['output_height']}",
                    "caption": final_cap,
                    "word_count": len(final_cap.split()),
                    "final_png": str(dst_png),
                    "final_txt": str(dst_txt),
                }
            )
            if idx % 25 == 0 or idx == len(approved):
                print(f"  [S5] Captioned & exported: {idx}/{len(approved)}")

    if caption_fn is not None:
        _run_loop(caption_fn)
    else:
        with LocalQwenVlmClient(port=vlm_port, base_url=vlm_url) as client:
            _run_loop(client.caption)

    # Build diverse spotcheck sample (up to 48 pairs across all sheet types).
    samples: list[dict[str, Any]] = []
    by_type: dict[str, list[dict[str, Any]]] = {}
    for rec in exported_records:
        by_type.setdefault(rec["sheet_type"], []).append(rec)
    max_samples = 48
    round_i = 0
    while len(samples) < min(max_samples, len(exported_records)):
        added = False
        for stype in sorted(by_type.keys()):
            lst = by_type[stype]
            if round_i < len(lst):
                samples.append(lst[round_i])
                added = True
                if len(samples) >= max_samples:
                    break
        if not added:
            break
        round_i += 1

    spotcheck_html = dirs["qa"] / "04_caption_spotcheck.html"
    _write_spotcheck_html(samples, spotcheck_html)

    summary = {
        "final_dir": str(final_dir),
        "total_exported": len(exported_records),
        "rejected_count": len(stage3_metas) - len(approved),
        "trigger_prefix": TRIGGER_PREFIX,
        "trigger_verified_count": trigger_ok_count,
        "trigger_pass_rate": round(trigger_ok_count / max(1, len(exported_records)), 4),
        "style_leak_count": style_leak_total,
        "aspect_buckets": dict(Counter(r["aspect_bucket"] for r in exported_records)),
        "background_buckets": dict(Counter(r["bg_hex"] or "env_painted" for r in exported_records)),
        "sheet_type_buckets": dict(Counter(r["sheet_type"] for r in exported_records)),
        "spotcheck_html": str(spotcheck_html),
    }
    write_json(final_dir / "dataset_summary.json", summary)
    print(f"  [S5] Final summary written: {final_dir / 'dataset_summary.json'}")
    print(f"  [S5] Spotcheck HTML written: {spotcheck_html}\n")
    return summary
