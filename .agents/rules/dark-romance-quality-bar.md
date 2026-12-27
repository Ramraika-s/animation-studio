---
trigger: model_decision
description: Apply when developing Character/Location Bibles, Contact Sheets, story_bible.json continuity, episodes, or Shorts in the dark_romance category (Midnight Alibi / webtoon_2_5d_drama style pack). Do NOT apply to comedy or history episodes.
---

# Dark Romance Quality Bar (`webtoon_2_5d_drama`)

Dark Romance episodes (`9–12 min`, `540–720s`, ~1,250–1,800 words incl. pauses; `10–12` ep/season) and `2–4` native Shorts (`30–60s`) for **Midnight Alibi** (`@midnight_alibi`) deliver atmospheric 2.5D webtoon drama with tight continuity.

## Brand & Format Anchors (`studio_config.json`)
- **Language & Captions:** `en` default (burned captions **ON** in `16:9`/`9:16`); `hi`/`hinglish` **OFF**; `.srt` exported.
- **Packaging:** `brand_profile` (`Playfair Display` / `Plus Jakarta Sans`, `Rozha One` / `Noto Sans Devanagari`, `#8B1E2D`/`#070709`/`#F2F4F7`), `8s` cold open -> `2s` sting, `mid_video_cta: none`, `10s` outro, watermark `9:16`-only.
- **Lip-Sync:** Default `motion_comic_cuts`; `mouth_flaps` requires an approved `mouth_anchor` per speaking Character Bible.

## Anti-Sanitization Writing & Craft Outcomes
- **Unrestricted Worlds:** Do NOT lock stories to gothic/rainy noir—let the idea set era, world, and lighting (thumbnails/UI chrome still follow `studio_config.json`).
- **No Sanitization / Therapy-Speak:** Write visceral, unapologetic adult drama (*Haunting Adeline*-level psychological tension). Morally grey/black leads never self-correct into "healthy" partners, give preachy apologies, or use podcast therapy-speak.
- **Unrestricted Vocabulary & Tropes:** No bans beyond YouTube hard lines (no explicit nudity, graphic sexual assault, or graphic gore). Obsession, stalker/cat-and-mouse tension, possessiveness, blackmail/leverage, power imbalance, blurred lines, and raw language are fair game. Play heat via atmosphere, close-ups, breathy pacing, subtext, and fade-to-black cuts.
- **Monetization-Smart Profanity:** Keep the first `15s` clean of hard profanity; after the opening minute/mid-episode, use profanity naturally where voice earns it. Keep `script.md` raw/unmasked for TTS.
- **2.5D Atmosphere & Gates:** Layer static art planes with restrained parallax/zooms/panel cuts. Run `forge-character` / `forge-location` Checkpoint 2 Contact Sheets for every new asset; only `"approved"` slots enter `scene.json`. Sync `story_bible.json` / `location_bible.json`.
- **Structure:** Open `S01E02+` with ~15s `"Previously on..."` (`buildPreviouslyOnContext()`). Build **3–4 acts** with 1s breathers around ~3–4 min and ~7–8 min, reusing Contact Sheets, `sfx/drama/`, `dark_tension`/`romantic_melancholy`/`betrayal_cliffhanger` BGM, and a sharp cliffhanger.

## Rejection Signals
Unapproved Checkpoint 2 assets, face/wardrobe drift, forced gothic-only worlds, therapy-speak/moralizing apologies, hard profanity in the first `15s`, rushed emotional beats, or `story_bible.json` contradictions.
