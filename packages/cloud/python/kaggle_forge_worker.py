#!/usr/bin/env python3
"""Split-GPU Dark Romance Character & Location Forge worker for Kaggle T4 x 2 / Colab.

Uses ONLY commercial-safe Apache-2.0 / MIT models:
  - FLUX.2 Klein 4B (Apache-2.0) for master portrait / master location generation
  - Qwen-Image-Edit (Apache-2.0) for consistent expression or day/night/rain edits
  - rembg (MIT) for character background removal and canvas normalization

Strictly uses Python `spawn` multiprocessing (never `fork`) for CUDA safety on Linux.
Explicitly rejects FLUX.2 Klein 9B and all banned non-commercial models.
Supports surgical `target_slots` regeneration leaving approved slots untouched.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import multiprocessing as mp
import os
from pathlib import Path
import re
import struct
import sys
import time
from typing import Any
import zlib

APPROVED_MASTER_MODEL = "FLUX.2 Klein 4B"
APPROVED_MASTER_REPO_ID = "black-forest-labs/FLUX.2-klein-4B"
APPROVED_MASTER_REPO_URL = "https://huggingface.co/black-forest-labs/FLUX.2-klein-4B"
APPROVED_EDIT_MODEL = "Qwen-Image-Edit"
APPROVED_EDIT_REPO_ID = "Qwen/Qwen-Image-Edit"
APPROVED_EDIT_REPO_URL = "https://huggingface.co/Qwen/Qwen-Image-Edit"
APPROVED_REMBG_MODEL = "rembg"
APPROVED_REMBG_REPO_URL = "https://github.com/danielgatis/rembg"
DEFAULT_REMBG_WEIGHTS = "birefnet-general"
ALLOWED_REMBG_WEIGHTS = ("birefnet-general", "u2net", "isnet-general-use")
DEFAULT_KAGGLE_INPUT_ROOT = "/kaggle/input"
DEFAULT_SECRETS_OWNER = "shivamramraika"
DEFAULT_SECRETS_SLUG = "animation-studio-secrets"
DEFAULT_SECRETS_FILENAME = "hf_token.txt"

BANNED_TOKENS = (
    "flux2klein9b",
    "xttsv2",
    "mmstts",
    "dia2",
    "vibevoice",
    "fishaudios2pro",
    "edgetts",
    "kokoro",
    "briarmbg",
    "briaairmbg",
    "rmbg14",
    "rmbg20",
)

BANNED_PATTERNS = (re.compile(r"bria[a-z0-9]{0,6}rmbg"),)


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
    """3-step HF_TOKEN resolver (supporting 2026 & legacy Kaggle mount layouts).

    1. os.environ["HF_TOKEN"] / os.environ["HUGGING_FACE_HUB_TOKEN"] (local or Colab)
    2. kaggle_secrets.UserSecretsClient().get_secret("HF_TOKEN") (interactive Kaggle)
    3. Explicit --secrets-file, then Kaggle mount layouts in order:
       a. <input_root>/datasets/<username>/animation-studio-secrets/hf_token.txt
       b. <input_root>/datasets/*/animation-studio-secrets/hf_token.txt (2026 glob)
       c. <input_root>/animation-studio-secrets/hf_token.txt (legacy)
       d. safe recursive fallback under <input_root>/**/animation-studio-secrets/hf_token.txt
    """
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
        # 3a. Pinned / dynamic 2026 Kaggle mount layout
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

        # 3b. Glob match <input_root>/datasets/*/animation-studio-secrets/hf_token.txt
        if not token and (input_root / "datasets").is_dir():
            for cand in sorted((input_root / "datasets").glob(f"*/{DEFAULT_SECRETS_SLUG}/{DEFAULT_SECRETS_FILENAME}")):
                val = _read_safe_secret_file(cand, input_root)
                if val:
                    token = val
                    source = "kaggle_dataset_2026_glob"
                    break

        # 3c. Legacy <input_root>/animation-studio-secrets/hf_token.txt
        if not token:
            cand = input_root / DEFAULT_SECRETS_SLUG / DEFAULT_SECRETS_FILENAME
            val = _read_safe_secret_file(cand, input_root)
            if val:
                token = val
                source = "kaggle_dataset_legacy"

        # 3d. Safe recursive fallback under <input_root>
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


def validate_forge_job_safety(job: dict[str, Any]) -> tuple[str, str, str]:
    master_model = str(job.get("master_model", ""))
    edit_model = str(job.get("edit_model", ""))
    master_repo_id = str(job.get("master_repo_id") or APPROVED_MASTER_REPO_ID)
    edit_repo_id = str(job.get("edit_repo_id") or APPROVED_EDIT_REPO_ID)
    rembg_model = str(job.get("rembg_model") or DEFAULT_REMBG_WEIGHTS)
    combined = _norm(
        f"{master_model} {master_repo_id} {edit_model} {edit_repo_id} {rembg_model} {job.get('style_prompt', '')}"
    )
    for banned in BANNED_TOKENS:
        if banned in combined:
            raise ValueError(f"Refusing banned non-commercial model token '{banned}' in forge_job.json")
    for pattern in BANNED_PATTERNS:
        if pattern.search(combined):
            raise ValueError("Refusing banned non-commercial bria-rmbg variant in forge_job.json")
    if master_model != APPROVED_MASTER_MODEL:
        raise ValueError(
            f"Unsupported master_model '{master_model}'. Only '{APPROVED_MASTER_MODEL}' (Apache-2.0) is allowed."
        )
    if master_repo_id != APPROVED_MASTER_REPO_ID:
        raise ValueError(
            f"Unsupported master_repo_id '{master_repo_id}'. Only '{APPROVED_MASTER_REPO_ID}' is allowed."
        )
    if edit_model != APPROVED_EDIT_MODEL:
        raise ValueError(
            f"Unsupported edit_model '{edit_model}'. Only '{APPROVED_EDIT_MODEL}' (Apache-2.0) is allowed."
        )
    if edit_repo_id != APPROVED_EDIT_REPO_ID:
        raise ValueError(
            f"Unsupported edit_repo_id '{edit_repo_id}'. Only '{APPROVED_EDIT_REPO_ID}' is allowed."
        )
    if rembg_model not in ALLOWED_REMBG_WEIGHTS:
        raise ValueError(
            f"Unsupported rembg_model '{rembg_model}'. Allowed commercial-safe ONNX weights: "
            f"{', '.join(ALLOWED_REMBG_WEIGHTS)}."
        )
    return master_repo_id, edit_repo_id, rembg_model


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


def _write_mock_png(path: Path, width: int = 8, height: int = 8, rgba: tuple[int, int, int, int] = (70, 50, 100, 255)) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw_rows = b"".join(b"\x00" + bytes(rgba) * width for _ in range(height))
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw_rows)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def _render_edit_shard(payload: dict[str, Any]) -> dict[str, Any]:
    device: str = payload["device"]
    slots: list[dict[str, Any]] = payload["slots"]
    master_image_path: str = payload["master_image_path"]
    style_prompt: str = payload["style_prompt"]
    entity_kind: str = payload["entity_kind"]
    master_seed: int = payload["master_seed"]
    width: int = payload["width"]
    height: int = payload["height"]
    output_dir = Path(payload["output_dir"])
    deadline: float = payload["deadline_monotonic"]
    mock_backend: bool = payload["mock_backend"]
    max_items_in_shard: int | None = payload["max_items_in_shard"]
    edit_repo_id: str = payload["edit_repo_id"]
    rembg_model: str = payload["rembg_model"]
    remove_bg: bool = entity_kind == "character"

    if not mock_backend and device.startswith("cuda:"):
        os.environ["CUDA_VISIBLE_DEVICES"] = device.split(":", 1)[1]

    edit_pipe = None
    master_img = None
    rembg_session = None
    if not mock_backend:
        import torch  # type: ignore  # pragma: no cover
        from PIL import Image  # type: ignore  # pragma: no cover
        from diffusers import DiffusionPipeline  # type: ignore  # pragma: no cover

        edit_pipe = DiffusionPipeline.from_pretrained(
            edit_repo_id,
            torch_dtype=torch.bfloat16 if device.startswith("cuda") else torch.float32,
        )
        if hasattr(edit_pipe, "enable_model_cpu_offload") and device.startswith("cuda"):
            edit_pipe.enable_model_cpu_offload()
        if hasattr(edit_pipe, "enable_attention_slicing"):
            edit_pipe.enable_attention_slicing()
        master_img = Image.open(master_image_path).convert("RGBA" if remove_bg else "RGB")
        if remove_bg:
            from rembg import new_session as rembg_new_session  # type: ignore  # pragma: no cover

            rembg_session = rembg_new_session(rembg_model)

    generated: list[dict[str, Any]] = []
    remaining_slots: list[str] = []
    aborted = False

    for idx, slot in enumerate(slots):
        if time.monotonic() >= deadline or (
            max_items_in_shard is not None and idx >= max_items_in_shard
        ):
            aborted = True
            remaining_slots.extend(str(rem["slot_name"]) for rem in slots[idx:])
            break

        slot_name = slot["slot_name"]
        slot_seed = int(slot.get("seed") or (master_seed + int(slot["slot_number"])))
        rel_path = f"slots/{slot_name}.png"
        out_path = output_dir / rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)

        if mock_backend:
            _write_mock_png(out_path, width=min(16, width), height=min(16, height))
        else:
            import torch  # type: ignore  # pragma: no cover

            prompt = f"{style_prompt}. {slot.get('prompt_hint', '')}".strip()
            if slot.get("prompt_adjustment"):
                prompt = f"{prompt}. Adjustment: {slot['prompt_adjustment']}"
            generator = torch.Generator(device="cpu").manual_seed(slot_seed)
            out_img = edit_pipe(  # type: ignore[misc]
                prompt=prompt,
                image=master_img,
                width=width,
                height=height,
                generator=generator,
            ).images[0]
            if remove_bg:
                from rembg import remove as rembg_remove  # type: ignore  # pragma: no cover

                out_img = rembg_remove(out_img, session=rembg_session)
            out_img = out_img.resize((width, height))
            out_img.save(out_path, format="PNG")

        generated.append(
            {
                "slot_number": int(slot["slot_number"]),
                "slot_name": slot_name,
                "image_relative_path": rel_path,
                "seed": slot_seed,
                "model_used": APPROVED_EDIT_MODEL,
                "background_removed": remove_bg,
                "gpu_device": device,
            }
        )

    return {"generated": generated, "remaining_slots": remaining_slots, "aborted_timeout": aborted}


def _generate_master_if_needed(
    job: dict[str, Any], output_dir: Path, device: str, mock_backend: bool, master_repo_id: str
) -> tuple[str, bool]:
    existing_master = job.get("master_image_path")
    if existing_master and Path(existing_master).exists():
        return str(existing_master), False

    master_path = output_dir / "master.png"
    master_path.parent.mkdir(parents=True, exist_ok=True)
    if mock_backend:
        _write_mock_png(master_path)
        return str(master_path), True

    import torch  # type: ignore  # pragma: no cover
    from diffusers import FluxPipeline  # type: ignore  # pragma: no cover

    pipe = FluxPipeline.from_pretrained(
        master_repo_id,
        torch_dtype=torch.bfloat16 if device.startswith("cuda") else torch.float32,
    )
    if hasattr(pipe, "enable_model_cpu_offload") and device.startswith("cuda"):
        pipe.enable_model_cpu_offload()

    gen = torch.Generator(device="cpu").manual_seed(int(job["master_seed"]))
    img = pipe(
        prompt=job["style_prompt"],
        width=int(job["canvas_width"]),
        height=int(job["canvas_height"]),
        generator=gen,
    ).images[0]
    img.save(master_path, format="PNG")
    return str(master_path), True


def build_forge_licenses(
    entity_kind: str, verified_at: str, rembg_model: str = DEFAULT_REMBG_WEIGHTS
) -> list[dict[str, Any]]:
    licenses = [
        {
            "asset_id": "flux2_klein_4b",
            "kind": "image_model",
            "name": APPROVED_MASTER_MODEL,
            "provider_or_author": "Black Forest Labs",
            "license": "Apache-2.0",
            "usage_stage": "final",
            "source_url": APPROVED_MASTER_REPO_URL,
            "attribution_required": False,
            "verified_at": verified_at,
        },
        {
            "asset_id": "qwen_image_edit",
            "kind": "image_model",
            "name": APPROVED_EDIT_MODEL,
            "provider_or_author": "Alibaba Qwen",
            "license": "Apache-2.0",
            "usage_stage": "final",
            "source_url": APPROVED_EDIT_REPO_URL,
            "attribution_required": False,
            "verified_at": verified_at,
        },
    ]
    if entity_kind == "character":
        licenses.append(
            {
                "asset_id": "rembg_cutout",
                "kind": "other",
                "name": APPROVED_REMBG_MODEL,
                "provider_or_author": "Daniel Gatis (rembg)",
                "license": "MIT",
                "usage_stage": "final",
                "source_url": APPROVED_REMBG_REPO_URL,
                "attribution_required": False,
                "verified_at": verified_at,
                "notes": f"ONNX weight: {rembg_model}",
            }
        )
    return licenses


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Split-GPU Kaggle T4 x 2 / Colab Forge worker consuming forge_job.json."
    )
    parser.add_argument("--job", required=True, help="Path to forge_job.json")
    parser.add_argument("--output-dir", required=True, help="Directory for PNGs and forge_output_manifest.json")
    parser.add_argument(
        "--compute-backend",
        default="kaggle",
        choices=["kaggle", "colab_fallback", "local"],
    )
    parser.add_argument("--max-wall-clock-sec", type=int, default=1800)
    parser.add_argument("--dry-run", action="store_true", help="Validate forge job and print GPU shards.")
    parser.add_argument("--devices", type=int, default=None, help="Override detected device count (testing/sharding).")
    parser.add_argument("--mock-backend", action="store_true", help="Write minimal valid PNG fixtures instead of invoking CUDA models.")
    parser.add_argument("--simulate-cutoff-after", type=int, default=None, help="Simulate soft timeout after N slots total.")
    parser.add_argument(
        "--secrets-file",
        default=None,
        help="Optional explicit path to hf_token.txt (checked before Kaggle mount layouts).",
    )
    parser.add_argument(
        "--kaggle-input-root",
        default=DEFAULT_KAGGLE_INPUT_ROOT,
        help="Root directory for Kaggle dataset mounts (default: /kaggle/input).",
    )
    args = parser.parse_args(argv)

    start_mono = time.monotonic()
    deadline = start_mono + max(10, args.max_wall_clock_sec)

    job = json.loads(Path(args.job).read_text(encoding="utf-8"))
    hf_token, hf_source = resolve_hf_token(
        secrets_file=args.secrets_file,
        kaggle_input_root=args.kaggle_input_root,
        kaggle_username=job.get("kaggle_username"),
    )
    master_repo_id, edit_repo_id, rembg_model = validate_forge_job_safety(job)

    target_slots: list[dict[str, Any]] = job.get("target_slots", [])
    devices = detect_cuda_devices(args.devices)
    shards = shard_round_robin(target_slots, len(devices))
    existing_master = bool(job.get("master_image_path") and Path(job["master_image_path"]).exists())

    if args.dry_run:
        print(
            json.dumps(
                {
                    "job_id": job.get("job_id"),
                    "entity_kind": job.get("entity_kind"),
                    "entity_id": job.get("entity_id"),
                    "devices": devices,
                    "target_slots": [s["slot_name"] for s in target_slots],
                    "shard_sizes": [len(s) for s in shards],
                    "is_surgical_regen": bool(job.get("is_surgical_regen", False)),
                    "would_regenerate_master": not existing_master,
                    "master_repo_id": master_repo_id,
                    "edit_repo_id": edit_repo_id,
                    "rembg_model": rembg_model,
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
    master_image_path, master_regenerated = _generate_master_if_needed(
        job, output_dir, devices[0], args.mock_backend, master_repo_id
    )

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
            "slots": shard,
            "master_image_path": master_image_path,
            "style_prompt": job["style_prompt"],
            "entity_kind": job["entity_kind"],
            "master_seed": int(job["master_seed"]),
            "width": int(job["canvas_width"]),
            "height": int(job["canvas_height"]),
            "output_dir": str(output_dir),
            "deadline_monotonic": deadline,
            "mock_backend": args.mock_backend,
            "max_items_in_shard": per_shard_limits[i],
            "edit_repo_id": edit_repo_id,
            "rembg_model": rembg_model,
        }
        for i, shard in enumerate(shards)
    ]

    if len(payloads) <= 1:
        shard_results = [_render_edit_shard(p) for p in payloads]
    else:
        ctx = mp.get_context("spawn")
        with ctx.Pool(processes=len(payloads)) as pool:
            shard_results = pool.map(_render_edit_shard, payloads)

    wall_clock = round(time.monotonic() - start_mono, 2)
    gpu_mult = len(payloads) if payloads and all(d.startswith("cuda:") for d in devices[: len(payloads)]) else 1
    gpu_seconds = round(wall_clock * gpu_mult, 2)
    generated = [item for r in shard_results for item in r["generated"]]
    remaining_slots = [s for r in shard_results for s in r["remaining_slots"]]
    aborted = any(r["aborted_timeout"] for r in shard_results)
    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    manifest = {
        "schema_version": "1.0.0",
        "job_id": job["job_id"],
        "entity_kind": job["entity_kind"],
        "entity_id": job["entity_id"],
        "series_id": job["series_id"],
        "compute_backend": args.compute_backend,
        "gpu_seconds_used": gpu_seconds,
        "wall_clock_sec": wall_clock,
        "completed_at": now_iso,
        "aborted_timeout": aborted,
        "remaining_slots": remaining_slots,
        "master_regenerated": master_regenerated,
        "items": generated,
        "licenses": build_forge_licenses(job["entity_kind"], now_iso, rembg_model),
    }

    (output_dir / "forge_output_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    if aborted:
        print(
            f"[CUTOFF] Reached wall-clock/item cutoff; "
            f"wrote partial forge_output_manifest.json with {len(generated)}/{len(target_slots)} slots "
            f"({len(remaining_slots)} remaining).",
            file=sys.stderr,
        )
        return 4
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
