---
name: forge-location
description: Generate bulk Midnight Alibi 16:9 / 9:16 location scenes and backgrounds on Free Kaggle T4 x2 using Private Dataset shivamramraika/animagine-xl-4-weights.
---

# Forge Location (dark-romance-studio v3)

1. Attach Private Kaggle Dataset `shivamramraika/animagine-xl-4-weights` -> `/kaggle/input/animagine-xl-4-weights` in `dataset_sources`.
2. Run `packages/cloud/python/kaggle_forge_worker.py` across `cuda:0` + `cuda:1` (`cagliostrolab/animagine-xl-4.0`, `CreativeML-Open-RAIL++-M`): `EulerAncestralDiscreteScheduler` (`Euler a`), `28` steps, `guidance_scale=5.0`, `1344x768` (`16:9`) / `768x1344` (`9:16`), tag-ordered prompt + official quality/negative tags.
3. Use `runKaggleJob` with zero-touch API auth (`KAGGLE_API_TOKEN` or `~/.kaggle/kaggle.json`) and the 10-minute queue stall watchdog.
4. Raw-pixel scrub all output PNGs and register approved locations in `assets/library/dark_romance/locations/`.
