---
trigger: model_decision
description: Apply when developing bibles, Contact Sheets, episodes, Shorts, continuity, or pacing in the dark_romance category (webtoon_2_5d_drama style pack).
---

# Dark Romance Quality Bar (`webtoon_2_5d_drama`)

Dark Romance episodes (`6–10 min` serialized, `10–12` episodes per season) and their `2–3` Shorts (`30–60s`) deliver cinematic 2.5D webtoon/manhwa motion-comic drama with moody atmosphere and tight multi-season continuity.

## Visual & Asset Outcomes
- **2.5D Webtoon Atmosphere:** Layer high-resolution static art planes (foreground silhouettes, character plates, moody painted backgrounds, dust/rain/light-beam overlays) with restrained parallax, lighting shifts, dramatic zooms, and crisp panel-style cuts.
- **Hybrid Static AI Bibles + Checkpoint 2 Gate:** Maintain reusable Character and Location Bibles per series. Before generating full episode visuals for any **new** character or location, produce a Contact Sheet PNG and stop for explicit human approval: Character sheets prove identity consistency (angles, expressions, wardrobe), and Location sheets cover key lighting/weather states (`day`, `night`, `rain`).
- **Configurable Per-Show Lip-Sync:** Honor each show's selected lip-sync mode under `studio_config.json`'s `configurable_per_show` setting—either `mouth_flaps` (clean subtle mouth swaps) or `motion_comic_cuts` (expressive panel/reaction cuts synced to dialogue without forced flapping).
- **Series Brand Consistency:** Use the shared `dark_romance` `brand_profile` palette, typography, watermark, and stings across all languages.

## Serialization & Continuity Outcomes
- **Multi-Season `story_bible.json`:** Track character arcs, relationships, secrets, timeline markers, wardrobe changes, and unresolved hooks across episodes and seasons so details never contradict prior releases.
- **Auto "Previously on..." Recaps:** Open episodes after Episode 1 with a tight, atmospheric recap drawing only on established plot beats relevant to the current episode.
- **Emotional Pacing & Tension:** Give confessions, betrayals, and reveals deliberate holds, subtle breath/heartbeat sound cues, eye close-ups, and strong contrast between quiet intimacy and dramatic turns.
- **Earned Cliffhangers:** Close each episode on a sharp emotional reveal, reversal, or unanswered question that pulls viewers into the next episode.

## Rejection Signals
Unapproved characters/locations bypassing the Contact Sheet gate, changing faces/outfits mid-season, flat bright lighting lacking mood, robotic rushed dialogue with zero emotional pauses, or contradicting `story_bible.json`.
