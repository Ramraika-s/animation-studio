# Animation Studio — Workspace Charter

Produce 100% free, commercial-safe, human-crafted 2D YouTube episodes (`16:9`) and native Shorts (`9:16`) across `comedy`, `history`, `dark_romance`, and user-added categories. Every rule and skill defines **Target Outcomes + Hard Never-Dos**—use the best technical and creative approach to achieve the outcome without breaking invariants.

## Universal Studio Invariants
- **Single Source of Truth (`studio_config.json`):** Validate with `npm run verify:config` and obey `studio_config.json` for FPS (`24`/`12`), `-14 LUFS`, caption burn-in flags, lip-sync mode, `voice_routing`, `brand_profile` (shared across all languages), and `active_language`. Honor per-run overrides without mutating `studio_config.json`.
- **Commercial-Safety First:** `strict_commercial_licenses: true`. Every episode must ship a validated `licenses.json` using ONLY the 9 allowlisted licenses (`Apache-2.0`, `MIT`, `CC0-1.0`, `Public-Domain`, `YouTube-Audio-Library`, `Original-Work`, `Royalty-Free-Commercial`, `Indic-Open-Model-1.0`, `SIL-OFL-1.1`). Never use banned models (`XTTS-v2`, `MMS-TTS`, `Dia2`, `VibeVoice`, `Fish Audio S2-Pro`, `FLUX.2 Klein 9B`, `edge-tts`, `bria-rmbg`, `Kokoro-82M`).
- **Audio, Anti-Sanitization & Caption Defaults:** Master to `-14 LUFS` / `-1.0 dBTP`. Keep the first `15s` clean of hard profanity; after the opening minute, never sanitize natural profanity/tone where voice or source earns it (`script.md` stays raw for TTS; profanity stylization is display-only on burned captions). Lock captions and `.srt` strictly to canonical script spelling (Whisper is for timing only), batch Rhubarb in parallel (`generateLipSyncBatch`), drive episode-absolute lip-sync strictly on speaking on-screen characters, and place natural `1s` mid-roll breathers around `~3–4 min` and `~7–8 min` on `16:9` episodes.
- **Workstation & Cloud GPU Guard:** Fedora Linux (Ryzen 7 8840HS / 32 GB RAM / Radeon 780M iGPU, Wayland). Keep local steps lightweight; offload heavy TTS/image jobs to Kaggle T4 x 2 (`5400s` default cutoff, CUDA-13 / `float16` + `libcublas.so.12` guard, on-disk auto-resume). At `>= 80%` weekly Kaggle GPU usage (`on_quota_exceeded: "prompt_user"`), **STOP and ask the user** to choose `colab_fallback` or `local`—never auto-fallback silently.
- **Canonical Audio Library & Clean Monorepo:** Reusable BGM (9 moods) and SFX (`comedy`, `history`, `drama`, `general`) live in `assets/audio/` (`audio_library.json`, certificates in `assets/audio/_licenses/`). Keep real episodes under `shows/<category>/series/<series_id>/season_XX/ep_XX/` (or standalone paths) and shared assets under `assets/`. Never commit `.wav`/`.mp4` binaries or credentials.
- **Mandatory Human Gates (Hard Stops):**
  1. **Checkpoint 1 — Production Script:** Readable Markdown script approved before compiling `scene.json` or running TTS.
  2. **Checkpoint 2 — Asset Contact Sheet (Dark Romance):** Approved Contact Sheet PNG for every new character/location Bible before episode visuals.
  3. **Checkpoint 3 — Visual QA Contact Sheet & Preview:** Run `npm run verify:scene` + `npm run qa:visual` (inspecting `16:9`, **all 4 Shorts at start/25%/50%/75%/end**, thumbnails, and automated blank/low-variance checks) + `npm run studio` and get explicit approval **before** any full MP4 export. Never render throwaway `.mp4` files.

## Strict Single-Genre Loading & Routing Table
When working on `history`, `comedy`, or `dark_romance`, load **ONLY** that single active genre's quality bar and scoped skills—**NEVER** load the other two genres' rules or skills into context.

| Active Genre | Load ONLY This Genre Rule | Scoped Genre Skills | Shared Rules (Load Only When Relevant) |
|---|---|---|---|
| `history` | `.agents/rules/history-quality-bar.md` | *(none)* | `anti-ai-visual-bar.md`, `shorts-quality-bar.md`, `audio-and-captions-bar.md`, `monetization-and-licenses.md` |
| `comedy` | `.agents/rules/comedy-quality-bar.md` | *(none)* | `anti-ai-visual-bar.md`, `shorts-quality-bar.md`, `audio-and-captions-bar.md`, `monetization-and-licenses.md` |
| `dark_romance` | `.agents/rules/dark-romance-quality-bar.md` | `forge-character`, `forge-location` | `anti-ai-visual-bar.md`, `shorts-quality-bar.md`, `audio-and-captions-bar.md`, `monetization-and-licenses.md` |

- **Shared Skills (load only when task matches):** `produce-episode` (episode/Short production), `sync-audio-library` (BGM/SFX library indexing), `add-category` (scaffolding a new genre).

## Key Commands
| Command | Purpose |
|---|---|
| `npm run doctor` | Full pre-flight health, config, rule/skill budget, and tool check |
| `npm run verify:config` / `npm run generate:schema` | Validate `studio_config.json` / sync `studio_config.schema.json` |
| `npm run sync:audio -- --default-license Royalty-Free-Commercial` | Probe and non-destructively index `assets/audio/` |
| `npm run sync:assets` | Refresh `assets/assets_index.json` (shared, audio, approved bibles) |
| `npm run verify:scene -- <scene.json>` | Enforce framing variety, static-hold ceilings, zero gaps/blanks, Checkpoint 2 & licenses |
| `npm run qa:visual -- <scene.json>` | Render Visual QA Contact Sheet (`16:9`, all Shorts 5-point grid, thumbnails) + blank/variance gate |
| `npm run studio` / `npm run render:episode -- <scene.json>` | Checkpoint 3 preview / gated final `16:9` + `9:16` + thumbnails export |
| `npm run add:category -- <id>` | Scaffold a new genre category, rule, and Remotion style pack stub |
| `npm run build && npm run typecheck && npm test` | Build all 4 packages, typecheck, and run the test suite |
