---
trigger: model_decision
description: Apply whenever planning, scripting, reframing, editing, verifying, exporting, or visually QA-ing any 9:16 Short across any genre. Do NOT apply for pure 16:9-only audio mastering or license-only checks.
---

# Shorts Quality Bar (`9:16` Vertical — Studio Engine v2 — Shared)

Every Short (`1080x1920`, full-bleed) must hit like a native, scroll-stopping vertical video—never a lazy cropped slice of a slow `16:9` scene.

## Target Outcomes & Craft Standards
- **Two First-Class Production Modes:**
  1. **Extracted + Re-Directed Cutdowns (`2–4` per `16:9` episode):** Snap `[startMs, endMs]` strictly to exact shot/silence boundaries (**`0` overflow frames**) and re-stage vertical layouts (vertical split-screens, eye-strips, tighter zooms, tall re-projected maps, bespoke pickup lines where helpful).
  2. **`shorts_only` Standalone Original Mode:** Written, voiced, staged, and rendered natively for `9:16` without a parent `16:9` episode whenever explicitly requested or when no strong self-contained cutdown can be extracted.
- **Flexible `2:00` (`120s`) Ceiling & Ending Styles:** Target **`45–58s`** by default for punchy retention, **flexible up to `120s` (`2:00`) max**. **NEVER truncate or rush a strong story/punchline just to force `< 60s`.** Support `payoff_cut` *(default)* and `seamless_loop` *(opt-in for tight `25–45s` gag/fact Shorts)*.
- **Instant `0–2s` Hook & Clean First `15s`:** Open inside `0–2s` with action, absurd reveal, dramatic face, or bold line—zero throat-clearing, intro stings, mid-video CTAs, or outro end screens. Keep the **first `15s` strictly clean** of hard profanity.
- **Full-Bleed Composition, Safe Zones & Adaptive Watermark Backing:** Fill `100%` of `1080x1920` edge-to-edge (zero filmstrip borders or letterbox bars). Re-center active speakers, props, and focal map regions strictly inside YouTube Shorts UI safe margins. Wrap `@handle` (`top_left`, `0.3` opacity) in an **adaptive luminance-aware dark-pill/outline halo** (or auto-inverted ink/ivory contrast) so it never washes out over bright parchment maps or pale skies.
- **Genre-Calibrated `9:16` Pacing Ceilings:**
  - **Buried Timeline (`history`):** Visual/pose/camera shift **`<= 3500 ms`**; `d3-geo` Vintage Atlas maps **re-projected specifically for tall `9:16`**.
  - **Zero Survival Skills (`comedy`):** Visual shift **`<= 3500 ms`** except explicit `deadpan_hold` (`1200–2500 ms`); max **`0–1` dramatic anime shock cut-in** per Short.
  - **Midnight Alibi (`dark_romance`):** Tighter **`<= 4000 ms`** shifts using manhwa eye-strips, split-panel inserts (`objectFit: "cover"`, eye-level focal point), and focus pulls—faster than `16:9` `tension_hold`.
- **Unburned Default + Time-Rebased `.srt`:** Default **`burn_captions_9x16: false`** across all 3 channels (diegetic/UI gag text stays). Automatically emit a dedicated **time-rebased `<short_id>.en.srt`** starting cleanly at `00:00:00,000` (Romanized Hinglish for Comedy, display-only hard-profanity masking, raw audio after `15s`). Non-mutating `--burn-captions` CLI flag kept strictly for Reels/TikTok copies.
- **Mandatory 5-Point QA, Motion Strips & Clean-Export:** Run `npm run qa:visual` across **all Shorts at `START / 25% / 50% / 75% / END`**, 3-frame motion-transition strips, blank/low-variance/duplicate checks (respecting Comedy `deadpan_hold`), rendered tail boundary-bleed frames (`-0.12s`, `-0.04s`, last frame), optional local `llama-server` Qwen3.5-4B VLM critic, and `npm run verify:exports`.

## Hard Never-Dos
- **NEVER** truncate a great Short to force `< 60s` or exceed the `120s` (`2:00`) hard ceiling.
- **NEVER** ship filmstrip borders, letterbox bars, blind `16:9` center-crops, blank frames, or boundary-overrun flashes from adjacent scenes/sentences.
- **NEVER** exceed genre `9:16` ceilings (`3500 ms` History/Comedy, `4000 ms` Dark Romance; only Comedy `deadpan_hold` `1200–2500 ms` exempts static holds).
- **NEVER** include `16:9` intro stings, mid-video CTAs, or outro end screens inside a Short, or burn dialogue captions by default.
- **NEVER** approve Shorts from 1–2 cherry-picked frames or ship unstripped MP4 metadata (`Made with Remotion`, `Lavf`/`Lavc`, x264 SEI).
