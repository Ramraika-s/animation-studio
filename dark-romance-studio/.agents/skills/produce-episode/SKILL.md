---
name: produce-episode
description: End-to-end zero-touch production of a 20-25 min multi-episode Midnight Alibi 16:9 series or episode with native 9:16 Shorts, word-level .srt, 3 thumbnails, and licenses.json.
---

# Produce Episode (dark-romance-studio v3)

1. Build Series Bible & chapter-by-chapter script (`20–25 min`, `4–8` chapters, `3–6` Shorts).
2. Check `assets/library/dark_romance/catalog_router.json` (`npm run library:search`) before generating new assets.
3. Persist `prompts.json`, generate Hero Cast + Key Props via `Nano Banana 3` (**max 3 concurrent**, fail-fast & resume on `429`), and normalize via `npm run normalize:assets`.
4. Submit zero-touch Kaggle `T4 x2` API jobs for bulk scenes (`cagliostrolab/animagine-xl-4.0`) and TTS (`VoxCPM2` for `en`, `Maya 2 Native` for `hi`/`hinglish`) with the **10-minute queue stall watchdog** (`queue_stall_timeout_ms: 600000`). Check `assets/audio/audio_library.json` first; only invoke Audio Forge fallback for missing tracks.
5. Align audio locally with `packages/audio/python/align_worker.py` (`faster-whisper`) to produce word-level `.srt` and `SpeechInterval[]`.
6. Run `npm run verify:scene`, `npm run qa:visual`, `npm run render:episode`, and `npm run verify:exports`.
