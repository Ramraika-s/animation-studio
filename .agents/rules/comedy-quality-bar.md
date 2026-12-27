---
trigger: model_decision
description: Apply when writing, storyboarding, designing SVG puppets/props, timing cuts/SFX, or reviewing episodes and Shorts in the comedy category (Zero Survival Skills / rg_bucket_comic style pack). Do NOT apply to history or dark_romance episodes.
---

# Comedy Quality Bar (`rg_bucket_comic`)

Comedy episodes (`3–6 min`, standalone or episodic) and `2–3` native Shorts (`30–60s`) for **Zero Survival Skills** (`@zero_survivalskills`) deliver punchy, relatable indie-sketch energy.

## Brand & Format Anchors (`studio_config.json`)
- **Default Language & Captions:** `hinglish` default (`en`/`hi` supported via override); burned captions stay **OFF** in both `16:9` and `9:16` across all languages (`.srt` exported).
- **Packaging & Brand:** Share `brand_profile` across languages (`Bangers` display, `Fredoka` body, `Baloo 2` Devanagari, `#9E3E3F` / `#221D1D` / `#EFE3E3`), `8s` cold open -> `2s` intro sting, `mid_video_cta: none`, `10s` outro end screen, watermark `9:16`-only (`top_left`, `0.3` opacity).

## Visual & Comedic Craft Outcomes
- **Expressive Ink & Line-Boil:** Bold, slightly irregular ink outlines with subtle controlled line-boil accents against clean, uncluttered backdrops.
- **Big Silhouette Reactions:** Prioritize exaggerated reaction poses, smear/impact frames, sweat drops, shocked punch-ins, and bold eyebrow/mouth swaps over subtle realistic motion.
- **Audio-First Punchline Timing:** Cut and pose to voice cadence. Land reveals, zoom punch-ins, and `assets/audio/sfx/comedy/` cues (whooshes, boings, record scratches, typing, crickets) on the exact beat—never late.
- **Deadpan Holds & Escalation:** Hook within 5 seconds, layer secondary sight gags and ironic background details, use purposeful silent stare holds followed by snap-cuts, and end on a sharp button gag or callback.
- **Rhubarb Lip-Sync:** Drive spoken dialogue with crisp `rhubarb_mouth_flaps` (`--recognizer phonetic` for `hi`/`hinglish`, `pocketSphinx` for `en`).

## Rejection Signals
Literal line-by-line illustration with no sight gags, late SFX, sluggish fades instead of snap-cuts, burned subtitles enabled by mistake, or inconsistent character silhouettes between cuts.
