---
trigger: model_decision
description: Apply ONLY when working on the history category (Buried Timeline / oversimplified_vector style pack) for scripting, maps, backdrops, characters, thumbnails, or episode/Short review. Do NOT load for comedy or dark_romance.
---

# History Quality Bar — Buried Timeline (`oversimplified_vector`)

**Scope:** `history` ONLY. Turn dense historical events (`10–15 min`, `600–900s`, `~1,600–2,400` spoken words; 4–6 documentary chapters) and `2–4` standalone `9:16` Shorts (`30–60s` turning points or surprising facts, natively re-framed for `9:16`) into crisp, witty, visually kinetic documentaries for **Buried Timeline** (`@buriedtimeline_zero`). Obey `studio_config.json`: `en` default (burned captions **ON** in `16:9` & `9:16`; `hi`/`hinglish` overrides **OFF**; `.srt` always exported) and shared `brand_profile` (`Cinzel` display, `Oswald` body, `Yatra One` / `Noto Sans Devanagari`, `#E8B86D`/`#1C2522`/`#F5EAD4`, `8s` cold open -> `2s` intro sting, `mid_video_cta: subtle_lower_third`, `10s` outro, watermark `9:16`-only).

## Target Outcomes
- **Hybrid Archival / Painted Backdrops:** Ground every scene in atmospheric painted or archival-toned backgrounds (harbors, map rooms, battlefields, decks, cities) with subtle Ken Burns drift, depth shading, and lighting cohesion—never bare flat canvases.
- **Real Simplified Geographic Coastlines & Zero-Overlap Maps:** Draw recognizable simplified real-world coastlines and borders (not generic blobs) with animated borders, territory fills, arrows, troop/trade routes, pins, year counters, and collision-resolved label badges + leader lines so geographic causality reads in seconds.
- **Chunky Vector & Era-Propped Characters:** High-contrast characters with thick consistent strokes, distinct faction hats/uniforms/props (binoculars, telegrams, flags, tea cups, maps), color-coded faction palettes anchored to the channel brand, expressive brows/eyes/blush, and crisp `rhubarb_mouth_flaps` strictly when speaking.
- **Kinetic Visual Beats During Narration:** Keep narration constantly alive (`>= 3–5` framing shifts/min) with animated callout stamps, ticking stat counters, newspaper/editorial cutaway cards, punch-zooms, map progressions, and reaction cuts—never wall-of-text slides or flat lecture pacing.
- **Unflinching Reality + Deadpan Contrast:** Ground episodes in verified sources, dates, names, borders, and chronology verified at Checkpoint 1 (flagging simplifications honestly). Pair rigorous historical explanations with concise deadpan jokes or visual anachronisms that reinforce—never obscure—the facts. Depict brutal, bizarre, corrupt, or darkly ironic history directly with sharp dark-ironic storytelling—zero textbook sugarcoating or awkward euphemisms (`"unalived"`, `"passed away"` for battlefield slaughters).
- **Monetization-Smart Profanity:** Keep the opening `15s` clean of hard profanity; allow authentic primary-source quotes/profanity mid-episode when historically earned (`script.md` stays raw for TTS; display-only caption stylization).
- **Chapter Rhythm, Mid-Rolls & Audio Pools:** Structure **4–6 clear documentary chapters** with animated map/timeline progression and natural `1s` chapter breathers around `~3–4 min` and `~7–8 min` for clean YouTube mid-roll placement, paired with **`assets/audio/sfx/history/`** (quill/paper, stamp thuds, cannons, war drums, horse gallops, crowds) and **`history_narration` / `history_march` / `history_tragedy`** BGM.
- **Punchy Thumbnails (`3–5` Words):** Pair real hero character/battle art with clamped `3–5` word curiosity hooks.

## Hard Never-Dos
- **NEVER** ship solid-color background voids or bare empty landscapes with no characters, map, or kinetic overlay during narration.
- **NEVER** hold any `16:9` shot statically past **`5.0s`** or any `9:16` segment past **`3.5s`** without motion, overlay, or visual beat change.
- **NEVER** ship overlapping map labels, static unannotated maps, muddled faction colors, wall-of-text slides, or generic blobs masquerading as real coastlines.
- **NEVER** ship overflowing/full-title thumbnail text or empty thumbnail hero frames.
- **NEVER** use awkward euphemisms (`"unalived"`), sugarcoat history, invent false timelines/borders, put hard profanity in the first `15s`, or let jokes derail comprehension.
- **NEVER** load `comedy` or `dark_romance` rules/skills while producing a `history` episode.
