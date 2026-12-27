---
trigger: model_decision
description: Apply when configuring TTS voices, mixing dialogue/BGM/SFX, mastering loudness, indexing assets/audio/, generating SRTs, or setting burned caption visibility across en, hi, and hinglish. Do NOT apply for purely visual layout or image generation tasks.
---

# Audio, Voice & Captions Quality Bar

Audio carries retention and comedic/dramatic timing. Output must be clean, broadcast-ready, and strictly aligned with `studio_config.json`.

## Mastering, Broadcast Library & Mix Outcomes
- **Loudness Standard:** Master episode mixes to **`-14 LUFS`** integrated (two-pass EBU R128) with `-1.0 dBTP` true-peak headroom so YouTube normalization never crushes dynamics or clips.
- **Broadcast Asset Standard (`assets/audio/`):** Reusable library tracks live in `assets/audio/bgm/<mood>/` (9 moods) and `assets/audio/sfx/<bucket>/` (`comedy`, `history`, `drama`, `general`) at `48 kHz` `16-bit PCM WAV` (`pcm_s16le`), peak-limited `<= -1.0 dBTP`. Trim leading silence (`> 50 ms`) strictly on `one_shot` SFX only—never on `ambience_loop` or `bgm`.
- **Automatic BGM Ducking:** Sidechain-duck BGM cleanly under active dialogue (`~18 dB` reduction) for phone-speaker clarity; swell music gently during silent holds, reveals, and transitions.
- **Speech-First Hygiene:** Eliminate clipping, harsh sibilance, jarring silence cuts, mismatched room tone, and cluttered SFX spikes.

## Config-Driven Caption & Subtitle Compliance
Always obey the resolved `language_presets` in `studio_config.json` (honoring non-mutating ad-hoc CLI/chat overrides; never mutate `studio_config.json` for one-off runs):
- **`comedy` (Zero Survival Skills):** `burn_captions_16x9: false`, `burn_captions_9x16: false` across **`en`, `hi`, and `hinglish`**; `export_srt: true`.
- **`history` & `dark_romance`:** `en` -> `burn_captions_16x9: true`, `burn_captions_9x16: true`; `hi` & `hinglish` -> `false`; `export_srt: true` for all.
- Keep burned captions (when enabled) legible, word-synced, high-contrast, and clear of faces and YouTube UI chrome.
- **Display-Only Caption Profanity Rule:** Keep dialogue raw/unmasked in `script.md` and `scene.json` for accurate TTS + Rhubarb lip-sync; lightly stylize heavy profanity (`f*ck`, `sh*t`, `b*tch`, `c*nt`, `a*shole`, etc.) strictly at burned-in caption display time (`en` History & Dark Romance) without masking dark/historical words (`blood`, `kill`, `murder`, `war`, `dead`).

## Commercial-Safe Voice Stack & Quota Guard
Resolve every line from Character Bible `voice_lock` or `studio_config.json` `voice_routing` (never substitute banned models or `Kokoro-82M`):
- **Hindi / Hinglish (Cloud GPU):** `Maya 2 Native` (`Apache-2.0`)
- **English (Expressive primary):** `Orpheus 3B` (`Apache-2.0`, local `llama.cpp` `Q8_0` fallback)
- **Emotion / Cloning (EN & HI):** `Chatterbox Multilingual` (`MIT`)
- **Local Hindi / Hinglish Fallback:** `Indic-Speak` (`Indic-Open-Model-1.0`, conditional YouTube attribution required only when used)

Whenever Kaggle weekly GPU usage reaches `>= 80%` (`on_quota_exceeded: "prompt_user"`), **STOP and ask the user** whether to switch to **Google Colab (`colab_fallback`)** or **Local compute (`local`)**.
