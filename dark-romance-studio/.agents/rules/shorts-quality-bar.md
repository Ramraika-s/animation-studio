---
trigger: model_decision
description: Apply when planning, scripting, reframing, verifying, or exporting native 9:16 Shorts in dark-romance-studio.
---

# Shorts Quality Bar (dark-romance-studio v3)

- Generate `3–6` native `9:16` Shorts per episode (`30–120s` hard max).
- Keep all characters, HUD badges, and callouts strictly inside the YouTube Shorts safe zone.
- Export rebased per-Short `.srt` files starting at `00:00:00,000`.
- Default `burn_captions_9x16: false`. Skip intro sting, mid-video CTA, and end screen on `9:16`.
- Inspect all Shorts at 5 exact points (`START`, `25%`, `50%`, `75%`, `END`) via `npm run qa:visual`.
