#!/usr/bin/env python3
"""Split-GPU multi-genre (history / comedy / dark_romance) Character & Location Forge worker for Kaggle T4 x 2 / Colab.

Uses ONLY commercial-safe Apache-2.0 / MIT models:
  - Master generator: black-forest-labs/FLUX.2-klein-4B (`Flux2KleinPipeline`, 4 steps, guidance_scale=1.0)
  - Default unified edit engine: unsloth/Qwen-Image-Edit-2511-GGUF (`qwen-image-edit-2511-Q4_K_M.gguf`)
    loaded via `QwenImageTransformer2DModel.from_single_file` + `GGUFQuantizationConfig` +
    `QwenImageEditPlusPipeline`, paired with `lightx2v/Qwen-Image-Edit-2511-Lightning`:
      * standard (4-step Lightning LoRA, true_cfg_scale=1.0)
      * high     (8-step Lightning LoRA, true_cfg_scale=1.0)
      * ultra_detail (NO LoRA, 28-40 steps default 32, true_cfg_scale=4.0)
  - Optional fast painterly edit override: FLUX.2 Klein 4B
  - Cutouts: rembg (MIT) with commercial-safe ONNX weights

Kaggle 30 GB Host RAM OOM Guard:
  When editing with Qwen-Image-Edit-2511-GGUF, forces single-process execution on
  `cuda:0` to avoid duplicating the 12.8 GB transformer + text encoder in 30 GB RAM.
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
import zlib

APPROVED_MASTER_MODEL = "FLUX.2 Klein 4B"
APPROVED_MASTER_REPO_ID = "black-forest-labs/FLUX.2-klein-4B"
APPROVED_MASTER_REPO_URL = "https://huggingface.co/black-forest-labs/FLUX.2-klein-4B"

APPROVED_EDIT_MODEL = "Qwen-Image-Edit-2511-GGUF"
APPROVED_EDIT_REPO_ID = "unsloth/Qwen-Image-Edit-2511-GGUF"
APPROVED_EDIT_REPO_URL = "https://huggingface.co/unsloth/Qwen-Image-Edit-2511-GGUF"
DEFAULT_EDIT_GGUF_FILENAME = "qwen-image-edit-2511-Q4_K_M.gguf"
DEFAULT_EDIT_BASE_PIPELINE_REPO_ID = "Qwen/Qwen-Image-Edit-2511"

APPROVED_LIGHTNING_REPO_ID = "lightx2v/Qwen-Image-Edit-2511-Lightning"
APPROVED_LIGHTNING_REPO_URL = "https://huggingface.co/lightx2v/Qwen-Image-Edit-2511-Lightning"
LIGHTNING_4STEP_FILENAME = "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors"
LIGHTNING_8STEP_FILENAME = "Qwen-Image-Edit-2511-Lightning-8steps-V1.0-bf16.safetensors"

APPROVED_REMBG_MODEL = "rembg"
APPROVED_REMBG_REPO_URL = "https://github.com/danielgatis/rembg"
DEFAULT_REMBG_WEIGHTS = "birefnet-general"
ALLOWED_REMBG_WEIGHTS = ("birefnet-general", "u2net", "isnet-general-use")

VALID_QUALITY_TIERS = ("standard", "high", "ultra_detail")
VALID_ULTRA_DETAIL_TRIGGERS = (
    "micro_detail_refraction",
    "hero_closeup_or_thumbnail",
    "checkpoint2_regen_escalation",
    "user_explicit_override",
)

DEFAULT_KAGGLE_INPUT_ROOT = "/kaggle/input"
DEFAULT_SECRETS_OWNER = "shivamramraika"
DEFAULT_SECRETS_SLUG = "animation-studio-secrets"
DEFAULT_SECRETS_FILENAME = "hf_token.txt"

BANNED_TOKENS = (
    "flux2klein9b",
    "xttsv2",
    "voxtral",
    "higgstts3",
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


def build_edit_prompt(style_prompt: str, slot: dict[str, Any]) -> str:
    """Stitch mandatory `preserve_invariants` lock into every edit prompt."""
    parts = [style_prompt.strip(), str(slot.get("prompt_hint", "")).strip()]
    if slot.get("prompt_adjustment"):
        parts.append(f"Adjustment: {str(slot['prompt_adjustment']).strip()}")
    invariants = str(slot.get("preserve_invariants", "")).strip()
    if invariants:
        parts.append(f"STRICTLY PRESERVE: {invariants}")
    return ". ".join(p for p in parts if p)


def validate_forge_job_safety(job: dict[str, Any]) -> tuple[str, str, str]:
    master_model = str(job.get("master_model", ""))
    edit_model = str(job.get("edit_model", ""))
    master_repo_id = str(job.get("master_repo_id") or APPROVED_MASTER_REPO_ID)
    default_edit_repo = (
        APPROVED_MASTER_REPO_ID if edit_model == APPROVED_MASTER_MODEL else APPROVED_EDIT_REPO_ID
    )
    edit_repo_id = str(job.get("edit_repo_id") or default_edit_repo)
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
    if edit_model not in (APPROVED_EDIT_MODEL, APPROVED_MASTER_MODEL):
        raise ValueError(
            f"Unsupported edit_model '{edit_model}'. Allowed: '{APPROVED_EDIT_MODEL}', '{APPROVED_MASTER_MODEL}'."
        )
    if edit_repo_id != default_edit_repo:
        raise ValueError(
            f"Unsupported edit_repo_id '{edit_repo_id}' for edit_model '{edit_model}'. Expected '{default_edit_repo}'."
        )
    if rembg_model not in ALLOWED_REMBG_WEIGHTS:
        raise ValueError(
            f"Unsupported rembg_model '{rembg_model}'. Allowed commercial-safe ONNX weights: "
            f"{', '.join(ALLOWED_REMBG_WEIGHTS)}."
        )

    target_slots = job.get("target_slots") or []
    ultra_count = 0
    for slot in target_slots:
        slot_name = str(slot.get("slot_name", "<unnamed>"))
        invariants = str(slot.get("preserve_invariants") or "").strip()
        if not invariants:
            raise ValueError(f"Slot '{slot_name}' missing mandatory non-empty preserve_invariants lock.")
        tier = str(slot.get("quality_tier") or "standard")
        if tier not in VALID_QUALITY_TIERS:
            raise ValueError(f"Slot '{slot_name}' has invalid quality_tier '{tier}'.")
        if tier == "ultra_detail":
            ultra_count += 1
            trigger = str(slot.get("detail_trigger") or "")
            reason = str(slot.get("detail_reason") or "").strip()
            if trigger not in VALID_ULTRA_DETAIL_TRIGGERS:
                raise ValueError(
                    f"Slot '{slot_name}' marked ultra_detail without valid detail_trigger."
                )
            if not reason:
                raise ValueError(
                    f"Slot '{slot_name}' marked ultra_detail without non-empty detail_reason."
                )

    is_surgical = bool(job.get("is_surgical_regen", False))
    allow_override = bool(job.get("allow_ultra_detail_cap_override", False))
    if not is_surgical and not allow_override and target_slots:
        cap = max(1, math.ceil(len(target_slots) * 0.25))
        if ultra_count > cap:
            raise ValueError(
                f"Anti-hallucination ultra_detail cap exceeded: {ultra_count}/{len(target_slots)} slots "
                f"(max {cap}). Set allow_ultra_detail_cap_override: true only with explicit user approval."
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


def _write_mock_png(
    path: Path,
    width: int = 8,
    height: int = 8,
    rgba: tuple[int, int, int, int] = (70, 50, 100, 255),
    transparent_centered: bool = False,
) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    if transparent_centered:
        w = max(width, 64)
        h = max(height, 64)
        left = int(round(w * 0.30))
        right = int(round(w * 0.70))
        top = int(round(h * 0.25))
        bottom = int(round(h * 0.75))
        rows = []
        for y in range(h):
            row = bytearray([0])
            in_y = top <= y < bottom
            for x in range(w):
                if in_y and left <= x < right:
                    row.extend(rgba)
                else:
                    row.extend((0, 0, 0, 0))
            rows.append(bytes(row))
        raw_rows = b"".join(rows)
        ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    else:
        raw_rows = b"".join(b"\x00" + bytes(rgba) * width for _ in range(height))
        ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw_rows)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def _save_scrubbed_png(img: Any, path: Path) -> None:
    """Rebuild PNG from raw pixel buffer (`pnginfo=None`) so zero prompts/seeds/C2PA/EXIF leak."""
    from PIL import Image  # type: ignore

    mode = img.mode
    if mode in ("P", "PA"):
        has_alpha = mode == "PA" or "transparency" in getattr(img, "info", {})
        img = img.convert("RGBA" if has_alpha else "RGB")
    elif mode not in ("1", "L", "LA", "RGB", "RGBA", "I;16"):
        img = img.convert("RGBA" if "A" in mode else "RGB")
    clean = Image.frombytes(img.mode, img.size, img.tobytes())
    clean.save(path, format="PNG", pnginfo=None)


def is_valid_png_file(path: Path) -> bool:
    """Return True if path exists, is non-trivial (>= 64 bytes), and begins with PNG magic header."""
    try:
        if not path.is_file() or path.stat().st_size < 64:
            return False
        with path.open("rb") as f:
            return f.read(8) == b"\x89PNG\r\n\x1a\n"
    except OSError:
        return False


def fit_image_aspect_preserving(
    img: Any,
    width: int,
    height: int,
    centering: tuple[float, float] = (0.5, 0.25),
) -> Any:
    """Aspect-preserving center-crop + high-quality Lanczos resize (NEVER stretches faces/bodies)."""
    from PIL import Image, ImageOps  # type: ignore

    if img.size == (width, height):
        return img
    resample = getattr(getattr(Image, "Resampling", Image), "LANCZOS", getattr(Image, "LANCZOS", 1))
    return ImageOps.fit(img, (width, height), method=resample, centering=centering)


def _apply_lightning_tier(
    edit_pipe: Any,
    lightning_repo_id: str,
    tier: str,
    current_lora: str | None,
    hf_token: str | None,
) -> tuple[str | None, int, float]:
    """Dynamically load/unload Lightning LoRA adapters per slot tier."""
    if tier == "standard":
        if current_lora != "4step":
            if current_lora is not None and hasattr(edit_pipe, "unload_lora_weights"):
                edit_pipe.unload_lora_weights()
            edit_pipe.load_lora_weights(
                lightning_repo_id,
                weight_name=LIGHTNING_4STEP_FILENAME,
                token=hf_token,
            )
            current_lora = "4step"
        return current_lora, 4, 1.0
    if tier == "high":
        if current_lora != "8step":
            if current_lora is not None and hasattr(edit_pipe, "unload_lora_weights"):
                edit_pipe.unload_lora_weights()
            edit_pipe.load_lora_weights(
                lightning_repo_id,
                weight_name=LIGHTNING_8STEP_FILENAME,
                token=hf_token,
            )
            current_lora = "8step"
        return current_lora, 8, 1.0
    # ultra_detail: NO Lightning LoRA
    if current_lora is not None and hasattr(edit_pipe, "unload_lora_weights"):
        edit_pipe.unload_lora_weights()
        current_lora = None
    return current_lora, 32, 4.0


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
    edit_model: str = payload["edit_model"]
    edit_repo_id: str = payload["edit_repo_id"]
    edit_gguf_filename: str = payload["edit_gguf_filename"]
    edit_base_pipeline_repo_id: str = payload["edit_base_pipeline_repo_id"]
    lightning_repo_id: str = payload["lightning_repo_id"]
    rembg_model: str = payload["rembg_model"]
    is_surgical_regen: bool = bool(payload.get("is_surgical_regen", False))
    force_regen: bool = bool(payload.get("force_regen", False))
    remove_bg: bool = entity_kind == "character"
    crop_centering: tuple[float, float] = (0.5, 0.25) if entity_kind == "character" else (0.5, 0.5)
    hf_token = os.environ.get("HF_TOKEN", "").strip() or None

    if not mock_backend and device.startswith("cuda:"):
        os.environ["CUDA_VISIBLE_DEVICES"] = device.split(":", 1)[1]

    edit_pipe = None
    master_img = None
    rembg_session = None
    current_lora: str | None = None

    if not mock_backend:
        import torch  # type: ignore  # pragma: no cover
        from PIL import Image  # type: ignore  # pragma: no cover

        dtype = select_torch_dtype(device)
        if edit_model == APPROVED_MASTER_MODEL:
            from diffusers import Flux2KleinPipeline  # type: ignore  # pragma: no cover

            edit_pipe = Flux2KleinPipeline.from_pretrained(
                edit_repo_id,
                torch_dtype=dtype,
                token=hf_token,
            )
        else:
            from diffusers import (  # type: ignore  # pragma: no cover
                GGUFQuantizationConfig,
                QwenImageEditPlusPipeline,
                QwenImageTransformer2DModel,
            )
            from huggingface_hub import hf_hub_download  # type: ignore  # pragma: no cover

            gguf_local = hf_hub_download(
                repo_id=edit_repo_id,
                filename=edit_gguf_filename,
                token=hf_token,
            )
            transformer = QwenImageTransformer2DModel.from_single_file(
                gguf_local,
                quantization_config=GGUFQuantizationConfig(compute_dtype=dtype),
                torch_dtype=dtype,
            )
            edit_pipe = QwenImageEditPlusPipeline.from_pretrained(
                edit_base_pipeline_repo_id,
                transformer=transformer,
                torch_dtype=dtype,
                token=hf_token,
            )

        if hasattr(edit_pipe, "enable_model_cpu_offload") and device.startswith("cuda"):
            edit_pipe.enable_model_cpu_offload()
        if hasattr(edit_pipe, "vae") and hasattr(edit_pipe.vae, "enable_slicing"):
            edit_pipe.vae.enable_slicing()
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
        slot_group = slot.get("slot_group")
        framing_mode = slot.get("framing_mode")
        is_cutout = remove_bg and slot.get("slot_kind") != "cg_plate"
        tier = str(slot.get("quality_tier") or "standard")
        slot_seed = int(slot.get("seed") or (master_seed + int(slot["slot_number"])))
        rel_path = f"slots/{slot_name}.png"
        out_path = output_dir / rel_path
        out_path.parent.mkdir(parents=True, exist_ok=True)

        # On-disk auto-resume: skip completed valid PNGs unless forced or surgical regen
        if not is_surgical_regen and not force_regen and is_valid_png_file(out_path):
            print(
                f"[{device}] [{idx + 1}/{len(slots)}] {slot_name} (cached on disk — skipping)",
                flush=True,
            )
            resumed_item: dict[str, Any] = {
                "slot_number": int(slot["slot_number"]),
                "slot_name": slot_name,
                "image_relative_path": rel_path,
                "seed": slot_seed,
                "model_used": edit_model,
                "quality_tier": tier,
                "background_removed": is_cutout,
                "resumed_from_disk": True,
                "gpu_device": device,
            }
            if slot_group:
                resumed_item["slot_group"] = slot_group
            if framing_mode:
                resumed_item["framing_mode"] = framing_mode
            generated.append(resumed_item)
            continue

        if mock_backend:
            _write_mock_png(
                out_path,
                width=64 if is_cutout else min(16, width),
                height=64 if is_cutout else min(16, height),
                transparent_centered=is_cutout,
            )
        else:
            import torch  # type: ignore  # pragma: no cover

            prompt = build_edit_prompt(style_prompt, slot)
            generator = torch.Generator(device="cpu").manual_seed(slot_seed)
            if edit_model == APPROVED_MASTER_MODEL:
                out_img = edit_pipe(  # type: ignore[misc]
                    prompt=prompt,
                    image=master_img,
                    width=width,
                    height=height,
                    num_inference_steps=4,
                    guidance_scale=1.0,
                    generator=generator,
                ).images[0]
            else:
                current_lora, default_steps, cfg_scale = _apply_lightning_tier(
                    edit_pipe, lightning_repo_id, tier, current_lora, hf_token
                )
                steps = int(slot.get("num_inference_steps") or default_steps)
                out_img = edit_pipe(  # type: ignore[misc]
                    prompt=prompt,
                    image=[master_img],
                    num_inference_steps=steps,
                    true_cfg_scale=cfg_scale,
                    generator=generator,
                ).images[0]
            if remove_bg and slot.get("slot_kind") != "cg_plate":
                from rembg import remove as rembg_remove  # type: ignore  # pragma: no cover

                out_img = rembg_remove(out_img, session=rembg_session)
            out_img = fit_image_aspect_preserving(out_img, width, height, centering=crop_centering)
            _save_scrubbed_png(out_img, out_path)

        item_record: dict[str, Any] = {
            "slot_number": int(slot["slot_number"]),
            "slot_name": slot_name,
            "image_relative_path": rel_path,
            "seed": slot_seed,
            "model_used": edit_model,
            "quality_tier": tier,
            "background_removed": is_cutout,
            "gpu_device": device,
        }
        if slot_group:
            item_record["slot_group"] = slot_group
        if framing_mode:
            item_record["framing_mode"] = framing_mode
        generated.append(item_record)

    return {"generated": generated, "remaining_slots": remaining_slots, "aborted_timeout": aborted}


def _generate_master_if_needed(
    job: dict[str, Any],
    output_dir: Path,
    device: str,
    mock_backend: bool,
    master_repo_id: str,
    force_regen: bool = False,
) -> tuple[str, bool]:
    existing_master = job.get("master_image_path")
    if existing_master and Path(existing_master).exists():
        return str(existing_master), False

    master_path = output_dir / "master.png"
    master_path.parent.mkdir(parents=True, exist_ok=True)
    if not force_regen and is_valid_png_file(master_path):
        return str(master_path), False
    if mock_backend:
        _write_mock_png(master_path)
        return str(master_path), True

    import torch  # type: ignore  # pragma: no cover
    from diffusers import Flux2KleinPipeline  # type: ignore  # pragma: no cover

    hf_token = os.environ.get("HF_TOKEN", "").strip() or None
    dtype = select_torch_dtype(device)
    pipe = Flux2KleinPipeline.from_pretrained(
        master_repo_id,
        torch_dtype=dtype,
        token=hf_token,
    )
    if hasattr(pipe, "enable_model_cpu_offload") and device.startswith("cuda"):
        pipe.enable_model_cpu_offload()

    gen = torch.Generator(device="cpu").manual_seed(int(job["master_seed"]))
    target_w = int(job["canvas_width"])
    target_h = int(job["canvas_height"])
    img = pipe(
        prompt=job["style_prompt"],
        width=target_w,
        height=target_h,
        num_inference_steps=4,
        guidance_scale=1.0,
        generator=gen,
    ).images[0]
    centering = (0.5, 0.25) if job.get("entity_kind") == "character" else (0.5, 0.5)
    img = fit_image_aspect_preserving(img, target_w, target_h, centering=centering)
    _save_scrubbed_png(img, master_path)
    return str(master_path), True


def build_forge_licenses(
    entity_kind: str,
    verified_at: str,
    rembg_model: str = DEFAULT_REMBG_WEIGHTS,
    edit_model: str = APPROVED_EDIT_MODEL,
    uses_lightning: bool = True,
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
        }
    ]
    if edit_model == APPROVED_EDIT_MODEL:
        licenses.append(
            {
                "asset_id": "qwen_image_edit_2511_gguf",
                "kind": "image_model",
                "name": APPROVED_EDIT_MODEL,
                "provider_or_author": "Unsloth / Alibaba Qwen",
                "license": "Apache-2.0",
                "usage_stage": "final",
                "source_url": APPROVED_EDIT_REPO_URL,
                "attribution_required": False,
                "verified_at": verified_at,
            }
        )
        if uses_lightning:
            licenses.append(
                {
                    "asset_id": "qwen_image_edit_2511_lightning",
                    "kind": "image_model",
                    "name": "Qwen-Image-Edit-2511-Lightning",
                    "provider_or_author": "lightx2v",
                    "license": "Apache-2.0",
                    "usage_stage": "final",
                    "source_url": APPROVED_LIGHTNING_REPO_URL,
                    "attribution_required": False,
                    "verified_at": verified_at,
                }
            )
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
    parser.add_argument("--max-wall-clock-sec", type=int, default=5400)
    parser.add_argument("--dry-run", action="store_true", help="Validate forge job and print GPU shards.")
    parser.add_argument("--devices", type=int, default=None, help="Override detected device count (testing/sharding).")
    parser.add_argument("--mock-backend", action="store_true", help="Write minimal valid PNG fixtures instead of invoking CUDA models.")
    parser.add_argument("--simulate-cutoff-after", type=int, default=None, help="Simulate soft timeout after N slots total.")
    parser.add_argument("--force-regen", action="store_true", help="Ignore existing slot/master PNGs on disk and regenerate.")
    parser.add_argument("--secrets-file", default=None, help="Optional explicit path to hf_token.txt.")
    parser.add_argument("--kaggle-input-root", default=DEFAULT_KAGGLE_INPUT_ROOT, help="Root directory for Kaggle dataset mounts.")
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
    edit_model = str(job.get("edit_model") or APPROVED_EDIT_MODEL)
    edit_gguf_filename = str(job.get("edit_gguf_filename") or DEFAULT_EDIT_GGUF_FILENAME)
    edit_base_pipeline_repo_id = str(job.get("edit_base_pipeline_repo_id") or DEFAULT_EDIT_BASE_PIPELINE_REPO_ID)
    lightning_repo_id = str(job.get("lightning_repo_id") or APPROVED_LIGHTNING_REPO_ID)

    target_slots: list[dict[str, Any]] = job.get("target_slots", [])
    detected_devices = detect_cuda_devices(args.devices)

    # Kaggle 30 GB Host RAM OOM Guard: Qwen-Image-Edit-2511-GGUF MUST run single-process on cuda:0
    ram_guard_single_process = edit_model == APPROVED_EDIT_MODEL and len(detected_devices) > 1
    effective_devices = [detected_devices[0]] if edit_model == APPROVED_EDIT_MODEL else detected_devices
    shards = shard_round_robin(target_slots, len(effective_devices))
    existing_master = bool(job.get("master_image_path") and Path(job["master_image_path"]).exists())

    if args.dry_run:
        print(
            json.dumps(
                {
                    "job_id": job.get("job_id"),
                    "category": job.get("category", "dark_romance"),
                    "entity_kind": job.get("entity_kind"),
                    "entity_id": job.get("entity_id"),
                    "devices": detected_devices,
                    "effective_devices": effective_devices,
                    "ram_guard_single_process": ram_guard_single_process,
                    "target_slots": [s["slot_name"] for s in target_slots],
                    "tier_counts": {
                        t: sum(1 for s in target_slots if (s.get("quality_tier") or "standard") == t)
                        for t in VALID_QUALITY_TIERS
                    },
                    "shard_sizes": [len(s) for s in shards],
                    "is_surgical_regen": bool(job.get("is_surgical_regen", False)),
                    "would_regenerate_master": not existing_master,
                    "master_repo_id": master_repo_id,
                    "edit_model": edit_model,
                    "edit_repo_id": edit_repo_id,
                    "edit_gguf_filename": edit_gguf_filename,
                    "lightning_repo_id": lightning_repo_id,
                    "rembg_model": rembg_model,
                    "multiprocessing_context": "single_process" if len(effective_devices) == 1 else "spawn",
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
        job, output_dir, effective_devices[0], args.mock_backend, master_repo_id, force_regen=args.force_regen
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
            "device": effective_devices[i],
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
            "edit_model": edit_model,
            "edit_repo_id": edit_repo_id,
            "edit_gguf_filename": edit_gguf_filename,
            "edit_base_pipeline_repo_id": edit_base_pipeline_repo_id,
            "lightning_repo_id": lightning_repo_id,
            "rembg_model": rembg_model,
            "is_surgical_regen": bool(job.get("is_surgical_regen", False)),
            "force_regen": bool(args.force_regen),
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
    gpu_mult = len(payloads) if payloads and all(d.startswith("cuda:") for d in effective_devices[: len(payloads)]) else 1
    gpu_seconds = round(wall_clock * gpu_mult, 2)
    generated = [item for r in shard_results for item in r["generated"]]
    remaining_slots = [s for r in shard_results for s in r["remaining_slots"]]
    aborted = any(r["aborted_timeout"] for r in shard_results)
    uses_lightning = any(item.get("quality_tier") in ("standard", "high") for item in generated)
    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    manifest = {
        "schema_version": "1.0.0",
        "job_id": job["job_id"],
        "category": job.get("category", "dark_romance"),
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
        "licenses": build_forge_licenses(
            job["entity_kind"],
            now_iso,
            rembg_model,
            edit_model=edit_model,
            uses_lightning=uses_lightning,
        ),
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
