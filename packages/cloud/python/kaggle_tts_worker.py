#!/usr/bin/env python3
"""Split-GPU TTS worker for Kaggle GPU T4 x2 (1x weekly quota clock; P100 retired Sept 15, 2026.
Shard heavy single-model batches across cuda:0 + cuda:1 for 2x speed at 1x cost;
run multi-model proof/audition runs sequentially to stay safely under 30 GiB host RAM).

Consumes `dialogue_job.json` exported by `@animation-studio/audio`, shards
uncached lines across available CUDA devices (`cuda:0`, `cuda:1`) using Python
`spawn` (NEVER `fork`, preventing PyTorch CUDA re-init crashes on Linux),
enforces a strict commercial-safe voice allowlist + internal wall-clock cutoff,
and writes `output_manifest.json` (including `remaining_hashes` on partial runs).

Final locked studio voice architecture:
  - voxcpm2: `openbmb/VoxCPM2` (Apache-2.0, native 48 kHz; History & Dark Romance primary)
      Default Controllable Voice Cloning (`reference_wav_path`, `denoise=False`, `cfg_value` 1.5-1.8,
      `inference_timesteps=15`, `retry_badcase=True`) + opt-in Hi-Fi Continuation Mode.
  - maya2_native: `maya-research/maya2-native` (24 kHz -> resampled 48 kHz; Comedy HI/Hinglish primary;
      mandatory spoken-word text normalization + 1-line CC-BY-4.0 Kyutai Mimi codec credit).
  - dia_1_6b: `nari-labs/dia` (Apache-2.0, 2-speaker cold-open banter).
  - orpheus_3b: Transformers `AutoModelForCausalLM` + `snac` decoder (Apache-2.0, local/EN backup).
  - indic_parler_tts: `ai4bharat/indic-parler-tts` (Apache-2.0, Comedy backup; attn_implementation="eager").
  - indic_speak: `bodhan-ai/indic-speak` (Indic-Open-Model-1.0, strips unsupported emotion tags).
  - alignment: `faster_whisper.WhisperModel(..., compute_type="float16", word_timestamps=True)`
    with `maya-research/maya-transcribe` strictly for Hinglish/Devanagari transcript refinement.
"""

from __future__ import annotations

import os

# Protect Kaggle's 20 GB /kaggle/working disk cap & disable TF BEFORE ML/HF imports
os.environ["HF_HOME"] = "/tmp/hf_cache"
os.environ["HUGGINGFACE_HUB_CACHE"] = "/tmp/hf_cache/hub"
os.environ.setdefault("TMPDIR", "/tmp")
os.environ["USE_TF"] = "0"
os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"

import argparse
import ctypes
from datetime import datetime, timezone
import gc
import importlib.metadata
import importlib.util
import inspect
import json
import math
import multiprocessing as mp
from pathlib import Path
import re
import struct
import subprocess
import sys
import time
import tomllib
from typing import Any
import wave

SAMPLE_RATE_24K = 24000
SAMPLE_RATE_48K = 48000
FEMALE_MIN_F0_HZ = 145.0
MALE_MAX_F0_HZ = 160.0
TORCH_CONSTRAINTS_PATH = Path("/tmp/torch_constraints.txt")
DEFAULT_INDIC_SPEAK_SPEAKER = "Amit"
MAYA2_MIMI_ATTRIBUTION = "Audio codec: Kyutai Mimi (CC-BY-4.0), used by Maya 2 Native (Apache-2.0)."

APPROVED_CLOUD_ENGINES: dict[str, dict[str, Any]] = {
    "voxcpm2": {
        "model": "VoxCPM2 2B",
        "provider": "OpenBMB",
        "license": "Apache-2.0",
        "repo_id": "openbmb/VoxCPM2",
        "repo_url": "https://huggingface.co/openbmb/VoxCPM2",
    },
    "maya2_native": {
        "model": "Maya 2 Native",
        "provider": "Maya Research",
        "license": "Apache-2.0",
        "repo_id": "maya-research/maya2-native",
        "repo_url": "https://huggingface.co/maya-research/maya2-native",
        "required_attribution": MAYA2_MIMI_ATTRIBUTION,
    },
    "qwen3_tts": {
        "model": "Qwen3-TTS 1.7B",
        "provider": "Alibaba Qwen",
        "license": "Apache-2.0",
        "repo_id": "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign",
        "repo_url": "https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign",
    },
    "dia_1_6b": {
        "model": "Dia 1.6B",
        "provider": "Nari Labs",
        "license": "Apache-2.0",
        "repo_id": "nari-labs/dia",
        "repo_url": "https://huggingface.co/nari-labs/dia",
    },
    "orpheus_3b": {
        "model": "Orpheus 3B",
        "provider": "Canopy Labs",
        "license": "Apache-2.0",
        "repo_id": "unsloth/orpheus-3b-0.1-ft",
        "repo_url": "https://huggingface.co/unsloth/orpheus-3b-0.1-ft",
        "allowed_repo_ids": ("unsloth/orpheus-3b-0.1-ft", "canopylabs/orpheus-3b-0.1-ft"),
    },
    "indic_parler_tts": {
        "model": "Indic Parler-TTS",
        "provider": "AI4Bharat",
        "license": "Apache-2.0",
        "repo_id": "ai4bharat/indic-parler-tts",
        "repo_url": "https://huggingface.co/ai4bharat/indic-parler-tts",
    },
    "indic_speak": {
        "model": "Indic-Speak",
        "provider": "Bodhan AI / AI4Bharat",
        "license": "Indic-Open-Model-1.0",
        "repo_id": "bodhan-ai/indic-speak",
        "repo_url": "https://huggingface.co/bodhan-ai/indic-speak",
        "required_attribution": "Built with Indic-Speak from Bodhan AI / AI4Bharat.",
    },
}

ALIGNMENT_MODELS: dict[str, dict[str, str]] = {
    "maya_transcribe": {
        "name": "Maya Transcribe",
        "provider": "Maya Research",
        "license": "Apache-2.0",
        "repo_id": "maya-research/maya-transcribe",
        "repo_url": "https://huggingface.co/maya-research/maya-transcribe",
    },
    "faster_whisper": {
        "name": "faster-whisper",
        "provider": "SYSTRAN",
        "license": "MIT",
        "repo_id": "SYSTRAN/faster-whisper",
        "repo_url": "https://github.com/SYSTRAN/faster-whisper",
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
    "voxtral",
    "higgstts3",
    "chatterbox",
    "flux2klein9b",
    "edgetts",
    "kokoro",
    "briarmbg",
    "briaairmbg",
    "rmbg14",
    "rmbg20",
)

BANNED_PATTERNS = (re.compile(r"bria[a-z0-9]{0,6}rmbg"),)
_INLINE_TAG_RE = re.compile(r"\[([^\[\]]+)\]")


def write_torch_constraints(path: Path = TORCH_CONSTRAINTS_PATH) -> list[str]:
    """Pins preinstalled torch/torchaudio/torchvision so pip never breaks Kaggle's CUDA ABI."""
    pins: list[str] = []
    for pkg in ("torch", "torchaudio", "torchvision"):
        try:
            ver = importlib.metadata.version(pkg)
            pins.append(f"{pkg}=={ver}")
        except importlib.metadata.PackageNotFoundError:
            continue
    if pins:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("\n".join(pins) + "\n", encoding="utf-8")
        print(f"[abi] Wrote {path}: {', '.join(pins)}", flush=True)
    return pins


def _pip_install(packages: list[str], no_deps: bool = False) -> None:
    cmd = [sys.executable, "-m", "pip", "install", "-q"]
    if no_deps:
        cmd.append("--no-deps")
    elif TORCH_CONSTRAINTS_PATH.is_file():
        cmd.extend(["-c", str(TORCH_CONSTRAINTS_PATH)])
    cmd.extend(packages)
    print(f"[pip] Installing ({'no-deps' if no_deps else 'constrained'}): {' '.join(packages)}", flush=True)
    proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        tail = (proc.stderr or proc.stdout or "")[-700:]
        raise RuntimeError(f"pip install failed ({proc.returncode}): {tail}")


def filter_maya3_pyproject_dependencies(pyproject_text: str) -> list[str]:
    """Reads [project].dependencies via tomllib and strips torch/torchaudio/torchvision pins."""
    data = tomllib.loads(pyproject_text)
    deps = data.get("project", {}).get("dependencies", []) or []
    filtered: list[str] = []
    for raw in deps:
        if not isinstance(raw, str):
            continue
        req = raw.strip()
        if not req:
            continue
        pkg_name = re.split(r"[\s\[<>=!~;@]", req, maxsplit=1)[0].strip().lower().replace("_", "-")
        if pkg_name in ("torch", "torchaudio", "torchvision"):
            continue
        filtered.append(req)
    return filtered


def install_maya2_native_kaggle(clone_dir: Path = Path("/tmp/maya2-native")) -> list[str]:
    """Bulletproof Kaggle install for maya3 (avoids torch==2.8.0 conflict with Kaggle torch==2.11.0+cu130)."""
    write_torch_constraints()
    if not (clone_dir / "pyproject.toml").is_file():
        subprocess.run(
            ["git", "clone", "--depth", "1", "https://github.com/MayaResearch/maya2-native.git", str(clone_dir)],
            check=True,
        )
    pyproject_text = (clone_dir / "pyproject.toml").read_text(encoding="utf-8")
    filtered_deps = filter_maya3_pyproject_dependencies(pyproject_text)
    if filtered_deps:
        _pip_install(filtered_deps, no_deps=False)
    _pip_install([str(clone_dir)], no_deps=True)
    return filtered_deps


def _resample_to_mono_48k(audio: Any, orig_sr: int) -> Any:
    import numpy as np  # type: ignore

    if isinstance(audio, tuple):
        audio = audio[0]
    if hasattr(audio, "detach"):
        arr = audio.detach().float().cpu().numpy().squeeze()
    else:
        arr = np.asarray(audio, dtype=np.float32).squeeze()
    arr = np.asarray(arr, dtype=np.float32)
    if arr.ndim > 1:
        arr = arr.mean(axis=0 if arr.shape[0] <= 4 and arr.shape[1] > arr.shape[0] else 1)
    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
    sr = max(1, int(orig_sr))
    if sr != SAMPLE_RATE_48K and arr.size > 1:
        target_len = max(1, int(round(arr.size * SAMPLE_RATE_48K / float(sr))))
        x_old = np.linspace(0.0, 1.0, num=arr.size, endpoint=False)
        x_new = np.linspace(0.0, 1.0, num=target_len, endpoint=False)
        arr = np.interp(x_new, x_old, arr).astype(np.float32)
    return arr


_EN_ONES = (
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
    "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
)
_EN_TENS = ("", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety")
_HI_ROMAN_0_99 = (
    "shunya", "ek", "do", "teen", "chaar", "paanch", "chhah", "saat", "aath", "nau",
    "das", "gyarah", "barah", "terah", "chaudah", "pandrah", "solah", "satrah", "atharah", "unnees",
    "bees", "ikkees", "baees", "teees", "chaubees", "pachchees", "chhabbees", "sattaees", "atthaees", "untees",
    "tees", "ikattees", "battees", "taintees", "chauntees", "paintees", "chhattees", "saintees", "adtees", "untaalees",
    "chaalees", "iktaalees", "bayaalees", "taintaalees", "chauvaalees", "paintaalees", "chhiyaalees", "saintaalees", "adtaalees", "unchaas",
    "pachaas", "ikyaavan", "baavan", "tirpan", "chauvan", "pachpan", "chhappan", "sattaavan", "atthaavan", "unsath",
    "saath", "iksath", "baasath", "tirsath", "chaunsath", "painsath", "chhiyasath", "sadsath", "adsath", "unhattar",
    "sattar", "ikhattar", "bahattar", "tihattar", "chauhattar", "pachhattar", "chhihattar", "sathattar", "athhattar", "unaasi",
    "assi", "ikyaasi", "bayaasi", "tiraasi", "chauraasi", "pachaasi", "chhiyaasi", "sataasi", "athaasi", "navaasi",
    "nabbe", "ikyaanave", "baanave", "tiraanave", "chauraanave", "pachaanave", "chhiyaanave", "sataanave", "athaanave", "ninyaanave",
)


def _int_to_en_words(n: int) -> str:
    if n < 20:
        return _EN_ONES[n]
    if n < 100:
        t, r = divmod(n, 10)
        return f"{_EN_TENS[t]} {_EN_ONES[r]}" if r else _EN_TENS[t]
    if n < 1000:
        h, r = divmod(n, 100)
        return f"{_EN_ONES[h]} hundred {_int_to_en_words(r)}" if r else f"{_EN_ONES[h]} hundred"
    if n < 1_000_000:
        k, r = divmod(n, 1000)
        return f"{_int_to_en_words(k)} thousand {_int_to_en_words(r)}" if r else f"{_int_to_en_words(k)} thousand"
    return " ".join(_EN_ONES[int(ch)] for ch in str(n))


def _int_to_hi_roman_words(n: int) -> str:
    if n < 100:
        return _HI_ROMAN_0_99[n]
    if n < 1000:
        h, r = divmod(n, 100)
        return f"{_HI_ROMAN_0_99[h]} sau {_int_to_hi_roman_words(r)}" if r else f"{_HI_ROMAN_0_99[h]} sau"
    if n < 100_000:
        k, r = divmod(n, 1000)
        return f"{_int_to_hi_roman_words(k)} hazaar {_int_to_hi_roman_words(r)}" if r else f"{_int_to_hi_roman_words(k)} hazaar"
    if n < 10_000_000:
        lk, r = divmod(n, 100_000)
        return f"{_int_to_hi_roman_words(lk)} lakh {_int_to_hi_roman_words(r)}" if r else f"{_int_to_hi_roman_words(lk)} lakh"
    cr, r = divmod(n, 10_000_000)
    return f"{_int_to_hi_roman_words(cr)} crore {_int_to_hi_roman_words(r)}" if r else f"{_int_to_hi_roman_words(cr)} crore"


def normalize_text_for_maya2(text: str, language: str = "hinglish") -> str:
    """Defense-in-depth spoken-word normalizer for Maya 2 Native (currencies, numbers, URLs, symbols)."""
    is_indic = language in ("hi", "hinglish")

    def _num(raw: str) -> str:
        clean = raw.replace(",", "")
        if "." in clean:
            ip, fp = clean.split(".", 1)
            dot = "dashamlav" if is_indic else "point"
            fn = _int_to_hi_roman_words if is_indic else _int_to_en_words
            digits = " ".join((_HI_ROMAN_0_99 if is_indic else _EN_ONES)[int(c)] for c in fp if c.isdigit())
            return f"{fn(int(ip or 0))} {dot} {digits}".strip()
        val = int(clean)
        return _int_to_hi_roman_words(val) if is_indic else _int_to_en_words(val)

    def _norm_seg(seg: str) -> str:
        out = re.sub(
            r"\b(?:https?://|www\.)\S+",
            lambda m: re.sub(r"\s+", " ", m.group(0).replace("https://", "").replace("http://", "").replace(".", " dot ").replace("/", " slash ")).strip(),
            seg,
            flags=re.I,
        )
        out = re.sub(
            r"(?:₹|\bRs\.?\s*|\bINR\s*)(\d[\d,]*(?:\.\d+)?)",
            lambda m: f"{_num(m.group(1))} {'rupaye' if is_indic else ('rupee' if float(m.group(1).replace(',', '')) == 1 else 'rupees')}",
            out,
            flags=re.I,
        )
        out = re.sub(
            r"\$(\d[\d,]*(?:\.\d+)?)",
            lambda m: f"{_num(m.group(1))} {'dollar' if float(m.group(1).replace(',', '')) == 1 else 'dollars'}",
            out,
        )
        out = re.sub(r"(\d[\d,]*(?:\.\d+)?)\s*%", lambda m: f"{_num(m.group(1))} {'pratishat' if is_indic else 'percent'}", out)
        out = out.replace("&", " aur " if is_indic else " and ").replace("@", " at ").replace("#", " number ")
        out = re.sub(r"\b\d[\d,]*(?:\.\d+)?\b", lambda m: _num(m.group(0)), out)
        return out

    parts: list[str] = []
    cursor = 0
    for match in _INLINE_TAG_RE.finditer(text):
        if match.start() > cursor:
            parts.append(_norm_seg(text[cursor : match.start()]))
        parts.append(match.group(0))
        cursor = match.end()
    if cursor < len(text):
        parts.append(_norm_seg(text[cursor:]))
    return re.sub(r"\s+", " ", "".join(parts)).strip()


def select_torch_dtype(device: str) -> Any:
    """Select float16 on Tesla T4 / sm_<8.0, bfloat16 on Ampere+ (sm_>=8.0), float32 on CPU."""
    import torch  # type: ignore

    if not device.startswith("cuda") or not torch.cuda.is_available():
        return torch.float32
    major, _minor = torch.cuda.get_device_capability(0)
    return torch.float16 if major < 8 else torch.bfloat16


def should_disable_voxcpm_optimize(
    device: str,
    compute_capability: tuple[int, int] | None = None,
) -> bool:
    """Return True when CUDA compute capability < 8.0 (e.g., Tesla T4 sm_75) to skip torch.compile warmup."""
    if compute_capability is not None:
        return int(compute_capability[0]) < 8
    if not device.startswith("cuda"):
        return False
    try:
        import torch  # type: ignore

        if not torch.cuda.is_available():
            return False
        dev_idx = 0
        if ":" in device:
            try:
                dev_idx = int(device.split(":", 1)[1])
            except ValueError:
                dev_idx = 0
        if dev_idx >= torch.cuda.device_count():
            dev_idx = 0
        major, _minor = torch.cuda.get_device_capability(dev_idx)
        return int(major) < 8
    except Exception:
        return False


def build_voxcpm_from_pretrained_kwargs(
    from_pretrained_fn: Any,
    denoise: bool,
    device: str,
    compute_capability: tuple[int, int] | None = None,
) -> dict[str, Any]:
    """Build safe VoxCPM.from_pretrained kwargs (load_denoiser + optimize=False on T4 / sm_<8.0)."""
    params = set(inspect.signature(from_pretrained_fn).parameters.keys())
    kwargs: dict[str, Any] = {}
    if "load_denoiser" in params:
        kwargs["load_denoiser"] = bool(denoise)
    if "optimize" in params and should_disable_voxcpm_optimize(device, compute_capability):
        kwargs["optimize"] = False
    return kwargs


def _read_wav_mono_f32_stdlib(wav_path: Path) -> tuple[Any, int]:
    """Read mono float32 waveform using stdlib wave (PCM_16), falling back to soundfile if needed."""
    import numpy as np  # type: ignore

    try:
        with wave.open(str(wav_path), "rb") as wf:
            channels = wf.getnchannels()
            sample_width = wf.getsampwidth()
            sr = wf.getframerate()
            raw = wf.readframes(wf.getnframes())
        if sample_width == 2:
            arr = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
            if channels > 1:
                arr = arr.reshape(-1, channels).mean(axis=1)
            return arr, int(sr)
    except (wave.Error, OSError, ValueError):
        pass

    import soundfile as sf  # type: ignore

    audio, sr = sf.read(str(wav_path), dtype="float32", always_2d=False)
    arr = np.asarray(audio, dtype=np.float32)
    if arr.ndim > 1:
        arr = arr.mean(axis=1)
    return arr, int(sr)


def estimate_median_f0_hz(
    audio_or_path: Any,
    sample_rate: int = SAMPLE_RATE_48K,
    fmin: float = 65.0,
    fmax: float = 360.0,
) -> float | None:
    """Estimate median voiced F0 (Hz) using frame-wise YIN cumulative-mean normalized difference."""
    import numpy as np  # type: ignore

    sr = max(1, int(sample_rate))
    if isinstance(audio_or_path, (str, Path)):
        arr, sr = _read_wav_mono_f32_stdlib(Path(audio_or_path))
    else:
        raw = audio_or_path[0] if isinstance(audio_or_path, tuple) else audio_or_path
        if hasattr(raw, "detach"):
            arr = raw.detach().float().cpu().numpy().squeeze()
        else:
            arr = np.asarray(raw, dtype=np.float32).squeeze()
        arr = np.asarray(arr, dtype=np.float32)
        if arr.ndim > 1:
            arr = arr.mean(axis=0 if arr.shape[0] <= 4 and arr.shape[1] > arr.shape[0] else 1)

    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
    if arr.size < max(64, int(sr * 0.04)):
        return None

    # Downsample to ~16 kHz for fast accurate YIN autocorrelation.
    if sr > 16000:
        stride = max(1, int(round(sr / 16000.0)))
        arr = arr[::stride]
        sr = max(1, int(round(sr / float(stride))))

    win_len = int(sr * 0.040)
    hop_len = max(1, int(sr * 0.010))
    tau_min = max(2, int(sr / max(1.0, float(fmax))))
    tau_max = min(win_len // 2, int(sr / max(1.0, float(fmin))))
    if tau_max <= tau_min + 2 or arr.size < win_len:
        return None

    peak_rms = float(np.sqrt(np.mean(arr * arr))) if arr.size else 0.0
    # Compute maximum frame RMS for relative silence gating.
    rms_values: list[float] = []
    for start in range(0, arr.size - win_len + 1, hop_len):
        frame = arr[start : start + win_len]
        rms_values.append(float(np.sqrt(np.mean(frame * frame))))
    if not rms_values:
        return None
    max_rms = max(rms_values)
    rms_gate = max(0.015, 0.15 * max_rms, 0.15 * peak_rms)

    f0s: list[float] = []
    n_fft = 1 << int(math.ceil(math.log2(win_len * 2)))
    for idx, start in enumerate(range(0, arr.size - win_len + 1, hop_len)):
        if rms_values[idx] < rms_gate:
            continue
        frame = arr[start : start + win_len]
        frame = frame - float(np.mean(frame))
        # Fast FFT-based squared difference function for lags 0..tau_max.
        spec = np.fft.rfft(frame, n=n_fft)
        acf = np.fft.irfft(spec * np.conj(spec), n=n_fft)[: tau_max + 1]
        energy = float(acf[0])
        if energy <= 1e-8:
            continue
        # Accurate sliding energy difference (standard YIN numerator).
        csum = np.concatenate(([0.0], np.cumsum(frame * frame)))
        lags = np.arange(1, tau_max + 1)
        e1 = csum[win_len - lags]
        e2 = csum[win_len] - csum[lags]
        diff_true = np.maximum(0.0, e1 + e2 - 2.0 * acf[1 : tau_max + 1])

        cmnd = np.ones(tau_max + 1, dtype=np.float32)
        running = np.cumsum(diff_true)
        nonzero = running > 1e-10
        cmnd_body = np.ones(tau_max, dtype=np.float32)
        cmnd_body[nonzero] = (diff_true[nonzero] * lags[nonzero]) / running[nonzero]
        cmnd[1:] = cmnd_body

        # Pick first local minimum below 0.30 inside [tau_min, tau_max].
        chosen_tau: float | None = None
        for tau in range(tau_min, tau_max):
            if cmnd[tau] < 0.30 and cmnd[tau] <= cmnd[tau - 1] and cmnd[tau] <= cmnd[tau + 1]:
                # Parabolic interpolation around dip
                denom = cmnd[tau - 1] - 2.0 * cmnd[tau] + cmnd[tau + 1]
                delta = 0.0
                if abs(denom) > 1e-8:
                    delta = 0.5 * (cmnd[tau - 1] - cmnd[tau + 1]) / denom
                    delta = max(-0.5, min(0.5, float(delta)))
                chosen_tau = float(tau) + delta
                break
        if chosen_tau is None:
            sub = cmnd[tau_min : tau_max + 1]
            min_idx = int(np.argmin(sub))
            if float(sub[min_idx]) < 0.30:
                chosen_tau = float(tau_min + min_idx)
        if chosen_tau and chosen_tau > 0:
            freq = float(sr) / chosen_tau
            if fmin <= freq <= fmax:
                f0s.append(freq)

    if not f0s:
        return None
    return round(float(np.median(np.asarray(f0s, dtype=np.float32))), 1)


def infer_expected_gender(line: dict[str, Any]) -> str | None:
    """Infer expected speaker gender ('female' | 'male') from job line metadata."""
    explicit = str(line.get("expected_gender") or line.get("gender") or "").strip().lower()
    if explicit in ("female", "male"):
        return explicit
    pitch_raw = line.get("expected_f0_hz")
    if pitch_raw is None:
        pitch_raw = line.get("pitch_hz")
    if isinstance(pitch_raw, (int, float)) and not isinstance(pitch_raw, bool):
        if pitch_raw >= 165.0:
            return "female"
        if pitch_raw <= 145.0:
            return "male"
    preset = str(line.get("post_preset") or "").strip().lower()
    if preset == "velvet_girl":
        return "female"
    if preset in ("velvet_boy", "history_boy"):
        return "male"
    ident = f"{line.get('voice_id', '')} {line.get('character_id', '')}".lower()
    if "female" in ident:
        return "female"
    if "male" in ident or "narrator_prime" in ident or "authority_elder" in ident:
        return "male"
    return None


def check_f0_gender_lock(
    median_f0_hz: float | None,
    expected_gender: str | None,
    expected_f0_hz: float | None = None,
) -> dict[str, Any]:
    """Enforce F0 gender bounds: female >= 145 Hz, male <= 160 Hz."""
    if expected_gender not in ("female", "male"):
        return {
            "passed": True,
            "expected_gender": expected_gender,
            "measured_f0_hz": median_f0_hz,
            "expected_f0_hz": expected_f0_hz,
            "reason": None,
        }
    if median_f0_hz is None:
        return {
            "passed": False,
            "expected_gender": expected_gender,
            "measured_f0_hz": None,
            "expected_f0_hz": expected_f0_hz,
            "reason": f"unable to measure voiced F0 for expected {expected_gender} speaker",
        }
    if expected_gender == "female" and median_f0_hz < FEMALE_MIN_F0_HZ:
        return {
            "passed": False,
            "expected_gender": expected_gender,
            "measured_f0_hz": median_f0_hz,
            "expected_f0_hz": expected_f0_hz,
            "reason": f"F0 {median_f0_hz:.1f} Hz < female floor {FEMALE_MIN_F0_HZ:.1f} Hz",
        }
    if expected_gender == "male" and median_f0_hz > MALE_MAX_F0_HZ:
        return {
            "passed": False,
            "expected_gender": expected_gender,
            "measured_f0_hz": median_f0_hz,
            "expected_f0_hz": expected_f0_hz,
            "reason": f"F0 {median_f0_hz:.1f} Hz > male ceiling {MALE_MAX_F0_HZ:.1f} Hz",
        }
    return {
        "passed": True,
        "expected_gender": expected_gender,
        "measured_f0_hz": median_f0_hz,
        "expected_f0_hz": expected_f0_hz,
        "reason": None,
    }


def resolve_reference_transcript(line: dict[str, Any]) -> str | None:
    """Resolve reference transcript from line metadata or sibling .txt beside reference_audio_path."""
    direct = str(line.get("reference_transcript") or "").strip()
    if direct:
        return direct
    ref_audio = line.get("reference_audio_path")
    if not ref_audio:
        return None
    ref_path = Path(str(ref_audio))
    for candidate in (ref_path.with_suffix(".txt"), ref_path.parent / "reference.txt"):
        try:
            if candidate.is_file():
                text = candidate.read_text(encoding="utf-8").strip()
                if text:
                    return text
        except OSError:
            continue
    return None


def _default_set_seed(seed: int) -> None:
    try:
        import torch  # type: ignore

        torch.manual_seed(int(seed))
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(int(seed))
    except Exception:
        pass


def synthesize_voxcpm2_with_gender_guard(
    mdl: Any,
    line: dict[str, Any],
    *,
    max_rerolls: int = 2,
    seed_base: int = 42,
    set_seed_fn: Any = None,
    sample_rate: int = SAMPLE_RATE_48K,
) -> tuple[Any, dict[str, Any]]:
    """Generate VoxCPM2 audio with F0 gender-lock rerolls and Hi-Fi Ultimate Cloning fallback."""
    ref_audio = line.get("reference_audio_path")
    ref_text = resolve_reference_transcript(line)
    requested_mode = str(line.get("voxcpm_mode") or "controllable_clone")
    cfg_value = float(line.get("cfg_value", 1.75))
    inference_timesteps = int(line.get("inference_timesteps", 15))
    denoise = bool(line.get("denoise", False))
    retry_badcase = bool(line.get("retry_badcase", True))
    raw_prompt_text = str(line["text"]).strip()
    direction = str(line.get("voice_direction") or "").strip()
    expected_gender = infer_expected_gender(line)
    expected_f0_raw = line.get("expected_f0_hz")
    expected_f0_hz = (
        float(expected_f0_raw)
        if isinstance(expected_f0_raw, (int, float)) and not isinstance(expected_f0_raw, bool)
        else None
    )
    seeder = set_seed_fn if set_seed_fn is not None else _default_set_seed

    def _build_kwargs(mode: str) -> dict[str, Any]:
        kwargs: dict[str, Any] = {
            "cfg_value": cfg_value,
            "inference_timesteps": inference_timesteps,
            "denoise": denoise,
            "retry_badcase": retry_badcase,
        }
        if mode in ("hifi_continuation", "hifi_fallback") and ref_audio and ref_text:
            # Hi-Fi / Ultimate Cloning: exact reference transcript, NO parenthesized style tag
            kwargs["text"] = raw_prompt_text
            kwargs["prompt_wav_path"] = ref_audio
            kwargs["prompt_text"] = ref_text
            kwargs["reference_wav_path"] = ref_audio
        else:
            prompt_text = raw_prompt_text
            if direction:
                dir_clean = direction.strip("()")
                prompt_text = f"({dir_clean}) {prompt_text}"
            kwargs["text"] = prompt_text
            if ref_audio:
                kwargs["reference_wav_path"] = ref_audio
        return kwargs

    total_attempts = max(1, 1 + max(0, int(max_rerolls)))
    seeds_tried: list[int] = []
    last_audio: Any = None
    last_check: dict[str, Any] = {
        "passed": True,
        "expected_gender": expected_gender,
        "measured_f0_hz": None,
        "expected_f0_hz": expected_f0_hz,
        "reason": None,
    }
    mode_used = (
        "hifi_continuation"
        if (requested_mode == "hifi_continuation" and ref_audio and ref_text)
        else "controllable_clone"
    )
    fallback_triggered = False

    for attempt in range(total_attempts):
        seed = int(seed_base) + attempt
        seeds_tried.append(seed)
        seeder(seed)
        is_final_retry = attempt == total_attempts - 1 and attempt > 0
        if is_final_retry and mode_used == "controllable_clone" and ref_audio and ref_text:
            mode_used = "hifi_fallback"
            fallback_triggered = True
        gen_kwargs = _build_kwargs(mode_used)
        audio = mdl.generate(**gen_kwargs)
        last_audio = audio
        if expected_gender is None:
            measured = estimate_median_f0_hz(audio, sample_rate=sample_rate)
            last_check = check_f0_gender_lock(measured, None, expected_f0_hz)
            break
        measured = estimate_median_f0_hz(audio, sample_rate=sample_rate)
        last_check = check_f0_gender_lock(measured, expected_gender, expected_f0_hz)
        if last_check["passed"]:
            break

    return last_audio, {
        "attempts": len(seeds_tried),
        "seeds_tried": seeds_tried,
        "mode_used": mode_used,
        "fallback_triggered": fallback_triggered,
        "expected_gender": last_check["expected_gender"],
        "measured_f0_hz": last_check["measured_f0_hz"],
        "expected_f0_hz": last_check["expected_f0_hz"],
        "passed": last_check["passed"],
        "reason": last_check["reason"],
    }


def _strip_emotion_tags(text: str) -> str:
    cleaned = _INLINE_TAG_RE.sub(" ", text)
    cleaned = re.sub(r"\s+", " ", cleaned)
    cleaned = re.sub(r"\s+([,.;!?।॥])", r"\1", cleaned)
    return cleaned.strip()


def _parse_orpheus_snac_frames(token_ids: list[int]) -> tuple[list[int], list[int], list[int]]:
    """Decode Orpheus custom audio token IDs (128266+) into 3 SNAC codebook layers."""
    audio_token_start = 128266
    valid = [tok - audio_token_start for tok in token_ids if tok >= audio_token_start]
    frame_count = len(valid) // 7
    c0: list[int] = []
    c1: list[int] = []
    c2: list[int] = []
    for i in range(frame_count):
        base = i * 7
        t0, t1, t2, t3, t4, t5, t6 = valid[base : base + 7]
        vals = (
            t0,
            t1 - 4096,
            t4 - 4 * 4096,
            t2 - 2 * 4096,
            t3 - 3 * 4096,
            t5 - 5 * 4096,
            t6 - 6 * 4096,
        )
        if all(0 <= v < 4096 for v in vals):
            c0.append(vals[0])
            c1.extend([vals[1], vals[2]])
            c2.extend([vals[3], vals[4], vals[5], vals[6]])
    return c0, c1, c2


def _has_libcublas12() -> bool:
    """Return True if libcublas.so.12 is loadable (CTranslate2/faster-whisper CUDA runtime)."""
    try:
        ctypes.CDLL("libcublas.so.12")
        return True
    except OSError:
        return False


def _load_wav_16k_mono_f32(wav_path: Path) -> Any:
    """Load WAV via soundfile and return contiguous mono 16 kHz float32 array (bypasses PyAV)."""
    import numpy as np  # type: ignore
    import soundfile as sf  # type: ignore

    audio, sr = sf.read(str(wav_path), dtype="float32", always_2d=False)
    arr = np.asarray(audio, dtype=np.float32)
    if arr.ndim > 1:
        arr = arr.mean(axis=1)
    if sr != 16000 and arr.size > 0:
        target_len = max(1, int(round(arr.size * 16000.0 / float(sr))))
        x_old = np.linspace(0.0, 1.0, num=arr.size, endpoint=False)
        x_new = np.linspace(0.0, 1.0, num=target_len, endpoint=False)
        arr = np.interp(x_new, x_old, arr).astype(np.float32)
    return np.ascontiguousarray(arr, dtype=np.float32)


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
        if not val:
            return None
        if val.startswith("export "):
            val = val[7:].strip()
        for prefix in ("HF_TOKEN=", "HUGGING_FACE_HUB_TOKEN="):
            if val.startswith(prefix):
                val = val[len(prefix) :].strip()
                break
        val = val.strip("'\"").strip()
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


def _normalize_token(value: str) -> str:
    return re.sub(r"[\s._\-/:]+", "", value.lower())


def assert_commercial_safe_line(line: dict[str, Any]) -> None:
    engine = str(line.get("engine", ""))
    model = str(line.get("model", ""))
    repo_id = str(line.get("repo_id", ""))
    repo_url = str(line.get("repo_url", ""))
    norm = _normalize_token(f"{engine} {model} {repo_id} {repo_url}")
    for banned in BANNED_TOKENS:
        if banned in norm:
            raise ValueError(f"Refusing banned/removed model in job line {line.get('line_id')}: {model}")
    for pattern in BANNED_PATTERNS:
        if pattern.search(norm):
            raise ValueError(f"Refusing banned/removed model in job line {line.get('line_id')}: {model}")
    if engine not in APPROVED_CLOUD_ENGINES:
        raise ValueError(
            f"Unsupported cloud TTS engine '{engine}' in line {line.get('line_id')}. "
            f"Approved engines: {', '.join(sorted(APPROVED_CLOUD_ENGINES.keys()))}"
        )
    allowed_repo_ids = APPROVED_CLOUD_ENGINES[engine].get(
        "allowed_repo_ids",
        (APPROVED_CLOUD_ENGINES[engine]["repo_id"],),
    )
    if repo_id and repo_id not in allowed_repo_ids:
        raise ValueError(
            f"Unexpected repo_id '{repo_id}' for engine '{engine}' in line {line.get('line_id')}. "
            f"Expected one of verified repo_ids: {', '.join(allowed_repo_ids)}."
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


def _write_mock_wav(path: Path, duration_sec: float = 0.15, sample_rate: int = SAMPLE_RATE_48K) -> None:
    """Writes clean raw-PCM 16-bit WAV with ZERO RIFF INFO/ID3/encoder tags."""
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


def _save_wav_array(audio: Any, wav_path: Path, sample_rate: int = SAMPLE_RATE_48K) -> None:
    import numpy as np  # type: ignore
    import soundfile as sf  # type: ignore

    if isinstance(audio, tuple):
        audio = audio[0]
    if hasattr(audio, "detach"):
        arr = audio.detach().float().cpu().numpy().squeeze()
    else:
        arr = np.asarray(audio, dtype=np.float32).squeeze()
    wav_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(wav_path), arr.astype(np.float32), sample_rate, subtype="PCM_16")


def _cleanup_shard_memory() -> None:
    gc.collect()
    try:
        import torch  # type: ignore

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        pass


def _tokenize_eval_words(text: str) -> list[str]:
    cleaned = re.sub(r"\[[^\]]+\]", " ", text.lower())
    cleaned = re.sub(r"\([^)]+\)", " ", cleaned)
    cleaned = re.sub(r"[^\w\s']", " ", cleaned, flags=re.UNICODE)
    return [w for w in cleaned.split() if w]


def _compute_wer(reference: str, hypothesis: str) -> float:
    ref = _tokenize_eval_words(reference)
    hyp = _tokenize_eval_words(hypothesis)
    if not ref:
        return 0.0 if not hyp else 1.0
    prev = list(range(len(hyp) + 1))
    curr = [0] * (len(hyp) + 1)
    for i, r_tok in enumerate(ref, start=1):
        curr[0] = i
        for j, h_tok in enumerate(hyp, start=1):
            cost = 0 if r_tok == h_tok else 1
            curr[j] = min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost)
        prev[:] = curr
    return round(prev[-1] / len(ref), 4)


def _detect_spoken_tag_glitch(tts_text: str, subtitle_text: str, transcript: str) -> list[str]:
    tags = [
        (m.group(1) or m.group(2) or "").strip().lower()
        for m in re.finditer(r"(?:\(([^)]+)\)|<([^>]+)>|\[([^\]]+)\])", tts_text)
    ]
    tags = [t for t in tags if t and not re.fullmatch(r"s[12]", t)]
    if not tags:
        return []
    sub_words = set(_tokenize_eval_words(subtitle_text))
    hyp_words = set(_tokenize_eval_words(transcript))
    glitches: set[str] = set()
    for tag in tags:
        for tok in _tokenize_eval_words(tag):
            if len(tok) >= 3 and tok not in sub_words and tok in hyp_words:
                glitches.add(tok)
    return sorted(glitches)


def evaluate_generated_take(
    tts_text: str,
    subtitle_text: str,
    transcript: str,
    duration_sec: float,
    pitch_std_hz: float,
    max_wer: float = 0.2,
    min_wpm: float = 90.0,
    max_wpm: float = 240.0,
    min_pitch_std_hz: float = 10.0,
    language: str = "en",
    rms: float | None = None,
    peak: float | None = None,
) -> dict[str, Any]:
    is_indic = language in ("hi", "hinglish")
    wer = None if is_indic else _compute_wer(subtitle_text, transcript)
    words = len(_tokenize_eval_words(subtitle_text))
    wpm = round((words / duration_sec) * 60.0, 1) if duration_sec > 0 else 0.0
    glitches = _detect_spoken_tag_glitch(tts_text, subtitle_text, transcript)
    reasons: list[str] = []
    if not is_indic and wer is not None and wer > max_wer:
        reasons.append(f"WER {wer:.3f} > {max_wer:.3f}")
    if is_indic and duration_sec < 1.5:
        reasons.append(f"duration too short ({duration_sec:.2f}s < 1.5s)")
    if rms is not None and rms < 0.01:
        reasons.append(f"near-silent RMS {rms:.4f} < 0.01")
    if peak is not None and peak < 0.05:
        reasons.append(f"low peak amplitude {peak:.4f} < 0.05")
    if glitches:
        reasons.append(f"spoken-tag glitch: {', '.join(glitches)}")
    if words >= 4 and (wpm < min_wpm or wpm > max_wpm):
        reasons.append(f"WPM {wpm} outside [{min_wpm}, {max_wpm}]")
    if pitch_std_hz < min_pitch_std_hz:
        reasons.append(f"flat pitch variance {pitch_std_hz:.1f} Hz < {min_pitch_std_hz:.1f} Hz")
    return {
        "pass": len(reasons) == 0,
        "wer": wer,
        "wer_mode": "hinglish_sanity" if is_indic else "exact_en",
        "wpm": wpm,
        "duration_sec": round(duration_sec, 2),
        **({"rms": round(rms, 4)} if rms is not None else {}),
        **({"peak": round(peak, 4)} if peak is not None else {}),
        "pitch_std_hz": round(pitch_std_hz, 2),
        "spoken_tag_glitches": glitches,
        "reasons": reasons,
    }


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

    hf_token = os.environ.get("HF_TOKEN", "").strip() or None
    runtime_device = "cuda" if device.startswith("cuda") else "cpu"

    # Per-shard lazy model caches (avoids reloading weights per dialogue line)
    model_cache: dict[str, Any] = {}
    whisper_model: Any = None
    maya_asr_pipe: Any = None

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
        repo_id = str(line.get("repo_id") or spec["repo_id"])
        wav_rel = line.get("output_relative_path") or f"{line['hash']}/audio.wav"
        wav_path = output_dir / wav_rel
        wav_path.parent.mkdir(parents=True, exist_ok=True)
        expected_align_rel = f"{line['hash']}/alignment.json"
        expected_align_path = output_dir / expected_align_rel

        # Auto-resume: skip lines whose WAV (and alignment when --align) already exist on disk.
        if (
            wav_path.is_file()
            and wav_path.stat().st_size > 44
            and (not align or expected_align_path.is_file())
        ):
            print(
                f"[{device}] [{idx + 1}/{len(lines)}] {line.get('line_id')} (cached on disk — skipping)",
                flush=True,
            )
            if align:
                used_alignment_models.append(ALIGNMENT_MODELS["faster_whisper"])
                if language in ("hi", "hinglish"):
                    used_alignment_models.append(ALIGNMENT_MODELS["maya_transcribe"])
            cached_item: dict[str, Any] = {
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
            if align:
                cached_item["alignment_relative_path"] = expected_align_rel
            completed.append(cached_item)
            continue

        if mock_backend:
            _write_mock_wav(wav_path, sample_rate=SAMPLE_RATE_48K)
        elif engine == "voxcpm2":
            import torch  # type: ignore  # pragma: no cover
            from voxcpm import VoxCPM  # type: ignore  # pragma: no cover

            denoise = bool(line.get("denoise", False))
            cache_key = f"voxcpm2:{repo_id}:{denoise}"
            if cache_key not in model_cache:
                init_kwargs = build_voxcpm_from_pretrained_kwargs(
                    VoxCPM.from_pretrained,
                    denoise=denoise,
                    device=device,
                )
                model_cache[cache_key] = VoxCPM.from_pretrained(repo_id, **init_kwargs)
            mdl = model_cache[cache_key]
            with torch.no_grad():
                audio, guard_meta = synthesize_voxcpm2_with_gender_guard(
                    mdl,
                    line,
                    max_rerolls=2,
                    seed_base=42 + idx * 10,
                    sample_rate=SAMPLE_RATE_48K,
                )
            print(
                f"[voxcpm2-f0-guard] {line.get('line_id')}: mode={guard_meta['mode_used']} "
                f"f0={guard_meta['measured_f0_hz']}Hz expected={guard_meta['expected_gender']} "
                f"attempts={guard_meta['attempts']} passed={guard_meta['passed']} "
                f"fallback={guard_meta['fallback_triggered']}",
                flush=True,
            )
            _save_wav_array(audio, wav_path, sample_rate=SAMPLE_RATE_48K)
        elif engine == "maya2_native":
            if importlib.util.find_spec("maya3") is None:
                install_maya2_native_kaggle()
            from maya3 import Maya3TTS  # type: ignore  # pragma: no cover

            cache_key = f"maya2_native:{repo_id}"
            if cache_key not in model_cache:
                model_cache[cache_key] = Maya3TTS.from_pretrained(repo_id, max_seats=1)
            tts = model_cache[cache_key]
            voice_id = str(line.get("voice_id") or "default")
            ref_audio = line.get("reference_audio_path")
            ref_text = line.get("reference_transcript")
            lora_adapter = line.get("lora_adapter_path")
            if lora_adapter:
                if hasattr(tts, "load_lora_adapter"):
                    tts.load_lora_adapter(lora_adapter)
                elif hasattr(tts, "set_lora"):
                    tts.set_lora(lora_adapter)
            line_lang = str(line.get("language") or "hinglish")
            maya_lang = "hi" if line_lang in ("hi", "hinglish") else "en"
            normalized_text = normalize_text_for_maya2(str(line["text"]), line_lang)
            if ref_audio and ref_text:
                if hasattr(tts, "register_voice"):
                    tts.register_voice(voice_id, ref_audio, ref_text)
                    audio = tts.generate(
                        normalized_text,
                        lang=maya_lang,
                        voice=voice_id,
                        normalize=True,
                    )
                else:
                    # NEVER pass voice= alongside ref_audio= and NEVER pass icl_spk kwarg
                    audio = tts.generate(
                        normalized_text,
                        lang=maya_lang,
                        ref_audio=ref_audio,
                        ref_text=ref_text,
                        ref_lang=maya_lang,
                        normalize=True,
                    )
            else:
                audio = tts.generate(
                    normalized_text,
                    lang=maya_lang,
                    voice=voice_id,
                    normalize=True,
                )
            audio_48k = _resample_to_mono_48k(audio, SAMPLE_RATE_24K)
            _save_wav_array(audio_48k, wav_path, sample_rate=SAMPLE_RATE_48K)
        elif engine == "qwen3_tts":
            import torch  # type: ignore  # pragma: no cover
            from qwen_tts import Qwen3TTSModel  # type: ignore  # pragma: no cover

            cache_key = f"qwen3_tts:{repo_id}"
            if cache_key not in model_cache:
                model_cache[cache_key] = Qwen3TTSModel.from_pretrained(
                    repo_id,
                    device_map=runtime_device,
                    dtype=select_torch_dtype(device),
                )
            mdl = model_cache[cache_key]
            ref_audio = line.get("reference_audio_path")
            ref_text = line.get("reference_transcript")
            direction = line.get("voice_direction") or "Natural expressive cinematic narration."
            with torch.no_grad():
                if ref_audio and ref_text and hasattr(mdl, "generate_voice_clone"):
                    audio, sr = mdl.generate_voice_clone(
                        text=str(line["text"]),
                        language="English" if line.get("language") == "en" else "Auto",
                        ref_audio=ref_audio,
                        ref_text=ref_text,
                    )
                else:
                    audio, sr = mdl.generate_voice_design(
                        text=str(line["text"]),
                        language="English" if line.get("language") == "en" else "Auto",
                        instruct=direction,
                    )
            _save_wav_array(audio, wav_path, sample_rate=int(sr))
        elif engine == "dia_1_6b":
            import torch  # type: ignore  # pragma: no cover
            from dia.model import Dia  # type: ignore  # pragma: no cover

            cache_key = f"dia_1_6b:{repo_id}"
            if cache_key not in model_cache:
                model_cache[cache_key] = Dia.from_pretrained(repo_id, compute_dtype="float16")
            mdl = model_cache[cache_key]
            ref_audio = line.get("reference_audio_path")
            with torch.no_grad():
                audio = mdl.generate(
                    str(line["text"]),
                    audio_prompt=ref_audio if ref_audio else None,
                    use_torch_compile=False,
                )
            _save_wav_array(audio, wav_path, sample_rate=SAMPLE_RATE_48K)
        elif engine == "orpheus_3b":
            import torch  # type: ignore  # pragma: no cover
            from snac import SNAC  # type: ignore  # pragma: no cover
            from transformers import AutoModelForCausalLM, AutoTokenizer  # type: ignore  # pragma: no cover

            cache_key = f"orpheus:{repo_id}"
            if cache_key not in model_cache:
                dtype = select_torch_dtype(device)
                tok = AutoTokenizer.from_pretrained(repo_id, token=hf_token)
                mdl = AutoModelForCausalLM.from_pretrained(
                    repo_id,
                    dtype=dtype,
                    token=hf_token,
                ).to(runtime_device)
                mdl.eval()
                snac_mdl = SNAC.from_pretrained("hubertsiuzdak/snac_24khz").to(runtime_device)
                snac_mdl.eval()
                model_cache[cache_key] = (tok, mdl, snac_mdl)
            tok, mdl, snac_mdl = model_cache[cache_key]
            voice_id = str(line.get("voice_id") or "tara")
            body = str(line["text"]).strip()
            emotion_tag = line.get("emotion_tag")
            if emotion_tag:
                tag_str = f"[{str(emotion_tag).strip().strip('[]').lower()}]"
                if tag_str not in body.lower():
                    body = f"{tag_str} {body}"
            prompt_text = f"{voice_id}: {body}"
            prompt_ids = tok(prompt_text, return_tensors="pt").input_ids.to(runtime_device)
            start_token = torch.tensor([[128259]], dtype=torch.long, device=runtime_device)
            end_tokens = torch.tensor([[128009, 128260]], dtype=torch.long, device=runtime_device)
            input_ids = torch.cat([start_token, prompt_ids, end_tokens], dim=1)
            attention_mask = torch.ones_like(input_ids)
            with torch.no_grad():
                generated_ids = mdl.generate(
                    input_ids=input_ids,
                    attention_mask=attention_mask,
                    max_new_tokens=2048,
                    do_sample=True,
                    temperature=0.6,
                    top_p=0.95,
                    repetition_penalty=1.1,
                    eos_token_id=128258,
                    pad_token_id=128263,
                    use_cache=True,
                )
            new_tokens = generated_ids[0][input_ids.shape[1] :].tolist()
            if 128257 in new_tokens:
                last_sos = len(new_tokens) - 1 - new_tokens[::-1].index(128257)
                new_tokens = new_tokens[last_sos + 1 :]
            if 128258 in new_tokens:
                new_tokens = new_tokens[: new_tokens.index(128258)]
            c0, c1, c2 = _parse_orpheus_snac_frames(new_tokens)
            if not c0:
                raise RuntimeError(f"Orpheus 3B produced zero SNAC audio frames for line {line.get('line_id')}")
            with torch.no_grad():
                audio_hat = snac_mdl.decode(
                    [
                        torch.tensor([c0], dtype=torch.long, device=runtime_device),
                        torch.tensor([c1], dtype=torch.long, device=runtime_device),
                        torch.tensor([c2], dtype=torch.long, device=runtime_device),
                    ]
                )
            _save_wav_array(audio_hat, wav_path, sample_rate=SAMPLE_RATE_24K)
        elif engine == "indic_parler_tts":
            import torch  # type: ignore  # pragma: no cover
            from parler_tts import ParlerTTSForConditionalGeneration  # type: ignore  # pragma: no cover
            from transformers import AutoTokenizer  # type: ignore  # pragma: no cover

            cache_key = f"indic_parler:{repo_id}"
            if cache_key not in model_cache:
                # MUST use attn_implementation="eager" — NEVER "sdpa" on T5EncoderModel
                mdl = ParlerTTSForConditionalGeneration.from_pretrained(
                    repo_id,
                    attn_implementation="eager",
                ).to(runtime_device)
                tok = AutoTokenizer.from_pretrained(repo_id)
                desc_tok = AutoTokenizer.from_pretrained(mdl.config.text_encoder._name_or_path)
                model_cache[cache_key] = (mdl, tok, desc_tok)
            mdl, tok, desc_tok = model_cache[cache_key]
            clean_text = _strip_emotion_tags(str(line["text"]))
            description = str(line.get("voice_direction") or f"{line.get('voice_id', 'Rohit')} speaks clearly in natural studio audio.")
            desc_ids = desc_tok(description, return_tensors="pt").input_ids.to(runtime_device)
            prompt_ids = tok(clean_text, return_tensors="pt").input_ids.to(runtime_device)
            with torch.no_grad():
                audio = mdl.generate(input_ids=desc_ids, prompt_input_ids=prompt_ids)
            sr = int(getattr(mdl.config, "sampling_rate", 44100))
            audio_48k = _resample_to_mono_48k(audio, sr)
            _save_wav_array(audio_48k, wav_path, sample_rate=SAMPLE_RATE_48K)
        elif engine == "indic_speak":
            import torch  # type: ignore  # pragma: no cover
            from transformers import AutoModel, AutoTokenizer  # type: ignore  # pragma: no cover

            cache_key = f"indic_speak:{repo_id}"
            if cache_key not in model_cache:
                dtype = select_torch_dtype(device)
                tok = AutoTokenizer.from_pretrained(repo_id, token=hf_token, trust_remote_code=True)
                mdl = AutoModel.from_pretrained(
                    repo_id,
                    token=hf_token,
                    dtype=dtype,
                    trust_remote_code=True,
                ).to(runtime_device)
                if hasattr(mdl, "eval"):
                    mdl.eval()
                model_cache[cache_key] = (tok, mdl)
            tok, mdl = model_cache[cache_key]
            clean_text = _strip_emotion_tags(str(line["text"]))
            speaker = str(line.get("voice_id") or DEFAULT_INDIC_SPEAK_SPEAKER)
            if speaker.lower() in ("default", "indic_speak_default", "indic_speak"):
                speaker = DEFAULT_INDIC_SPEAK_SPEAKER
            with torch.no_grad():
                if hasattr(mdl, "synthesize"):
                    audio = mdl.synthesize(clean_text, speaker=speaker, language=line.get("language", "hi"))
                elif hasattr(mdl, "generate_speech"):
                    audio = mdl.generate_speech(clean_text, speaker=speaker)
                else:
                    inputs = tok(f"{speaker}: {clean_text}", return_tensors="pt").to(runtime_device)
                    audio = mdl.generate(**inputs)
            _save_wav_array(audio, wav_path, sample_rate=SAMPLE_RATE_24K)

        align_rel: str | None = None
        if align:
            align_rel = f"{line['hash']}/alignment.json"
            align_path = output_dir / align_rel
            if mock_backend:
                tokens = str(line.get("subtitle_text", line["text"])).split() or ["ok"]
                words = [
                    {
                        "word": tok,
                        "start_ms": int(round(i * 200)),
                        "end_ms": int(round((i + 1) * 200)),
                        "start": round(i * 0.2, 2),
                        "end": round((i + 1) * 0.2, 2),
                        "probability": 0.99,
                    }
                    for i, tok in enumerate(tokens)
                ]
                align_payload: dict[str, Any] = {"words": words}
                used_alignment_models.append(ALIGNMENT_MODELS["faster_whisper"])
                if language in ("hi", "hinglish"):
                    align_payload["refined_transcript"] = str(line.get("subtitle_text", line["text"]))
                    used_alignment_models.append(ALIGNMENT_MODELS["maya_transcribe"])
                align_path.write_text(json.dumps(align_payload, ensure_ascii=False, indent=2), encoding="utf-8")
            else:
                from faster_whisper import WhisperModel  # type: ignore  # pragma: no cover

                if whisper_model is None:
                    import torch  # type: ignore  # pragma: no cover

                    is_cuda = (
                        device.startswith("cuda")
                        and torch.cuda.is_available()
                        and _has_libcublas12()
                    )
                    if is_cuda:
                        major, _minor = torch.cuda.get_device_capability(0)
                        whisper_compute = "float16" if major >= 7 else "float32"
                        whisper_model = WhisperModel(
                            "small",
                            device="cuda",
                            compute_type=whisper_compute,
                        )
                    else:
                        whisper_model = WhisperModel(
                            "small",
                            device="cpu",
                            compute_type="int8",
                            cpu_threads=2,
                        )
                audio_16k = _load_wav_16k_mono_f32(wav_path)
                segments, _ = whisper_model.transcribe(
                    audio_16k,
                    language="en" if language == "en" else None,
                    word_timestamps=True,
                )
                words = [
                    {
                        "word": w.word.strip(),
                        "start_ms": int(round(float(w.start) * 1000.0)),
                        "end_ms": int(round(float(w.end) * 1000.0)),
                        "start": float(w.start),
                        "end": float(w.end),
                        "probability": float(getattr(w, "probability", 1.0)),
                    }
                    for seg in segments
                    for w in (seg.words or [])
                ]
                align_payload = {"words": words}
                used_alignment_models.append(ALIGNMENT_MODELS["faster_whisper"])

                # Strictly use maya-research/maya-transcribe for Hinglish/Devanagari transcript refinement (NOT timestamps)
                if language in ("hi", "hinglish"):
                    from transformers import pipeline as hf_pipeline  # type: ignore  # pragma: no cover

                    if maya_asr_pipe is None:
                        maya_asr_pipe = hf_pipeline(
                            "automatic-speech-recognition",
                            model=ALIGNMENT_MODELS["maya_transcribe"]["repo_id"],
                            dtype=select_torch_dtype(device),
                            device=0 if device.startswith("cuda") else -1,
                            token=hf_token,
                        )
                    refined = maya_asr_pipe(str(wav_path))
                    if isinstance(refined, dict) and isinstance(refined.get("text"), str):
                        align_payload["refined_transcript"] = refined["text"].strip()
                    used_alignment_models.append(ALIGNMENT_MODELS["maya_transcribe"])

                align_path.write_text(json.dumps(align_payload, ensure_ascii=False, indent=2), encoding="utf-8")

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
        print(
            f"[{device}] [{idx + 1}/{len(lines)}] {line.get('line_id')} ({engine}/{line.get('voice_id')})",
            flush=True,
        )

    _cleanup_shard_memory()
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

    fallback_repo_urls: dict[tuple[str, str], str] = {}
    for fl in fallback_lines:
        fl_url = fl.get("repo_url")
        if fl_url:
            fallback_repo_urls[(fl["engine"], fl.get("language", "en"))] = str(fl_url)

    for item in source_rows:
        engine = item["engine"]
        lang = item.get("language", "en")
        key = f"voice:{engine}:{lang}"
        if key in seen:
            continue
        seen.add(key)
        spec = APPROVED_CLOUD_ENGINES[engine]
        req_attr = spec.get("required_attribution")
        resolved_repo_url = fallback_repo_urls.get((engine, lang)) or spec["repo_url"]
        entry: dict[str, Any] = {
            "asset_id": f"voice_{engine}_{lang}",
            "kind": "voice_model",
            "name": spec["model"],
            "provider_or_author": spec["provider"],
            "license": spec["license"],
            "language": lang,
            "usage_stage": "final",
            "source_url": resolved_repo_url,
            "attribution_required": bool(req_attr),
            "verified_at": verified_at,
        }
        if req_attr:
            entry["attribution_text"] = req_attr
        entries.append(entry)

    for align_spec in alignment_models:
        key = f"align:{align_spec['name']}"
        if key in seen:
            continue
        seen.add(key)
        entry = {
            "asset_id": re.sub(r"[^a-z0-9]+", "_", align_spec["name"].lower()).strip("_"),
            "kind": "other",
            "name": align_spec["name"],
            "provider_or_author": align_spec["provider"],
            "license": align_spec["license"],
            "usage_stage": "final",
            "attribution_required": False,
            "verified_at": verified_at,
        }
        if align_spec.get("repo_url"):
            entry["source_url"] = align_spec["repo_url"]
        entries.append(entry)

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
    parser.add_argument("--align", action="store_true", help="Run word-level alignment (faster-whisper + Maya Transcribe text refinement).")
    parser.add_argument("--max-wall-clock-sec", type=int, default=5400, help="Internal wall-clock cutoff protecting GPU quota.")
    parser.add_argument("--dry-run", action="store_true", help="Validate job and print GPU shards without synthesizing.")
    parser.add_argument("--devices", type=int, default=None, help="Override detected device count (testing/sharding).")
    parser.add_argument("--mock-backend", action="store_true", help="Write minimal valid WAV fixtures instead of invoking CUDA models.")
    parser.add_argument("--simulate-cutoff-after", type=int, default=None, help="Simulate soft timeout after N items total.")
    parser.add_argument("--secrets-file", default=None, help="Optional explicit path to hf_token.txt.")
    parser.add_argument("--kaggle-input-root", default=DEFAULT_KAGGLE_INPUT_ROOT, help="Root directory for Kaggle dataset mounts.")
    args = parser.parse_args(argv)

    start_mono = time.monotonic()
    deadline = start_mono + max(10, args.max_wall_clock_sec)

    job_path = Path(args.job)
    job = json.loads(job_path.read_text(encoding="utf-8"))
    hf_token, hf_source = resolve_hf_token(
        secrets_file=args.secrets_file,
        kaggle_input_root=args.kaggle_input_root,
        kaggle_username=job.get("kaggle_username"),
    )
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
                    "hf_home": os.environ["HF_HOME"],
                    "torch_constraints_path": str(TORCH_CONSTRAINTS_PATH),
                    "devices": devices,
                    "total_pending": len(lines),
                    "shard_sizes": [len(s) for s in shards],
                    "max_wall_clock_sec": args.max_wall_clock_sec,
                    "multiprocessing_context": "spawn",
                    "hf_token_configured": bool(hf_token),
                    "hf_token_source": hf_source,
                },
                indent=2,
            )
        )
        return 0

    write_torch_constraints()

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
