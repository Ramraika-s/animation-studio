---
name: produce-episode
description: Produce a full YouTube 16:9 episode or standalone skit with native 9:16 Shorts, thumbnails, subtitles, and metadata from a user episode idea or rough script. Do NOT use for standalone audio-library syncing, forging an isolated character or location sheet without an episode request, or adding a brand-new genre category.
---

# Produce Episode Skill

## Purpose & Outcome
Guide an episode from raw idea to monetizable, commercial-safe deliverables (`16:9` MP4, `2–3` native `9:16` Shorts, `3` Thumbnail PNGs, `.srt` tracks, `metadata.json`, and validated `licenses.json`) without bypassing any mandatory human approval checkpoint or creating throwaway test videos.

## Required Pre-Flight Context
Before drafting anything, load and obey:
1. `studio_config.json` (plus any ad-hoc per-run language or compute override requested in chat — never mutate `studio_config.json`).
2. Matching `.agents/rules/` files (`anti-ai-visual-bar.md`, genre rule, `audio-and-captions-bar.md`, `monetization-and-licenses.md`).
3. Series `story_bible.json` and `location_bible.json` (for serialized shows) plus `assets/assets_index.json` (to reuse approved assets and flag only genuinely new props/characters/locations).
4. Episode `pipeline_state.json` (if resuming an in-progress episode).

## Resumable Outcome Flow

### 1. Checkpoint 1 — Readable Markdown Production Script (HARD STOP)
- Output a human-readable Markdown Production Script (never raw JSON) covering:
  - Episode header (category, series/season/ep, resolved language, caption burn-in rule, lip-sync mode, target duration).
  - For serialized episodes (`S01E02+`), a concise ~15s `"Previously on..."` recap built from `buildPreviouslyOnContext()`.
  - Scene-by-scene dialogue and beats tagged with `[EMOTION]`, `[VISUAL GAG]` / camera framing, `[SFX]`, `[BGM]`, and proposed `[SHORT #1..#3 START/END]` highlight windows (30–60s each).
  - Explicit list of reused assets vs any genuinely new assets needed.
- Update `pipeline_state.json` to `"checkpoint1_script_pending"` and **STOP** for user edits and explicit approval.

### 2. Asset Gate (Dark Romance / 2.5D Only)
- If new Dark Romance characters or locations are needed, invoke the `forge-character` or `forge-location` workflow for **Checkpoint 2 (Contact Sheet PNG)** approval before generating episode audio/scenes.
- Only `"approved"` expressions and lighting variants may enter `scene.json`.

### 3. Audio, Lip-Sync, Captions & Mastering
- Honor `voice_routing` in `studio_config.json` and Character Bible `voice_lock` entries. Reject all banned models and `Kokoro-82M`.
- Before pushing ANY Kaggle GPU job, check the quota guard (`.cache/cloud/kaggle_quota.json`). **If current or projected weekly usage is `>= 80%`, STOP and ask the user: Google Colab (`colab_fallback`) or Local compute (`local`)?** Never auto-fallback silently.
- Synthesize/cache only uncached lines (`@animation-studio/audio`), ingest cloud outputs if used, run Rhubarb lip-sync (or skip cleanly when `lip_sync_mode` is `"motion_comic_cuts"`), master to `-14 LUFS` with BGM ducking, and generate `.srt` + `captions.pages.json` honoring resolved `burn_captions_16x9` / `burn_captions_9x16`.
- Advance `pipeline_state.json` to `"audio_ready"`.

### 4. Scene Compile & Anti-Template Gate
- Compile `scene.json` with monotonic gapless shots, real on-disk assets, and native `9:16` Shorts reframe strategies (`active_speaker`, `vertical_split_screen`, `dramatic_pan`).
- Run `npm run verify:scene -- <path/to/scene.json>` and fix every reported issue before previewing (enforces >= 3 camera shifts/min, Checkpoint 2 approvals, caption flags, and `licenses.json` safety).
- Advance `pipeline_state.json` to `"scene_verified"`.

### 5. Checkpoint 3 — Interactive Remotion Studio Preview (HARD STOP)
- Launch `npm run studio` for visual inspection of pacing, framing, lip-sync, caption visibility, and audio mix.
- Update `pipeline_state.json` to `"checkpoint3_preview_pending"` and **STOP** for explicit user approval.

### 6. Final Render & Series Memory Update
- Only after Checkpoint 3 approval, run `npm run render:episode -- <path/to/scene.json>` (add `--vaapi` only if Fedora VA-API is healthy and requested).
- Confirm outputs include `16:9` MP4, native `9:16` Shorts, `3` Thumbnail PNGs, `.srt` tracks, `metadata.json`, and validated commercial-safe `licenses.json`.
- Update `pipeline_state.json` to `"rendered"` and persist episode summary, reveals, and cliffhanger into `story_bible.json` (plus run `npm run sync:assets` if new reusable assets were approved).

## Invariants
- Never skip Checkpoint 1, Dark Romance Checkpoint 2, or Checkpoint 3.
- Never render throwaway/dummy MP4s.
- Keep `shows/` strictly limited to real user episodes and series.
