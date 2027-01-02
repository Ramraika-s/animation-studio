#!/usr/bin/env python3
"""Zero-Touch Split-GPU TTS worker for Kaggle GPU T4 x2 (dark-romance-studio).

Strictly loads pre-mirrored weights from Private Kaggle Datasets (never downloads from HuggingFace):
  - en:          shivamramraika/voxcpm2-weights -> /kaggle/input/voxcpm2-weights (Apache-2.0)
  - hi/hinglish: shivamramraika/maya2-native-weights -> /kaggle/input/maya2-native-weights (Apache-2.0 + CC-BY-4.0 Mimi credit)
"""

from __future__ import annotations

import os
os.environ.setdefault("TMPDIR", "/tmp")
os.environ["USE_TF"] = "0"
os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"

import argparse
from datetime import datetime, timezone
import json
import math
import multiprocessing as mp
from pathlib import Path
import re
import struct
import sys
import time
from typing import Any

SAMPLE_RATE_48K = 48000
DEFAULT_KAGGLE_INPUT_ROOT = "/kaggle/input"
DEFAULT_SECRETS_OWNER = "shivamramraika"
MAYA2_MIMI_ATTRIBUTION = "Audio codec: Kyutai Mimi (CC-BY-4.0), used by Maya 2 Native (Apache-2.0)."

APPROVED_CLOUD_ENGINES: dict[str, dict[str, Any]] = {
    "voxcpm2": {
        "model": "VoxCPM2 2B",
        "provider": "OpenBMB",
        "license": "Apache-2.0",
        "dataset_slug": "voxcpm2-weights",
        "expected_subdirs": (),
        "repo_id": "openbmb/VoxCPM2",
        "repo_url": "https://huggingface.co/openbmb/VoxCPM2",
    },
    "maya2_native": {
        "model": "Maya 2 Native",
        "provider": "Maya Research",
        "license": "Apache-2.0",
        "dataset_slug": "maya2-native-weights",
        "expected_subdirs": ("backbone",),
        "repo_id": "maya-research/maya2-native",
        "repo_url": "https://huggingface.co/maya-research/maya2-native",
        "required_attribution": MAYA2_MIMI_ATTRIBUTION,
    },
}

BANNED_TOKENS = (
    "xttsv2", "mmstts", "dia2", "vibevoice", "fishaudios2pro",
    "voxtral", "higgstts3", "chatterbox", "edgetts", "kokoro", "briarmbg",
)

def resolve_dataset_model_dir(
    dataset_slug: str,
    expected_subdirs: tuple[str, ...] = (),
    input_root: str | Path = DEFAULT_KAGGLE_INPUT_ROOT,
    extract_root: str | Path = "/tmp/kaggle_weights",
) -> Path:
    """Locate a mounted Private Kaggle Dataset and transparently untar any unextracted .tar subdirs into /tmp/."""
    import tarfile

    root = Path(input_root)
    candidates = [
        root / dataset_slug,
        root / "datasets" / DEFAULT_SECRETS_OWNER / dataset_slug,
    ]
    mount_dir: Path | None = None
    for cand in candidates:
        if cand.is_dir():
            mount_dir = cand
            break
    if mount_dir is None and (root / "datasets").is_dir():
        matches = sorted((root / "datasets").glob(f"*/{dataset_slug}"))
        if matches:
            mount_dir = matches[0]
    if mount_dir is None:
        raise FileNotFoundError(
            f"Private Kaggle dataset '{dataset_slug}' not mounted under {root}. Attach shivamramraika/{dataset_slug} in dataset_sources."
        )

    pending_tars: list[Path] = []
    for sub in expected_subdirs:
        if (mount_dir / sub).is_dir():
            continue
        for suffix in (".tar", ".tar.gz", ".tgz"):
            tar_cand = mount_dir / f"{sub}{suffix}"
            if tar_cand.is_file():
                pending_tars.append(tar_cand)
                break

    if not pending_tars:
        return mount_dir

    dst_dir = Path(extract_root) / dataset_slug
    dst_dir.mkdir(parents=True, exist_ok=True)
    # Symlink non-tar entries so diffusers/transformers see the complete directory layout
    tar_stems = {p.name.split(".tar")[0] for p in pending_tars}
    for entry in mount_dir.iterdir():
        if entry.name.split(".tar")[0] in tar_stems and entry.is_file():
            continue
        link = dst_dir / entry.name
        if not link.exists() and not link.is_symlink():
            link.symlink_to(entry)

    dst_resolved = dst_dir.resolve()
    for tar_path in pending_tars:
        sub_name = tar_path.name.split(".tar")[0]
        if (dst_dir / sub_name).is_dir():
            continue
        with tarfile.open(tar_path, "r:*") as tf:
            for member in tf.getmembers():
                target = (dst_dir / member.name).resolve()
                if target != dst_resolved and dst_resolved not in target.parents:
                    raise ValueError(f"Unsafe tar member path rejected: {member.name}")
            tf.extractall(dst_dir)

    return dst_dir


def detect_cuda_devices(override_count: int | None = None) -> list[str]:
    if override_count is not None:
        return [f"cuda:{i}" for i in range(max(1, override_count))]
    try:
        import torch  # type: ignore
        if torch.cuda.is_available():
            return [f"cuda:{i}" for i in range(max(1, torch.cuda.device_count()))]
    except Exception:
        pass
    return ["cpu"]


def shard_round_robin(items: list[dict[str, Any]], num_shards: int) -> list[list[dict[str, Any]]]:
    n = max(1, num_shards)
    shards: list[list[dict[str, Any]]] = [[] for _ in range(n)]
    for idx, item in enumerate(items):
        shards[idx % n].append(item)
    return [s for s in shards if s]


def validate_job_safety(job: dict[str, Any]) -> None:
    for line in job.get("lines", []):
        engine = str(line.get("engine", ""))
        norm = re.sub(r"[\s._\-/:]+", "", f"{engine} {line.get('model','')}".lower())
        for tok in BANNED_TOKENS:
            if tok in norm:
                raise ValueError(f"Banned model token '{tok}' in line {line.get('line_id')}")
        if engine not in APPROVED_CLOUD_ENGINES:
            raise ValueError(f"Unsupported TTS engine '{engine}'. Only voxcpm2 and maya2_native are allowed.")


def _write_mock_wav(path: Path, duration_sec: float = 0.25, sr: int = SAMPLE_RATE_48K) -> None:
    n = max(1, int(duration_sec * sr))
    data_size = n * 2
    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF", 36 + data_size, b"WAVE", b"fmt ", 16, 1, 1, sr, sr * 2, 2, 16, b"data", data_size,
    )
    samples = bytearray(data_size)
    for i in range(n):
        val = int(math.sin((2.0 * math.pi * 240.0 * i) / sr) * 2800)
        struct.pack_into("<h", samples, i * 2, val)
    path.write_bytes(header + bytes(samples))


def _synthesize_shard(payload: dict[str, Any]) -> dict[str, Any]:
    device: str = payload["device"]
    lines: list[dict[str, Any]] = payload["lines"]
    out_dir = Path(payload["output_dir"])
    input_root: str = payload["kaggle_input_root"]
    mock_backend: bool = payload["mock_backend"]
    deadline: float = payload["deadline"]

    if not mock_backend and device.startswith("cuda:"):
        os.environ["CUDA_VISIBLE_DEVICES"] = device.split(":", 1)[1]

    models: dict[str, Any] = {}
    items: list[dict[str, Any]] = []
    remaining: list[str] = []
    aborted = False

    for idx, line in enumerate(lines):
        if time.monotonic() >= deadline:
            aborted = True
            remaining.extend(str(r["hash"]) for r in lines[idx:])
            break
        engine = line["engine"]
        spec = APPROVED_CLOUD_ENGINES[engine]
        rel_wav = line.get("output_relative_path") or f"{line['hash']}/audio.wav"
        wav_path = out_dir / rel_wav
        wav_path.parent.mkdir(parents=True, exist_ok=True)

        if mock_backend:
            _write_mock_wav(wav_path)
        else:
            import soundfile as sf  # type: ignore  # pragma: no cover
            import numpy as np  # type: ignore  # pragma: no cover

            if engine not in models:
                model_dir = resolve_dataset_model_dir(
                    spec["dataset_slug"],
                    expected_subdirs=spec["expected_subdirs"],
                    input_root=input_root,
                )
                if engine == "voxcpm2":
                    from voxcpm import VoxCPM  # type: ignore  # pragma: no cover
                    models[engine] = VoxCPM.from_pretrained(str(model_dir), optimize=False)
                else:
                    from maya3 import MayaTTS  # type: ignore  # pragma: no cover
                    models[engine] = MayaTTS.from_pretrained(str(model_dir))
            mdl = models[engine]
            text = str(line["text"]).strip()
            ref_wav = line.get("reference_audio_path")
            if engine == "voxcpm2":
                kwargs: dict[str, Any] = {
                    "text": text,
                    "cfg_value": float(line.get("cfg_value", 1.75)),
                    "inference_timesteps": int(line.get("inference_timesteps", 15)),
                    "denoise": bool(line.get("denoise", False)),
                    "retry_badcase": bool(line.get("retry_badcase", True)),
                }
                if ref_wav and Path(ref_wav).is_file():
                    kwargs["reference_wav_path"] = ref_wav
                audio = mdl.generate(**kwargs)
                sf.write(str(wav_path), np.asarray(audio, dtype=np.float32), SAMPLE_RATE_48K)
            else:
                audio, sr = mdl.synthesize(text=text, speaker_audio=ref_wav if ref_wav and Path(ref_wav).is_file() else None)
                sf.write(str(wav_path), np.asarray(audio, dtype=np.float32), int(sr))

        items.append({
            "hash": line["hash"],
            "line_id": line["line_id"],
            "character_id": line["character_id"],
            "engine": engine,
            "model": spec["model"],
            "voice_id": line["voice_id"],
            "emotion_tag": line.get("emotion_tag"),
            "language": line["language"],
            "text": line["text"],
            "speed": float(line.get("speed", 1.0)),
            "license": spec["license"],
            "wav_relative_path": rel_wav,
            "gpu_device": device,
        })

    return {"items": items, "remaining_hashes": remaining, "aborted_timeout": aborted}


def build_licenses(items: list[dict[str, Any]], verified_at: str) -> list[dict[str, Any]]:
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for it in items:
        eng = it["engine"]
        if eng in seen:
            continue
        seen.add(eng)
        spec = APPROVED_CLOUD_ENGINES[eng]
        req_attr = spec.get("required_attribution")
        entry: dict[str, Any] = {
            "asset_id": f"voice_model_{eng}",
            "kind": "voice_model",
            "name": spec["model"],
            "provider_or_author": spec["provider"],
            "license": spec["license"],
            "usage_stage": "final",
            "source_url": spec["repo_url"],
            "attribution_required": bool(req_attr),
            "verified_at": verified_at,
        }
        if req_attr:
            entry["attribution_text"] = req_attr
        out.append(entry)
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Zero-touch Kaggle T4 x2 TTS worker (dark-romance-studio)")
    parser.add_argument("--job", required=True)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--kaggle-input-root", default=DEFAULT_KAGGLE_INPUT_ROOT)
    parser.add_argument("--max-wall-clock-sec", type=int, default=5400)
    parser.add_argument("--devices", type=int, default=None)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--mock-backend", action="store_true")
    args = parser.parse_args(argv)

    start_mono = time.monotonic()
    deadline = start_mono + max(10, args.max_wall_clock_sec)
    job = json.loads(Path(args.job).read_text(encoding="utf-8"))
    validate_job_safety(job)
    lines = job.get("lines", [])
    devices = detect_cuda_devices(args.devices)
    shards = shard_round_robin(lines, len(devices))

    if args.dry_run:
        print(json.dumps({
            "job_id": job.get("job_id"),
            "devices": devices,
            "total_lines": len(lines),
            "shard_sizes": [len(s) for s in shards],
            "engines": sorted({l["engine"] for l in lines}),
            "private_datasets": sorted({APPROVED_CLOUD_ENGINES[l["engine"]]["dataset_slug"] for l in lines}),
        }, indent=2))
        return 0

    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    payloads = [
        {
            "device": devices[i],
            "lines": shard,
            "output_dir": str(out_dir),
            "kaggle_input_root": args.kaggle_input_root,
            "mock_backend": args.mock_backend,
            "deadline": deadline,
        }
        for i, shard in enumerate(shards)
    ]
    if len(payloads) <= 1:
        results = [_synthesize_shard(p) for p in payloads]
    else:
        with mp.get_context("spawn").Pool(processes=len(payloads)) as pool:
            results = pool.map(_synthesize_shard, payloads)

    wall = round(time.monotonic() - start_mono, 2)
    items = [x for r in results for x in r["items"]]
    remaining = [h for r in results for h in r["remaining_hashes"]]
    aborted = any(r["aborted_timeout"] for r in results)
    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    manifest = {
        "schema_version": "1.0.0",
        "job_id": job["job_id"],
        "episode_id": job["episode_id"],
        "category": job["category"],
        "language": job["language"],
        "compute_backend": "kaggle",
        "gpu_seconds_used": round(wall * (len(payloads) if all(d.startswith("cuda:") for d in devices[:len(payloads)]) else 1), 2),
        "wall_clock_sec": wall,
        "completed_at": now_iso,
        "aborted_timeout": aborted,
        "remaining_hashes": remaining,
        "items": items,
        "licenses": build_licenses(items, now_iso),
    }
    (out_dir / "output_manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return 4 if aborted else 0


if __name__ == "__main__":
    raise SystemExit(main())
