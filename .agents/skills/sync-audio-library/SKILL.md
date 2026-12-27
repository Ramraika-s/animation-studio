---
name: sync-audio-library
description: Index newly added local BGM/SFX tracks under `assets/audio/`, refresh `audio_library.json` and `assets_index.json`, or fetch free CC0-only audio starter packs from Freesound. Do NOT use for episode scripting, voice synthesis, lip-sync, or video rendering.
---

# Sync Audio Library Skill

## Purpose & Outcome
Keep `assets/audio/audio_library.json` and `assets/assets_index.json` accurately synchronized, probed (duration, sample rate, channels, LUFS), and 100% commercial-safe (`CC0-1.0`, `YouTube-Audio-Library`, `Public-Domain`, `Original-Work`, `Royalty-Free-Commercial`, `Apache-2.0`, `MIT`) without overwriting user-edited tags or notes.

## Source Priority: Human Libraries First, Cloud Audio Forge On Demand
1. **Human-crafted commercial-safe libraries (preferred):**
   - `YouTube Audio Library`, `Sonniss #GameAudioGDC`, `99Sounds`, `Mixkit SFX`, `Sonilo`, `PacDV`, and CC0 Freesound packs.
   - Place files under `assets/audio/bgm/<mood>/` or `assets/audio/sfx/<bucket>/`. Record `"license": "Royalty-Free-Commercial"` (plus optional `"source"`, `"author"`, `"source_url"`) in a per-file `<filename>.meta.json` sidecar or a shared folder `_folder.meta.json`.
   - **Never** import non-commercial/RemArc libraries such as BBC Sound Effects RemArc.
2. **On-demand Cloud Audio Forge (for missing niche SFX or custom series themes):**
   - SFX (`<= 30s`, 48 kHz WAV): `OpenMOSS-Team/MOSS-SoundEffect-v2.0` (`Apache-2.0`).
   - BGM / recurring themes / intro stings: `ACE-Step/acestep-v15-xl-turbo-diffusers` (`MIT`).
   - Always check the **80% Kaggle weekly GPU quota guard** via `createAudioForgeJob(...)` (prompting user for `colab_fallback` or `local` if `>= 80%`).
   - Ingest generated outputs via `ingestAudioForgeOutput(...)` into `assets/audio/` with sidecar metadata so they become permanent reusable studio assets, then re-run `sync:audio` and `sync:assets`.

## Outcome Flow

### 1. Optional CC0 Fetch (Only When Requested)
- If the user wants new starter SFX or ambience from Freesound, run:
  `npm run fetch:cc0-audio` (enforces `license:"Creative Commons 0"` strictly and reads `FREESOUND_API_KEY` from `.env`).
- If `FREESOUND_API_KEY` is unset, surface the setup instruction cleanly instead of inventing workarounds.

### 2. Non-Destructive Audio Library Sync
- Run `npm run sync:audio` (optionally `--default-license Royalty-Free-Commercial`).
- Confirm unchanged files were skipped by SHA-256 hash, manual `mood_tags`/`tags`/`notes` edits were preserved, `_folder.meta.json` + `<file>.meta.json` sidecars applied cleanly, removed files were flagged cleanly, and new files under `assets/audio/bgm/<mood>/` or `assets/audio/sfx/<bucket>/` were probed via `ffprobe`/`ebur128`.

### 3. Refresh Studio Asset Index
- Run `npm run sync:assets` so `assets/assets_index.json` reflects the updated BGM moods and SFX tags for episode planning and `verify:scene`.

### 4. Verify & Report
- Summarize active BGM count, SFX count, newly added tracks, removed flags, and any missing license metadata that needs confirmation before publication.
