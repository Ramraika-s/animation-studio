#!/usr/bin/env python3
"""Split-GPU On-Demand Audio Forge worker for Kaggle T4 x 2 / Colab.

Generates permanent reusable commercial-safe audio assets (48 kHz WAV):
  - SFX (<= 30s): OpenMOSS-Team/MOSS-SoundEffect-v2.0 (Apache-2.0) via Diffusers `DiffusionPipeline`
  - BGM / Themes / Stings: ACE-Step/acestep-v15-xl-turbo-diffusers (MIT) via Diffusers `AceStepPipeline`
    (num_inference_steps=8, shift=3.0, guidance_scale=1.0, enable_model_cpu_offload())

Uses Python `spawn` multiprocessing (never `fork`), sets TORCHDYNAMO_DISABLE=1
for T4 stability, resolves HF_TOKEN via the 3-step resolver without leaking secrets,
enforces wall-clock cutoffs with partial `audio_forge_manifest.json` recovery, and
auto-selects float16 on Tesla T4 (sm_<8.0) / bfloat16 on Ampere+.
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

APPROVED_AUDIO_FORGE_ENGINES: dict[str, dict[str, Any]] = {
    "moss_soundeffect_v2": {
        "kind": "sfx",
        "model": "MOSS-SoundEffect-v2.0",
        "provider": "OpenMOSS Team",
        "license": "Apache-2.0",
        "repo_id": "OpenMOSS-Team/MOSS-SoundEffect-v2.0",
        "repo_url": "https://huggingface.co/OpenMOSS-Team/MOSS-SoundEffect-v2.0",
        "sample_rate": 48000,
        "max_duration_sec": 30.0,
    },
    "ace_step_1_5": {
        "kind": "bgm",
        "model": "ACE-Step 1.5 XL Turbo",
        "provider": "ACE-Step",
        "license": "MIT",
        "repo_id": "ACE-Step/acestep-v15-xl-turbo-diffusers",
        "repo_url": "https://huggingface.co/ACE-Step/acestep-v15-xl-turbo-diffusers",
        "sample_rate": 48000,
        "max_duration_sec": 240.0,
    },
}

DEFAULT_KAGGLE_INPUT_ROOT = "/kaggle/input"
DEFAULT_SECRETS_OWNER = "shivamramraika"
DEFAULT_SECRETS_SLUG = "animation-studio-secrets"
DEFAULT_SECRETS_FILENAME = "hf_token.txt"

BANNED_TOKENS = (
    "xttsv2",
    "mmstts",
    "dia2",
    "vibevoice",
    "fishaudios2pro",
    "flux2klein9b",
    "edgetts",
    "kokoro",
    "briarmbg",
    "briaairmbg",
    "rmbg14",
    "rmbg20",
    "bbcremarc",
)

BANNED_PATTERNS = (re.compile(r"bria[a-z0-9]{0,6}rmbg"),)
SAFE_SEGMENT_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*$")
SAFE_WAV_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_.-]*\.wav$")


def select_torch_dtype(device: str) -> Any:
    """Auto-select float16 on Tesla T4 (sm_<8.0), bfloat16 on Ampere+ (sm_>=8.0), float32 on CPU."""
    import torch  # type: ignore

    if not device.startswith("cuda") or not torch.cuda.is_available():
        return torch.float32
    major, _minor = torch.cuda.get_device_capability(0)
    return torch.float16 if major < 8 else torch.bfloat16


def _read_safe_secret_file(candidate: Path, base_root: Path | None = None) -> str | None:
    try:
        if candidate.is_symlink() or not candidate.is_file():
            return None
        if base_root is not None:
            resolved_root = base_root.resolve()
            resolved_candidate = candidate.resolve()
            if resolved_root not in resolved_candidate.parents:
                return None
        val = candidate.read_text(encoding="utf-8").strip()
        return val or None
    except OSError:
        return None


def resolve_hf_token(
    secrets_file: str | Path | None = None,
    kaggle_input_root: str | Path = DEFAULT_KAGGLE_INPUT_ROOT,
    kaggle_username: str | None = None,
) -> tuple[str | None, str]:
    """3-step HF_TOKEN resolver (supporting 2026 & legacy Kaggle mount layouts)."""
    token = os.environ.get("HF_TOKEN", "").strip()
    source = "env:HF_TOKEN"
    if not token:
        token = os.environ.get("HUGGING_FACE_HUB_TOKEN", "").strip()
        source = "env:HUGGING_FACE_HUB_TOKEN"

    if not token:
        try:
            from kaggle_secrets import UserSecretsClient  # type: ignore

            val = UserSecretsClient().get_secret("HF_TOKEN")
            if isinstance(val, str) and val.strip():
                token = val.strip()
                source = "kaggle_secrets"
        except Exception:
            pass

    if not token and secrets_file:
        val = _read_safe_secret_file(Path(secrets_file))
        if val:
            token = val
            source = "secrets_file"

    if not token:
        input_root = Path(kaggle_input_root)
        owners: list[str] = []
        dyn_owner = (kaggle_username or os.environ.get("KAGGLE_USERNAME") or "").strip().lower()
        if dyn_owner and re.fullmatch(r"[a-z0-9][a-z0-9_-]*", dyn_owner):
            owners.append(dyn_owner)
        if DEFAULT_SECRETS_OWNER not in owners:
            owners.append(DEFAULT_SECRETS_OWNER)
        for owner in owners:
            cand = input_root / "datasets" / owner / DEFAULT_SECRETS_SLUG / DEFAULT_SECRETS_FILENAME
            val = _read_safe_secret_file(cand, input_root)
            if val:
                token = val
                source = "kaggle_dataset_2026_pinned"
                break

        if not token and (input_root / "datasets").is_dir():
            for cand in sorted((input_root / "datasets").glob(f"*/{DEFAULT_SECRETS_SLUG}/{DEFAULT_SECRETS_FILENAME}")):
                val = _read_safe_secret_file(cand, input_root)
                if val:
                    token = val
                    source = "kaggle_dataset_2026_glob"
                    break

        if not token:
            cand = input_root / DEFAULT_SECRETS_SLUG / DEFAULT_SECRETS_FILENAME
            val = _read_safe_secret_file(cand, input_root)
            if val:
                token = val
                source = "kaggle_dataset_legacy"

        if not token and input_root.is_dir():
            for dirpath, dirnames, filenames in os.walk(input_root, followlinks=False):
                dirnames.sort()
                if (
                    Path(dirpath).name == DEFAULT_SECRETS_SLUG
                    and DEFAULT_SECRETS_FILENAME in filenames
                ):
                    val = _read_safe_secret_file(Path(dirpath) / DEFAULT_SECRETS_FILENAME, input_root)
                    if val:
                        token = val
                        source = "kaggle_dataset_recursive"
                        break

    if token:
        os.environ["HF_TOKEN"] = token
        os.environ["HUGGING_FACE_HUB_TOKEN"] = token
        return token, source
    return None, "none"


def _norm(value: str) -> str:
    return re.sub(r"[\s._\-/:]+", "", value.lower())


def validate_audio_forge_job_safety(job: dict[str, Any]) -> None:
    tasks = job.get("tasks")
    if not isinstance(tasks, list) or not tasks:
        raise ValueError("audio_forge_job.json must contain a non-empty 'tasks' list")

    for task in tasks:
        task_id = str(task.get("task_id", "<unknown>"))
        kind = str(task.get("kind", ""))
        engine = str(task.get("engine", ""))
        repo_id = str(task.get("repo_id", ""))
        prompt = str(task.get("prompt", ""))
        bucket = str(task.get("bucket", ""))
        filename = str(task.get("filename", ""))
        duration = float(task.get("duration_sec", 0))

        combined = _norm(f"{engine} {repo_id} {prompt}")
        for banned in BANNED_TOKENS:
            if banned in combined:
                raise ValueError(f"Refusing banned non-commercial token '{banned}' in task {task_id}")
        for pattern in BANNED_PATTERNS:
            if pattern.search(combined):
                raise ValueError(f"Refusing banned bria-rmbg variant in task {task_id}")

        if engine not in APPROVED_AUDIO_FORGE_ENGINES:
            raise ValueError(
                f"Unsupported audio forge engine '{engine}' in task {task_id}. "
                f"Approved: {', '.join(sorted(APPROVED_AUDIO_FORGE_ENGINES.keys()))}"
            )
        spec = APPROVED_AUDIO_FORGE_ENGINES[engine]
        if kind != spec["kind"]:
            raise ValueError(f"Task {task_id}: engine '{engine}' requires kind '{spec['kind']}', got '{kind}'")
        if repo_id and repo_id != spec["repo_id"]:
            raise ValueError(f"Task {task_id}: expected repo_id '{spec['repo_id']}', got '{repo_id}'")
        if duration <= 0 or duration > float(spec["max_duration_sec"]):
            raise ValueError(
                f"Task {task_id}: duration_sec {duration} out of allowed range (0, {spec['max_duration_sec']}] for {engine}"
            )
        if not SAFE_SEGMENT_RE.match(bucket):
            raise ValueError(f"Task {task_id}: unsafe bucket '{bucket}'")
        if ".." in filename or "/" in filename or "\\" in filename or not SAFE_WAV_NAME_RE.match(filename):
            raise ValueError(f"Task {task_id}: unsafe filename '{filename}'")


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


def _write_mock_wav(path: Path, duration_sec: float = 0.2, sample_rate: int = 48000, freq_hz: float = 330.0) -> None:
    clamped = max(0.05, min(float(duration_sec), 0.3))
    num_samples = max(1, int(clamped * sample_rate))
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
        val = int(math.sin((2.0 * math.pi * freq_hz * i) / sample_rate) * 3000)
        struct.pack_into("<h", samples, i * 2, val)
    path.write_bytes(header + bytes(samples))


def _save_audio_output(audio: Any, wav_path: Path, sample_rate: int) -> None:
    import numpy as np  # type: ignore
    import soundfile as sf  # type: ignore

    if hasattr(audio, "detach"):
        arr = audio.detach().float().cpu().numpy()
    else:
        arr = np.asarray(audio, dtype=np.float32)
    arr = np.squeeze(arr)
    # Transpose (channels, samples) -> (samples, channels) for soundfile stereo WAV writing
    if arr.ndim == 2 and arr.shape[0] <= 2 and arr.shape[1] > arr.shape[0]:
        arr = arr.T
    wav_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(wav_path), arr.astype(np.float32), sample_rate)


def _synthesize_shard(payload: dict[str, Any]) -> dict[str, Any]:
    device: str = payload["device"]
    tasks: list[dict[str, Any]] = payload["tasks"]
    output_dir = Path(payload["output_dir"])
    deadline: float = payload["deadline_monotonic"]
    mock_backend: bool = payload["mock_backend"]
    max_items_in_shard: int | None = payload["max_items_in_shard"]

    os.environ.setdefault("TORCHDYNAMO_DISABLE", "1")
    if not mock_backend and device.startswith("cuda:"):
        os.environ["CUDA_VISIBLE_DEVICES"] = device.split(":", 1)[1]

    hf_token = os.environ.get("HF_TOKEN", "").strip() or None
    pipe_cache: dict[str, Any] = {}
    completed: list[dict[str, Any]] = []
    remaining_task_ids: list[str] = []
    aborted_timeout = False

    for idx, task in enumerate(tasks):
        if time.monotonic() >= deadline or (
            max_items_in_shard is not None and idx >= max_items_in_shard
        ):
            aborted_timeout = True
            remaining_task_ids.extend(str(rem["task_id"]) for rem in tasks[idx:])
            break

        engine = task["engine"]
        spec = APPROVED_AUDIO_FORGE_ENGINES[engine]
        repo_id = str(task.get("repo_id") or spec["repo_id"])
        sample_rate = int(task.get("sample_rate") or spec["sample_rate"])
        rel_path = f"{task['kind']}/{task['bucket']}/{task['filename']}"
        wav_path = output_dir / rel_path
        wav_path.parent.mkdir(parents=True, exist_ok=True)

        if mock_backend:
            freq = 520.0 if task["kind"] == "sfx" else 220.0
            _write_mock_wav(wav_path, duration_sec=float(task["duration_sec"]), sample_rate=sample_rate, freq_hz=freq)
        elif engine == "moss_soundeffect_v2":
            os.environ["TORCHDYNAMO_DISABLE"] = "1"
            import torch  # type: ignore  # pragma: no cover
            from diffusers import DiffusionPipeline  # type: ignore  # pragma: no cover

            cache_key = f"moss:{repo_id}"
            if cache_key not in pipe_cache:
                dtype = select_torch_dtype(device)
                pipe = DiffusionPipeline.from_pretrained(
                    repo_id,
                    torch_dtype=dtype,
                    trust_remote_code=True,
                    token=hf_token,
                )
                if hasattr(pipe, "enable_model_cpu_offload") and device.startswith("cuda"):
                    pipe.enable_model_cpu_offload()
                elif device.startswith("cuda"):
                    pipe = pipe.to("cuda")
                pipe_cache[cache_key] = pipe
            pipe = pipe_cache[cache_key]
            seed = task.get("seed")
            gen = torch.Generator(device="cpu").manual_seed(int(seed)) if seed is not None else None
            out = pipe(
                prompt=task["prompt"],
                audio_length_in_s=float(task["duration_sec"]),
                generator=gen,
            )
            audio = out.audios[0] if hasattr(out, "audios") else out[0]
            _save_audio_output(audio, wav_path, sample_rate=sample_rate)
        elif engine == "ace_step_1_5":
            import torch  # type: ignore  # pragma: no cover
            from diffusers import AceStepPipeline  # type: ignore  # pragma: no cover

            cache_key = f"acestep:{repo_id}"
            if cache_key not in pipe_cache:
                dtype = select_torch_dtype(device)
                pipe = AceStepPipeline.from_pretrained(
                    repo_id,
                    torch_dtype=dtype,
                    token=hf_token,
                )
                if hasattr(pipe, "enable_model_cpu_offload") and device.startswith("cuda"):
                    pipe.enable_model_cpu_offload()
                pipe_cache[cache_key] = pipe
            pipe = pipe_cache[cache_key]
            seed = task.get("seed")
            gen = torch.Generator(device="cpu").manual_seed(int(seed)) if seed is not None else None
            out = pipe(
                prompt=task["prompt"],
                lyrics=task.get("lyrics") or "[inst]",
                audio_duration=float(task["duration_sec"]),
                num_inference_steps=8,
                shift=3.0,
                guidance_scale=1.0,
                generator=gen,
            )
            audio = out.audios[0] if hasattr(out, "audios") else out[0]
            _save_audio_output(audio, wav_path, sample_rate=sample_rate)

        completed.append(
            {
                "task_id": task["task_id"],
                "kind": task["kind"],
                "engine": engine,
                "model": spec["model"],
                "repo_id": repo_id,
                "license": spec["license"],
                "bucket": task["bucket"],
                "filename": task["filename"],
                "wav_relative_path": rel_path,
                "duration_sec": float(task["duration_sec"]),
                "sample_rate": sample_rate,
                "prompt": task["prompt"],
                "tags": list(task.get("tags") or []),
                "mood_tags": list(task.get("mood_tags") or []),
                "notes": task.get("notes"),
                "gpu_device": device,
            }
        )

    return {
        "completed": completed,
        "remaining_task_ids": remaining_task_ids,
        "aborted_timeout": aborted_timeout,
    }


def build_audio_forge_licenses(items: list[dict[str, Any]], tasks: list[dict[str, Any]], verified_at: str) -> list[dict[str, Any]]:
    seen: set[str] = set()
    entries: list[dict[str, Any]] = []
    source = items if items else tasks
    for row in source:
        engine = row["engine"]
        if engine in seen:
            continue
        seen.add(engine)
        spec = APPROVED_AUDIO_FORGE_ENGINES[engine]
        entries.append(
            {
                "asset_id": f"audio_forge_{engine}",
                "kind": "sfx" if spec["kind"] == "sfx" else "bgm",
                "name": spec["model"],
                "provider_or_author": spec["provider"],
                "license": spec["license"],
                "usage_stage": "final",
                "source_url": spec["repo_url"],
                "attribution_required": False,
                "verified_at": verified_at,
            }
        )
    return entries


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Split-GPU Kaggle T4 x 2 / Colab Audio Forge worker (MOSS-SoundEffect-v2.0 + ACE-Step 1.5 XL Turbo)."
    )
    parser.add_argument("--job", required=True, help="Path to audio_forge_job.json")
    parser.add_argument("--output-dir", required=True, help="Directory for WAVs and audio_forge_manifest.json")
    parser.add_argument(
        "--compute-backend",
        default="kaggle",
        choices=["kaggle", "colab_fallback", "local"],
    )
    parser.add_argument("--max-wall-clock-sec", type=int, default=1800)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--devices", type=int, default=None)
    parser.add_argument("--mock-backend", action="store_true")
    parser.add_argument("--simulate-cutoff-after", type=int, default=None)
    parser.add_argument("--secrets-file", default=None, help="Optional explicit path to hf_token.txt.")
    parser.add_argument("--kaggle-input-root", default=DEFAULT_KAGGLE_INPUT_ROOT, help="Root directory for Kaggle dataset mounts.")
    args = parser.parse_args(argv)

    os.environ.setdefault("TORCHDYNAMO_DISABLE", "1")
    start_mono = time.monotonic()
    deadline = start_mono + max(10, args.max_wall_clock_sec)

    job = json.loads(Path(args.job).read_text(encoding="utf-8"))
    validate_audio_forge_job_safety(job)
    hf_token, hf_source = resolve_hf_token(
        secrets_file=args.secrets_file,
        kaggle_input_root=args.kaggle_input_root,
        kaggle_username=job.get("kaggle_username"),
    )

    tasks: list[dict[str, Any]] = job["tasks"]
    devices = detect_cuda_devices(args.devices)
    shards = shard_round_robin(tasks, len(devices))

    if args.dry_run:
        print(
            json.dumps(
                {
                    "job_id": job.get("job_id"),
                    "devices": devices,
                    "total_tasks": len(tasks),
                    "shard_sizes": [len(s) for s in shards],
                    "torchdynamo_disable": os.environ.get("TORCHDYNAMO_DISABLE"),
                    "multiprocessing_context": "spawn",
                    "hf_token_configured": bool(hf_token),
                    "hf_token_source": hf_source,
                },
                indent=2,
            )
        )
        return 0

    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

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
            "tasks": shard,
            "output_dir": str(output_dir),
            "deadline_monotonic": deadline,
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
    gpu_mult = len(payloads) if payloads and all(d.startswith("cuda:") for d in devices[: len(payloads)]) else 1
    gpu_seconds = round(wall_clock * gpu_mult, 2)
    completed_items = [item for r in shard_results for item in r["completed"]]
    remaining_task_ids = [t for r in shard_results for t in r["remaining_task_ids"]]
    aborted = any(r["aborted_timeout"] for r in shard_results)
    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    manifest = {
        "schema_version": "1.0.0",
        "job_id": job["job_id"],
        "compute_backend": args.compute_backend,
        "gpu_seconds_used": gpu_seconds,
        "wall_clock_sec": wall_clock,
        "completed_at": now_iso,
        "aborted_timeout": aborted,
        "remaining_task_ids": remaining_task_ids,
        "items": completed_items,
        "licenses": build_audio_forge_licenses(completed_items, tasks, now_iso),
    }

    (output_dir / "audio_forge_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    if aborted:
        print(
            f"[CUTOFF] Reached wall-clock/item cutoff; "
            f"wrote partial audio_forge_manifest.json with {len(completed_items)}/{len(tasks)} tasks "
            f"({len(remaining_task_ids)} remaining).",
            file=sys.stderr,
        )
        return 4
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
