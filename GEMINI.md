# Animation Studio — Workspace Charter

## Mission & Workstation
Produce 100% free, commercial-safe, human-crafted 2D YouTube episodes (`16:9`) and native Shorts (`9:16`) across `comedy`, `history`, `dark_romance`, and future user-added categories.

Target workstation: Fedora Linux (AMD Ryzen 7 8840HS, 32 GB RAM, Radeon 780M iGPU, Wayland). Keep local steps lightweight; offload heavy synthesis/image generation to quota-guarded free cloud GPUs (`kaggle` `<= 80%` weekly GPU quota). When Kaggle weekly GPU usage reaches `>= 80%` (`on_quota_exceeded: "prompt_user"`), **STOP and ask the user** to choose **Google Colab (`colab_fallback`)** or **Local compute (`local`)**—never auto-fallback silently.

## Single Source of Truth: `studio_config.json`
- Read and obey `studio_config.json` (validated via `npm run verify:config`) before any creative, voice, audio, caption, lip-sync, format, brand, or compute decision.
- Never hardcode FPS (`24` master / `12` character cadence), loudness (`-14 LUFS`), caption burn-in flags, lip-sync modes, `voice_routing`, or `active_language` when `studio_config.json` defines them.
- Each category has one default `active_language` (`en`, `hi`, or `hinglish`). Honor ad-hoc per-run language or compute overrides without mutating `studio_config.json`, and share each category's `brand_profile` across all languages.

## Mandatory Human Approval Checkpoints (Hard Stops)
Never bypass or batch past these gates without explicit user sign-off:
1. **Checkpoint 1 — Production Script:** Deliver a readable Markdown script (scenes, dialogue, visual gags/framing, audio cues, Shorts windows) and get approval before compiling `scene.json` or synthesizing audio.
2. **Checkpoint 2 — Asset Contact Sheet (Dark Romance):** Present a Contact Sheet PNG for every new Dark Romance character or location Bible and get approval before generating full episode visuals.
3. **Checkpoint 3 — Interactive Preview:** Present the Remotion Studio preview (`npm run studio`) for pacing, framing, lip-sync, captions, and mix sign-off before final video export.

## Core Studio Invariants
- **No Throwaway Videos:** Never render speculative or dummy `.mp4` files. Validate schemas, scripts, contact sheets, `verify:scene`, and interactive previews instead.
- **Commercial-Safety First:** `strict_commercial_licenses` is permanently `true`. Every episode must ship a validated `licenses.json` using only allowlisted licenses (`Apache-2.0`, `MIT`, `CC0-1.0`, `Public-Domain`, `YouTube-Audio-Library`, `Original-Work`, `Royalty-Free-Commercial`, `Indic-Open-Model-1.0`, `SIL-OFL-1.1`). Never use banned or non-commercial models (`XTTS-v2`, `MMS-TTS`, `Dia2`, `VibeVoice`, `Fish Audio S2-Pro`, `FLUX.2 Klein 9B`, `edge-tts`, `bria-rmbg`, `Kokoro-82M`).
- **Canonical Audio Library:** Reusable broadcast-ready BGM (9 moods) and SFX (`comedy`, `history`, `drama`, `general`) live in `assets/audio/` (indexed in `assets/audio/audio_library.json`, certificates in `assets/audio/_licenses/`). Keep `.wav` binaries gitignored while tracking `audio_library.json`, `*.meta.json`, and `_licenses/`.
- **Clean Monorepo:** Keep real episodes under `shows/<category>/series/<series_id>/season_XX/ep_XX/` (or standalone paths) and shared assets under `assets/`. Never commit video/audio binaries or credentials.

## Key Commands
| Command | Purpose |
|---|---|
| `npm run doctor` | Full pre-flight health, config, rule/skill budget, and tool check |
| `npm run verify:config` / `npm run generate:schema` | Validate `studio_config.json` / sync `studio_config.schema.json` |
| `npm run sync:audio -- --default-license Royalty-Free-Commercial` | Probe and non-destructively index `assets/audio/` |
| `npm run sync:assets` | Refresh `assets/assets_index.json` (shared, audio, approved bibles) |
| `npm run verify:scene -- <scene.json>` | Enforce framing shifts, Checkpoint 2 approvals, captions & licenses |
| `npm run studio` / `npm run render:episode -- <scene.json>` | Checkpoint 3 preview / final 16:9 + 9:16 + thumbnails export |
| `npm run add:category -- <id>` | Scaffold a new genre category, rule, and Remotion style pack stub |
| `npm run build && npm run typecheck && npm test` | Build all 4 packages, typecheck, and run the test suite |

## Rules & Skills Index
- **Rules (`.agents/rules/`):** `anti-ai-visual-bar.md`, `comedy-quality-bar.md`, `history-quality-bar.md`, `dark-romance-quality-bar.md`, `audio-and-captions-bar.md`, `monetization-and-licenses.md`.
- **Skills (`.agents/skills/`):** `produce-episode`, `forge-character`, `forge-location`, `sync-audio-library`, `add-category`.
