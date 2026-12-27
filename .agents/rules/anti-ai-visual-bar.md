---
trigger: model_decision
description: Apply when planning, designing, reviewing, or building visual compositions, animation cadence, camera choreography, Remotion style packs, or native 9:16 Shorts framing across any genre. Do NOT apply for pure audio mastering or license-only checks.
---

# Anti-AI Visual Quality Bar

Every finished frame must read as intentional, human-directed 2D animation—never an AI slideshow or generative video morph reel.

## Required Visual Outcomes
- **Deliberate Cartoon Cadence:** Master at `24 fps` with a `12 fps` character animation cadence ("on twos", per `studio_config.json`) so poses snap crisply and hold cleanly. Reserve smooth interpolation for camera moves, parallax planes, or deliberate motion-comic eases—never floaty character jitter.
- **100% Deterministic Motion & Modular Assets:** Reuse consistent rigs, approved expression/location plates, prop kits, and vector maps across shots. Keep motion math deterministic (zero `Math.random()`) so frames render identically across runs.
- **Zero Video-Model Morphing:** Never rely on generative video models that warp anatomy, melt backgrounds, flicker text, or drift identity. Build motion through layered 2D compositing, pose swaps, cuts, and camera choreography.
- **Active Framing Variety (`verify:scene` Gate):** Deliver gapless, monotonic shots with **>= 3–5 purposeful framing shifts per minute** (establishing wides, two-shots, reaction close-ups, inserts, punch-ins, pans, whip cuts). Never stall on unmotivated static frames.
- **Crisp Offline Typography:** Render titles, dates, callouts, and speech bubbles as vector/HTML text using bundled `@fontsource/*` (`SIL-OFL-1.1`) fonts inside safe margins—never baked gibberish text inside generated images.
- **Native `9:16` Shorts Re-Composition:** Re-frame every Short (`30–60s`) natively using `active_speaker`, `vertical_split_screen`, or `dramatic_pan` inside YouTube Shorts UI safe zones (keeping `burn_watermark_9x16: true` clear of faces). Blind center-crops of `16:9` frames fail review.

## Rejection Signals
Fail review if any shot has drifting faces/hands, unmotivated Ken Burns drift on flat stills, `< 3` framing shifts/min, overlapping/gapped shots, unreadable text, cropped speakers in `9:16`, or unapproved Dark Romance assets.
