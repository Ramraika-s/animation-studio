---
name: produce-episode
description: "[Scope: shared] Guides end-to-end production of a commercial-safe YouTube 16:9 episode or standalone skit with native 9:16 Shorts, thumbnails, SRT subtitles, metadata, and licenses.json. Use when the user asks to write, script, plan, resume, preview, or render an episode, skit, chapter, or Short from an idea or rough script. Do NOT use for standalone assets/audio/ indexing, forging an isolated Dark Romance character/location sheet without an episode request, or adding a brand-new genre category."
---

# Produce Episode Skill (`Scope: shared`)

Deliver a publishable, commercial-safe `16:9` episode, `2–4` scroll-stopping standalone `9:16` Shorts (`30–60s`), `3` high-CTR Thumbnail PNGs, `.srt` tracks, `metadata.json`, and validated `licenses.json`. Choose the strongest engineering and creative approach at every stage while satisfying every target outcome, human approval gate, and hard never-do.

## Strict Context Scoping (Load ONLY Active Genre)
1. Read `studio_config.json` (honor ad-hoc per-run language or compute overrides without mutating it).
2. Load **ONLY** the single active genre's quality bar (`history-quality-bar.md` OR `comedy-quality-bar.md` OR `dark-romance-quality-bar.md`) plus shared rules (`anti-ai-visual-bar.md`, `shorts-quality-bar.md`, `audio-and-captions-bar.md`, `monetization-and-licenses.md`). **NEVER** load the other two genres' rules or skills.
3. Load `forge-character` / `forge-location` **ONLY** when the active genre is `dark_romance`.
4. Read `assets/assets_index.json`, `assets/audio/audio_library.json` (reuse the ready BGM/SFX library before considering Cloud Audio Forge), and (for serialized/resumed shows) `story_bible.json`, `location_bible.json`, and `pipeline_state.json`.

## Target Outcomes & Resumable Gates (`pipeline_state.json`)
Track stage transitions via `transitionPipelineStage(...)` (`packages/core/src/pipeline/state.ts`):
- **Checkpoint 1 — Production Script (`idea` -> `checkpoint1_script_pending`, HARD STOP):** Deliver a clean Markdown script (see [checkpoint1-script-template.md](./references/checkpoint1-script-template.md)) hitting category runtime & word-count targets (**`comedy`:** `9–13 min` / `540–780s`, `~1,450–2,100` words, 4–6 acts; **`history`:** `10–15 min` / `600–900s`, `~1,600–2,400` words, 4–6 chapters; **`dark_romance`:** `9–12 min` / `540–720s`, `~1,250–1,800` words incl. pauses, 3–4 acts), unrestricted settings, natural **1-second mid-roll breathers** (`~3–4 min` & `~7–8 min`, never mid-sentence), monetization-smart profanity (first `15s` clean; raw dialogue after opening minute), and `2–4` punchy `30–60s` Shorts (`0–2s` hook + crisp payoff; bespoke Short cuts or pickup lines allowed). Stop for user approval before TTS or `scene.json`.
- **Checkpoint 2 — Asset Contact Sheets (`checkpoint1_approved` -> `checkpoint2_assets_pending`, HARD STOP, `dark_romance` only):** Forge and approve every new Character & Location Bible via `forge-character` / `forge-location`. Only `"approved"` slots may enter `scene.json`.
- **Audio, Lip-Sync & Captions (`checkpoint2_approved` / `checkpoint1_approved` -> `audio_ready`):**
  - Synthesize uncached dialogue via `voice_routing` / `voice_lock` (Kaggle T4 x 2 default `5400s` cutoff, CUDA-13 / `float16` + `libcublas.so.12` guard, on-disk auto-resume). Check `.cache/cloud/kaggle_quota.json`; if current or projected weekly usage is `>= 80%`, **STOP and ask the user** (`colab_fallback` vs `local`).
  - Batch Rhubarb lip-sync in parallel via `generateLipSyncBatch(...)` (skip for `motion_comic_cuts`), driving episode-absolute `timeMs` strictly on speaking on-screen characters.
  - Master to `-14 LUFS` / `-1.0 dBTP` with clean BGM ducking, emit `.srt`, and lock `captions.pages.json` strictly to canonical script spelling (`alignScriptWordsToAsrTimings`, display-only profanity stylization, honoring `studio_config.json` burn-in flags).
- **Scene Verification & Visual QA (`audio_ready` -> `scene_verified` -> `checkpoint3_preview_pending`, HARD STOP):**
  - Compile gapless, monotonic `scene.json` (`>= 3–5` framing shifts/min, `<= 5.0s` static ceiling in `16:9`, `<= 3.5s` in `9:16`, native `9:16` Shorts strategies `active_speaker` / `vertical_split_screen` / `dramatic_pan`, clamped `3–5` word thumbnail hooks with real hero art).
  - Pass `npm run verify:scene -- <scene.json>` AND `npm run qa:visual -- <scene.json>` (inspecting `16:9` frames, **all Shorts at start/25%/50%/75%/end**, all 3 thumbnails, and automated blank/low-variance checks). Present `qa_contact_sheet.png` + `npm run studio` preview for Checkpoint 3 approval.
- **Final Export (`checkpoint3_preview_pending` -> `rendered`):** Only after Checkpoint 3 approval, run `npm run render:episode -- <scene.json> [--out <dir>] [--vaapi]` (defaulting to `--vaapi` on Fedora when `/dev/dri/renderD128` is available, with clean `libx264` fallback), verify outputs (`16:9` MP4, `2–4` native `9:16` Shorts, `3` Thumbnail PNGs, `.srt`, `metadata.json`, validated `licenses.json`), persist episode summary/reveals/cliffhanger to `story_bible.json` if serialized, and run `npm run sync:assets` if new assets were approved.

## Hard Never-Dos
- **NEVER** bypass Checkpoints 1, 2 (Dark Romance), or 3, or export full `.mp4` files before passing `verify:scene` + `qa:visual` contact-sheet review.
- **NEVER** render throwaway/speculative `.mp4` files or place test junk inside `shows/` (keep real episodes under `shows/<category>/series/<series_id>/season_XX/ep_XX/` or standalone paths).
- **NEVER** run sequential Rhubarb loops across large episodes, use stale `1800s` Kaggle cutoffs, or silently auto-fallback past Kaggle's 80% quota guard.
- **NEVER** ship blank/empty-background stretches, static holds past `5.0s` (`16:9`) / `3.5s` (`9:16`), overflowing full-title thumbnail text, Whisper-hallucinated caption typos, or unallowlisted licenses/banned models.
- **NEVER** load unrelated genres' rules or skills into context.
