# Animation Studio — Workspace Charter

## North Star
Build a 100% free, commercial-safe, multi-genre 2D animation studio producing monetizable, hand-crafted-feeling YouTube episodes (`16:9`) and Shorts (`9:16`) across launch genres (`comedy`, `history`, `dark_romance`) and future user-added categories.

Primary target workstation: Fedora Linux 45, AMD Ryzen 7 8840HS, 32 GB RAM, Radeon 780M iGPU, Wayland. Keep local workflows lightweight; offload heavy generation only through quota-guarded free cloud workers (`kaggle` <= 80% weekly GPU quota). When Kaggle weekly GPU usage exceeds 80% (`on_quota_exceeded: "prompt_user"`), **STOP and ask the user** whether to proceed via **Google Colab (`colab_fallback`)** or **Local laptop compute (`local`)**, and strictly follow their choice.

## Single Source of Truth: `studio_config.json`
- Read and obey `studio_config.json` (validated via `studio_config.schema.json` and `npm run verify:config`) before **any** creative, audio, caption, lip-sync, format, brand, or compute decision.
- Never hardcode FPS, loudness, caption burn-in flags, lip-sync modes, voice models (`voice_routing`), or active languages when `studio_config.json` defines them.
- Each category has exactly one default `active_language` (`en`, `hi`, or `hinglish`). Honor ad-hoc per-run language or compute overrides via CLI/chat without mutating `studio_config.json`.
- Share each category's `brand_profile` across all languages for that category.

## Mandatory Human Approval Checkpoints
Do not bypass or batch past these gates without explicit human sign-off:
1. **Checkpoint 1 — Production Script:** Deliver a readable Markdown Production Script (scenes, dialogue, visual gags/framing, audio cues, pacing) and get approval *before* generating JSON timelines or synthesizing audio.
2. **Checkpoint 2 — Asset Contact Sheet (Dark Romance):** For every new Dark Romance character or location, present a Contact Sheet PNG from static Character/Location Bibles and get approval *before* generating full episode assets.
3. **Checkpoint 3 — Interactive Preview:** Present the Remotion Studio preview for pacing, framing, lip-sync, captions, and mix sign-off *before* running final video exports.

## Core Studio Invariants
- **No Throwaway Videos:** Never build throwaway test videos or speculative renders to "see if it works." Validate schemas, scripts, contact sheets, and interactive previews instead.
- **Commercial-Safety First:** `strict_commercial_licenses` is permanently `true`. Every episode must ship with a validated `licenses.json` containing only commercial-safe licenses (`Apache-2.0`, `MIT`, `CC0-1.0`, `Public-Domain`, `YouTube-Audio-Library`, `Original-Work`). Never use banned non-commercial/research-only models (`XTTS-v2`, `MMS-TTS`, `Dia2`, `VibeVoice`, `Fish Audio S2-Pro`, `FLUX.2 Klein 9B`, `edge-tts`) for published output.
- **Human-Crafted Visual Standard:** Deterministic modular assets, intentional animation cadence, frequent framing shifts, and native `9:16` Shorts re-composition—never generic AI video morphing or blind center-crops.
- **Clean Monorepo Layout:** Keep episodic content under `shows/<category>/series/<series_id>/season_XX/ep_XX/` (or standalone category paths) and reusable assets under `assets/`. Never commit rendered video/audio binaries or credentials.

## Outcome-Driven Rules Index (`.agents/rules/`)
Load the relevant rule(s) when working on matching tasks:
- `.agents/rules/anti-ai-visual-bar.md` — Visual craft standards preventing the "AI-generated" look, cadence, camera variety, and native 9:16 Shorts framing.
- `.agents/rules/comedy-quality-bar.md` — RG Bucket List expressive ink/line-boil style, timing, deadpan holds, and visual gag density.
- `.agents/rules/history-quality-bar.md` — OverSimplified chunky vector clarity, animated SVG maps, historical props, and comedic-informative contrast.
- `.agents/rules/dark-romance-quality-bar.md` — 2.5D webtoon/manhwa atmosphere, Character/Location Bibles, Contact Sheet gate, continuity, and cliffhangers.
- `.agents/rules/audio-and-captions-bar.md` — `-14 LUFS` mastering, BGM ducking, config-driven caption/SRT rules, and commercial-safe TTS stack.
- `.agents/rules/monetization-and-licenses.md` — YouTube monetization safety, mandatory `licenses.json`, allowlisted licenses, and banned model list.

## Studio Skills Index (`.agents/skills/`) & Health Check
- `produce-episode` — Idea → Checkpoint 1 script → quota-guarded audio → `verify:scene` → Checkpoint 3 preview → render & `story_bible.json` update.
- `forge-character` / `forge-location` — Dark Romance 2.5D Character & Location Bibles, Contact Sheet PNG Checkpoint 2, and surgical slot regen.
- `sync-audio-library` — Non-destructive `npm run sync:audio`, optional CC0 Freesound fetch, and `npm run sync:assets`.
- `add-category` — Scaffold new genres via `npm run add:category`. Run `npm run doctor` anytime for pre-flight health checks.
