# comedy-studio — Zero Survival Skills (v3)

Standalone zero-touch 2D YouTube animation studio for **Zero Survival Skills** (`@zero_survivalskills`).

- **Style Pack:** `snappy_flat_toon`
- **Default Language:** `hinglish` (supports `en` / `hi` / `hinglish`)
- **Format:** 20–25 min multi-episode `16:9` Series Mode + native `9:16` Shorts (`30–120s`) + word-level `.srt` + 3 thumbnails
- **Bulk Scene Model:** `cagliostrolab/animagine-xl-4.0` (`CreativeML-Open-RAIL++-M`) via Private Kaggle Dataset `shivamramraika/animagine-xl-4-weights`
- **TTS Models:** `openbmb/VoxCPM2` (`en`) + `maya-research/maya2-native` (`hi`/`hinglish`) via Private Kaggle Datasets
- **Alignment & Subtitles:** Local `faster-whisper` (MIT)
- **Hero Cast & Props:** Antigravity `Nano Banana 3` (max 3 concurrent, `prompts.json` + `429` resume) -> Canonical Alpha-BBox Auto-Normalizer (`1000px`, base `y=1000`)

## Quick Start
```bash
npm install
npm run verify:config
npm run build && npm run typecheck && npm test
npm run doctor
```

Copy `.env.example` to `.env` and set `KAGGLE_API_TOKEN` (`KGAT_...`) and `KAGGLE_USERNAME`.
