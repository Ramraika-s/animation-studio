---
trigger: model_decision
description: Apply for Midnight Alibi (dark-romance-studio / noir_manhwa_cinema) scripting, visual grammar, character/location generation, series structure, thumbnails, and episode/Short QA.
---

# Midnight Alibi Quality Bar (v3)

- **Format:** 20–25 minute multi-episode `16:9` series mode (`4–12` episodes/season, `4–8` chapters/episode) plus `3–6` native `9:16` Shorts (`30–120s`).
- **Visual Grammar:** 3-plane parallax webtoon cinema, `continuity_state` locks across consecutive same-location shots, rain/dust atmosphere, speaker spotlighting, gentle expression swaps & speaking cadence lift, and `tension_hold <= 7.5s` with active motion.
- **Hero Cast & Key Props:** Generate via Antigravity `Nano Banana 3` as native RGBA transparent PNGs. Persist `prompts.json` first, cap concurrency at **3**, fail-fast & resume on `429`, and pass every PNG through `npm run normalize:assets` (`1000px` height, feet/base anchored at `y=1000`, true alpha, zero border clipping).
- **Bulk Scenes:** Generate on Free Kaggle `GPU T4 x2` via Private Dataset `shivamramraika/animagine-xl-4-weights` (`cagliostrolab/animagine-xl-4.0`, `CreativeML-Open-RAIL++-M`): `EulerAncestralDiscreteScheduler` (`Euler a`), `28` steps, `guidance_scale=5.0`, `1344x768` (`16:9`) / `768x1344` (`9:16`), tag-ordered prompt + official quality/negative tags.
- **Languages:** Default `en`, supporting `en` / `hi` / `hinglish`.
