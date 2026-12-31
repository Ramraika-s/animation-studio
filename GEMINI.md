# Animation Studio — Workspace Charter (Engine v2)

Produce 100% free, commercial-safe, human-crafted 2D YouTube episodes (`16:9`) and native Shorts (`9:16`, up to `2:00` max) across `comedy`, `history`, `dark_romance`, and custom categories. **Clean-Break v2:** Legacy `ep01` and `.cache/` are wiped; enforce strict v2 standards with zero legacy v1 exceptions. Every rule sets **Target Outcomes, Craft Standards, and Hard Never-Dos**—choose the best technical and creative approach to hit each outcome without breaking invariants.

## Universal Studio Invariants
- **Single Source of Truth (`studio_config.json`) & Pinned Stack:** Validate with `npm run verify:config`; obey `studio_config.json` for FPS (`24`/`12`), `-14 LUFS`, `burn_captions_*`, lip-sync, `voice_routing`, `brand_profile` (shared across all languages), and `active_language`. Keep all `remotion`/`@remotion/*` packages pinned strictly to **`4.0.551`**. Honor non-mutating CLI overrides (`--burn-captions`, language, compute).
- **Commercial-Safety & Locked Voice Architecture:** `strict_commercial_licenses: true`. Ship validated `licenses.json` using ONLY the 10 allowlisted licenses (`Apache-2.0`, `MIT`, `CC0-1.0`, `Public-Domain`, `YouTube-Audio-Library`, `Original-Work`, `Royalty-Free-Commercial`, `Indic-Open-Model-1.0`, `SIL-OFL-1.1`, `CC-BY-4.0` w/ attribution). Hard-ban `XTTS-v2`, `MMS-TTS`, `Dia2`, `VibeVoice`, `Fish Audio S2-Pro`, `Voxtral`, `Higgs TTS 3`, `FLUX.2 Klein 9B`, `edge-tts`, `bria-rmbg`, `Kokoro-82M`, and `Chatterbox`. Locked voices: **`VoxCPM2`** (`history`/`dark_romance`), **`Maya 2 Native`** (`comedy` HI/Hinglish, 1-line `CC-BY-4.0` Mimi credit), `Orpheus 3B` local/backup, `Indic Parler-TTS` backup (`qwen3_tts` removed from default routing).
- **Zero Burned-In Captions, Anti-Sanitization & Clean-Export Hygiene:** Default `burn_captions_16x9: false`, `burn_captions_9x16: false` across all 3 channels; export script-locked master + **per-Short rebased `.srt`** (`00:00:00,000`, Romanized Hinglish for Comedy). Keep the first `15s` clean of hard profanity; after the opening minute, never sanitize raw spoken voice/slang where earned (`script.md` stays raw for TTS; display-only hard-profanity masking in `.srt`). Diegetic art text stays. Run Clean-Export scrubbing + `npm run verify:exports` on all `.png`/`.wav`/`.mp4` (strips PNG text/EXIF/`caBX`, audio tags, MP4 `Made with Remotion`/`comment`/`Lavf`/`Lavc`, and x264 SEI via `-bsf:v filter_units=remove_types=6`).
- **Soundstage & Shorts Ceiling:** Master `48 kHz` 3-layer soundstage to `-14 LUFS` / `-1.0 dBTP` (`1s` mid-rolls at `~3–4 min`/`~7–8 min`, J/L-cuts, acoustic perspectives, parallel Rhubarb `generateLipSyncBatch`, episode-absolute `timeMs` on speaking characters). Shorts default `45–58s`, max **`120s` (`2:00`)**, plus `shorts_only` mode.
- **Workstation, Local VLM & Hybrid Cloud Split:** Fedora Linux (Ryzen 7 8840HS / 32 GB RAM / Radeon 780M, Wayland) runs `rembg`, Clean-Export scrubbing, Edge-Clip QA (`0` clipped border px, `>= 3%` hard / `< 10%` advisory), and Remotion render. Local VLM QA uses **ONLY `llama.cpp/build/bin/llama-server`** w/ `./models/Qwen3.5-4B-UD-Q8_K_XL.gguf` + `--mmproj ./models/mmproj-F16.gguf` (`--reasoning-budget 0`, on-demand, **zero Ollama**). **Kaggle `GPU T4 x2` = Voice/TTS & auditions only** (`1×` clock; shard batches on `cuda:0`+`cuda:1`; `5400s` cutoff; `>= 80%` quota -> **STOP**: `colab_fallback` vs `local`). **GUI-vs-API Checkpoint:** Before ANY Kaggle run, build `.ipynb` + bundle locally and **STOP to ask**: *"Kaggle Web GUI or Kaggle API?"* (**NEVER** auto-push). **Colab Pro (pure `bf16`, High-RAM OFF: `L4` small batches / `A100` full episodes) = Asset Forge (`FLUX.2-klein-base-4B` + `Ep 08`: Option A whole-scene `"Medium shot"` bases @ `0.90` + room-locked `--ci` beats @ `0.80` primary ~75%; reusable cutouts/busts @ `0.95`, backdrops/props/solid barriers @ `0.75` ~25%), LoRA training & Layer 4 video** (**NEVER** run `FLUX.2-klein` `bf16` on T4, paste cutouts onto dark 3D stone halls, use literal `"dark oval shadows"`, or chain `--ci` beat-to-beat).
- **Sharded Libraries, Search-Before-Forge & Clean Monorepo:** Reusable genre assets live strictly sorted in `assets/library/{history,comedy,dark_romance}/{characters,archetypes,props,vehicles,locations,fx,voices}/<asset_id>/` (`catalog_router.json`, `<= 25`/shard sorted by `asset_id`, `manifest.json` with anchors, `associated_sfx`, `world_tag`, `license`); **search the router before forging** (`searchLibraryAssets` / `npm run library:search`). Keep episode-only one-offs (`scenes/<scene_id>/`, full-scene `panels/*.png`, unchosen Stage 1 `candidates/`) out of the shared library (`shows/<category>/<episode_id>/{scenes,panels}/`). Audio lives in `assets/audio/`. Shows live in `shows/<category>/series/<series_id>/season_XX/ep_XX/` (plus `mini_stories/`, standalone). Never commit `.wav`/`.mp4`/`models/` or secrets.
- **Mandatory Human Gates:**
  1. **Checkpoint 1 — Script:** Ear-written Markdown script approved before TTS or `scene.json`.
  2. **Checkpoint 2 — Universal Asset Contact Sheet (ALL 3 Genres):** Every new raster/video asset passes `>= 15%` Alpha Edge-Clip pre-flight + Contact Sheet sign-off before entering `scene.json`.
  3. **Checkpoint 3 — Visual QA & Clean-Export:** Pass `verify:scene` + `qa:visual` (`16:9`, **all Shorts START/25%/50%/75%/END**, 3-frame motion strips, 3 thumbs, optional `llama-server` VLM critic) + `npm run studio` approval before MP4 export, then `verify:exports`. Never render throwaway `.mp4` files.

## Strict Single-Genre Loading & Routing Table
Load **ONLY** the active genre's quality bar and scoped skills—**NEVER** load the other two genres' rules into context.

| Active Genre | Load ONLY This Genre Rule | Scoped Forge Skills | Shared Rules (When Relevant) |
|---|---|---|---|
| `history` | `.agents/rules/history-quality-bar.md` | `forge-character` / `forge-location` *(when forging)* | `anti-ai-visual-bar.md`, `shorts-quality-bar.md`, `audio-and-captions-bar.md`, `monetization-and-licenses.md` |
| `comedy` | `.agents/rules/comedy-quality-bar.md` | `forge-character` / `forge-location` *(when forging)* | `anti-ai-visual-bar.md`, `shorts-quality-bar.md`, `audio-and-captions-bar.md`, `monetization-and-licenses.md` |
| `dark_romance` | `.agents/rules/dark-romance-quality-bar.md` | `forge-character`, `forge-location` | `anti-ai-visual-bar.md`, `shorts-quality-bar.md`, `audio-and-captions-bar.md`, `monetization-and-licenses.md` |

- **Shared Skills:** `produce-episode` (+ `references/v2-studio-tables.md`), `sync-audio-library`, `add-category`.

## Key Commands
| Command | Purpose |
|---|---|
| `npm run doctor` | Health, config, budgets (`< 10 KB` / `< 150 L` charter, `< 12 KB`/rule, `< 28k` tok), and tool check |
| `npm run verify:config` / `npm run generate:schema` | Validate `studio_config.json` / sync `studio_config.schema.json` |
| `npm run sync:audio -- --default-license Royalty-Free-Commercial` | Probe and non-destructively index `assets/audio/` |
| `npm run sync:assets` | Refresh `assets/assets_index.json` |
| `npm run library:search` / `npm run library:ingest` | Search reusable assets before forging / ingest & scrub Colab Forge bundles |
| `npm run verify:scene -- <scene.json>` | Strict v2 physics (`d3.geoContains`), WCAG `4.5:1`, ceilings, continuity, `world_tag`, Checkpoint 2 & licenses |
| `npm run qa:visual -- <scene.json>` | QA Contact Sheet (`16:9`, 5-point Shorts, 3-frame strips, thumbs) + optional `llama-server` VLM |
| `npm run studio` / `npm run render:episode -- <scene.json>` | Checkpoint 3 preview / gated `16:9` + `9:16` + rebased `.srt` + thumbs (`--burn-captions`, `--vaapi`) |
| `npm run verify:exports -- <renders-dir>` | Clean-Export leak check (C2PA, PNG text/EXIF, `Made with Remotion`, `Lavf`/`Lavc`, x264 SEI) |
| `npm run add:category -- <id>` | Scaffold new genre, `< 12 KB` rule, and Remotion style pack stub |
| `npm run build && npm run typecheck && npm test` | Build all 4 packages, typecheck, and run tests |
