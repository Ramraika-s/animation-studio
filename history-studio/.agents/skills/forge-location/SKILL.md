---
name: forge-location
description: Generate bulk Buried Timeline 16:9 / 9:16 location scenes and backgrounds on Free Kaggle T4 x2 using Private Dataset shivamramraika/z-image-turbo-weights.
---

# Forge Location (history-studio v3)

1. Attach Private Kaggle Dataset `shivamramraika/z-image-turbo-weights` -> `/kaggle/input/z-image-turbo-weights` in `dataset_sources`.
2. Run `packages/cloud/python/kaggle_forge_worker.py` across `cuda:0` + `cuda:1` (`Tongyi-MAI/Z-Image-Turbo`, `Apache-2.0`): `num_inference_steps=9`, `guidance_scale=0.0`, no negative prompt, detailed natural-language prose prompts (flat-ink parchment / editorial storybook).
3. Use `runKaggleJob` with zero-touch API auth (`KAGGLE_API_TOKEN` or `~/.kaggle/kaggle.json`) and the 10-minute queue stall watchdog.
4. Raw-pixel scrub all output PNGs and register approved locations in `assets/library/history/locations/`.
