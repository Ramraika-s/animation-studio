---
trigger: model_decision
description: Apply when writing, storyboarding, designing SVG puppets/props, timing cuts/SFX, or reviewing episodes and Shorts in the comedy category (Zero Survival Skills / rg_bucket_comic style pack). Do NOT apply to history or dark_romance episodes.
---

# Comedy Quality Bar (`rg_bucket_comic`)

Comedy episodes (`9–13 min`, `540–780s`, ~1,450–2,100 spoken words, standalone or episodic) and `2–4` native Shorts (`30–60s`) for **Zero Survival Skills** (`@zero_survivalskills`) deliver punchy, high-retention indie-sketch comedy.

## Brand & Format Anchors (`studio_config.json`)
- **Default Language & Captions:** `hinglish` default (`en`/`hi` supported via override); burned captions stay **OFF** in both `16:9` and `9:16` across all languages (`.srt` exported).
- **Packaging & Brand:** Share `brand_profile` across languages (`Bangers` display, `Fredoka` body, `Baloo 2` Devanagari, `#9E3E3F` / `#221D1D` / `#EFE3E3`), `8s` cold open -> `2s` intro sting, `mid_video_cta: none`, `10s` outro end screen, watermark `9:16`-only (`top_left`, `0.3` opacity).

## Visual & Comedic Craft Outcomes
- **Expressive Ink & Line-Boil:** Bold, slightly irregular ink outlines with subtle controlled line-boil accents against clean, uncluttered backdrops.
- **Big Silhouette Reactions:** Prioritize exaggerated reaction poses, smear/impact frames, sweat drops, shocked punch-ins, and bold eyebrow/mouth swaps over subtle realistic motion.
- **Audio-First Punchline Timing:** Cut and pose to voice cadence. Land reveals, zoom punch-ins, and `assets/audio/sfx/comedy/` cues (whooshes, boings, record scratches, typing, crickets) on the exact beat—never late.
- **Multi-Act Escalation & Mid-Rolls:** Structure episodes as `8s` cold open -> `2s` intro sting -> **4–6 escalating comedic acts/setpieces** with callback gags, cutaway visuals, and natural 1-second act breathers around ~3–4 min and ~7–8 min (clean YouTube mid-roll breaks) -> sharp button payoff -> `10s` outro end screen, so long-form comedy never drags or repeats visual beats.
- **Unrestricted Settings:** Settings/premises are completely unrestricted—global, fictional, surreal, sci-fi, historical parody, or everyday life anywhere. Never force India; only dialogue stays natural Hinglish (unless overridden).
- **Unfiltered Comedic Edge:** Sharper Hinglish roasting, dark comedy, cynical/absurd premises, and savage punchlines are encouraged. Zero preachy moral lessons or wholesome wrap-ups unless played purely for ironic subversion.
- **Monetization-Smart Profanity:** Keep the first `15s` clean of hard profanity; after ~1 min / mid-episode, do not sanitize natural Hinglish/English slang or profanity where the beat earns it (captions stay OFF).
- **Deadpan Holds & Rhythm:** Hook within 5 seconds, layer secondary sight gags and ironic background details, use purposeful silent stare holds followed by snap-cuts, and land callbacks cleanly.
- **Rhubarb Lip-Sync:** Drive spoken dialogue with crisp `rhubarb_mouth_flaps` (`--recognizer phonetic` for `hi`/`hinglish`, `pocketSphinx` for `en`).

## Rejection Signals
Literal line-by-line illustration with no sight gags, repetitive beats across acts, late SFX, sluggish fades, burned subtitles enabled, forced India-only settings, preachy moral wrap-ups, sanitized punchlines, or hard profanity in the first `15s`.
