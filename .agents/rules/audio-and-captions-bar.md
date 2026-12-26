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

## Commercial-Safe Voice Stack
Use **only** approved commercial-safe TTS models suited to the target language and tone:
- `Maya 2 Native` (`Maya3` / `Apache-2.0`)
- `Orpheus 3B`
- `Chatterbox Multilingual`
- `IndicF5`
- `Indic Parler-TTS`
- `Kokoro-82M` *(English and draft voiceovers only — never final Hindi/Hinglish output)*

Match voice casting consistently to each character across episodes (and across seasons for serialized shows). Never substitute banned non-commercial or scraping TTS tools (see `monetization-and-licenses.md`).
