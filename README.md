# Animation Studio

A 100% free, commercial-safe, multi-genre 2D animation studio monorepo for producing monetizable YouTube long-form episodes (`16:9`) and native vertical Shorts (`9:16`) using Remotion, FFmpeg, Rhubarb Lip Sync, and quota-guarded open-license voice/image/audio pipelines.

## Launch Channels & Categories

Configured in `studio_config.json` (single source of truth):

| Category | Channel | Style Pack | Default Language | Long-Form | Captions Burn-In |
|---|---|---|---|---|---|
| `comedy` | **Zero Survival Skills** (`@zero_survivalskills`) | `snappy_flat_toon` | `hinglish` | 9–13 min | Off (`en`/`hi`/`hinglish`; `.srt` exported) |
| `history` | **Buried Timeline** (`@buriedtimeline_zero`) | `parchment_doodle_atlas` | `en` | 10–15 min | On (`en`), Off (`hi`/`hinglish`) |
| `dark_romance` | **Midnight Alibi** (`@midnight_alibi`) | `noir_manhwa_cinema` | `en` | 9–12 min (10–12 ep/season) | On (`en`), Off (`hi`/`hinglish`) |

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
| `npm run verify:scene -- <path/to/scene.json>` | Run anti-template, framing-variety, Checkpoint 2, caption, and license checks |
| `npm run studio` | Launch interactive Remotion Studio for Checkpoint 3 preview |
| `npm run render:episode -- <path/to/scene.json> [--out <dir>] [--vaapi]` | Export 16:9 MP4, native 9:16 Shorts, 3 thumbnails, SRTs, metadata, and `licenses.json` |
| `npm run add:category -- <id> [--style <pack>] [--lang en\|hi\|hinglish] [--name "<Name>"] [--dry-run]` | Scaffold a new genre category, rule file, and Remotion style pack stub |
| `npm run build && npm run typecheck && npm test` | Build all packages, run TypeScript checks, and execute the full test suite |

## Human-in-the-Loop Checkpoints

1. **Checkpoint 1 — Production Script:** Approve a readable Markdown script before compiling scenes or synthesizing audio.
2. **Checkpoint 2 — Asset Contact Sheet (Dark Romance):** Approve Contact Sheet PNGs for new Character and Location Bibles before episode visual assembly.
3. **Checkpoint 3 — Interactive Preview:** Inspect pacing, framing, lip-sync, captions, and `-14 LUFS` mix in Remotion Studio before final export.

## Commercial & Monetization Safety

- `strict_commercial_licenses` is permanently `true`.
- Only allowlisted commercial-safe licenses are permitted (`Apache-2.0`, `MIT`, `CC0-1.0`, `Public-Domain`, `YouTube-Audio-Library`, `Original-Work`, `Royalty-Free-Commercial`, `Indic-Open-Model-1.0`, `SIL-OFL-1.1`).
- Non-commercial or research-only models (`XTTS-v2`, `MMS-TTS`, `Dia2`, `VibeVoice`, `Fish Audio S2-Pro`, `FLUX.2 Klein 9B`, `edge-tts`, `bria-rmbg`, `Kokoro-82M`) are hard-blocked by schema validation and `npm run doctor`.
- Heavy media binaries (`*.wav`, `*.mp4`, etc.) stay gitignored while `assets/audio/audio_library.json`, `*.meta.json` sidecars, and `assets/audio/_licenses/` remain version-controlled for auditability.
