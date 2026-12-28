---
trigger: model_decision
description: Apply ONLY when working on the comedy category (Zero Survival Skills / rg_bucket_comic style pack) for scripting, cartoon characters, gag props, comedic timing, thumbnails, or episode/Short review. Do NOT load for history or dark_romance.
---

# Comedy Quality Bar — Zero Survival Skills (`rg_bucket_comic`)

**Scope:** `comedy` ONLY. Deliver punchy, high-retention indie-sketch cartoon comedy (`9–13 min`, `540–780s`, `~1,450–2,100` spoken words, standalone or episodic; 4–6 escalating acts/setpieces) and `2–4` standalone `9:16` Shorts (`30–60s`) for **Zero Survival Skills** (`@zero_survivalskills`). Obey `studio_config.json`: `hinglish` default (`en`/`hi` via override), burned captions **OFF** in both `16:9` and `9:16` across all languages (`.srt` exported), and shared `brand_profile` (`Bangers` display, `Fredoka` body, `Baloo 2` Devanagari, `#9E3E3F`/`#221D1D`/`#EFE3E3`, `8s` cold open -> `2s` intro sting, `mid_video_cta: none`, `10s` outro end screen, watermark `9:16`-only `top_left` `0.3` opacity).

## Target Outcomes
- **Expressive Ink, Line-Boil & Big Silhouettes:** Bold, slightly irregular ink outlines with controlled `12 fps` line-boil accents against clean, uncluttered backdrops. Prioritize exaggerated reaction poses, smear/impact frames, sweat drops, shocked punch-ins, bold eyebrow/mouth swaps, and crisp `rhubarb_mouth_flaps` (`--recognizer phonetic` for `hi`/`hinglish`, `pocketSphinx` for `en`) strictly on speaking characters.
- **Audio-First Punchline Timing & Gag Props:** Hook within `0–5s`, cut and pose to vocal cadence, layer secondary sight gags and ironic background details, use purposeful silent deadpan stare holds followed by snap-cuts, and land reveals, whip-pans, and **`assets/audio/sfx/comedy/`** cues (whooshes, boings, record scratches, typing, crickets, slams) + **`comedy_upbeat` / `awkward_tension` / `chaos_panic`** BGM on the exact beat—never late.
- **Multi-Act Escalation & Mid-Rolls:** Structure `8s` cold open -> `2s` intro sting -> **4–6 escalating comedic acts/setpieces** with callback gags, cutaway visual punchlines, and natural `1s` act breathers around `~3–4 min` and `~7–8 min` (clean YouTube mid-rolls) -> sharp button payoff -> `10s` outro end screen, never repeating visual beats.
- **Unrestricted Settings & Unfiltered Comedic Edge:** Settings/premises are completely unrestricted—global, fictional, surreal, sci-fi, historical parody, or everyday life anywhere (never force India; only dialogue stays natural Hinglish unless overridden). Encourage sharp Hinglish roasting, dark comedy, cynical/absurd premises, and savage punchlines with zero preachy moral lessons or wholesome wrap-ups unless played purely for ironic subversion.
- **Monetization-Smart Profanity:** Keep the first `15s` clean of hard profanity; after `~1 min` / mid-episode, do not sanitize natural Hinglish/English slang or profanity where the beat earns it (captions stay OFF).
- **Scroll-Stopping Thumbnails (`3–5` Words):** Exaggerated cartoon expression + gag prop + clamped `3–5` word hook.

## Hard Never-Dos
- **NEVER** ship stiff, static talking-head stretches—no `16:9` shot held statically past **`5.0s`** or `9:16` segment past **`3.5s`** without pose/expression change, gag prop, cutaway punch-in, or camera move.
- **NEVER** settle for literal line-by-line illustration with no sight gags, repetitive beats across acts, late SFX, or sluggish fades.
- **NEVER** ship solid-color background voids, empty thumbnail frames, or overflowing/full-title thumbnail text.
- **NEVER** enable burned-in captions for `comedy` (`burn_captions_16x9: false`, `burn_captions_9x16: false` across all languages).
- **NEVER** sanitize punchlines into preachy moral wrap-ups, force India-only settings, or put hard profanity in the first `15s`.
- **NEVER** load `history` or `dark_romance` rules/skills while producing a `comedy` episode.
