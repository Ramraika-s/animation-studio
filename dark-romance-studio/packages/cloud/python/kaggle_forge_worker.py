#!/usr/bin/env python3
"""Zero-Touch Dual-GPU T4 x2 Bulk Scene Worker — cagliostrolab/animagine-xl-4.0 (CreativeML-Open-RAIL++-M).

Loads full Animagine XL 4.0 Opt Diffusers directory (model_index.json, unet/, vae/, text_encoder/)
directly from Private Kaggle Dataset:
  shivamramraika/animagine-xl-4-weights -> /kaggle/input/animagine-xl-4-weights
Ignores any standalone .safetensors checkpoint file in the same folder.

Official settings:
  - Scheduler: EulerAncestralDiscreteScheduler (Euler a)
  - Steps: 28
  - Guidance scale: 5.0
  - Resolution: 1344x768 (16:9) / 768x1344 (9:16)
  - Tag-ordered prompt + official quality/negative prompt tags
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import multiprocessing as mp
from pathlib import Path
import struct
import time
from typing import Any
import zlib

DEFAULT_KAGGLE_INPUT_ROOT = "/kaggle/input"
DEFAULT_SECRETS_OWNER = "shivamramraika"
FORGE_MODEL = "Animagine XL 4.0"
FORGE_REPO_ID = "cagliostrolab/animagine-xl-4.0"
FORGE_REPO_URL = "https://huggingface.co/cagliostrolab/animagine-xl-4.0"
FORGE_DATASET_SLUG = "animagine-xl-4-weights"
DEFAULT_STEPS = 28
DEFAULT_GUIDANCE = 5.0
DEFAULT_QUALITY_TAGS = "masterpiece, high score, great score, absurdres, cinematic noir manhwa lighting, moody atmosphere, sharp lineart"
DEFAULT_NEGATIVE_PROMPT = (
    "lowres, bad anatomy, bad hands, text, error, missing finger, extra digits, fewer digits, "
    "cropped, worst quality, low quality, low score, bad score, average score, signature, watermark, username, blurry"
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


def build_tagged_prompt(style_prompt: str, slot: dict[str, Any]) -> str:
    parts = [
        str(slot.get("prompt_hint", "")).strip(),
        style_prompt.strip(),
        str(slot.get("prompt_adjustment", "")).strip(),
        DEFAULT_QUALITY_TAGS,
    ]
    return ", ".join(p for p in parts if p)


def _write_mock_png(path: Path, width: int = 32, height: int = 32) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    raw = b"".join(b"\x00" + bytes((40, 32, 48)) * width for _ in range(height))
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def _save_scrubbed_png(img: Any, path: Path) -> None:
    from PIL import Image  # type: ignore
    rgb = img.convert("RGB")
    clean = Image.frombytes("RGB", rgb.size, rgb.tobytes())
    clean.save(path, format="PNG", pnginfo=None)


def _render_shard(payload: dict[str, Any]) -> dict[str, Any]:
    import os
    device: str = payload["device"]
    slots: list[dict[str, Any]] = payload["slots"]
    style_prompt: str = payload["style_prompt"]
    width: int = payload["width"]
    height: int = payload["height"]
    master_seed: int = payload["master_seed"]
    out_dir = Path(payload["output_dir"])
    input_root: str = payload["kaggle_input_root"]
    mock_backend: bool = payload["mock_backend"]
    deadline: float = payload["deadline"]

    if not mock_backend and device.startswith("cuda:"):
        os.environ["CUDA_VISIBLE_DEVICES"] = device.split(":", 1)[1]

    pipe = None
    if not mock_backend:
        import torch  # type: ignore  # pragma: no cover
        from diffusers import EulerAncestralDiscreteScheduler, StableDiffusionXLPipeline  # type: ignore  # pragma: no cover

        model_dir = resolve_dataset_model_dir(
            FORGE_DATASET_SLUG,
            expected_subdirs=("unet", "vae", "text_encoder"),
            input_root=input_root,
        )
        # Load strictly from Diffusers directory (model_index.json), ignoring standalone .safetensors
        pipe = StableDiffusionXLPipeline.from_pretrained(
            str(model_dir),
            torch_dtype=torch.float16,
            use_safetensors=True,
            local_files_only=True,
        )
        pipe.scheduler = EulerAncestralDiscreteScheduler.from_config(pipe.scheduler.config)
        if device.startswith("cuda"):
            pipe = pipe.to("cuda")
        if hasattr(pipe, "vae") and hasattr(pipe.vae, "enable_slicing"):
            pipe.vae.enable_slicing()

    generated: list[dict[str, Any]] = []
    remaining: list[str] = []
    aborted = False

    for idx, slot in enumerate(slots):
        if time.monotonic() >= deadline:
            aborted = True
            remaining.extend(str(s["slot_name"]) for s in slots[idx:])
            break
        name = slot["slot_name"]
        seed = int(slot.get("seed") or (master_seed + int(slot["slot_number"])))
        rel = f"slots/{name}.png"
        dst = out_dir / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        if mock_backend:
            _write_mock_png(dst)
        else:
            import torch  # type: ignore  # pragma: no cover
            prompt = build_tagged_prompt(style_prompt, slot)
            neg = str(slot.get("negative_prompt") or DEFAULT_NEGATIVE_PROMPT)
            gen = torch.Generator(device="cpu").manual_seed(seed)
            img = pipe(
                prompt=prompt,
                negative_prompt=neg,
                width=width,
                height=height,
                num_inference_steps=DEFAULT_STEPS,
                guidance_scale=DEFAULT_GUIDANCE,
                generator=gen,
            ).images[0]
            _save_scrubbed_png(img, dst)
        generated.append({
            "slot_number": int(slot["slot_number"]),
            "slot_name": name,
            "slot_group": slot.get("slot_group"),
            "framing_mode": slot.get("framing_mode", "full_bleed_cg"),
            "image_relative_path": rel,
            "seed": seed,
            "model_used": FORGE_MODEL,
            "background_removed": False,
            "gpu_device": device,
        })

    return {"items": generated, "remaining_slots": remaining, "aborted_timeout": aborted}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Kaggle T4 x2 Animagine XL 4.0 bulk scene worker")
    parser.add_argument("--job", required=True)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--kaggle-input-root", default=DEFAULT_KAGGLE_INPUT_ROOT)
    parser.add_argument("--max-wall-clock-sec", type=int, default=5400)
    parser.add_argument("--devices", type=int, default=None)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--mock-backend", action="store_true")
    args = parser.parse_args(argv)

    start = time.monotonic()
    deadline = start + max(10, args.max_wall_clock_sec)
    job = json.loads(Path(args.job).read_text(encoding="utf-8"))
    slots = job.get("target_slots", [])
    devices = detect_cuda_devices(args.devices)
    shards = shard_round_robin(slots, len(devices))

    if args.dry_run:
        print(json.dumps({
            "job_id": job.get("job_id"),
            "model": FORGE_MODEL,
            "dataset_slug": FORGE_DATASET_SLUG,
            "scheduler": "EulerAncestralDiscreteScheduler",
            "steps": DEFAULT_STEPS,
            "guidance_scale": DEFAULT_GUIDANCE,
            "negative_prompt": True,
            "devices": devices,
            "shard_sizes": [len(s) for s in shards],
        }, indent=2))
        return 0

    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    payloads = [
        {
            "device": devices[i],
            "slots": shard,
            "style_prompt": job["style_prompt"],
            "width": int(job.get("canvas_width", 1344)),
            "height": int(job.get("canvas_height", 768)),
            "master_seed": int(job.get("master_seed", 42)),
            "output_dir": str(out_dir),
            "kaggle_input_root": args.kaggle_input_root,
            "mock_backend": args.mock_backend,
            "deadline": deadline,
        }
        for i, shard in enumerate(shards)
    ]
    if len(payloads) <= 1:
        results = [_render_shard(p) for p in payloads]
    else:
        with mp.get_context("spawn").Pool(processes=len(payloads)) as pool:
            results = pool.map(_render_shard, payloads)

    wall = round(time.monotonic() - start, 2)
    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    items = [x for r in results for x in r["items"]]
    remaining = [s for r in results for s in r["remaining_slots"]]
    aborted = any(r["aborted_timeout"] for r in results)
    manifest = {
        "schema_version": "3.0.0",
        "job_id": job["job_id"],
        "category": job["category"],
        "entity_kind": job["entity_kind"],
        "entity_id": job["entity_id"],
        "series_id": job["series_id"],
        "compute_backend": "kaggle",
        "gpu_seconds_used": round(wall * (len(payloads) if all(d.startswith("cuda:") for d in devices[:len(payloads)]) else 1), 2),
        "wall_clock_sec": wall,
        "completed_at": now_iso,
        "aborted_timeout": aborted,
        "remaining_slots": remaining,
        "items": items,
        "licenses": [{
            "asset_id": "animagine_xl_4",
            "kind": "image_model",
            "name": FORGE_MODEL,
            "provider_or_author": "CagliostroLab",
            "license": "CreativeML-Open-RAIL++-M",
            "usage_stage": "final",
            "source_url": FORGE_REPO_URL,
            "attribution_required": False,
            "verified_at": now_iso,
        }],
    }
    (out_dir / "forge_output_manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return 4 if aborted else 0


if __name__ == "__main__":
    raise SystemExit(main())
