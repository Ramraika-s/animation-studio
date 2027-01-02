---
trigger: model_decision
description: Apply for Buried Timeline (history-studio / parchment_doodle_atlas) scripting, visual grammar, character/location generation, series structure, thumbnails, and episode/Short QA.
---

# Buried Timeline Quality Bar (v3)

- **Format:** 20–25 minute multi-episode `16:9` series mode (`4–12` episodes/season, `4–8` chapters/episode) plus `3–6` native `9:16` Shorts (`30–120s`).
- **Visual Grammar:** Flag-face/crest faction chibis, copy-paste soldier clone formations, chibis on flat political maps, CSS rack-focus blur, static-room + single-prop comedy beats, `POOF!` smoke-cloud swaps, wide-canvas camera pans, 2x2 comic quad montages, persistent top-left era mini-map HUD, and modern UI parody gags.
- **Hero Cast & Key Props:** Generate via Antigravity `Nano Banana 3` as native RGBA transparent PNGs. Persist `prompts.json` first, cap concurrency at **3**, fail-fast & resume on `429`, and pass every PNG through `npm run normalize:assets` (`1000px` height, feet/base anchored at `y=1000`, true alpha, zero border clipping).
- **Bulk Scenes:** Generate on Free Kaggle `GPU T4 x2` via Private Dataset `shivamramraika/z-image-turbo-weights` (`Tongyi-MAI/Z-Image-Turbo`, `Apache-2.0`): `num_inference_steps=9`, `guidance_scale=0.0`, no negative prompt, detailed natural-language prose prompts (flat-ink parchment / editorial storybook).
- **Languages:** Default `en`, supporting `en` / `hi` / `hinglish`.
