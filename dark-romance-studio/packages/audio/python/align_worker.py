#!/usr/bin/env python3
"""Local Fedora word-level alignment worker powered by faster-whisper (MIT).

Runs on CPU (int8) or auto device with word_timestamps=True on synthesized WAV files,
producing word-level JSON compatible with @<studio>/audio's fromAsrJsonToWords().
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
import wave


def get_wav_duration_sec(wav_path: Path) -> float:
    try:
        with wave.open(str(wav_path), "rb") as wf:
            frames = wf.getnframes()
            rate = max(1, wf.getframerate())
            return round(frames / float(rate), 3)
    except (wave.Error, OSError):
        return 1.0


def mock_align(wav_path: Path, text: str) -> dict:
    dur = max(0.2, get_wav_duration_sec(wav_path))
    tokens = [t for t in text.strip().split() if t] or ["speech"]
    step = dur / float(len(tokens))
    words = []
    for i, tok in enumerate(tokens):
        start = round(i * step, 3)
        end = round(min(dur, (i + 1) * step), 3)
        words.append({"word": tok, "start": start, "end": max(start, end), "probability": 0.99})
    return {"engine": "faster-whisper-mock", "duration_sec": dur, "words": words}


def whisper_align(wav_path: Path, model_size: str, language: str | None, device: str, compute_type: str) -> dict:
    from faster_whisper import WhisperModel  # type: ignore

    model = WhisperModel(model_size, device=device, compute_type=compute_type)
    segments, info = model.transcribe(
        str(wav_path),
        language=language if language in ("en", "hi") else None,
        word_timestamps=True,
        vad_filter=True,
    )
    words = []
    for seg in segments:
        for w in getattr(seg, "words", None) or []:
            tok = (w.word or "").strip()
            if not tok:
                continue
            words.append({
                "word": tok,
                "start": round(float(w.start), 3),
                "end": round(max(float(w.start), float(w.end)), 3),
                "probability": round(float(getattr(w, "probability", 1.0)), 4),
            })
    return {
        "engine": "faster-whisper",
        "model": model_size,
        "duration_sec": round(float(getattr(info, "duration", 0.0)), 3),
        "words": words,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Local faster-whisper word-level aligner")
    parser.add_argument("--wav", required=True, help="Input WAV path")
    parser.add_argument("--output", required=True, help="Output JSON path")
    parser.add_argument("--model", default="base", help="faster-whisper model size (tiny/base/small/medium)")
    parser.add_argument("--language", default=None, help="Language hint (en, hi, or omit for auto)")
    parser.add_argument("--device", default="cpu", help="Device (cpu or cuda)")
    parser.add_argument("--compute-type", default="int8", help="Compute type (int8/float16/float32)")
    parser.add_argument("--text", default="", help="Optional reference text for --mock-backend")
    parser.add_argument("--mock-backend", action="store_true", help="Emit deterministic mock timestamps without loading Whisper")
    args = parser.parse_args(argv)

    wav_path = Path(args.wav)
    if not wav_path.is_file():
        print(f"WAV file not found: {wav_path}", file=sys.stderr)
        return 1

    if args.mock_backend:
        payload = mock_align(wav_path, args.text)
    else:
        payload = whisper_align(wav_path, args.model, args.language, args.device, args.compute_type)

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
