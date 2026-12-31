# Animation Studio

A 100% free, commercial-safe, multi-genre 2D animation studio monorepo for producing monetizable YouTube long-form episodes (`16:9`) and native vertical Shorts (`9:16`) using Remotion, FFmpeg, Rhubarb Lip Sync, and quota-guarded open-license voice/image/audio pipelines.

## Launch Channels & Categories

Configured in `studio_config.json` (single source of truth):

| Category | Channel | Style Pack | Default Language | Long-Form | Captions Burn-In |
|---|---|---|---|---|---|
| `comedy` | **Zero Survival Skills** (`@zero_survivalskills`) | `snappy_flat_toon` | `hinglish` | 9–13 min | Off (`en`/`hi`/`hinglish`; `.srt` exported) |
| `history` | **Buried Timeline** (`@buriedtimeline_zero`) | `parchment_doodle_atlas` | `en` | 10–15 min | Off (`en`/`hi`/`hinglish`; `.srt` exported) |
| `dark_romance` | **Midnight Alibi** (`@midnight_alibi`) | `noir_manhwa_cinema` | `en` | 9–12 min (10–12 ep/season) | Off (`en`/`hi`/`hinglish`; `.srt` exported) |

New categories can be scaffolded in minutes via `npm run add:category`.

## Architecture

```text
animation-studio/
├── studio_config.json          # Single source of truth (validated by studio_config.schema.json)
├── GEMINI.md                   # Always-on agent workspace charter
├── .agents/
│   ├── rules/                  # On-demand model_decision quality & license bars
│   └── skills/                 # Modular workflow skills + progressive references/
├── packages/
│   ├── core/                   # Config schema, license ledger, story/pipeline state, assets sync, doctor
│   ├── audio/                  # TTS routing/caching, Rhubarb lip-sync, audio library sync, -14 LUFS mastering, captions
│   ├── cloud/                  # Kaggle 80% quota guard, Colab fallback, 2.5D Character/Location & Audio Forge workers
│   └── renderer/               # Remotion style packs, anti-AI motion core, verify:scene, 16:9/9:16 render pipeline
├── assets/
│   ├── shared/                 # Channel branding, logos, stings
│   ├── audio/                  # Broadcast-ready 48 kHz WAV BGM (9 moods) & SFX (4 buckets) + .meta.json + _licenses/
│   └── assets_index.json       # Unified studio asset catalog
└── shows/                      # Real user episodes & serialized Character/Location/Story Bibles
```

## Prerequisites & Setup

- **Node.js** `>= 22.0.0` and **npm**
- **Python 3** (and optional `uv` for lazy local Python 3.12 TTS environment)
- **FFmpeg & FFprobe** with `loudnorm`, `sidechaincompress`, `ebur128`, `drawtext`, `overlay`, `xstack`
- **Rhubarb Lip Sync** (MIT) configured via `RHUBARB_PATH` in `.env` or on `PATH`
- **Optional Local / Cloud Credentials** in `.env` (never committed): `HF_TOKEN`, `KAGGLE_API_TOKEN` + `KAGGLE_USERNAME`, `LLAMA_SERVER_PATH`, `FREESOUND_API_KEY`

Install dependencies and run a full pre-flight check:

```bash
npm install
npm run build
npm run doctor
```

## Core Commands

| Command | Description |
|---|---|
| `npm run doctor` | Verify runtimes, builds, FFmpeg/VA-API, Remotion browser, config, rules/skills, and cloud/local tools |
| `npm run verify:config` | Validate `studio_config.json` against Zod schema |
| `npm run generate:schema` | Regenerate `studio_config.schema.json` after schema edits |
| `npm run sync:audio -- --default-license Royalty-Free-Commercial` | Probe and non-destructively index `assets/audio/` into `assets/audio/audio_library.json` |
| `npm run sync:assets` | Refresh `assets/assets_index.json` (shared assets, audio summary, approved bibles) |
| `npm run verify:scene -- <path/to/scene.json>` | Run strict v2 physics (`d3.geoContains`), WCAG `4.5:1`, ceilings, continuity, `world_tag`, Checkpoint 2, and license checks |
| `npm run qa:visual -- <path/to/scene.json>` | Generate QA Contact Sheet (`16:9`, 5-point Shorts, 3-frame strips, 3 thumbs) + optional local `llama-server` VLM |
| `npm run studio` | Launch interactive Remotion Studio for Checkpoint 3 preview |
| `npm run render:episode -- <path/to/scene.json> [--out <dir>] [--vaapi] [--burn-captions]` | Export 16:9 MP4, native 9:16 Shorts (`<= 120s`), 3 thumbnails, rebased SRTs, metadata, and `licenses.json` |
| `npm run verify:exports -- <renders-dir>` | Clean-Export leak check (C2PA, PNG text/EXIF, `Made with Remotion`, `Lavf`/`Lavc`, x264 SEI) |
| `npm run add:category -- <id> [--style <pack>] [--lang en\|hi\|hinglish] [--name "<Name>"] [--dry-run]` | Scaffold a new genre category, rule file, and Remotion style pack stub |
| `npm run build && npm run typecheck && npm test` | Build all packages, run TypeScript checks, and execute the full test suite |

## Hybrid Cloud & Local Compute Split

- **Free Kaggle `GPU T4 x2`:** Voice/TTS synthesis & voice auditions (`VoxCPM2`, `Maya 2 Native`, `Indic Parler-TTS`, `Dia 1.6B`). Always requires explicit **GUI-vs-API user approval** before any push (never auto-pushed via API).
- **Colab Pro (pure native `bf16` — `L4` + High-RAM OFF small batches; `A100` + High-RAM OFF full episodes):** `BTIMELINE2D.` Asset Forge (`FLUX.2-klein-base-4B` + `Ep 08` LoRA: Option A whole-scene flat-stage bases @ `0.85–0.90` + room-locked `--ci` beats @ `0.80` primary ~75%; reusable cutouts/busts @ `0.95` & backdrops/props/solid bottom barriers @ `0.75` ~25%), LoRA training, and Layer 4 video clips (`FLF2V`/`I2V`). Do not run `musubi-tuner` `FLUX.2-klein` `bf16` on Tesla T4 GPUs.
- **Local Fedora Workstation:** `rembg` background removal, Clean-Export scrubbing, `>= 15%` Alpha Edge-Clip Detector, anchor calibration, `d3-geo` Atlas, `verify:scene`, `qa:visual` + local `llama-server` (`Qwen3.5-4B-UD-Q8_K_XL.gguf`), and Remotion MP4 rendering.

## Human-in-the-Loop Checkpoints

1. **Checkpoint 1 — Production Script:** Approve a readable Markdown script before compiling scenes or synthesizing audio.
2. **Checkpoint 2 — Universal Asset Contact Sheet (All 3 Genres):** Pass `>= 15%` Alpha Edge-Clip pre-flight + approve Contact Sheet PNGs for new raster/video assets before episode visual assembly.
3. **Checkpoint 3 — Visual QA & Interactive Preview:** Pass `verify:scene` + `qa:visual` and inspect in Remotion Studio before final MP4 export, then run `verify:exports`.

## Commercial & Monetization Safety

- `strict_commercial_licenses` is permanently `true`.
- Only allowlisted commercial-safe licenses are permitted (`Apache-2.0`, `MIT`, `CC0-1.0`, `Public-Domain`, `YouTube-Audio-Library`, `Original-Work`, `Royalty-Free-Commercial`, `Indic-Open-Model-1.0`, `SIL-OFL-1.1`, `CC-BY-4.0` w/ attribution).
- Locked voices: `VoxCPM2` (`history`/`dark_romance`), `Maya 2 Native` (`comedy` HI/Hinglish with 1-line `CC-BY-4.0` Mimi credit), `Orpheus 3B` local/EN backup, `Indic Parler-TTS` backup (`qwen3_tts` removed from default routing).
- Non-commercial, watermarked, or retired models (`XTTS-v2`, `MMS-TTS`, `Dia2`, `VibeVoice`, `Fish Audio S2-Pro`, `Voxtral`, `Higgs TTS 3`, `FLUX.2 Klein 9B`, `edge-tts`, `bria-rmbg`, `Chatterbox`, `Kokoro-82M`) are hard-blocked by schema validation and `npm run doctor`.
- Heavy media binaries (`*.wav`, `*.mp4`, etc.) stay gitignored while `assets/audio/audio_library.json`, `*.meta.json` sidecars, and `assets/audio/_licenses/` remain version-controlled for auditability.

## Build Status

- **Phases 1–5:** **Complete & signed off** (`verify:config`, Clean-Export scrubber + `verify:exports`, sharded asset library + calibrated Alpha Edge-Clip + `library:search`/`library:ingest` with `scenes/` & `panels/` separation, locked TTS/SRT pipeline, `d3-geo` Atlas, `verify:scene`, `qa:visual` + local `llama-server` critic `9/10`, **Phase 5 *Buried Timeline* Visual & Motion Engine v2** with Option A whole-scene flat-stage + `--ci` beat workflow locked into `forge_btimeline2d_colab.ipynb`).
- **Phases 6–7:** Ready to start (**Phase 6 *Zero Survival Skills* (`comedy`)** next; Phase 7 *Midnight Alibi* (`dark_romance`) queued).
