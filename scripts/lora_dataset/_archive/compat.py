"""Shared environment setup, compatibility shims, hashing, and clean PNG I/O."""

from __future__ import annotations

import hashlib
import json
import os
import re
from pathlib import Path
from typing import Any, Optional

# Keep ROCm/MIOpen console logs quiet and avoid per-shape autotuning hangs before torch is imported.
os.environ.setdefault("MIOPEN_LOG_LEVEL", "3")
os.environ.setdefault("MIOPEN_FIND_MODE", "2")

import cv2
import numpy as np
from PIL import Image

IMAGE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".webp", ".bmp")
OVERRIDE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".webp")
FORBIDDEN_PNG_META_KEYS = {
    "exif",
    "icc_profile",
    "xmp",
    "comment",
    "parameters",
    "software",
    "description",
    "author",
    "copyright",
    "title",
    "source",
    "creation time",
    "text",
    "itxt",
    "ztxt",
    "xml:com.adobe.xmp",
    "raw profile type exif",
    "raw profile type iptc",
    "raw profile type xmp",
}

_NUMPY_SHIMS_APPLIED = False


def apply_numpy_compat_shims() -> None:
    """Restore removed NumPy 1.x aliases needed by older rembg/pymatting/numba."""
    global _NUMPY_SHIMS_APPLIED
    if _NUMPY_SHIMS_APPLIED:
        return
    aliases = [
        ("row_stack", "vstack"),
        ("trapz", "trapezoid"),
        ("in1d", "isin"),
        ("cumproduct", "cumprod"),
        ("product", "prod"),
        ("sometrue", "any"),
        ("alltrue", "all"),
    ]
    for old_name, new_name in aliases:
        if not hasattr(np, old_name) and hasattr(np, new_name):
            setattr(np, old_name, getattr(np, new_name))
    _NUMPY_SHIMS_APPLIED = True


def slugify_sheet_name(filename: str) -> str:
    """Generate a deterministic filesystem-safe slug from a raw sheet filename."""
    stem = Path(filename).stem
    match = re.match(r"^Gemini_Generated_Image_([A-Za-z0-9]+)$", stem)
    if match:
        return f"gemini_{match.group(1).lower()}"
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", stem).strip("_").lower()
    return slug or "sheet"


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fast_file_sig(path: Path) -> str:
    """Fast deterministic signature combining size, mtime_ns, and head/tail hashes."""
    st = path.stat()
    h = hashlib.sha256()
    h.update(f"{st.st_size}:{st.st_mtime_ns}".encode("utf-8"))
    with path.open("rb") as f:
        head = f.read(65536)
        h.update(head)
        if st.st_size > 65536:
            f.seek(max(0, st.st_size - 65536))
            h.update(f.read(65536))
    return h.hexdigest()[:24]


def load_rgb_image(path: Path) -> np.ndarray:
    """Load an image as a contiguous HxWx3 uint8 RGB NumPy array."""
    with Image.open(path) as im:
        if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
            rgba = im.convert("RGBA")
            # Raw sheets from Gemini can carry an all-255 alpha channel; only blend if truly transparent.
            arr = np.asarray(rgba, dtype=np.uint8)
            if arr[..., 3].min() < 255:
                alpha = arr[..., 3:4].astype(np.float32) / 255.0
                bg = np.full_like(arr[..., :3], 255, dtype=np.float32)
                comp = arr[..., :3].astype(np.float32) * alpha + bg * (1.0 - alpha)
                return np.ascontiguousarray(np.clip(comp, 0, 255).astype(np.uint8))
            return np.ascontiguousarray(arr[..., :3])
        return np.ascontiguousarray(np.asarray(im.convert("RGB"), dtype=np.uint8))


def load_image_preserve_alpha(path: Path) -> np.ndarray:
    """Load an image as contiguous RGBA if it has meaningful transparency, else RGB."""
    with Image.open(path) as im:
        if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
            arr = np.asarray(im.convert("RGBA"), dtype=np.uint8)
            if arr[..., 3].min() < 255:
                return np.ascontiguousarray(arr)
            return np.ascontiguousarray(arr[..., :3])
        return np.ascontiguousarray(np.asarray(im.convert("RGB"), dtype=np.uint8))


def save_clean_rgb_png(rgb_arr: np.ndarray, path: Path) -> None:
    """Save pure RGB NumPy array as lossless PNG with zero EXIF, ICC, or text chunks."""
    path.parent.mkdir(parents=True, exist_ok=True)
    arr = np.ascontiguousarray(np.clip(rgb_arr, 0, 255).astype(np.uint8))
    if arr.ndim != 3 or arr.shape[2] != 3:
        raise ValueError(f"Expected HxWx3 RGB array, got shape {arr.shape}")
    out = Image.fromarray(arr, mode="RGB")
    out.save(path, format="PNG", pnginfo=None, compress_level=6)


def save_clean_rgba_png(rgba_arr: np.ndarray, path: Path) -> None:
    """Save pure RGBA NumPy array as lossless PNG with zero EXIF, ICC, or text chunks."""
    path.parent.mkdir(parents=True, exist_ok=True)
    arr = np.ascontiguousarray(np.clip(rgba_arr, 0, 255).astype(np.uint8))
    if arr.ndim != 3 or arr.shape[2] != 4:
        raise ValueError(f"Expected HxWx4 RGBA array, got shape {arr.shape}")
    out = Image.fromarray(arr, mode="RGBA")
    out.save(path, format="PNG", pnginfo=None, compress_level=6)


def verify_png_no_metadata(path: Path) -> list[str]:
    """Return list of forbidden metadata/text/EXIF/ICC chunk issues found in a PNG file."""
    issues: list[str] = []
    with Image.open(path) as im:
        if im.format != "PNG":
            issues.append(f"not_png:{im.format}")
        for key in im.info.keys():
            kl = str(key).lower()
            if kl in FORBIDDEN_PNG_META_KEYS or kl.startswith("xml:") or kl.startswith("raw profile"):
                issues.append(f"info:{key}")
            elif kl not in ("dpi", "gamma", "transparency", "aspect"):
                # Flag any unexpected text chunk (tEXt / iTXt / zTXt)
                issues.append(f"text_or_meta:{key}")
        # Also inspect raw PNG chunk headers directly so nothing slips past PIL.
        with path.open("rb") as f:
            sig = f.read(8)
            if sig != b"\x89PNG\r\n\x1a\n":
                issues.append("invalid_png_signature")
            else:
                while True:
                    length_bytes = f.read(4)
                    if len(length_bytes) < 4:
                        break
                    length = int.from_bytes(length_bytes, "big")
                    ctype = f.read(4).decode("latin1", errors="replace")
                    if ctype in ("tEXt", "iTXt", "zTXt", "eXIf", "iCCP", "caBX", "pHYs" if False else "__none__"):
                        issues.append(f"chunk:{ctype}")
                    f.seek(length + 4, os.SEEK_CUR)
                    if ctype == "IEND":
                        break
    return sorted(set(issues))


def rgb_to_cielab_float(rgb: np.ndarray) -> np.ndarray:
    """Convert uint8 RGB (..., 3) to standard CIE Lab float32 (L* in [0,100], a*, b*)."""
    arr = np.asarray(rgb, dtype=np.uint8)
    orig_shape = arr.shape
    lab_u8 = cv2.cvtColor(arr.reshape(-1, 1, 3), cv2.COLOR_RGB2Lab).reshape(orig_shape)
    lab = lab_u8.astype(np.float32)
    lab[..., 0] = lab[..., 0] * (100.0 / 255.0)
    lab[..., 1] = lab[..., 1] - 128.0
    lab[..., 2] = lab[..., 2] - 128.0
    return lab


def delta_e_lab(lab_a: np.ndarray, lab_b: np.ndarray) -> np.ndarray:
    """Compute CIE76 Delta-E distance between two float32 Lab arrays."""
    diff = lab_a - lab_b
    return np.sqrt(np.sum(diff * diff, axis=-1))


def read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    tmp.replace(path)


def ensure_work_dirs(work_dir: Path) -> dict[str, Path]:
    """Create the full work directory hierarchy including manual override drop-in folders."""
    dirs = {
        "work": work_dir,
        "manual_overrides": work_dir / "manual_overrides",
        "override_sheets": work_dir / "manual_overrides" / "sheets",
        "override_crops": work_dir / "manual_overrides" / "crops",
        "stage1_sheets": work_dir / "stage1_clean_sheets",
        "stage1_meta": work_dir / "stage1_meta",
        "stage2_envs": work_dir / "stage2_envs",
        "stage2_cutouts": work_dir / "stage2_cutouts",
        "stage2_meta": work_dir / "stage2_meta",
        "stage3_processed": work_dir / "stage3_processed",
        "stage3_meta": work_dir / "stage3_meta",
        "stage5_captions": work_dir / "stage5_captions",
        "qa": work_dir / "qa",
        "override_before_snapshots": work_dir / "qa" / "override_before_snapshots",
    }
    for d in dirs.values():
        d.mkdir(parents=True, exist_ok=True)
    return dirs


def find_manual_override(override_dir: Path, stem_or_name: str) -> Optional[Path]:
    """Look up a manual override file by exact filename or stem match."""
    if not override_dir.exists():
        return None
    exact = override_dir / stem_or_name
    if exact.is_file():
        return exact
    target_stem = Path(stem_or_name).stem
    for ext in OVERRIDE_EXTENSIONS:
        for candidate in (
            override_dir / f"{target_stem}{ext}",
            override_dir / f"{target_stem}{ext.upper()}",
        ):
            if candidate.is_file():
                return candidate
    # Also match case-insensitively on stem for convenience.
    lower_stem = target_stem.lower()
    for p in sorted(override_dir.iterdir()):
        if p.is_file() and p.suffix.lower() in OVERRIDE_EXTENSIONS and p.stem.lower() == lower_stem:
            return p
    return None


def sample_border_median_rgb(rgb: np.ndarray) -> np.ndarray:
    """Compute robust median RGB from the 1px outer frame of an image."""
    border = np.concatenate([rgb[0, :], rgb[-1, :], rgb[:, 0], rgb[:, -1]], axis=0).astype(np.float32)
    return np.median(border, axis=0)


def list_raw_images(raw_dir: Path) -> list[Path]:
    if not raw_dir.is_dir():
        raise FileNotFoundError(f"Raw dataset directory not found: {raw_dir}")
    files = [
        p
        for p in sorted(raw_dir.iterdir(), key=lambda x: x.name.lower())
        if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS
    ]
    return files
