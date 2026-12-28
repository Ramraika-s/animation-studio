---
trigger: model_decision
description: Apply whenever planning, scripting, reframing, editing, verifying, or visually QA-ing any 9:16 Short across any genre. Do NOT apply for pure 16:9-only audio mastering or license-only checks.
---

# Shorts Quality Bar (`9:16` Vertical — Shared)

Every Short (`30–60s`, `1080x1920`) must function as a catchy, scroll-stopping standalone vertical video—never a lazy cropped slice of a slow `16:9` scene. You have full creative freedom to add bespoke vertical beats, callouts, reframing, or pickup lines when needed to make the Short hit hard.

## Target Outcomes
- **Instant `0–2s` Hook:** Open with an immediate visual + verbal hook in the first `0–2s` (high-stakes claim, absurd reveal, dramatic face, or bold kinetic stamp) with zero slow throat-clearing or intro bumpers.
- **Full-Bleed `9:16` Composition:** Fill `100%` of the `1080x1920` canvas edge-to-edge with art, backdrops, or vertical-focused maps—zero filmstrip borders, letterboxing, or dead margins.
- **Active Vertical Re-Centering & Safe Zones:** Dynamically re-center the active speaker, focal character, prop, or map region inside YouTube Shorts UI safe margins (clear of top chrome, right engagement rail, bottom title/subscribe area, and `0.3` opacity `top_left` watermark) so subjects never clip off-screen.
- **High-Energy `<= 3.5s` Visual Beat Rhythm:** Refresh the viewer's eye at least every **`3.5s`** via framing cuts, punch-zooms, animated stamps/counters/headlines, expression/prop swaps, split-screen reactions, or active map movement—never leave a single frozen character or bare background running under long narration.
- **Crisp Standalone Payoff & Clean Boundaries:** Start cleanly on a hook sentence and end on a sharp punchline, twist, or loopable button aligned strictly to shot and sentence boundaries (pickup lines or tailored Short edits are encouraged whenever the `16:9` cut doesn't land cleanly on its own).
- **Mandatory 5-Point Visual QA Inspection:** Inspect **every** Short in the episode at **start, 25%, 50%, 75%, and end** via `npm run qa:visual` (with automated blank/low-variance verification) before any MP4 export.

## Hard Never-Dos
- **NEVER** ship blank frames, timeline gaps, or bare empty-background stretches (`> 3.5s`) with no character, map, or kinetic visual beat.
- **NEVER** hold a single static character or frozen frame past **`3.5s`** without motion, overlay, or visual beat change.
- **NEVER** ship filmstrip borders, letterboxed `16:9` bars, or blind center-crops that slice off speakers, faces, props, or map labels.
- **NEVER** ship end-boundary overrun flashes (trailing frames from the next scene or cut-off next-sentence words at the end of a Short).
- **NEVER** include `16:9` intro stings, mid-video CTAs, or outro end screens inside a `9:16` Short.
- **NEVER** approve Shorts after inspecting only 1–2 cherry-picked frames; inspect all Shorts across all 5 sample points.
