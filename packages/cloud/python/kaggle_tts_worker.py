#!/usr/bin/env python3
"""Split-GPU TTS worker for Kaggle T4 x 2 (degrades cleanly to single GPU on Colab).

Consumes `dialogue_job.json` exported by `@animation-studio/audio`, shards
uncached lines across available CUDA devices (`cuda:0`, `cuda:1`) using Python
`spawn` (NEVER `fork`, preventing PyTorch CUDA re-init crashes on Linux),
enforces a strict commercial-safe voice allowlist + internal wall-clock cutoff,
and writes `output_manifest.json` (including `remaining_hashes` on partial runs).
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import math
import multiprocessing as mp
import os
from pathlib import Path
import re
import struct
import sys
import time
from typing import Any

APPROVED_CLOUD_ENGINES: dict[str, dict[str, str]] = {
    "maya2_native": {
        "model": "Maya 2 Native (Maya3)",
        "provider": "Maya Research",
        "license": "Apache-2.0",
    },
    "orpheus_3b": {
        "model": "Orpheus 3B",
        "provider": "Canopy Labs",
        "license": "Apache-2.0",
    },
    "chatterbox_multilingual": {
        "model": "Chatterbox Multilingual",
        "provider": "Resemble AI",
        "license": "MIT",
    },
}

BANNED_TOKENS = (
    "xttsv2",
    "mmstts",
    "dia2",
    "vibevoice",
    "fishaudios2pro",
    "flux2klein9b",
    "edgetts",
    "kokoro",
)


def _normalize_token(value: str) -> str:
    return re.sub(r"[\s._\-/:]+", "", value.lower())


def assert_commercial_safe_line(line: dict[str, Any]) -> None:
    engine = str(line.get("engine", ""))
    model = str(line.get("model", ""))
    norm = _normalize_token(f"{engine} {model}")
    for banned in BANNED_TOKENS:
        if banned in norm:
            raise ValueError(f"Refusing banned/removed model in job line {line.get('line_id')}: {model}")
    if engine not in APPROVED_CLOUD_ENGINES:
        raise ValueError(
            f"Unsupported cloud TTS engine '{engine}' in line {line.get('line_id')}. "
            f"Approved engines: {', '.join(sorted(APPROVED_CLOUD_ENGINES.keys()))}"
        )


def detect_cuda_devices(override_count: int | None = None) -> list[str]:
    if override_count is not None:
        n = max(1, override_count)
        return [f"cuda:{i}" for i in range(n)]
    try:
        import torch  # type: ignore

        if torch.cuda.is_available():
            count = torch.cuda.device_count()
            return [f"cuda:{i}" for i in range(max(1, count))]
    except Exception:
        pass
    return ["cpu"]


def shard_round_robin(items: list[dict[str, Any]], num_shards: int) -> list[list[dict[str, Any]]]:
    n = max(1, num_shards)
    shards: list[list[dict[str, Any]]] = [[] for _ in range(n)]
    for idx, item in enumerate(items):
        shards[idx % n].append(item)
    return [s for s in shards if s]


def _write_mock_wav(path: Path, duration_sec: float = 0.15, sample_rate: int = 16000) -> None:
    num_samples = max(1, int(duration_sec * sample_rate))
    data_size = num_samples * 2
    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        36 + data_size,
        b"WAVE",
        b"fmt ",
        16,
        1,
        1,
        sample_rate,
        sample_rate * 2,
        2,
        16,
        b"data",
        data_size,
    )
    samples = bytearray(data_size)
    for i in range(num_samples):
        val = int(math.sin((2.0 * math.pi * 440.0 * i) / sample_rate) * 3000)
        struct.pack_into("<h", samples, i * 2, val)
    path.write_bytes(header + bytes(samples))


def _synthesize_shard(payload: dict[str, Any]) -> dict[str, Any]:
    """Executed per GPU device shard inside a `spawn`ed worker process."""
    device: str = payload["device"]
    lines: list[dict[str, Any]] = payload["lines"]
    output_dir = Path(payload["output_dir"])
    deadline: float = payload["deadline_monotonic"]
    align: bool = payload["align"]
    language: str = payload["language"]
    mock_backend: bool = payload["mock_backend"]
    max_items_in_shard: int | None = payload["max_items_in_shard"]

    if not mock_backend and device.startswith("cuda:"):
        os.environ["CUDA_VISIBLE_DEVICES"] = device.split(":", 1)[1]

    completed: list[dict[str, Any]] = []
    remaining_hashes: list[str] = []
    used_alignment_models: list[dict[str, str]] = []
    aborted_timeout = False

    for idx, line in enumerate(lines):
        if time.monotonic() >= deadline or (
            max_items_in_shard is not None and idx >= max_items_in_shard
        ):
            aborted_timeout = True
            remaining_hashes.extend(str(rem["hash"]) for rem in lines[idx:])
            break

        assert_commercial_safe_line(line)
        engine = line["engine"]
        spec = APPROVED_CLOUD_ENGINES[engine]
        wav_rel = line.get("output_relative_path") or f"{line['hash']}/audio.wav"
        wav_path = output_dir / wav_rel
        wav_path.parent.mkdir(parents=True, exist_ok=True)

        if mock_backend:
            _write_mock_wav(wav_path)
        elif engine == "maya2_native":
            import maya_tts  # type: ignore  # pragma: no cover

            maya_tts.synthesize_to_wav(
                text=line["text"],
                voice_id=line["voice_id"],
                speed=line.get("speed", 1.0),
                output_path=str(wav_path),
            )
        elif engine == "orpheus_3b":
            import orpheus_tts  # type: ignore  # pragma: no cover

            orpheus_tts.synthesize_to_wav(
                text=line["text"],
                voice_id=line["voice_id"],
                speed=line.get("speed", 1.0),
                output_path=str(wav_path),
            )
        elif engine == "chatterbox_multilingual":
            import chatterbox  # type: ignore  # pragma: no cover

            chatterbox.synthesize_to_wav(
                text=line["text"],
                voice_id=line["voice_id"],
                language=line["language"],
                output_path=str(wav_path),
            )

        align_rel: str | None = None
        if align:
            align_rel = f"{line['hash']}/alignment.json"
            align_path = output_dir / align_rel
            if mock_backend:
                tokens = str(line.get("subtitle_text", line["text"])).split() or ["ok"]
                words = [
                    {"word": tok, "start": round(i * 0.2, 2), "end": round((i + 1) * 0.2, 2), "probability": 0.99}
                    for i, tok in enumerate(tokens)
                ]
                align_path.write_text(json.dumps({"words": words}, ensure_ascii=False, indent=2), encoding="utf-8")
                used_alignment_models.append(
                    {"name": "Maya Transcribe", "provider": "Maya Research", "license": "Apache-2.0"}
                    if language in ("hi", "hinglish")
                    else {"name": "faster-whisper", "provider": "SYSTRAN", "license": "MIT"}
                )
            elif language in ("hi", "hinglish"):
                import maya_transcribe  # type: ignore  # pragma: no cover

                words = maya_transcribe.align_words(str(wav_path), line.get("subtitle_text", line["text"]))
                align_path.write_text(json.dumps({"words": words}, ensure_ascii=False, indent=2), encoding="utf-8")
                used_alignment_models.append(
                    {"name": "Maya Transcribe", "provider": "Maya Research", "license": "Apache-2.0"}
                )
            else:
                from faster_whisper import WhisperModel  # type: ignore  # pragma: no cover

                model = WhisperModel("small", device="cuda" if device.startswith("cuda") else "cpu")
                segments, _ = model.transcribe(str(wav_path), word_timestamps=True)
                words = [
                    {
                        "word": w.word.strip(),
                        "start": float(w.start),
                        "end": float(w.end),
                        "probability": float(getattr(w, "probability", 1.0)),
                    }
                    for seg in segments
                    for w in (seg.words or [])
                ]
                align_path.write_text(json.dumps({"words": words}, ensure_ascii=False, indent=2), encoding="utf-8")
                used_alignment_models.append(
                    {"name": "faster-whisper", "provider": "SYSTRAN", "license": "MIT"}
                )

        item: dict[str, Any] = {
            "hash": line["hash"],
            "line_id": line["line_id"],
            "character_id": line["character_id"],
            "engine": engine,
            "model": spec["model"],
            "voice_id": line["voice_id"],
            "emotion_tag": line.get("emotion_tag"),
            "language": line["language"],
            "text": line.get("subtitle_text", line["text"]),
            "speed": line.get("speed", 1.0),
            "license": spec["license"],
            "wav_relative_path": wav_rel,
            "gpu_device": device,
        }
        if align_rel:
            item["alignment_relative_path"] = align_rel
        completed.append(item)

    return {
        "completed": completed,
        "remaining_hashes": remaining_hashes,
        "alignment_models": used_alignment_models,
        "aborted_timeout": aborted_timeout,
    }


def build_license_entries(
    items: list[dict[str, Any]],
    fallback_lines: list[dict[str, Any]],
    alignment_models: list[dict[str, str]],
    verified_at: str,
) -> list[dict[str, Any]]:
    seen: set[str] = set()
    entries: list[dict[str, Any]] = []
    source_rows = items if items else fallback_lines

    for item in source_rows:
        engine = item["engine"]
        lang = item.get("language", "en")
        key = f"voice:{engine}:{lang}"
        if key in seen:
            continue
        seen.add(key)
        spec = APPROVED_CLOUD_ENGINES[engine]
        entries.append(
            {
                "asset_id": f"voice_{engine}_{lang}",
                "kind": "voice_model",
                "name": spec["model"],
                "provider_or_author": spec["provider"],
                "license": spec["license"],
                "language": lang,
                "usage_stage": "final",
                "attribution_required": False,
                "verified_at": verified_at,
            }
        )

    for align_spec in alignment_models:
        key = f"align:{align_spec['name']}"
        if key in seen:
            continue
        seen.add(key)
        entries.append(
            {
                "asset_id": re.sub(r"[^a-z0-9]+", "_", align_spec["name"].lower()).strip("_"),
                "kind": "other",
                "name": align_spec["name"],
                "provider_or_author": align_spec["provider"],
                "license": align_spec["license"],
                "usage_stage": "final",
                "attribution_required": False,
                "verified_at": verified_at,
            }
        )

    return entries


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Split-GPU Kaggle T4 x 2 / Colab TTS worker consuming dialogue_job.json."
    )
    parser.add_argument("--job", required=True, help="Path to dialogue_job.json")
    parser.add_argument("--output-dir", required=True, help="Directory for WAVs and output_manifest.json")
    parser.add_argument(
        "--compute-backend",
        default="kaggle",
        choices=["kaggle", "colab_fallback", "local"],
    )
    parser.add_argument("--align", action="store_true", help="Run word-level alignment (Maya Transcribe / faster-whisper).")
    parser.add_argument("--max-wall-clock-sec", type=int, default=1800, help="Internal wall-clock cutoff protecting GPU quota.")
    parser.add_argument("--dry-run", action="store_true", help="Validate job and print GPU shards without synthesizing.")
    parser.add_argument("--devices", type=int, default=None, help="Override detected device count (testing/sharding).")
    parser.add_argument("--mock-backend", action="store_true", help="Write minimal valid WAV fixtures instead of invoking CUDA models.")
    parser.add_argument("--simulate-cutoff-after", type=int, default=None, help="Simulate soft timeout after N items total.")
    args = parser.parse_args(argv)

    start_mono = time.monotonic()
    deadline = start_mono + max(10, args.max_wall_clock_sec)

    job_path = Path(args.job)
    job = json.loads(job_path.read_text(encoding="utf-8"))
    lines: list[dict[str, Any]] = job.get("lines", [])
    for line in lines:
        assert_commercial_safe_line(line)

    devices = detect_cuda_devices(args.devices)
    shards = shard_round_robin(lines, len(devices))

    if args.dry_run:
        print(
            json.dumps(
                {
                    "job_id": job.get("job_id"),
                    "devices": devices,
                    "total_pending": len(lines),
                    "shard_sizes": [len(s) for s in shards],
                    "max_wall_clock_sec": args.max_wall_clock_sec,
                    "multiprocessing_context": "spawn",
                },
                indent=2,
            )
        )
        return 0

    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    # Distribute optional cutoff budget evenly across shards for deterministic testing.
    per_shard_limits: list[int | None] = [None] * len(shards)
    if args.simulate_cutoff_after is not None:
        budget = max(0, args.simulate_cutoff_after)
        per_shard_limits = [0] * len(shards)
        for k in range(budget):
            if not shards:
                break
            per_shard_limits[k % len(shards)] += 1

    payloads = [
        {
            "device": devices[i],
            "lines": shard,
            "output_dir": str(output_dir),
            "deadline_monotonic": deadline,
            "align": args.align,
            "language": job.get("language", "en"),
            "mock_backend": args.mock_backend,
            "max_items_in_shard": per_shard_limits[i],
        }
        for i, shard in enumerate(shards)
    ]

    if len(payloads) <= 1:
        shard_results = [_synthesize_shard(p) for p in payloads]
    else:
        ctx = mp.get_context("spawn")
        with ctx.Pool(processes=len(payloads)) as pool:
            shard_results = pool.map(_synthesize_shard, payloads)

    wall_clock = round(time.monotonic() - start_mono, 2)
    gpu_multiplier = len(payloads) if payloads and all(d.startswith("cuda:") for d in devices[: len(payloads)]) else 1
    gpu_seconds = round(wall_clock * gpu_multiplier, 2)

    completed_items = [item for r in shard_results for item in r["completed"]]
    remaining_hashes = [h for r in shard_results for h in r["remaining_hashes"]]
    align_models = [m for r in shard_results for m in r["alignment_models"]]
    aborted = any(r["aborted_timeout"] for r in shard_results)
    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    manifest = {
        "schema_version": "1.0.0",
        "job_id": job["job_id"],
        "episode_id": job["episode_id"],
        "category": job["category"],
        "language": job["language"],
        "compute_backend": args.compute_backend,
        "gpu_seconds_used": gpu_seconds,
        "wall_clock_sec": wall_clock,
        "completed_at": now_iso,
        "aborted_timeout": aborted,
        "remaining_hashes": remaining_hashes,
        "items": completed_items,
        "licenses": build_license_entries(completed_items, lines, align_models, now_iso),
    }

    (output_dir / "output_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    if aborted:
        print(
            f"[CUTOFF] Reached wall-clock/item cutoff; "
            f"wrote partial output_manifest.json with {len(completed_items)}/{len(lines)} lines "
            f"({len(remaining_hashes)} remaining).",
            file=sys.stderr,
        )
        return 4
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
