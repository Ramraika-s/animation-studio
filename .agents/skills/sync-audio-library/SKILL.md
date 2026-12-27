---
name: sync-audio-library
description: Index newly added local BGM/SFX tracks under `assets/audio/`, refresh `audio_library.json` and `assets_index.json`, or fetch free CC0-only audio starter packs from Freesound. Do NOT use for episode scripting, voice synthesis, lip-sync, or video rendering.
---

# Sync Audio Library Skill

## Purpose & Outcome
Keep `assets/audio/audio_library.json` and `assets/assets_index.json` accurately synchronized, probed (duration, sample rate, channels, LUFS), and 100% commercial-safe (`CC0-1.0`, `YouTube-Audio-Library`, `Public-Domain`, `Original-Work`) without overwriting user-edited tags or notes.

## Outcome Flow

### 1. Optional CC0 Fetch (Only When Requested)
- If the user wants new starter SFX or ambience from Freesound, run:
  `npm run fetch:cc0-audio` (enforces `license:"Creative Commons 0"` strictly and reads `FREESOUND_API_KEY` from `.env`).
- If `FREESOUND_API_KEY` is unset, surface the setup instruction cleanly instead of inventing workarounds.

### 2. Non-Destructive Audio Library Sync
- Run `npm run sync:audio`.
- Confirm unchanged files were skipped by SHA-256 hash, manual `mood_tags`/`tags`/`notes` edits were preserved, removed files were flagged cleanly, and new files under `assets/audio/bgm/<mood>/` or `assets/audio/sfx/<category>/` were probed via `ffprobe`/`ebur128`.

### 3. Refresh Studio Asset Index
- Run `npm run sync:assets` so `assets/assets_index.json` reflects the updated BGM moods and SFX tags for episode planning and `verify:scene`.

### 4. Verify & Report
- Summarize active BGM count, SFX count, newly added tracks, removed flags, and any missing license metadata that needs confirmation before publication.
