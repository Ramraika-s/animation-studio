#!/usr/bin/env python3
"""Thin local TTS inference worker stub for optional commercial-safe engines.

Heavy ML packages (torch, transformers, chatterbox, f5-tts, parler-tts) are
imported lazily so inspecting or importing this script never fails in a minimal
Batch 2 environment.
"""

from __future__ import annotations

import argparse
import importlib.util
import sys

ENGINE_REQUIREMENTS: dict[str, dict[str, str]] = {
    "orpheus_3b": {
        "module": "orpheus_cpp",
        "license": "Apache-2.0",
        "install": "Run a local GGUF/llama.cpp Orpheus 3B server (set ORPHEUS_SERVER_URL) or install `orpheus_cpp` / `llama_cpp` in a dedicated .venv.",
    },
    "chatterbox_multilingual": {
        "module": "chatterbox",
        "license": "MIT",
        "install": "Install in a dedicated .venv with `pip install chatterbox-tts` (MIT) and provide reference audio weights.",
    },
    "indic_f5": {
        "module": "f5_tts",
        "license": "MIT",
        "install": "Install in a dedicated .venv with AI4Bharat IndicF5 weights (MIT) via `pip install f5-tts`.",
    },
    "indic_parler_tts": {
        "module": "parler_tts",
        "license": "Apache-2.0",
        "install": "Install in a dedicated .venv with AI4Bharat Indic Parler-TTS (Apache-2.0) via `pip install parler-tts`.",
    },
}


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Local commercial-safe TTS worker (Chatterbox Multilingual, IndicF5, Indic Parler-TTS)."
    )
    parser.add_argument(
        "--engine",
        required=True,
        choices=sorted(ENGINE_REQUIREMENTS.keys()),
        help="Approved local TTS engine identifier.",
    )
    parser.add_argument("--text", default="", help="Normalized dialogue text to synthesize.")
    parser.add_argument("--voice-id", default="default", help="Voice ID or speaker profile.")
    parser.add_argument("--language", default="hi", choices=["en", "hi", "hinglish"])
    parser.add_argument("--speed", type=float, default=1.0)
    parser.add_argument("--emotion-tag", default=None)
    parser.add_argument("--output", default=None, help="Output WAV path.")
    parser.add_argument(
        "--check",
        action="store_true",
        help="Only check whether optional Python runtime weights/packages are installed.",
    )
    return parser


def _check_orpheus_available() -> bool:
    if importlib.util.find_spec("orpheus_cpp") is not None:
        return True
    if importlib.util.find_spec("llama_cpp") is not None:
        return True
    import os
    import urllib.request

    server_url = os.environ.get("ORPHEUS_SERVER_URL", "").strip()
    if not server_url:
        return False
    try:
        with urllib.request.urlopen(server_url.rstrip("/") + "/health", timeout=2) as resp:
            return 200 <= resp.status < 500
    except OSError:
        return False


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    spec = ENGINE_REQUIREMENTS[args.engine]
    module_name = spec["module"]
    available = (
        _check_orpheus_available()
        if args.engine == "orpheus_3b"
        else importlib.util.find_spec(module_name) is not None
    )

    if args.check:
        if available:
            print(f"[OK] {args.engine} ({spec['license']}): module '{module_name}' is available.")
            return 0
        print(
            f"[MISSING] {args.engine} ({spec['license']}): module '{module_name}' not installed.\n"
            f"Setup: {spec['install']}",
            file=sys.stderr,
        )
        return 1

    if not args.text or not args.output:
        parser.error("--text and --output are required unless --check is specified.")

    if not available:
        print(
            f"Cannot run {args.engine} locally: optional package '{module_name}' is missing.\n"
            f"Setup: {spec['install']}",
            file=sys.stderr,
        )
        return 2

    print(
        f"Runtime package '{module_name}' found for {args.engine}, but local weight execution "
        "is configured outside this minimal stub. Bind your local model checkpoint or use "
        "exportDialogueJob() for cloud GPU synthesis.",
        file=sys.stderr,
    )
    return 3


if __name__ == "__main__":
    raise SystemExit(main())
