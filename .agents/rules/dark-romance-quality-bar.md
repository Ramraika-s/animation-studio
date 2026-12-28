---
trigger: model_decision
description: Apply ONLY when working on the dark_romance category (Midnight Alibi / webtoon_2_5d_drama style pack) for Character/Location Bibles, Contact Sheets, story_bible.json continuity, scripts, thumbnails, or episode/Short review. Do NOT load for comedy or history.
---

# Dark Romance Quality Bar — Midnight Alibi (`webtoon_2_5d_drama`)

**Scope:** `dark_romance` ONLY. Deliver serialized, atmospheric 2.5D webtoon drama (`9–12 min`, `540–720s`, `~1,250–1,800` words incl. pauses; `10–12` ep/season) and `2–4` standalone `9:16` Shorts (`30–60s`) for **Midnight Alibi** (`@midnight_alibi`). Obey `studio_config.json`: `en` default (burned captions **ON** in `16:9`/`9:16`; `hi`/`hinglish` **OFF**; `.srt` exported), `brand_profile` (`Playfair Display` / `Plus Jakarta Sans`, `Rozha One` / `Noto Sans Devanagari`, `#8B1E2D`/`#070709`/`#F2F4F7`, `8s` cold open -> `2s` sting, `mid_video_cta: none`, `10s` outro, watermark `9:16`-only), and `lip_sync_mode` (`motion_comic_cuts` default; `mouth_flaps` requires an approved `mouth_anchor` per speaking Character Bible).

## Target Outcomes
- **Attractive, High-Resolution Illustrated Characters:** Produce genuinely attractive, anatomically appealing illustrated men and women in a polished cinematic / manhwa-webtoon aesthetic—sharp eyes, expressive micro-emotions, sculpted hair/wardrobe, and dramatic key/rim lighting.
- **2.5D Atmosphere & Mandatory Checkpoint 2 Gates:** Layer static painted art planes with restrained parallax, slow zooms, lighting rim accents, rain/dust atmosphere, clean expression swaps, and panel cuts (`wide` -> `two_shot` -> `closeup` -> `extreme_closeup`). Run `forge-character` / `forge-location` Checkpoint 2 Contact Sheets for every new asset with strict `preserve_invariants`; **only `"approved"` slots enter `scene.json`**. Sync `story_bible.json` and `location_bible.json`.
- **Unrestricted Worlds & Anti-Sanitization Drama:** Do NOT lock stories to gothic/rainy noir—let each premise set its own era, world, and lighting (thumbnails/UI chrome still follow `studio_config.json`). Write visceral, unapologetic adult drama (*Haunting Adeline*-level psychological tension); morally grey/black leads never self-correct into "healthy" partners, give preachy apologies, or use podcast therapy-speak. **No bans beyond YouTube hard lines** (no explicit nudity, graphic sexual assault, or graphic gore): obsession, stalker/cat-and-mouse tension, possessiveness, blackmail/leverage, power imbalance, blurred lines, and raw language are fair game. Play heat via atmosphere, close-ups, breathy pacing, subtext, and fade-to-black cuts—never rush emotional beats.
- **Monetization-Smart Profanity:** Keep the first `15s` clean of hard profanity; after the opening minute/mid-episode, use profanity naturally where voice earns it. Keep `script.md` raw/unmasked for TTS (display-only caption stylization).
- **Serialized Structure, Mid-Rolls & Audio Pools:** Open `S01E02+` with `~15s` `"Previously on..."` (`buildPreviouslyOnContext()`). Build **3–4 acts** with natural `1s` mid-roll breathers around `~3–4 min` and `~7–8 min`, reusing approved Contact Sheets, **`assets/audio/sfx/drama/`**, and **`dark_tension` / `romantic_melancholy` / `betrayal_cliffhanger`** BGM pools, closing on a sharp episode cliffhanger.
- **Cinematic Thumbnails (`3–5` Words):** Pair approved high-res illustrated portraits + atmospheric scene art with clamped `3–5` word hooks.

## Hard Never-Dos
- **NEVER** fall back to circle-head puppets, crude geometric figures, placeholder boxes, or flat color voids—in episodes, Shorts, OR thumbnails.
- **NEVER** bypass Checkpoint 2 Contact Sheet approval, ship face/hair/wardrobe drift, or contradict `story_bible.json` / `location_bible.json`.
- **NEVER** hold any `16:9` shot statically past **`5.0s`** or any `9:16` segment past **`3.5s`** without parallax/camera drift, expression swap, overlay, or framing cut.
- **NEVER** force gothic-only worlds, sanitize leads with therapy-speak/moralizing apologies, rush emotional beats, put hard profanity in the first `15s`, or ship overflowing thumbnail text.
- **NEVER** load `history` or `comedy` rules/skills while producing a `dark_romance` episode.
