---
trigger: model_decision
description: Apply before selecting models, voices, music, SFX, fonts, or exporting any episode, Short, thumbnail, or licenses.json in dark-romance-studio.
---

# Monetization & Licenses (dark-romance-studio v3)

- `strict_commercial_licenses: true`.
- **Allowlisted licenses:** `Apache-2.0`, `MIT`, `CC0-1.0`, `Public-Domain`, `YouTube-Audio-Library`, `Original-Work`, `Royalty-Free-Commercial`, `SIL-OFL-1.1`, `CC-BY-4.0`, `CreativeML-Open-RAIL++-M`.
- **Hard-banned models:** `XTTS-v2`, `MMS-TTS`, `Dia2`, `VibeVoice`, `Fish Audio S2-Pro`, `Voxtral`, `Higgs TTS 3`, `Chatterbox`, `edge-tts`, `bria-rmbg`, `Kokoro-82M`.
- Ship a validated `licenses.json` with every published episode. Include the 1-line `CC-BY-4.0` Kyutai Mimi attribution whenever `maya2_native` is used.
- Run Clean-Export scrubbing and `npm run verify:exports` on all `.png` / `.wav` / `.mp4` outputs.
