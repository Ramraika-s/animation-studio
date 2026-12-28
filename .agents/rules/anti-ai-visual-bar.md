---
trigger: model_decision
description: Apply when planning, designing, reviewing, or building visual compositions, animation cadence, 3-plane staging, camera choreography, thumbnails, Remotion style packs, or visual QA across any genre. Do NOT apply for pure audio mastering or license-only checks.
---

# Anti-AI Visual Quality Bar (Studio Engine v2 — Shared)

Every finished frame must read as intentional, human-directed 2D animation with continuous visual life, cohesive art direction, and clean-room deliverable hygiene—never an AI slideshow, blank void, mismatched sticker-on-wallpaper composite, or floaty generative morph reel. Achieve these outcomes with the strongest art, rigging, compositing, and engineering approach available.

## Target Outcomes & Craft Standards
- **Genre-Matched Animation Cadence (`24 fps` Master):**
  - Master all timelines at `24 fps` with **100% deterministic math** (zero `Math.random()`, frame-identical renders across workers).
  - **History & Comedy (`12 fps` on twos):** Quantize character pose swaps, action mini-cycles, blinks, mouths, and line-boil to `12 fps`; animate transitions with crisp spring physics (`Anticipation -> Smear -> Overshoot -> Settle`) and downsample any selective FLF2V hero video shots to `12 fps` so they blend seamlessly beside hand-drawn cuts.
  - **Dark Romance (`24 fps` restrained cinema):** Keep smooth `24 fps` parallax, focus pulls, atmospheric particles, expression crossfades, and restrained Tier 3 I2V/FLF2V hero shots—zero cartoon squash-and-stretch.
- **Cohesive 3-Plane Staging & Grounding:** Build environments across **Background -> Action Plane -> Foreground Occlusion Plane** aligned to `ground_anchor_y` and `waist_occlusion_y` anchors with contact shadows and shared lighting/ink cohesion so characters sit *inside* rooms and behind tables/railings rather than floating over unrelated wallpaper.
- **Active Framing Variety, Beat Relevance & Genre Hold Ceilings (`verify:scene`):**
  - Maintain gapless, monotonic timelines with **`>= 3–5` purposeful framing shifts/min** and an explicit **`visual_intent`** on every shot tying visuals directly to spoken lines.
  - Deterministic static-hold ceilings: **`<= 5000 ms`** (`16:9` History/Comedy), **`<= 7500 ms`** (`16:9` Dark Romance `tension_hold` with active parallax/particle/focus/expression motion—never frozen), **`1200–2500 ms`** (Comedy `deadpan_hold` exemption), **`<= 3500 ms`** (`9:16` History/Comedy), **`<= 4000 ms`** (`9:16` Dark Romance).
- **Universal Checkpoint 2 & Alpha Edge-Clip Hygiene (All 3 Genres):**
  - Forge every transparent character/prop sprite with **`>= 15%` canvas breathing room** before `birefnet-general` alpha matting.
  - Auto-reject any sprite whose opaque pixels abruptly clip `top`, `left`, or `right` borders (plus `bottom` unless waist-up/desk-lean) and escalate to surgical regen before Checkpoint 2 Contact Sheet sign-off. Only `"approved"` slots enter `scene.json`.
- **WCAG Contrast, Typography & Zero-Collision Layout:** Render diegetic text, dates, UI gags, stamps, and labels using offline `@fontsource/*` (`SIL-OFL-1.1`) fonts with **`>= 4.5:1` WCAG contrast**, zero overlapping map/HUD/watermark bounding boxes, zero crushed words, and zero leaked TTS tags. Default to **zero burned-in dialogue captions** (`burn_captions_*: false`); keep story-serving diegetic art text clean and readable.
- **High-CTR Thumbnails (`1280x720`):** Deliver 3 distinct variants (`dramatic_closeup`, `versus_split`, `hook_reaction`) with real forged/rendered hero art, expressive acting, and clamped **`3–5` word** hooks.
- **Expanded Gate 3 Visual QA & Local VLM Critic:** Before exporting full `.mp4` files, pass `npm run verify:scene` + `npm run qa:visual`—inspecting `16:9` keyframes, all `3` thumbnails, **3-frame motion-transition strips `(t-1, t, t+1)`** around key smear/pose swaps and I2V/FLF2V shots, **all Shorts at `START / 25% / 50% / 75% / END`**, and rendered MP4 tail boundary-bleed frames (`-0.12s`, `-0.04s`, last frame). Use optional on-demand local `llama.cpp/build/bin/llama-server` (`./models/Qwen3.5-4B-UD-Q8_K_XL.gguf` + `--mmproj ./models/mmproj-F16.gguf` + `--reasoning-budget 0`, zero Ollama) strictly as an advisory second pair of eyes before human Checkpoint 3 sign-off.
- **Clean-Export Visual Hygiene:** Scrub PNG `tEXt`/`iTXt`/`zTXt`/`eXIf`/`caBX` chunks via raw-pixel rebuild post-forge and strip MP4 metadata/encoder/SEI signatures pre-delivery (`npm run verify:exports`).

## Hard Never-Dos
- **NEVER** ship solid-color background voids (only explicit Comedy `backdrop_mode: "emotion_stage"` is whitelisted), sticker-on-photo mismatches, empty thumbnail boxes, overflowing thumbnail titles, or unmotivated Ken Burns drift on bare stills.
- **NEVER** exceed deterministic static-hold ceilings (`5000 ms` / `7500 ms` animated `tension_hold` / `3500 ms` / `4000 ms`) or ship `< 3` framing shifts/min, gapped/overlapping shots, or unapproved raster/video slots.
- **NEVER** ship sliced hats/hands/props failing the `>= 15%` Alpha Edge-Clip check, `< 4.5:1` contrast text, overlapping labels, or warped AI faces/hands/melted backgrounds.
- **NEVER** invoke Ollama for VLM QA, skip Checkpoint 2 or Checkpoint 3 contact-sheet review, or ship unscrubbed deliverable PNGs/MP4s.
