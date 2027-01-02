---
name: sync-audio-library
description: Index local assets/audio/ (BGM, SFX, licenses) and optionally trigger on-demand Kaggle Audio Forge fallback (MOSS-SoundEffect + ACE-Step) ONLY for missing tracks.
---

# Sync Audio Library (dark-romance-studio v3)

1. Run `npm run sync:audio` to refresh `assets/audio/audio_library.json` and `npm run sync:assets` to update `assets/assets_index.json`.
2. Before synthesizing any SFX/BGM, call `findMissingAudioTasks()` against `assets/audio/audio_library.json`.
3. Only if unmatched tracks remain, build an `audio_forge_job.json` and run `packages/cloud/python/kaggle_audio_forge_worker.py` on Kaggle `T4 x2`.
