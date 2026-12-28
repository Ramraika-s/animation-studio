#!/usr/bin/env python3
"""Local commercial-safe TTS inference worker.

Supported engines:
  - orpheus_3b (Apache-2.0): local compiled llama.cpp `llama-server` (Q8_0 GGUF)
    + `snac` 24 kHz neural audio decoder (auto-falls back from -ngl 99 to -ngl 0).
  - indic_parler_tts (Apache-2.0): AI4Bharat `ai4bharat/indic-parler-tts` Hindi/Hinglish synthesis.
  - indic_speak (Indic-Open-Model-1.0): Bodhan AI / AI4Bharat `bodhan-ai/indic-speak`
    24 kHz Hindi/Hinglish synthesis (strips unsupported emotion tags cleanly).

Heavy ML packages (torch, transformers, snac, soundfile, parler_tts) are imported
lazily so `--check` and `--mock-backend` run cleanly in a minimal environment.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import math
import os
from pathlib import Path
import re
import shutil
import socket
import struct
import subprocess
import sys
import time
from typing import Any
import urllib.error
import urllib.request
import wave

SAMPLE_RATE_24K = 24000
DEFAULT_INDIC_SPEAK_SPEAKER = "Amit"
INDIC_SPEAK_VALID_SPEAKERS = (
    "Amit",
    "Kavya",
    "Rohit",
    "Divya",
    "Ananya",
    "Vikram",
    "Priya",
    "Arjun",
)
ORPHEUS_GGUF_DEFAULT_REL = Path(".models") / "orpheus-3b-0.1-ft-Q8_0.gguf"

ENGINE_REQUIREMENTS: dict[str, dict[str, object]] = {
    "orpheus_3b": {
        "module": "snac",
        "license": "Apache-2.0",
        "repo_id": "canopylabs/orpheus-3b-0.1-ft",
        "repo_url": "https://huggingface.co/canopylabs/orpheus-3b-0.1-ft",
        "gguf_repo_id": "unsloth/orpheus-3b-0.1-ft-GGUF",
        "gguf_filename": "orpheus-3b-0.1-ft-Q8_0.gguf",
        "gated": True,
        "install": (
            "Bootstrap lazily via `uv venv --python 3.12 .venv && "
            "uv pip install --python .venv/bin/python snac soundfile numpy requests huggingface_hub` "
            "and place `orpheus-3b-0.1-ft-Q8_0.gguf` in `.models/` (or set ORPHEUS_SERVER_URL)."
        ),
    },
    "indic_speak": {
        "module": "transformers",
        "license": "Indic-Open-Model-1.0",
        "repo_id": "bodhan-ai/indic-speak",
        "repo_url": "https://huggingface.co/bodhan-ai/indic-speak",
        "gated": True,
        "attribution": "Built with Indic-Speak from Bodhan AI / AI4Bharat.",
        "install": (
            "Bootstrap lazily via `uv venv --python 3.12 .venv && "
            "uv pip install --python .venv/bin/python torch transformers accelerate soundfile huggingface_hub` "
            "with a read-only HF_TOKEN that has accepted bodhan-ai/indic-speak terms."
        ),
    },
    "indic_parler_tts": {
        "module": "parler_tts",
        "license": "Apache-2.0",
        "repo_id": "ai4bharat/indic-parler-tts",
        "repo_url": "https://huggingface.co/ai4bharat/indic-parler-tts",
        "gated": False,
        "install": (
            "Bootstrap lazily via `uv venv --python 3.12 .venv && "
            "uv pip install --python .venv/bin/python parler-tts transformers soundfile torch`."
        ),
    },
}

_CUSTOM_TOKEN_RE = re.compile(r"<custom_token_(\d+)>")
_INLINE_TAG_RE = re.compile(r"\[([^\[\]]+)\]")


def _resolve_hf_token_env() -> tuple[str | None, bool]:
    """Read HF_TOKEN / HUGGING_FACE_HUB_TOKEN from env without ever printing raw values."""
    token = (
        os.environ.get("HF_TOKEN", "").strip()
        or os.environ.get("HUGGING_FACE_HUB_TOKEN", "").strip()
    )
    if not token:
        return None, False
    os.environ["HF_TOKEN"] = token
    os.environ["HUGGING_FACE_HUB_TOKEN"] = token
    return token, token.startswith("hf_") and len(token) > 3


def strip_emotion_tags(text: str) -> str:
    """Strip inline [laughs]/[sighs]/etc. tags cleanly for engines without tag support."""
    cleaned = text.replace("\u200b", "").replace("\ufeff", "")
    cleaned = _INLINE_TAG_RE.sub(" ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned)
    cleaned = re.sub(r"\s+([,.;!?।॥])", r"\1", cleaned)
    return cleaned.strip()


def resolve_indic_speak_speaker(voice_id: str, speaker_override: str | None = None) -> str:
    candidate = (speaker_override or voice_id or "").strip()
    if not candidate or candidate.lower() in {"default", "indic_speak_default", "indic_speak"}:
        return DEFAULT_INDIC_SPEAK_SPEAKER
    for known in INDIC_SPEAK_VALID_SPEAKERS:
        if known.lower() == candidate.lower():
            return known
    return candidate


def format_orpheus_prompt(text: str, voice_id: str, emotion_tag: str | None = None) -> str:
    voice = (voice_id or "tara").strip() or "tara"
    body = text.strip()
    if emotion_tag:
        tag_norm = f"[{emotion_tag.strip().strip('[]').lower()}]"
        if tag_norm not in body.lower():
            body = f"{tag_norm} {body}"
    return f"<|audio|>{voice}: {body}<|eot_id|><custom_token_4><custom_token_5><custom_token_1>"


def parse_orpheus_snac_frames(raw_completion: str) -> tuple[list[int], list[int], list[int]]:
    """Decode `<custom_token_N>` stream into 3 SNAC 24 kHz codebook layers (7 tokens/frame)."""
    raw_ids = [int(m.group(1)) for m in _CUSTOM_TOKEN_RE.finditer(raw_completion)]
    valid_ids = [tok for tok in raw_ids if tok >= 10]
    frame_count = len(valid_ids) // 7
    codes_0: list[int] = []
    codes_1: list[int] = []
    codes_2: list[int] = []

    for i in range(frame_count):
        base = i * 7
        t0, t1, t2, t3, t4, t5, t6 = valid_ids[base : base + 7]
        c0 = t0 - 10
        c1a = t1 - 10 - 4096
        c2a = t2 - 10 - (2 * 4096)
        c2b = t3 - 10 - (3 * 4096)
        c1b = t4 - 10 - (4 * 4096)
        c2c = t5 - 10 - (5 * 4096)
        c2d = t6 - 10 - (6 * 4096)
        frame_vals = (c0, c1a, c1b, c2a, c2b, c2c, c2d)
        if all(0 <= v < 4096 for v in frame_vals):
            codes_0.append(c0)
            codes_1.extend([c1a, c1b])
            codes_2.extend([c2a, c2b, c2c, c2d])

    return codes_0, codes_1, codes_2


def _write_pcm16_mono_wav(output_path: Path, samples: list[float], sample_rate: int = SAMPLE_RATE_24K) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    if importlib.util.find_spec("soundfile") is not None and importlib.util.find_spec("numpy") is not None:
        import numpy as np  # type: ignore
        import soundfile as sf  # type: ignore

        arr = np.asarray(samples, dtype=np.float32)
        sf.write(str(output_path), arr, sample_rate, subtype="PCM_16")
        return

    pcm_frames = bytearray(len(samples) * 2)
    for i, s in enumerate(samples):
        clamped = max(-1.0, min(1.0, float(s)))
        struct.pack_into("<h", pcm_frames, i * 2, int(clamped * 32767.0))
    with wave.open(str(output_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(bytes(pcm_frames))


def _write_mock_wav(path: Path, duration_sec: float = 0.25, sample_rate: int = SAMPLE_RATE_24K) -> None:
    num_samples = max(1, int(duration_sec * sample_rate))
    samples = [math.sin((2.0 * math.pi * 440.0 * i) / sample_rate) * 0.15 for i in range(num_samples)]
    _write_pcm16_mono_wav(path, samples, sample_rate=sample_rate)


def _find_repo_root() -> Path:
    return Path(__file__).resolve().parents[3]


def resolve_llama_server_bin(explicit: str | None = None) -> str | None:
    candidates: list[str] = []
    if explicit and explicit.strip():
        candidates.append(explicit.strip())
    env_bin = os.environ.get("LLAMA_SERVER_PATH", "").strip()
    if env_bin:
        candidates.append(env_bin)
    repo_root = _find_repo_root()
    candidates.append(str(repo_root / "llama.cpp" / "build" / "bin" / "llama-server"))
    candidates.append(str(repo_root / "llama.cpp" / "llama-server"))
    for cand in candidates:
        p = Path(cand)
        if not p.is_absolute():
            p = (repo_root / p).resolve()
        if p.is_file() and os.access(str(p), os.X_OK):
            return str(p)
    on_path = shutil.which("llama-server")
    return on_path


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _wait_for_server_health(server_url: str, proc: subprocess.Popen[str] | None, timeout_sec: float = 45.0) -> bool:
    deadline = time.monotonic() + timeout_sec
    health_url = server_url.rstrip("/") + "/health"
    while time.monotonic() < deadline:
        if proc is not None and proc.poll() is not None:
            return False
        try:
            with urllib.request.urlopen(health_url, timeout=2) as resp:
                if 200 <= resp.status < 300:
                    return True
        except OSError:
            pass
        time.sleep(0.25)
    return False


def _stop_subprocess(proc: subprocess.Popen[str] | None) -> None:
    if proc is None:
        return
    if proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)


def _request_llama_completion(server_url: str, prompt: str, speed: float = 1.0) -> str:
    endpoint = server_url.rstrip("/") + "/completion"
    payload = json.dumps(
        {
            "prompt": prompt,
            "n_predict": 1200,
            "temperature": 0.6,
            "top_p": 0.95,
            "repeat_penalty": 1.1,
            "stop": ["<|eot_id|>", "<custom_token_2>"],
            "speed": speed,
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    if isinstance(data, dict):
        if "content" in data and isinstance(data["content"], str):
            return data["content"]
        if "choices" in data and isinstance(data["choices"], list) and data["choices"]:
            first = data["choices"][0]
            if isinstance(first, dict) and isinstance(first.get("text"), str):
                return first["text"]
    raise RuntimeError(f"Unexpected llama-server /completion response structure from {endpoint}")


def _decode_snac_to_wav(
    codes_0: list[int],
    codes_1: list[int],
    codes_2: list[int],
    output_path: Path,
) -> int:
    if not codes_0 or not codes_1 or not codes_2:
        raise RuntimeError(
            "Orpheus completion returned zero valid 7-token SNAC audio frames. "
            "Verify the GGUF model and prompt formatting."
        )

    from snac import SNAC  # type: ignore

    snac_model = SNAC.from_pretrained("hubertsiuzdak/snac_24khz")
    if hasattr(snac_model, "eval"):
        snac_model.eval()

    device = "cpu"
    try:
        import torch  # type: ignore

        if torch.cuda.is_available():
            device = "cuda"
            snac_model = snac_model.to(device)
        t0 = torch.tensor([codes_0], dtype=torch.long, device=device)
        t1 = torch.tensor([codes_1], dtype=torch.long, device=device)
        t2 = torch.tensor([codes_2], dtype=torch.long, device=device)
        with torch.no_grad():
            audio_hat = snac_model.decode([t0, t1, t2])
        flat = audio_hat.squeeze().detach().cpu().numpy().tolist()
    except ImportError:
        audio_hat = snac_model.decode([codes_0, codes_1, codes_2])
        if hasattr(audio_hat, "tolist"):
            flat = audio_hat.tolist()
            while flat and isinstance(flat[0], list):
                flat = flat[0]
        else:
            flat = list(audio_hat)

    if not isinstance(flat, list) or not flat:
        raise RuntimeError("SNAC decoder returned an empty waveform.")
    _write_pcm16_mono_wav(output_path, [float(x) for x in flat], sample_rate=SAMPLE_RATE_24K)
    return len(flat)


def synthesize_orpheus_local(args: argparse.Namespace) -> dict[str, Any]:
    prompt = format_orpheus_prompt(args.text, args.voice_id, args.emotion_tag)
    external_url = (args.server_url or os.environ.get("ORPHEUS_SERVER_URL", "")).strip()
    proc: subprocess.Popen[str] | None = None
    active_url = external_url
    used_ngl: int | None = None

    try:
        if not active_url:
            llama_bin = resolve_llama_server_bin(args.llama_server)
            if not llama_bin:
                raise RuntimeError(
                    "llama-server binary not found. Set LLAMA_SERVER_PATH or build llama.cpp/build/bin/llama-server."
                )
            gguf_raw = args.gguf_path or os.environ.get("ORPHEUS_GGUF_PATH", "").strip()
            gguf_path = Path(gguf_raw) if gguf_raw else (_find_repo_root() / ORPHEUS_GGUF_DEFAULT_REL)
            if not gguf_path.is_file():
                raise RuntimeError(
                    f"Orpheus GGUF checkpoint not found at {gguf_path}. "
                    "Bootstrap lazily via ensureLocalTtsRuntime({ engine: 'orpheus_3b' }) "
                    "or download unsloth/orpheus-3b-0.1-ft-GGUF (orpheus-3b-0.1-ft-Q8_0.gguf)."
                )

            bin_dir = str(Path(llama_bin).resolve().parent)
            sub_env = dict(os.environ)
            prev_ld = sub_env.get("LD_LIBRARY_PATH", "")
            sub_env["LD_LIBRARY_PATH"] = f"{bin_dir}:{prev_ld}" if prev_ld else bin_dir

            # Try GPU offload (-ngl 99) first, then automatically fall back to CPU (-ngl 0)
            for ngl in (99, 0):
                port = _find_free_port()
                candidate_url = f"http://127.0.0.1:{port}"
                cmd = [
                    llama_bin,
                    "-m",
                    str(gguf_path),
                    "-c",
                    "2048",
                    "-ngl",
                    str(ngl),
                    "--host",
                    "127.0.0.1",
                    "--port",
                    str(port),
                    "--no-webui",
                ]
                proc = subprocess.Popen(
                    cmd,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.PIPE,
                    text=True,
                    env=sub_env,
                )
                if _wait_for_server_health(candidate_url, proc):
                    active_url = candidate_url
                    used_ngl = ngl
                    break
                _stop_subprocess(proc)
                proc = None

            if not active_url:
                raise RuntimeError(
                    "llama-server failed to start with both -ngl 99 (GPU) and -ngl 0 (CPU fallback)."
                )

        completion = _request_llama_completion(active_url, prompt, speed=args.speed)
        c0, c1, c2 = parse_orpheus_snac_frames(completion)
        sample_count = _decode_snac_to_wav(c0, c1, c2, Path(args.output))
        return {
            "engine": "orpheus_3b",
            "voice_id": args.voice_id,
            "sample_rate": SAMPLE_RATE_24K,
            "frames": len(c0),
            "samples": sample_count,
            "ngl": used_ngl,
            "output": str(args.output),
        }
    finally:
        _stop_subprocess(proc)


def synthesize_indic_speak_local(args: argparse.Namespace, repo_id: str, hf_token: str | None) -> dict[str, Any]:
    import numpy as np  # type: ignore
    import soundfile as sf  # type: ignore
    import torch  # type: ignore
    from transformers import AutoModel, AutoTokenizer  # type: ignore

    clean_text = strip_emotion_tags(args.text)
    speaker = resolve_indic_speak_speaker(args.voice_id, args.speaker)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.float32
    if device == "cuda":
        major, _ = torch.cuda.get_device_capability(0)
        dtype = torch.float16 if major < 8 else torch.bfloat16

    tokenizer = AutoTokenizer.from_pretrained(repo_id, token=hf_token, trust_remote_code=True)
    model = AutoModel.from_pretrained(
        repo_id,
        token=hf_token,
        torch_dtype=dtype,
        trust_remote_code=True,
    ).to(device)
    if hasattr(model, "eval"):
        model.eval()

    with torch.no_grad():
        if hasattr(model, "synthesize"):
            audio = model.synthesize(clean_text, speaker=speaker, language=args.language)
        elif hasattr(model, "generate_speech"):
            audio = model.generate_speech(clean_text, speaker=speaker)
        else:
            inputs = tokenizer(f"{speaker}: {clean_text}", return_tensors="pt").to(device)
            audio = model.generate(**inputs)

    if isinstance(audio, tuple):
        audio = audio[0]
    if hasattr(audio, "detach"):
        arr = audio.detach().float().cpu().numpy().squeeze()
    else:
        arr = np.asarray(audio, dtype=np.float32).squeeze()

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_path), arr.astype(np.float32), SAMPLE_RATE_24K)
    return {
        "engine": "indic_speak",
        "speaker": speaker,
        "normalized_text": clean_text,
        "sample_rate": SAMPLE_RATE_24K,
        "output": str(out_path),
    }


def synthesize_indic_parler_local(args: argparse.Namespace, repo_id: str) -> dict[str, Any]:
    import soundfile as sf  # type: ignore
    import torch  # type: ignore
    from parler_tts import ParlerTTSForConditionalGeneration  # type: ignore
    from transformers import AutoTokenizer  # type: ignore

    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = ParlerTTSForConditionalGeneration.from_pretrained(repo_id).to(device)
    tok = AutoTokenizer.from_pretrained(repo_id)
    desc_tok = AutoTokenizer.from_pretrained(model.config.text_encoder._name_or_path)
    clean_text = strip_emotion_tags(args.text)
    description = f"{args.voice_id} speaks clearly in a natural expressive voice with clean studio audio."
    desc_ids = desc_tok(description, return_tensors="pt").input_ids.to(device)
    prompt_ids = tok(clean_text, return_tensors="pt").input_ids.to(device)
    generation = model.generate(input_ids=desc_ids, prompt_input_ids=prompt_ids)
    arr = generation.cpu().numpy().squeeze()
    sr = int(getattr(model.config, "sampling_rate", 44100))
    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(out_path), arr, sr)
    return {
        "engine": "indic_parler_tts",
        "voice_id": args.voice_id,
        "normalized_text": clean_text,
        "sample_rate": sr,
        "output": str(out_path),
    }


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Local commercial-safe TTS worker (Orpheus 3B Q8_0 via llama.cpp, Indic Parler-TTS, Indic-Speak)."
    )
    parser.add_argument(
        "--engine",
        required=True,
        choices=sorted(ENGINE_REQUIREMENTS.keys()),
        help="Approved local TTS engine identifier.",
    )
    parser.add_argument("--repo-id", default=None, help="Verified Hugging Face repo_id (defaults to registry value).")
    parser.add_argument("--text", default="", help="Normalized dialogue text to synthesize.")
    parser.add_argument("--voice-id", default="default", help="Voice ID or speaker profile.")
    parser.add_argument("--speaker", default=None, help="Explicit speaker override (e.g., Amit, Kavya for Indic-Speak).")
    parser.add_argument("--language", default="hi", choices=["en", "hi", "hinglish"])
    parser.add_argument("--speed", type=float, default=1.0)
    parser.add_argument("--emotion-tag", default=None)
    parser.add_argument("--output", default=None, help="Output WAV path.")
    parser.add_argument("--server-url", default=None, help="Optional running llama-server URL for Orpheus 3B.")
    parser.add_argument("--llama-server", default=None, help="Optional explicit path to compiled llama-server binary.")
    parser.add_argument("--gguf-path", default=None, help="Optional explicit path to orpheus-3b-0.1-ft-Q8_0.gguf.")
    parser.add_argument("--mock-backend", action="store_true", help="Write valid 24 kHz mock WAV without loading ML weights.")
    parser.add_argument(
        "--check",
        action="store_true",
        help="Only check whether optional Python runtime packages/binaries are installed.",
    )
    return parser


def _check_orpheus_available(args: argparse.Namespace) -> bool:
    has_snac = importlib.util.find_spec("snac") is not None
    server_url = (args.server_url or os.environ.get("ORPHEUS_SERVER_URL", "")).strip()
    if server_url:
        try:
            with urllib.request.urlopen(server_url.rstrip("/") + "/health", timeout=2) as resp:
                return 200 <= resp.status < 500
        except OSError:
            return False
    return has_snac and resolve_llama_server_bin(args.llama_server) is not None


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    spec = ENGINE_REQUIREMENTS[args.engine]
    module_name = str(spec["module"])
    repo_id = args.repo_id or str(spec["repo_id"])
    repo_url = str(spec["repo_url"])
    is_gated = bool(spec["gated"])
    hf_token, hf_valid = _resolve_hf_token_env()
    available = (
        _check_orpheus_available(args)
        if args.engine == "orpheus_3b"
        else importlib.util.find_spec(module_name) is not None
    )

    if is_gated and not hf_valid and not args.mock_backend:
        reason = "missing" if not hf_token else "missing required 'hf_' prefix"
        print(
            f"[NOTE] {args.engine} ({repo_id}) is gated and HF_TOKEN is {reason}. "
            f"Set a read-only HF_TOKEN=hf_... in .env and accept license terms at {repo_url}.",
            file=sys.stderr,
        )

    if args.check:
        if available:
            print(f"[OK] {args.engine} ({spec['license']}, {repo_id}): runtime ready.")
            return 0
        print(
            f"[MISSING] {args.engine} ({spec['license']}, {repo_id}): module '{module_name}' or llama-server not ready.\n"
            f"Setup: {spec['install']}",
            file=sys.stderr,
        )
        return 1

    if not args.text or not args.output:
        parser.error("--text and --output are required unless --check is specified.")

    if args.mock_backend:
        out_path = Path(args.output)
        _write_mock_wav(out_path, duration_sec=0.25, sample_rate=SAMPLE_RATE_24K)
        normalized = (
            strip_emotion_tags(args.text)
            if args.engine == "indic_speak"
            else args.text.strip()
        )
        result: dict[str, Any] = {
            "engine": args.engine,
            "voice_id": args.voice_id,
            "normalized_text": normalized,
            "sample_rate": SAMPLE_RATE_24K,
            "output": str(out_path),
            "mock_backend": True,
        }
        if args.engine == "indic_speak":
            result["speaker"] = resolve_indic_speak_speaker(args.voice_id, args.speaker)
        elif args.engine == "orpheus_3b":
            result["prompt"] = format_orpheus_prompt(args.text, args.voice_id, args.emotion_tag)
        print(json.dumps(result, ensure_ascii=False))
        return 0

    if args.engine == "orpheus_3b":
        result = synthesize_orpheus_local(args)
    elif args.engine == "indic_speak":
        result = synthesize_indic_speak_local(args, repo_id=repo_id, hf_token=hf_token)
    elif args.engine == "indic_parler_tts":
        result = synthesize_indic_parler_local(args, repo_id=repo_id)
    else:
        raise ValueError(f"Unsupported local engine: {args.engine}")

    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
