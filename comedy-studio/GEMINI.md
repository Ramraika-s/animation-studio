# Zero Survival Skills — comedy-studio (Zero-Touch v3 Charter)

Standalone, 100% free ($0), commercial-safe 2D YouTube studio for **Zero Survival Skills** (`@zero_survivalskills`, style pack `snappy_flat_toon`, default language `hinglish`, supports `en` / `hi` / `hinglish`).

## Production Format & Series Mode
- **Default format:** **20–25 minute multi-episode `16:9` series mode** (`4–12` episodes per season, `4–8` chapters per episode), built from a coherent Series Bible.
- **Per-episode outputs:** `16:9` master MP4, `3–6` native `9:16` Shorts (`30–120s` max), word-level master + rebased per-Short `.srt` subtitles (zero burned-in captions by default), `3` thumbnail PNGs, `metadata.json`, and validated `licenses.json`.

## Free ($0) Compute Split & Model Stack
- **Antigravity IDE (agent + `Nano Banana 3`):** Research, Series Bible, scripts/beats, and **Hero Cast + Key Props** as native RGBA transparent PNGs. Always persist `prompts.json` before generation, cap concurrency at **3 max**, and fail-fast with clean resume on `429`.
- **Zero-Touch Free Kaggle `GPU T4 x2` API:** Auth via `KAGGLE_API_TOKEN` (`KGAT_...`) or `~/.kaggle/kaggle.json`. Zero manual stop gates or interactive pauses.
  - **10-minute queue stall watchdog (`packages/cloud/src/kaggle/runner.ts`):** cancels & resubmits any kernel stuck in `queued` > `600_000` ms (configurable via `studio_config.json`), preserving the 80% weekly GPU quota guard.
  - **Bulk scenes:** `cagliostrolab/animagine-xl-4.0` (`CreativeML-Open-RAIL++-M`) from Private Kaggle Dataset `shivamramraika/animagine-xl-4-weights` -> `/kaggle/input/animagine-xl-4-weights` (`EulerAncestralDiscreteScheduler` (`Euler a`), `28` steps, `guidance_scale=5.0`, `1344x768` (`16:9`) / `768x1344` (`9:16`), tag-ordered prompt + official quality/negative tags).
  - **TTS (`en`):** `openbmb/VoxCPM2` (`Apache-2.0`) from `shivamramraika/voxcpm2-weights` -> `/kaggle/input/voxcpm2-weights`.
  - **TTS (`hi`/`hinglish`):** `maya-research/maya2-native` (`Apache-2.0` + 1-line `CC-BY-4.0` Kyutai Mimi attribution) from `shivamramraika/maya2-native-weights` -> `/kaggle/input/maya2-native-weights`.
  - **Audio Forge fallback (on-demand only):** `MOSS-SoundEffect-v2.0` (`Apache-2.0`) + `ACE-Step 1.5` (`MIT`) triggered ONLY when `assets/audio/audio_library.json` lacks a matching track.
- **Local Fedora Workstation:** `faster-whisper` (MIT) word-level alignment & `.srt`, Canonical Alpha-BBox Auto-Normalizer (`1000px` height, feet/base at `y=1000`), Remotion `4.0.551` chapter-by-chapter render, FFmpeg `-14 LUFS` / `-1.0 dBTP` loudness stitch, and Clean-Export scrubbing.

## Craft & Visual Standards
- Bold flat-cartoon cast, `emotion_stage` backdrops, `POOF!` smoke-cloud pose/expression swaps, `12 fps` line-boil, squash/stretch, head-bob speaking cadence synced to `faster-whisper` intervals, and `1.2–2.5s` `deadpan_hold` punchlines.
- Zero brittle mouth overlays: talking animation uses clean pose/expression swaps, `POOF!` smoke clouds, and `12 fps` head-bob/squash-stretch synced to `faster-whisper` speech intervals.
- Strict commercial license allowlist: `Apache-2.0`, `MIT`, `CC0-1.0`, `Public-Domain`, `YouTube-Audio-Library`, `Original-Work`, `Royalty-Free-Commercial`, `SIL-OFL-1.1`, `CC-BY-4.0`, `CreativeML-Open-RAIL++-M`.
- Keep `remotion` / `@remotion/*` strictly pinned to `4.0.551`.
- Never commit `.wav`, `.mp4`, `.env`, `models/`, or secrets.

## Key Commands
| Command | Purpose |
|---|---|
| `npm run doctor` | Verify runtimes, FFmpeg, Remotion pin, Kaggle auth, configs, rules, and Python workers |
| `npm run verify:config` / `npm run generate:schema` | Validate `studio_config.json` / sync `studio_config.schema.json` |
| `npm run normalize:assets -- <file|dir>` | Normalize hero RGBA PNGs to `1000px` height, base `y=1000` |
| `npm run sync:audio` / `npm run sync:assets` | Refresh audio & asset indexes |
| `npm run library:search` / `npm run library:ingest` | Search reusable assets / ingest & scrub bundles |
| `npm run verify:scene -- <scene.json>` | Strict v3 scene verification (timeline, safe-zones, contrast, physics, licenses) |
| `npm run qa:visual -- <scene.json>` | QA Contact Sheet (`16:9`, 5-point Shorts, 3-frame strips, 3 thumbs) |
| `npm run studio` / `npm run render:episode -- <scene.json>` | Preview / render `16:9`, `9:16` Shorts, `.srt`, thumbs & metadata |
| `npm run verify:exports -- <renders-dir>` | Clean-Export leak check on PNG/WAV/MP4 |
| `npm run build && npm run typecheck && npm test` | Build, typecheck, and test all 4 packages |
