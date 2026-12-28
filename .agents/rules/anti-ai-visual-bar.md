---
trigger: model_decision
description: Apply when planning, designing, reviewing, or building visual compositions, animation cadence, camera choreography, thumbnails, Remotion style packs, or visual QA across any genre. Do NOT apply for pure audio mastering or license-only checks.
---

# Anti-AI Visual Quality Bar (Shared)

Every finished frame must look like intentional, human-directed 2D animation with continuous visual life—never an AI slideshow, blank void, or generative video morph reel. Achieve these outcomes using the strongest art, compositing, and engineering techniques available.

## Target Outcomes
- **Deliberate 2D Animation Cadence:** Master at `24 fps` with `12 fps` character animation ("on twos", per `studio_config.json`) so poses, blinks, expressions, and mouths snap crisply and hold cleanly; reserve smooth interpolation for camera moves, parallax planes, or kinetic overlays—never floaty character jitter.
- **100% Deterministic Motion & Reusable Craft:** Keep all animation math deterministic (zero `Math.random()`) so frames reproduce identically across runs. Reuse consistent rigs, approved expression/location plates, prop kits, and vector maps across shots.
- **Active Framing Variety & Visual Life (`verify:scene` Gate):** Maintain gapless, monotonic timelines with **>= 3–5 purposeful framing shifts per minute** (establishing wides, two-shots, reaction close-ups, inserts, punch-ins, pans, whip cuts) plus active visual beats (subtle Ken Burns drift on rich backdrops, punch-zooms, animated stamps/counters/headlines, expression/prop swaps, map animations).
- **Native `9:16` Shorts Re-Composition:** Re-frame every Short (`30–60s`) natively using `active_speaker`, `vertical_split_screen`, or `dramatic_pan` inside YouTube Shorts UI safe zones (`burn_watermark_9x16: true` clear of faces; see `shorts-quality-bar.md`).
- **Crisp Offline Typography & High-CTR Thumbnails (`1280x720`):** Render titles, dates, callouts, and speech bubbles using bundled `@fontsource/*` (`SIL-OFL-1.1`) fonts inside safe margins. Pair real hero art with bold, clamped **3–5 word** thumbnail hooks.
- **Mandatory Pre-Render Visual QA Gate:** Before exporting full `.mp4` files, pass `npm run verify:scene` and `npm run qa:visual`, visually inspect the Contact Sheet (`16:9` frames, **all Shorts at start/25%/50%/75%/end**, all 3 thumbnails, zero blank/low-variance flags), and obtain Checkpoint 3 approval.

## Hard Never-Dos
- **NEVER** ship solid-color background voids, bare empty rooms/landscapes under long narration, or unmotivated Ken Burns drift on flat/empty stills.
- **NEVER** ship empty thumbnail frames, placeholder boxes, or overflowing/full-title thumbnail text.
- **NEVER** ship overlapping map labels, colliding UI chrome, unreadable text, or baked gibberish text inside generated images.
- **NEVER** hold any `16:9` shot statically past **`5.0s`** or any `9:16` segment past **`3.5s`** without motion, overlay, or visual beat change, or ship `< 3` framing shifts/min or gapped/overlapping shots.
- **NEVER** rely on generative video models that warp faces/hands, melt backgrounds, flicker text, or drift identity, or ship blind `16:9` center-crops in `9:16`.
- **NEVER** ship Whisper-hallucinated caption typos, unapproved Dark Romance assets, or unverified renders that skipped visual contact-sheet inspection.
