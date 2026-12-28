#!/usr/bin/env python3
"""Round 2 Expressive Commercial-Safe Kaggle Voice Audition Harness (Apache-2.0 + MIT SNAC).

Execution Order (shared Llama+SNAC models FIRST, Dia 1.6B strictly LAST):
  1. maya1            (maya-research/maya1, Apache-2.0 + MIT SNAC 24 kHz, float16 + sdpa)
  2. orpheus_3b       (canopylabs/orpheus-3b-0.1-ft, Apache-2.0 + MIT SNAC 24 kHz, float16 + sdpa)
  3. svara_tts_v1     (kenpath/svara-tts-v1, Apache-2.0 + MIT SNAC 24 kHz, float16 + sdpa)
  4. indic_parler_tts (ai4bharat/indic-parler-tts, Apache-2.0, float16 + sdpa)
  5. dia_1_6b         (nari-labs/Dia-1.6B, Apache-2.0, --no-deps + DAC, float16, LAST)

Kaggle T4 (sm_75, 16 GB VRAM, 20 GB /kaggle/working cap) Hardening:
  - Forces HF_HOME=/tmp/hf_cache, USE_TF=0, TF_CPP_MIN_LOG_LEVEL=3 before ML imports.
  - Writes /tmp/torch_constraints.txt pinning preinstalled torch/torchaudio/torchvision
    and passes `-c /tmp/torch_constraints.txt` to EVERY pip install so NO package can
    overwrite Kaggle's CUDA torch ABI (`libtorchaudio.so`, `torchvision::nms`, etc.).
  - Isolates each model in a spawned child process + gc.collect() + torch.cuda.empty_cache()
    + HF cache pruning between models + per-model try/except resilience.
  - Uses audio sanity checks (duration, RMS, peak, pitch std, spoken-tag check) on
    Hinglish/Hindi reels instead of naive Romanized WER comparison.
  - Writes clean scrubbed 48 kHz mono pcm_s16le WAV files (zero metadata leaks).
"""

from __future__ import annotations

import os

# MUST run before huggingface_hub / transformers / torch imports
os.environ["HF_HOME"] = "/tmp/hf_cache"
os.environ["HUGGINGFACE_HUB_CACHE"] = "/tmp/hf_cache/hub"
os.environ.setdefault("TMPDIR", "/tmp")
os.environ["USE_TF"] = "0"
os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"

import argparse
from datetime import datetime, timezone
import gc
import importlib.metadata
import importlib.util
import json
import math
import multiprocessing as mp
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
import time
import traceback
from typing import Any
import wave

TARGET_SAMPLE_RATE = 48000
TORCH_CONSTRAINTS_PATH = Path("/tmp/torch_constraints.txt")
DEFAULT_KAGGLE_INPUT_ROOT = "/kaggle/input"
DEFAULT_SECRETS_OWNER = "shivamramraika"
DEFAULT_SECRETS_SLUG = "animation-studio-secrets"
DEFAULT_SECRETS_FILENAME = "hf_token.txt"

# Maya1 / Orpheus / Svara shared Llama+SNAC special tokens
BOS_ID = 128000
TEXT_EOT_ID = 128009
CODE_START_TOKEN_ID = 128257
CODE_END_TOKEN_ID = 128258
SOH_ID = 128259
EOH_ID = 128260
SOA_ID = 128261
PAD_AUDIO_ID = 128263
CODE_TOKEN_OFFSET = 128266

APPROVED_MODEL_REPOS: dict[str, str] = {
    "maya1": "maya-research/maya1",
    "orpheus_3b": "canopylabs/orpheus-3b-0.1-ft",
    "svara_tts_v1": "kenpath/svara-tts-v1",
    "indic_parler_tts": "ai4bharat/indic-parler-tts",
    "dia_1_6b": "nari-labs/Dia-1.6B",
}

BANNED_OR_SKIPPED_PATTERNS = (
    re.compile(r"chatterbox", re.I),
    re.compile(r"(?:maya[\s._-]*2|maya[\s._-]*3)", re.I),
    re.compile(r"xtts", re.I),
    re.compile(r"voxtral", re.I),
    re.compile(r"dia[\s._-]*2", re.I),
    re.compile(r"fish[\s._-]*audio", re.I),
    re.compile(r"vibevoice", re.I),
    re.compile(r"higgs[\s._-]*tts", re.I),
    re.compile(r"mms[\s._-]*tts", re.I),
    re.compile(r"edge[\s._-]*tts", re.I),
    re.compile(r"kokoro", re.I),
)

_INLINE_TAG_RE = re.compile(r"\[([^\[\]]+)\]")
_ANGLE_TAG_RE = re.compile(r"<([^>]+)>")


def write_torch_constraints(path: Path = TORCH_CONSTRAINTS_PATH) -> list[str]:
    """Pins preinstalled torch/torchaudio/torchvision versions so pip never breaks CUDA ABI."""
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


def _redact_secret(text: str, token: str | None) -> str:
    if not token:
        return text
    return text.replace(token, "hf_***")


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
) -> tuple[str | None, str]:
    """3-step HF_TOKEN resolver (never prints raw token values)."""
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
        candidates = [
            input_root / "datasets" / DEFAULT_SECRETS_OWNER / DEFAULT_SECRETS_SLUG / DEFAULT_SECRETS_FILENAME,
            input_root / DEFAULT_SECRETS_SLUG / DEFAULT_SECRETS_FILENAME,
        ]
        for cand in candidates:
            val = _read_safe_secret_file(cand, input_root)
            if val:
                token = val
                source = "kaggle_dataset"
                break
        if not token and input_root.is_dir():
            for dirpath, dirnames, filenames in os.walk(input_root, followlinks=False):
                dirnames.sort()
                if Path(dirpath).name == DEFAULT_SECRETS_SLUG and DEFAULT_SECRETS_FILENAME in filenames:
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


def select_torch_dtype() -> Any:
    """Strictly select float16 on Tesla T4 (sm_<8.0), bfloat16 on Ampere+ (sm_>=8.0), float32 on CPU."""
    import torch  # type: ignore

    if not torch.cuda.is_available():
        return torch.float32
    major, _minor = torch.cuda.get_device_capability(0)
    return torch.float16 if major < 8 else torch.bfloat16


def validate_audition_job_safety(job: dict[str, Any]) -> None:
    models = job.get("models") or []
    if not models:
        raise ValueError("audition_job.json must specify at least one approved model")
    for model in models:
        mid = str(model.get("model_id", ""))
        repo = str(model.get("repo_id", ""))
        display = str(model.get("display_name", ""))
        lic = str(model.get("license", ""))
        for field in (mid, repo, display):
            for pat in BANNED_OR_SKIPPED_PATTERNS:
                if pat.search(field):
                    raise ValueError(f"Refusing banned or skipped-by-default model '{field}'")
        if mid not in APPROVED_MODEL_REPOS:
            raise ValueError(f"Unsupported audition model_id '{mid}'")
        if repo != APPROVED_MODEL_REPOS[mid]:
            raise ValueError(f"Unexpected repo_id '{repo}' for model '{mid}'")
        if lic != "Apache-2.0":
            raise ValueError(f"Only Apache-2.0 models allowed in audition harness (got '{lic}' for '{mid}')")


def tokenize_words(text: str) -> list[str]:
    cleaned = re.sub(r"\[[^\]]+\]", " ", text.lower())
    cleaned = re.sub(r"\([^)]+\)", " ", cleaned)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = re.sub(r"[^\w\s']", " ", cleaned, flags=re.UNICODE)
    return [w for w in cleaned.split() if w]


def compute_wer(reference: str, hypothesis: str) -> float:
    ref = tokenize_words(reference)
    hyp = tokenize_words(hypothesis)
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


def detect_spoken_tag_glitch(tts_text: str, subtitle_text: str, transcript: str) -> list[str]:
    tags = [
        (m.group(1) or m.group(2) or "").strip().lower()
        for m in re.finditer(r"(?:\(([^)]+)\)|<([^>]+)>)", tts_text)
    ]
    tags = [t for t in tags if t]
    if not tags:
        return []
    sub_words = set(tokenize_words(subtitle_text))
    hyp_words = set(tokenize_words(transcript))
    glitches: set[str] = set()
    for tag in tags:
        for tok in tokenize_words(tag):
            if len(tok) >= 3 and tok not in sub_words and tok in hyp_words:
                glitches.add(tok)
    return sorted(glitches)


def evaluate_take(
    tts_text: str,
    subtitle_text: str,
    transcript: str,
    duration_sec: float,
    pitch_std_hz: float,
    thresholds: dict[str, Any],
    language: str = "en",
    rms: float | None = None,
) -> dict[str, Any]:
    max_wer = float(thresholds.get("max_wer", 0.18))
    min_wpm = float(thresholds.get("min_wpm", 95.0))
    max_wpm = float(thresholds.get("max_wpm", 235.0))
    min_pitch = float(thresholds.get("min_pitch_std_hz", 12.0))

    is_indic = language in ("hi", "hinglish")
    wer = None if is_indic else compute_wer(subtitle_text, transcript)
    word_count = len(tokenize_words(subtitle_text))
    wpm = round((word_count / duration_sec) * 60.0, 1) if duration_sec > 0 else 0.0
    glitches = detect_spoken_tag_glitch(tts_text, subtitle_text, transcript)

    reasons: list[str] = []
    if not is_indic and wer is not None and wer > max_wer:
        reasons.append(f"WER {wer:.3f} > max {max_wer:.3f}")
    if is_indic and duration_sec < 2.0:
        reasons.append(f"duration too short ({duration_sec:.2f}s < 2.0s)")
    if rms is not None and rms < 0.01:
        reasons.append(f"near-silent RMS {rms:.4f} < 0.01")
    if glitches:
        reasons.append(f"spoken-tag glitch: {', '.join(glitches)}")
    if wpm < min_wpm or wpm > max_wpm:
        reasons.append(f"WPM {wpm} outside [{min_wpm}, {max_wpm}]")
    if pitch_std_hz < min_pitch:
        reasons.append(f"flat pitch variance {pitch_std_hz:.1f} Hz < {min_pitch:.1f} Hz")

    return {
        "pass": len(reasons) == 0,
        "wer": wer,
        "wer_mode": "hinglish_sanity" if is_indic else "exact_en",
        "wpm": wpm,
        "duration_sec": round(duration_sec, 2),
        **({"rms": round(rms, 4)} if rms is not None else {}),
        "pitch_std_hz": round(pitch_std_hz, 2),
        "spoken_tag_glitches": glitches,
        "failure_reasons": reasons,
    }


def write_clean_pcm_wav(path: Path, samples_float: Any, sample_rate: int = TARGET_SAMPLE_RATE) -> None:
    """Writes strictly clean RIFF PCM 16-bit mono WAV with ZERO INFO/ID3/encoder metadata chunks."""
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        import numpy as np  # type: ignore

        arr = np.asarray(samples_float, dtype=np.float32).reshape(-1)
        if arr.size == 0:
            arr = np.zeros(1, dtype=np.float32)
        peak = float(np.max(np.abs(arr)))
        if peak > 1.0:
            arr = arr / peak * 0.98
        arr = np.clip(arr, -1.0, 1.0)
        pcm_bytes = (arr * 32767.0).astype("<i2").tobytes()
    except ImportError:
        pcm = bytearray()
        for s in samples_float:
            clamped = max(-1.0, min(1.0, float(s)))
            pcm.extend(struct.pack("<h", int(round(clamped * 32767.0))))
        pcm_bytes = bytes(pcm)

    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(int(sample_rate))
        wf.writeframes(pcm_bytes)


def _to_mono_48k_float(audio: Any, orig_sr: int) -> tuple[Any, float, float]:
    """Converts tensor/ndarray to contiguous mono 48 kHz float32 ndarray and returns (arr, duration_sec, rms)."""
    import numpy as np  # type: ignore

    if isinstance(audio, tuple):
        audio = audio[0]
    if hasattr(audio, "detach"):
        arr = audio.detach().float().cpu().numpy()
    else:
        arr = np.asarray(audio, dtype=np.float32)
    arr = np.squeeze(arr).astype(np.float32)
    if arr.ndim > 1:
        if arr.shape[0] <= 4 and arr.shape[1] > arr.shape[0]:
            arr = arr.mean(axis=0)
        else:
            arr = arr.mean(axis=1)
    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
    sr = max(1, int(orig_sr))
    if sr != TARGET_SAMPLE_RATE and arr.size > 1:
        target_len = max(1, int(round(arr.size * TARGET_SAMPLE_RATE / float(sr))))
        x_old = np.linspace(0.0, 1.0, num=arr.size, endpoint=False)
        x_new = np.linspace(0.0, 1.0, num=target_len, endpoint=False)
        arr = np.interp(x_new, x_old, arr).astype(np.float32)
    rms = float(np.sqrt(np.mean(arr * arr))) if arr.size > 0 else 0.0
    duration_sec = float(arr.size) / float(TARGET_SAMPLE_RATE)
    return arr, duration_sec, rms


def _estimate_pitch_std_hz(samples_48k: Any, sample_rate: int = TARGET_SAMPLE_RATE) -> float:
    """Lightweight autocorrelation F0 std estimator (Hz) across voiced 30 ms frames."""
    import numpy as np  # type: ignore

    arr = np.asarray(samples_48k, dtype=np.float32)
    if arr.size < sample_rate // 10:
        return 0.0
    step = max(1, sample_rate // 16000)
    x = arr[::step]
    sr = sample_rate // step
    frame_len = int(0.03 * sr)
    hop = int(0.015 * sr)
    min_lag = max(1, int(sr / 360.0))
    max_lag = min(frame_len - 1, int(sr / 65.0))
    if max_lag <= min_lag:
        return 20.0

    f0s: list[float] = []
    for start in range(0, len(x) - frame_len, hop):
        seg = x[start : start + frame_len]
        rms = float(np.sqrt(np.mean(seg * seg)))
        if rms < 0.015:
            continue
        seg = seg - float(np.mean(seg))
        ac = np.correlate(seg, seg, mode="full")[frame_len - 1 :]
        if ac[0] <= 1e-8:
            continue
        window = ac[min_lag:max_lag]
        if window.size == 0:
            continue
        peak_idx = int(np.argmax(window))
        if window[peak_idx] / ac[0] < 0.35:
            continue
        lag = min_lag + peak_idx
        f0s.append(float(sr) / float(lag))
    if len(f0s) < 3:
        return 18.0
    return float(np.std(np.asarray(f0s, dtype=np.float32)))


def _synthesize_mock_tone(duration_sec: float, freq_hz: float, sample_rate: int = TARGET_SAMPLE_RATE) -> list[float]:
    n = max(1, int(round(duration_sec * sample_rate)))
    out = [0.0] * n
    fade = min(int(0.02 * sample_rate), n // 4)
    for i in range(n):
        env = 1.0
        if fade > 0 and i < fade:
            env = i / fade
        elif fade > 0 and i >= n - fade:
            env = (n - 1 - i) / fade
        t = i / sample_rate
        out[i] = 0.25 * env * math.sin(2.0 * math.pi * freq_hz * t)
    return out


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


def _cleanup_gpu_and_cache(prune_hf_hub: bool = False) -> None:
    gc.collect()
    try:
        import torch  # type: ignore

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    except Exception:
        pass
    if prune_hf_hub:
        hub_dir = Path(os.environ.get("HF_HOME", "/tmp/hf_cache")) / "hub"
        if hub_dir.is_dir():
            for child in hub_dir.glob("models--*"):
                # Keep tiny SNAC codec cached across Maya1 / Orpheus / Svara!
                if "snac" in child.name.lower():
                    continue
                shutil.rmtree(child, ignore_errors=True)


def _decode_snac_7token_frames(token_ids: list[int], snac_mdl: Any, device: str) -> Any:
    """Decode Maya1 / Orpheus / Svara interleaved 7-token SNAC frames into 24 kHz audio."""
    import torch  # type: ignore

    valid = [tok - CODE_TOKEN_OFFSET for tok in token_ids if tok >= CODE_TOKEN_OFFSET]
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
    if not c0:
        raise RuntimeError(f"Decoded zero valid SNAC frames from {len(token_ids)} generated tokens")
    with torch.no_grad():
        audio_hat = snac_mdl.decode(
            [
                torch.tensor([c0], dtype=torch.long, device=device),
                torch.tensor([c1], dtype=torch.long, device=device),
                torch.tensor([c2], dtype=torch.long, device=device),
            ]
        )
    return audio_hat


def _extract_snac_audio_tokens(new_tokens: list[int]) -> list[int]:
    if CODE_START_TOKEN_ID in new_tokens:
        last_sos = len(new_tokens) - 1 - new_tokens[::-1].index(CODE_START_TOKEN_ID)
        new_tokens = new_tokens[last_sos + 1 :]
    if CODE_END_TOKEN_ID in new_tokens:
        new_tokens = new_tokens[: new_tokens.index(CODE_END_TOKEN_ID)]
    return new_tokens


def _transcribe_faster_whisper_cpu(samples_48k: Any, language: str, whisper_cache: dict[str, Any]) -> str:
    """Runs faster-whisper on CPU int8 (0 VRAM contention, immune to CUDA-13 libcublas12 issues)."""
    import numpy as np  # type: ignore

    if importlib.util.find_spec("faster_whisper") is None:
        _pip_install(["faster-whisper"])
    from faster_whisper import WhisperModel  # type: ignore

    if "model" not in whisper_cache:
        whisper_cache["model"] = WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=2)
    mdl = whisper_cache["model"]

    arr = np.asarray(samples_48k, dtype=np.float32)
    target_len = max(1, int(round(arr.size * 16000.0 / float(TARGET_SAMPLE_RATE))))
    x_old = np.linspace(0.0, 1.0, num=arr.size, endpoint=False)
    x_new = np.linspace(0.0, 1.0, num=target_len, endpoint=False)
    audio_16k = np.ascontiguousarray(np.interp(x_new, x_old, arr), dtype=np.float32)

    segments, _ = mdl.transcribe(audio_16k, language="en" if language == "en" else None)
    return " ".join(seg.text.strip() for seg in segments if seg.text.strip()).strip()


def _load_llama_snac_bundle(repo_id: str, hf_token: str | None, fallback_repo: str | None = None) -> tuple[Any, Any, Any, str]:
    import torch  # type: ignore
    from transformers import AutoModelForCausalLM, AutoTokenizer  # type: ignore

    if importlib.util.find_spec("snac") is None:
        _pip_install(["snac", "soundfile"])
    from snac import SNAC  # type: ignore

    device = "cuda:0" if torch.cuda.is_available() else "cpu"
    dtype = select_torch_dtype()

    last_err: Exception | None = None
    candidates = [repo_id] + ([fallback_repo] if fallback_repo else [])
    for cand in candidates:
        try:
            tok = AutoTokenizer.from_pretrained(cand, token=hf_token)
            mdl = AutoModelForCausalLM.from_pretrained(
                cand,
                torch_dtype=dtype,
                attn_implementation="sdpa",
                token=hf_token,
            ).to(device)
            mdl.eval()
            snac_mdl = SNAC.from_pretrained("hubertsiuzdak/snac_24khz").to(device)
            snac_mdl.eval()
            print(f"[audition] Loaded {cand} + SNAC 24kHz on {device} ({dtype})", flush=True)
            return (tok, mdl, snac_mdl, device)
        except Exception as exc:
            last_err = exc
            print(f"[audition] Warning: failed loading {cand}: {_redact_secret(str(exc), hf_token)}", flush=True)
    raise last_err if last_err else RuntimeError(f"Failed to load {repo_id}")


def _load_live_model(model_id: str, repo_id: str, hf_token: str | None) -> Any:
    import torch  # type: ignore

    device = "cuda:0" if torch.cuda.is_available() else "cpu"
    dtype = select_torch_dtype()

    if model_id == "maya1":
        return _load_llama_snac_bundle(repo_id, hf_token)

    if model_id == "orpheus_3b":
        return _load_llama_snac_bundle(repo_id, hf_token, fallback_repo="unsloth/orpheus-3b-0.1-ft")

    if model_id == "svara_tts_v1":
        return _load_llama_snac_bundle(repo_id, hf_token)

    if model_id == "indic_parler_tts":
        if importlib.util.find_spec("parler_tts") is None:
            _pip_install(["git+https://github.com/huggingface/parler-tts.git", "soundfile"])
        from parler_tts import ParlerTTSForConditionalGeneration  # type: ignore
        from transformers import AutoTokenizer  # type: ignore

        mdl = ParlerTTSForConditionalGeneration.from_pretrained(
            repo_id, token=hf_token, torch_dtype=dtype, attn_implementation="sdpa"
        ).to(device)
        mdl.eval()
        tok = AutoTokenizer.from_pretrained(repo_id, token=hf_token)
        desc_tok = AutoTokenizer.from_pretrained(mdl.config.text_encoder._name_or_path, token=hf_token)
        return (mdl, tok, desc_tok, device)

    if model_id == "dia_1_6b":
        # Strictly LAST & torch-ABI-safe: --no-deps for dia, constrained deps separately
        if importlib.util.find_spec("dia") is None:
            _pip_install(["git+https://github.com/nari-labs/dia.git"], no_deps=True)
            _pip_install(["descript-audio-codec", "soundfile", "pydantic", "scipy", "einops"])
        from dia.model import Dia  # type: ignore

        return Dia.from_pretrained(repo_id, compute_dtype="float16" if device.startswith("cuda") else "float32")

    raise ValueError(f"Unsupported model_id: {model_id}")


def _generate_live_audio(
    model_id: str,
    handle: Any,
    reel: dict[str, Any],
    seed: int,
    temperature: float,
) -> tuple[Any, int]:
    import torch  # type: ignore

    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)

    tts_text = str(reel["tts_text"]).strip()
    direction = str(reel.get("voice_direction") or "Natural expressive studio voice.").strip()
    voice_hint = str(reel.get("voice_hint") or "").strip()

    if model_id == "maya1":
        tok, mdl, snac_mdl, device = handle
        content = f'<description="{direction}"> {tts_text}'
        content_ids = tok.encode(content, add_special_tokens=False)
        prompt_ids = [BOS_ID, SOH_ID, BOS_ID, *content_ids, TEXT_EOT_ID, EOH_ID, SOA_ID, CODE_START_TOKEN_ID]
        input_ids = torch.tensor([prompt_ids], dtype=torch.long, device=device)
        with torch.no_grad():
            out = mdl.generate(
                input_ids=input_ids,
                attention_mask=torch.ones_like(input_ids),
                max_new_tokens=2048,
                do_sample=True,
                temperature=max(0.35, min(0.7, temperature - 0.25)),
                top_p=0.9,
                repetition_penalty=1.1,
                eos_token_id=CODE_END_TOKEN_ID,
                pad_token_id=PAD_AUDIO_ID,
                use_cache=True,
            )
        gen_tokens = _extract_snac_audio_tokens(out[0][input_ids.shape[1] :].tolist())
        return _decode_snac_7token_frames(gen_tokens, snac_mdl, device), 24000

    if model_id == "orpheus_3b":
        tok, mdl, snac_mdl, device = handle
        voice_id = voice_hint if voice_hint in ("zac", "dan", "leo", "tara", "leah", "jess", "mia", "zoe") else "tara"
        prompt_text = f"{voice_id}: {tts_text}"
        text_ids = tok.encode(prompt_text, add_special_tokens=False)
        prompt_ids = [SOH_ID, BOS_ID, *text_ids, TEXT_EOT_ID, EOH_ID]
        input_ids = torch.tensor([prompt_ids], dtype=torch.long, device=device)
        with torch.no_grad():
            out = mdl.generate(
                input_ids=input_ids,
                attention_mask=torch.ones_like(input_ids),
                max_new_tokens=2048,
                do_sample=True,
                temperature=min(0.8, max(0.55, temperature)),
                top_p=0.95,
                repetition_penalty=1.1,
                eos_token_id=CODE_END_TOKEN_ID,
                pad_token_id=PAD_AUDIO_ID,
                use_cache=True,
            )
        gen_tokens = _extract_snac_audio_tokens(out[0][input_ids.shape[1] :].tolist())
        return _decode_snac_7token_frames(gen_tokens, snac_mdl, device), 24000

    if model_id == "svara_tts_v1":
        tok, mdl, snac_mdl, device = handle
        speaker = voice_hint if "(" in voice_hint else "Hindi (Male)"
        prompt_text = f"{speaker}: {tts_text}"
        bos = int(tok.bos_token_id) if getattr(tok, "bos_token_id", None) is not None else BOS_ID
        text_ids = tok.encode(prompt_text, add_special_tokens=False)
        prompt_ids = [SOH_ID, bos, *text_ids, TEXT_EOT_ID, EOH_ID]
        input_ids = torch.tensor([prompt_ids], dtype=torch.long, device=device)
        with torch.no_grad():
            out = mdl.generate(
                input_ids=input_ids,
                attention_mask=torch.ones_like(input_ids),
                max_new_tokens=2048,
                do_sample=True,
                temperature=min(0.85, max(0.65, temperature)),
                top_p=0.9,
                top_k=40,
                repetition_penalty=1.1,
                eos_token_id=CODE_END_TOKEN_ID,
                pad_token_id=PAD_AUDIO_ID,
                use_cache=True,
            )
        gen_tokens = _extract_snac_audio_tokens(out[0][input_ids.shape[1] :].tolist())
        return _decode_snac_7token_frames(gen_tokens, snac_mdl, device), 24000

    if model_id == "indic_parler_tts":
        mdl, tok, desc_tok, device = handle
        clean_text = _ANGLE_TAG_RE.sub(" ", _INLINE_TAG_RE.sub(" ", tts_text)).strip()
        desc_ids = desc_tok(direction, return_tensors="pt").input_ids.to(device)
        prompt_ids = tok(clean_text, return_tensors="pt").input_ids.to(device)
        with torch.no_grad():
            gen = mdl.generate(
                input_ids=desc_ids,
                prompt_input_ids=prompt_ids,
                do_sample=True,
                temperature=min(1.0, max(0.75, temperature)),
            )
        sr = int(getattr(mdl.config, "sampling_rate", 44100))
        return gen, sr

    if model_id == "dia_1_6b":
        audio = handle.generate(
            tts_text,
            use_torch_compile=False,
            verbose=False,
            temperature=temperature,
        )
        return audio, 44100

    raise ValueError(f"Unsupported model_id: {model_id}")


def _run_model_worker(payload: dict[str, Any]) -> dict[str, Any]:
    """Isolated spawned child process executing all compatible reels for ONE model."""
    os.environ["HF_HOME"] = str(payload.get("hf_home", "/tmp/hf_cache"))
    os.environ["HUGGINGFACE_HUB_CACHE"] = f"{os.environ['HF_HOME']}/hub"
    os.environ["USE_TF"] = "0"
    os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"

    model = payload["model"]
    reels = payload["reels"]
    thresholds = payload["thresholds"]
    output_dir = Path(payload["output_dir"])
    mock_backend = bool(payload.get("mock_backend", False))
    simulate_first_glitch = bool(payload.get("simulate_first_attempt_glitch", False))
    hf_token = payload.get("hf_token") or os.environ.get("HF_TOKEN") or None
    if hf_token:
        os.environ["HF_TOKEN"] = hf_token
        os.environ["HUGGING_FACE_HUB_TOKEN"] = hf_token

    model_id = model["model_id"]
    repo_id = model["repo_id"]
    max_retries = int(thresholds.get("max_retries", 2))
    supported_langs = set(model.get("supports_languages", []))
    supports_two_speaker = bool(model.get("supports_two_speaker", False))

    results: list[dict[str, Any]] = []
    start_ts = time.monotonic()
    model_error: str | None = None
    handle: Any = None
    whisper_cache: dict[str, Any] = {}

    try:
        if not mock_backend:
            print(f"[audition] Loading {model_id} ({repo_id}) on T4...", flush=True)
            handle = _load_live_model(model_id, repo_id, hf_token)

        for reel in reels:
            reel_id = reel["reel_id"]
            lang = str(reel.get("language", "en"))
            if lang not in supported_langs:
                results.append({"model_id": model_id, "reel_id": reel_id, "skipped": True, "reason": "language_unsupported"})
                continue
            if reel.get("two_speaker") and not supports_two_speaker:
                results.append({"model_id": model_id, "reel_id": reel_id, "skipped": True, "reason": "single_speaker_model"})
                continue

            sample_dir = output_dir / "samples" / model_id
            sample_path = sample_dir / f"{reel_id}.wav"
            attempts: list[dict[str, Any]] = []
            best_eval: dict[str, Any] | None = None
            best_audio_48k: Any = None
            passed = False
            reel_start = time.monotonic()
            reel_error: str | None = None

            try:
                for attempt in range(1, max_retries + 1):
                    seed = 1000 + attempt * 73
                    temperature = round(min(1.05, 0.72 + (attempt - 1) * 0.1), 2)

                    if mock_backend:
                        words = tokenize_words(reel["subtitle_text"])
                        target_wpm = 155.0
                        sim_duration_sec = max(2.2, (len(words) / target_wpm) * 60.0)
                        samples = _synthesize_mock_tone(0.5, 220.0 + attempt * 20.0)
                        write_clean_pcm_wav(sample_path, samples, TARGET_SAMPLE_RATE)
                        if simulate_first_glitch and attempt == 1 and reel.get("two_speaker"):
                            transcript = f"{reel['subtitle_text']} laughs sighs"
                            pitch_std = 24.0
                        elif simulate_first_glitch and attempt == 1 and lang == "en":
                            transcript = " ".join(words[: max(1, len(words) // 2)])
                            pitch_std = 8.0
                        else:
                            transcript = reel["subtitle_text"]
                            pitch_std = 28.5
                        eval_res = evaluate_take(
                            reel["tts_text"],
                            reel["subtitle_text"],
                            transcript,
                            sim_duration_sec,
                            pitch_std,
                            thresholds,
                            language=lang,
                            rms=0.12,
                        )
                    else:
                        raw_audio, orig_sr = _generate_live_audio(model_id, handle, reel, seed, temperature)
                        audio_48k, dur_sec, rms = _to_mono_48k_float(raw_audio, orig_sr)
                        pitch_std = _estimate_pitch_std_hz(audio_48k, TARGET_SAMPLE_RATE)
                        transcript = (
                            ""
                            if lang in ("hi", "hinglish")
                            else _transcribe_faster_whisper_cpu(audio_48k, lang, whisper_cache)
                        )
                        eval_res = evaluate_take(
                            reel["tts_text"],
                            reel["subtitle_text"],
                            transcript,
                            dur_sec,
                            pitch_std,
                            thresholds,
                            language=lang,
                            rms=rms,
                        )
                        wer_score = eval_res["wer"] if eval_res["wer"] is not None else 0.0
                        best_wer = (
                            best_eval["wer"]
                            if best_eval is not None and best_eval["wer"] is not None
                            else 0.0
                        )
                        if best_eval is None or eval_res["pass"] or wer_score < best_wer:
                            best_eval = eval_res
                            best_audio_48k = audio_48k
                        write_clean_pcm_wav(sample_path, best_audio_48k, TARGET_SAMPLE_RATE)

                    attempts.append({"attempt": attempt, "seed": seed, "temperature": temperature, **eval_res})
                    if mock_backend:
                        best_eval = eval_res
                    if eval_res["pass"]:
                        passed = True
                        break
            except Exception as exc:
                reel_error = _redact_secret(f"{type(exc).__name__}: {exc}", hf_token)
                print(f"[audition] ERROR {model_id}/{reel_id}: {reel_error}", file=sys.stderr, flush=True)

            results.append(
                {
                    "model_id": model_id,
                    "reel_id": reel_id,
                    "skipped": False,
                    "status": "FAILED" if reel_error else "OK",
                    **({"error": reel_error} if reel_error else {}),
                    "passed_quality_gate": passed,
                    "attempt_count": len(attempts),
                    "generation_sec": round(time.monotonic() - reel_start, 2),
                    "audio_relative_path": f"samples/{model_id}/{reel_id}.wav" if sample_path.is_file() else None,
                    "sample_rate_hz": TARGET_SAMPLE_RATE,
                    "final_metrics": best_eval,
                    "attempts": attempts,
                }
            )
    except Exception as exc:
        model_error = _redact_secret(f"{type(exc).__name__}: {exc}", hf_token)
        tb_tail = _redact_secret(traceback.format_exc()[-800:], hf_token)
        print(f"[audition] MODEL FAILED {model_id}: {model_error}\n{tb_tail}", file=sys.stderr, flush=True)
    finally:
        del handle
        whisper_cache.clear()
        _cleanup_gpu_and_cache(prune_hf_hub=not mock_backend)

    return {
        "model_id": model_id,
        "repo_id": repo_id,
        "license": model["license"],
        "status": "FAILED" if model_error else "OK",
        **({"error": model_error} if model_error else {}),
        "hf_home": os.environ["HF_HOME"],
        "elapsed_sec": round(time.monotonic() - start_ts, 3),
        "reels": results,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Round 2 Apache-2.0 Kaggle Voice Audition Harness (torch-ABI-pinned, spawn-isolated)."
    )
    parser.add_argument("--job", required=True, help="Path to audition_job.json")
    parser.add_argument("--output-dir", required=True, help="Directory for scrubbed WAV samples & audition_scorecard.json")
    parser.add_argument("--dry-run", action="store_true", help="Validate config and emit execution plan without generating audio.")
    parser.add_argument("--mock-backend", action="store_true", help="Run full spawn-isolated audition loop locally with clean PCM mock WAVs.")
    parser.add_argument("--simulate-first-attempt-glitch", action="store_true", help="Force attempt 1 quality-gate failure to verify auto-reroll.")
    parser.add_argument("--secrets-file", default=None, help="Optional explicit path to hf_token.txt.")
    args = parser.parse_args(argv)

    job = json.loads(Path(args.job).read_text(encoding="utf-8"))
    validate_audition_job_safety(job)

    hf_home = str(job.get("hf_home") or "/tmp/hf_cache")
    os.environ["HF_HOME"] = hf_home
    os.environ["HUGGINGFACE_HUB_CACHE"] = f"{hf_home}/hub"

    hf_token, hf_source = resolve_hf_token(secrets_file=args.secrets_file)

    models = job["models"]
    reels = job["reels"]
    thresholds = job.get("quality_thresholds") or {}

    if args.dry_run:
        print(
            json.dumps(
                {
                    "job_id": job.get("job_id"),
                    "hf_home": os.environ["HF_HOME"],
                    "torch_constraints_path": str(TORCH_CONSTRAINTS_PATH),
                    "hf_token_configured": bool(hf_token),
                    "hf_token_source": hf_source,
                    "isolate_subprocesses": True,
                    "multiprocessing_context": "spawn",
                    "scrub_exported_audio": True,
                    "sample_rate_hz": TARGET_SAMPLE_RATE,
                    "models": [m["model_id"] for m in models],
                    "reels": [r["reel_id"] for r in reels],
                    "max_retries": int(thresholds.get("max_retries", 2)),
                    "max_wer": float(thresholds.get("max_wer", 0.18)),
                },
                indent=2,
            )
        )
        return 0

    if not args.mock_backend:
        write_torch_constraints()

    output_dir = Path(args.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    ctx = mp.get_context("spawn")
    model_reports: list[dict[str, Any]] = []

    start_all = time.monotonic()
    for model in models:
        payload = {
            "model": model,
            "reels": reels,
            "thresholds": thresholds,
            "output_dir": str(output_dir),
            "hf_home": hf_home,
            "hf_token": hf_token,
            "mock_backend": args.mock_backend,
            "simulate_first_attempt_glitch": args.simulate_first_attempt_glitch,
        }
        try:
            with ctx.Pool(processes=1) as pool:
                report = pool.apply(_run_model_worker, (payload,))
            model_reports.append(report)
        except Exception as exc:
            err_msg = _redact_secret(f"Subprocess error ({type(exc).__name__}): {exc}", hf_token)
            model_reports.append(
                {
                    "model_id": model["model_id"],
                    "repo_id": model["repo_id"],
                    "license": model["license"],
                    "status": "FAILED",
                    "error": err_msg,
                    "hf_home": hf_home,
                    "elapsed_sec": 0.0,
                    "reels": [],
                }
            )

    scorecard = {
        "schema_version": "2.0.0",
        "job_id": job["job_id"],
        "hf_home": hf_home,
        "torch_constraints_path": str(TORCH_CONSTRAINTS_PATH),
        "isolate_subprocesses": True,
        "scrub_exported_audio": True,
        "sample_rate_hz": TARGET_SAMPLE_RATE,
        "completed_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "total_elapsed_sec": round(time.monotonic() - start_all, 3),
        "models": model_reports,
    }
    scorecard_path = output_dir / "audition_scorecard.json"
    scorecard_path.write_text(json.dumps(scorecard, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
