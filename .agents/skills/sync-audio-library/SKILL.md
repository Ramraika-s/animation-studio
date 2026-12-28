---
name: sync-audio-library
description: "[Scope: shared] Processes, validates, and non-destructively indexes local BGM and SFX tracks under assets/audio/, refreshes assets/audio/audio_library.json and assets/assets_index.json, wires associated_sfx hints, or fetches CC0-only starter SFX from Freesound. Use when the user asks to add, sync, re-index, audit, or expand the studio audio library (BGM moods, SFX buckets, sidecar metadata, or Cloud Audio Forge ingestion). Do NOT use for episode scripting, dialogue TTS synthesis, Rhubarb lip-sync, or Remotion video rendering."
---

# Sync Audio Library Skill (`Scope: shared`, Engine v2)

Keep the studio's reusable BGM (9 moods) and SFX (`comedy`, `history`, `drama`, `general`) library broadcast-ready, commercial-safe, clean-room scrubbed, non-destructively indexed, and linked to asset `associated_sfx` bindings. For exact mood folders, SFX buckets, and `.meta.json` sidecar fields, consult [sidecar-and-buckets.md](./references/sidecar-and-buckets.md).

## Target Outcomes
- **Commercial-Safe Human-Crafted Sources First:** Prioritize `YouTube Audio Library`, `Sonniss #GameAudioGDC`, `99Sounds`, `Mixkit SFX`, `Sonilo`, `PacDV`, and CC0 Freesound (`npm run fetch:cc0-audio -- --query "<cue>" [--kind sfx|bgm] [--bucket <bucket>] [--limit 5] [--download]`, strictly `Creative Commons 0`; reads `FREESOUND_API_KEY` from `.env`). Archive pack license certificates in `assets/audio/_licenses/`.
- **Broadcast `48 kHz` WAV Standard & Layer C Hygiene:** Normalize tracks to `48 kHz`, `16-bit PCM WAV` (`pcm_s16le`), peak-limited `<= -1.0 dBTP`, lowercase `snake_case` filenames (`<= 64` chars), stereo BGM (`2ch`), `1ch`/`2ch` SFX, stripping stray RIFF `INFO`, ID3, and BWF metadata tags on ingested/forged files. Trim leading silence (`> 50 ms` -> `5 ms` pad + `5 ms` fade-in) **strictly on `one_shot` SFX only**.
- **Sidecar Provenance, `associated_sfx` & Cloud Audio Forge (Niche Gaps Only):** Pair WAVs with `<file>.wav.meta.json` or `_folder.meta.json` (`license` optional with fallback to `Royalty-Free-Commercial` or auto-inferred `YouTube-Audio-Library`). Ensure canonical tags support asset `manifest.json` `associated_sfx` auto-layering (ships, planes, war rooms, rain, footsteps, phone/UPI pings, keyboard clatter, thunder, heartbeats). Fill genuine gaps via `createAudioForgeJob` / `ingestAudioForgeOutput` (`MOSS-SoundEffect-v2.0` `Apache-2.0` `<= 30s` `48 kHz`, `ACE-Step 1.5` `MIT`), Kaggle `5400s` cutoff, and 80% weekly GPU quota stop.
- **Non-Destructive Sync & Clean Git Tree:** Run `npm run sync:audio -- --default-license Royalty-Free-Commercial` (preserving manual `mood_tags`/`tags`/`notes` via SHA-256 skip, flagging deletions `status: "removed"`) followed by `npm run sync:assets`. Confirm `git status --porcelain` shows **0** `.wav` binaries staged/untracked while `audio_library.json`, `*.meta.json`, and `assets/audio/_licenses/*` remain tracked.

## Hard Never-Dos
- **NEVER** import non-commercial, `NC`, or RemArc libraries (e.g. BBC Sound Effects RemArc) or unverified-provenance files.
- **NEVER** trim leading silence on `ambience_loop` or `bgm` tracks, destroy manual `mood_tags`/`tags`/`notes` during re-sync, or leave RIFF/ID3/BWF tags on exported audio.
- **NEVER** commit `.wav` binaries to git or bypass Kaggle's 80% GPU quota prompt when using Cloud Audio Forge.
- **NEVER** load this skill for pure scripting, TTS, lip-sync, or rendering tasks unless audio library updates are requested.
