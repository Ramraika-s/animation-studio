---
trigger: model_decision
description: Apply for Zero Survival Skills (comedy-studio / snappy_flat_toon) scripting, visual grammar, character/location generation, series structure, thumbnails, and episode/Short QA.
---

# Zero Survival Skills Quality Bar (v3)

- **Format:** 20–25 minute multi-episode `16:9` series mode (`4–12` episodes/season, `4–8` chapters/episode) plus `3–6` native `9:16` Shorts (`30–120s`).
- **Visual Grammar:** Bold flat-cartoon cast, `emotion_stage` backdrops, `POOF!` smoke-cloud pose/expression swaps, `12 fps` line-boil, squash/stretch, head-bob speaking cadence synced to `faster-whisper` intervals, and `1.2–2.5s` `deadpan_hold` punchlines.
- **Hero Cast & Key Props:** Generate via Antigravity `Nano Banana 3` as native RGBA transparent PNGs. Persist `prompts.json` first, cap concurrency at **3**, fail-fast & resume on `429`, and pass every PNG through `npm run normalize:assets` (`1000px` height, feet/base anchored at `y=1000`, true alpha, zero border clipping).
- **Bulk Scenes:** Generate on Free Kaggle `GPU T4 x2` via Private Dataset `shivamramraika/animagine-xl-4-weights` (`cagliostrolab/animagine-xl-4.0`, `CreativeML-Open-RAIL++-M`): `EulerAncestralDiscreteScheduler` (`Euler a`), `28` steps, `guidance_scale=5.0`, `1344x768` (`16:9`) / `768x1344` (`9:16`), tag-ordered prompt + official quality/negative tags.
- **Languages:** Default `hinglish`, supporting `en` / `hi` / `hinglish`.
