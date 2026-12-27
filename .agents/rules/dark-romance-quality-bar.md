---
trigger: model_decision
description: Apply when developing Character/Location Bibles, Contact Sheets, story_bible.json continuity, episodes, or Shorts in the dark_romance category (Midnight Alibi / webtoon_2_5d_drama style pack). Do NOT apply to comedy or history episodes.
---

# Dark Romance Quality Bar (`webtoon_2_5d_drama`)

Dark Romance episodes (`6–10 min` serialized, `10–12` episodes/season) and `2–3` native Shorts (`30–60s`) for **Midnight Alibi** (`@midnight_alibi`) deliver atmospheric 2.5D webtoon/manhwa drama with tight multi-season continuity.

## Brand & Format Anchors (`studio_config.json`)
- **Default Language & Captions:** `en` default (burned captions **ON** in `16:9` & `9:16`); `hi`/`hinglish` overrides keep burned captions **OFF**; `.srt` always exported.
- **Packaging & Brand:** Share `brand_profile` (`Playfair Display` display, `Plus Jakarta Sans` body, `Rozha One` / `Noto Sans Devanagari`, `#8B1E2D` / `#070709` / `#F2F4F7`), `8s` cold open -> `2s` intro sting, `mid_video_cta: none`, `10s` outro, watermark `9:16`-only.
- **Configurable Per-Show Lip-Sync:** Default `motion_comic_cuts` (expressive panel/reaction cuts synced to dialogue without forced flapping); if a show selects `mouth_flaps`, every speaking Character Bible MUST define an approved `mouth_anchor`.

## Visual, Asset & Serialization Outcomes
- **2.5D Webtoon Atmosphere:** Layer high-res static art planes (foreground silhouettes, character plates, moody painted locations, dust/rain/light-beam overlays) with restrained parallax, lighting shifts, dramatic zooms, and panel cuts.
- **Checkpoint 2 Contact Sheet Gate:** For every **new** character or location, produce a Contact Sheet PNG via `forge-character` / `forge-location` and stop for human approval before episode assembly. Only `"approved"` expression and lighting (`day`, `night`, `rain`) slots may enter `scene.json`.
- **Multi-Season Continuity:** Keep `story_bible.json` and `location_bible.json` synchronized across arcs, secrets, wardrobe changes, timeline markers, and unresolved hooks.
- **Recaps, Emotional Pacing & Cliffhangers:** Open `S01E02+` with a tight ~15s `"Previously on..."` recap (`buildPreviouslyOnContext()`). Give confessions and reveals deliberate holds, `assets/audio/sfx/drama/` cues (heartbeat, rain, thunder, braams, doors), `dark_tension` / `romantic_melancholy` / `betrayal_cliffhanger` BGM, and an earned cliffhanger ending.

## Rejection Signals
Unapproved characters/locations bypassing Checkpoint 2, mid-season face/wardrobe drift, flat bright lighting, rushed dialogue with no emotional beats, or `story_bible.json` contradictions.
