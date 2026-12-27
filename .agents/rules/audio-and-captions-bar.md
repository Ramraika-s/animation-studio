---
trigger: model_decision
description: Apply when configuring TTS voices, mixing dialogue/BGM/SFX, mastering loudness, generating SRTs, or burning captions across en, hi, and hinglish.
---

# Audio, Voice & Captions Quality Bar

Audio carries retention and comedic/dramatic timing. Output must sound clean, balanced, broadcast-ready, and strictly compliant with `studio_config.json`.

## Mastering & Mix Outcomes
- **Loudness Standard:** Master final audio to **`-14 LUFS`** integrated (per `studio_config.json`) with clean true-peak headroom so YouTube normalization never crushes dynamics or distorts.
- **Automatic BGM Ducking:** Smoothly duck background music under active dialogue so speech stays effortless to understand on phone speakers and headphones alike. Let music swell gently during silent holds, reveals, and transitions.
- **Clean Speech-First Chain:** Eliminate clipping, harsh sibilance, jarring silence cuts, mismatched room tone, and abrupt SFX spikes. Keep SFX purposeful—supporting gags, map movements, and emotional tension rather than cluttering dialogue.

## Caption & Subtitle Compliance
- Always read the resolved `language_presets` entry from `studio_config.json` (respecting any non-mutating ad-hoc CLI/chat language override):
  - **English (`en`):** `burn_captions_16x9: true`, `burn_captions_9x16: true`, `export_srt: true`.
  - **Hindi (`hi`):** `burn_captions_16x9: false`, `burn_captions_9x16: false`, `export_srt: true`.
  - **Hinglish (`hinglish`):** `burn_captions_16x9: false`, `burn_captions_9x16: false`, `export_srt: true`.
- Never burn captions onto `hi` or `hinglish` videos unless explicitly overridden for that run, and never mutate `studio_config.json` for one-off runs.
- Burned captions (when enabled) must stay legible, properly timed, high-contrast, and clear of YouTube UI chrome and speaker faces. Exported `.srt` files must remain clean, accurate, and accurately synced.

## Commercial-Safe Voice Stack & Routing
Resolve every line from (1) Character Bible voice lock or (2) `studio_config.json` `voice_routing` for the active language and compute target—never guess models:
- **Hindi & Hinglish (Cloud GPU primary):** `Maya 2 Native` (`Maya3`, `Apache-2.0`)
- **English (Expressive primary):** `Orpheus 3B` (`Apache-2.0`, local `llama.cpp` `Q8_0` GGUF fallback)
- **Emotion-Dial / Cloning (EN & HI):** `Chatterbox Multilingual` (`MIT`)
- **Local Hindi/Hinglish Fallback:** `Indic-Speak` (`bodhan-ai/indic-speak`, `Indic-Open-Model-1.0`, auto-attributes `"Built with Indic-Speak from Bodhan AI / AI4Bharat."`)

## Kaggle 80% Quota Policy
Whenever Kaggle weekly GPU usage exceeds `max_weekly_quota_percent` (`80%`, `on_quota_exceeded: "prompt_user"`), **STOP and ask the user** whether to proceed via **Google Colab (`colab_fallback`)** or **Local laptop compute (`local`)**, and strictly follow the user's choice.

Match voice casting consistently to each character across episodes (and across seasons for serialized shows). Never substitute banned non-commercial or scraping TTS tools (see `monetization-and-licenses.md`).
