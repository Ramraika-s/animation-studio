---
trigger: model_decision
description: Apply when configuring TTS voices, running Kaggle voice synthesis, aligning word-level .srt subtitles, mastering loudness, or syncing audio in dark-romance-studio.
---

# Audio & Captions Bar (dark-romance-studio v3)

- **Voice Routing (Kaggle `T4 x2` only):**
  - `en`: `openbmb/VoxCPM2` (`Apache-2.0`) from `shivamramraika/voxcpm2-weights`.
  - `hi` / `hinglish`: `maya-research/maya2-native` (`Apache-2.0` + 1-line `CC-BY-4.0` Kyutai Mimi attribution) from `shivamramraika/maya2-native-weights`.
- **Alignment & Subtitles:** Local Fedora `faster-whisper` (`packages/audio/python/align_worker.py`, MIT) drives word-level `.srt` (master + rebased per-Short) and `SpeechInterval[]` speaking cadence.
- **Captions:** Default `burn_captions_16x9: false`, `burn_captions_9x16: false`. Script-locked text, display-only hard-profanity masking in `.srt`.
- **Mastering:** `48 kHz` 3-layer soundstage mastered to `-14 LUFS` / `-1.0 dBTP`.
- **On-Demand Audio Forge Fallback:** Use `MOSS-SoundEffect-v2.0` / `ACE-Step 1.5` ONLY when `assets/audio/audio_library.json` lacks a matching track (`findMissingAudioTasks`).
