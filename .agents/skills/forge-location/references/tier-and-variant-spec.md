# Forge Location — Variants, Invariants & 3-Tier Quality Spec

Reference for `packages/cloud/src/forge/schema.ts` and `packages/cloud/src/forge/manager.ts`.

## Default Lighting Variants (`DEFAULT_LOCATION_VARIANT_SLOTS`)
| # | Variant | Default Tier | Badge | Typical Mood |
|---:|---|---|---|---|
| 1 | `day` | `standard` | `4-step` | Overcast / golden daylight, neutral establishing |
| 2 | `night` | `standard` | `4-step` | Moonlight, warm interior lamps, noir shadows |
| 3 | `rain` | `high` | `8-step` | Wet reflections, mist, rain-streaked glass, storm mood |

Custom atmosphere variants (`storm`, `fog`, `dusk`, `interior_candles`) also default to `high` (`8-step`) when wet refraction/particles are involved.

## 3-Tier Quality Routing & Batch Cap
Every variant slot requires a non-empty **`preserve_invariants`** lock (architecture, furniture placement, camera framing, perspective, props, art style):
- **`standard` (`4-step`):** Lightning 4-step LoRA (`true_cfg_scale=1.0`).
- **`high` (`8-step`):** Lightning 8-step LoRA (`true_cfg_scale=1.0`).
- **`ultra_detail` (`HD`):** Base pipeline (NO Lightning LoRA), `28–40` steps (default `32`), `true_cfg_scale=4.0`. Requires non-empty `detail_reason` and `detail_trigger` in `"micro_detail_refraction" | "hero_closeup_or_thumbnail" | "checkpoint2_regen_escalation" | "user_explicit_override"`.
- **Batch Cap (`25%`):** Initial batch jobs reject `> ceil(slotCount * 0.25)` `ultra_detail` slots (min 1) unless `allow_ultra_detail_cap_override: true` is explicitly approved by the user.

## Framing & Parallax Guidance
- Keep primary architectural focal zones centered enough for `9:16` vertical pan/crop without losing environmental storytelling.
- Separate foreground silhouettes/overlays (rain streaks, dust motes, window frames) from static mid/background plates so 2.5D parallax moves smoothly without morphing.
