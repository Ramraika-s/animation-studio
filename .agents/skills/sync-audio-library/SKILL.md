---
name: sync-audio-library
description: Processes, validates, and non-destructively indexes local BGM and SFX tracks under assets/audio/, refreshes assets/audio/audio_library.json and assets/assets_index.json, or fetches CC0-only starter SFX from Freesound. Use when the user asks to add, sync, re-index, audit, or expand the studio audio library (BGM moods, SFX buckets, sidecar metadata, or Cloud Audio Forge ingestion). Do NOT use for episode scripting, dialogue TTS synthesis, Rhubarb lip-sync, or Remotion video rendering.
---

# Sync Audio Library Skill

## Source Priority & Broadcast Standard (`assets/audio/`)
1. **Human-crafted commercial-safe libraries (preferred):** `YouTube Audio Library`, `Sonniss #GameAudioGDC`, `99Sounds`, `Mixkit SFX`, `Sonilo`, `PacDV`, and CC0 Freesound packs. Never import non-commercial/RemArc libraries (e.g., BBC Sound Effects RemArc). Archive pack license certificates in `assets/audio/_licenses/`.
2. **Broadcast WAV Format:** `48 kHz`, `16-bit PCM WAV` (`pcm_s16le`), lowercase `snake_case` filenames (`<= 64` chars), true-peak headroom `<= -1.0 dBTP`. BGM is `2ch` stereo; SFX preserves `1ch` mono or normalizes `>= 2ch` to `2ch` stereo. Trim leading silence (`> 50 ms` -> `5 ms` pad + `5 ms` fade-in) **strictly on `one_shot` SFX only**—never on `ambience_loop` or `bgm`.
3. **On-Demand Cloud Audio Forge (niche gaps only):** SFX (`<= 30s`, `48 kHz`): `OpenMOSS-Team/MOSS-SoundEffect-v2.0` (`Apache-2.0`); BGM/stings: `ACE-Step/acestep-v15-xl-turbo-diffusers` (`MIT`). Always enforce the **80% Kaggle quota guard** via `createAudioForgeJob(...)` and ingest via `ingestAudioForgeOutput(...)`.

For the 9 BGM moods, 4 first-class SFX buckets (`comedy`, `history`, `drama`, `general`), and strict `.meta.json` sidecar schema, read [sidecar-and-buckets.md](./references/sidecar-and-buckets.md).

## Outcome Flow
1. **Optional CC0 Fetch (Only When Requested):** Run `npm run fetch:cc0-audio -- --query "<cue>" [--kind sfx|bgm] [--bucket <bucket>] [--limit 5] [--download]` (strictly enforces `Creative Commons 0`; reads `FREESOUND_API_KEY` from `.env`). If unset, report the setup step cleanly instead of working around it.
2. **Place Audio + Sidecars:** Put processed WAVs in `assets/audio/bgm/<mood>/` or `assets/audio/sfx/<bucket>/` with valid `<file>.wav.meta.json` (or folder `_folder.meta.json`). License is optional with fallback to `Royalty-Free-Commercial` (or `YouTube-Audio-Library` when inferred from `source`).
3. **Non-Destructive Audio Sync:** Run `npm run sync:audio -- --default-license Royalty-Free-Commercial`. Unchanged files skip via SHA-256 while preserving manual `mood_tags`/`tags`/`notes`; removed files are flagged `status: "removed"`.
4. **Refresh Unified Asset Index:** Run `npm run sync:assets` so `assets/assets_index.json` updates active BGM moods and SFX tags.

## Verification Checklist
- [ ] `npm run sync:audio` and `npm run sync:assets` exit `0` with expected added/skipped/removed counts.
- [ ] `git status --porcelain` shows **0** `.wav` binaries staged/untracked while `audio_library.json`, `*.meta.json`, and `assets/audio/_licenses/*` remain tracked.
- [ ] Every active track has an allowlisted commercial-safe license and valid `48 kHz` probe metadata.
