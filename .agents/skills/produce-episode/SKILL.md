---
name: produce-episode
description: Guides end-to-end production of a commercial-safe YouTube 16:9 episode or standalone skit with native 9:16 Shorts, thumbnails, SRT subtitles, metadata, and licenses.json. Use when the user asks to write, script, plan, resume, preview, or render an episode, skit, chapter, or Short from an idea or rough script. Do NOT use for standalone assets/audio/ indexing, forging an isolated Dark Romance character/location sheet without an episode request, or adding a brand-new genre category.
---

# Produce Episode Skill

## Pre-Flight Context
Load before writing or executing anything:
1. `studio_config.json` (honor ad-hoc per-run language/compute overrides without mutating it).
2. Relevant `.agents/rules/` (`anti-ai-visual-bar.md`, matching genre rule, `audio-and-captions-bar.md`, `monetization-and-licenses.md`).
3. `assets/assets_index.json` + `assets/audio/audio_library.json` (reuse the ready BGM/SFX library before considering Cloud Audio Forge).
4. For serialized shows: `story_bible.json`, `location_bible.json`, and existing `pipeline_state.json` (if resuming).

## Resumable State Machine (`pipeline_state.json`)
Track stage transitions via `transitionPipelineStage(...)` (`packages/core/src/pipeline/state.ts`):

| Stage | Action & Hard Gate |
|---|---|
| `idea` -> `checkpoint1_script_pending` | Deliver readable Markdown Production Script using [checkpoint1-script-template.md](./references/checkpoint1-script-template.md). **HARD STOP** for user edits/approval. |
| `checkpoint1_approved` -> `checkpoint2_assets_pending` | *(Dark Romance / 2.5D with new cast/locations only)* Run `forge-character` / `forge-location` for Contact Sheet PNG approval. **HARD STOP**. |
| `checkpoint2_approved` *(or `checkpoint1_approved` for vector)* -> `audio_ready` | Synthesize uncached dialogue via `voice_routing` / `voice_lock`, run Rhubarb lip-sync (skip for `motion_comic_cuts`), master `-14 LUFS` with BGM ducking, emit `.srt` + `captions.pages.json`. |
| `audio_ready` -> `scene_verified` | Compile gapless monotonic `scene.json` with native `9:16` Shorts strategies (`active_speaker`, `vertical_split_screen`, `dramatic_pan`) and pass `npm run verify:scene -- <scene.json>`. |
| `scene_verified` -> `checkpoint3_preview_pending` | Launch `npm run studio` for pacing, framing, lip-sync, caption, and mix sign-off. **HARD STOP**. |
| `checkpoint3_preview_pending` -> `rendered` | Run `npm run render:episode -- <scene.json> [--out <dir>] [--vaapi]`, persist episode summary/reveals/cliffhanger to `story_bible.json`, and run `npm run sync:assets` if new assets were approved. |

## Non-Negotiable Safeguards
- **Kaggle 80% Quota Guard:** Before pushing any Kaggle GPU job, check `.cache/cloud/kaggle_quota.json`. If current or projected weekly usage is `>= 80%`, **STOP and ask the user**: Google Colab (`colab_fallback`) or Local compute (`local`)? Never auto-fallback silently.
- **No Throwaway Renders:** Never export speculative `.mp4` test videos; validate with `verify:scene` and `npm run studio`.
- **Clean `shows/` Scope:** Keep `shows/` strictly for real user episodes and series bibles.

## Verification Checklist
- [ ] All mandatory human checkpoints explicitly approved (1, 2 if Dark Romance, 3).
- [ ] `npm run verify:scene -- <path/to/scene.json>` exits `0` (`>= 3` framing shifts/min, approved assets, valid caption flags & `licenses.json`).
- [ ] Final export produces `16:9` MP4, `2–3` native `9:16` Shorts, `3` Thumbnail PNGs, `.srt` tracks, `metadata.json`, and validated `licenses.json`.
