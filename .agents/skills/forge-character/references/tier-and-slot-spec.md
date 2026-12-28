# Forge Character — Slots, Invariants & 3-Tier Quality Spec

Reference for `packages/cloud/src/forge/schema.ts` and `packages/cloud/src/forge/manager.ts`.

## Default Expression Slots (`DEFAULT_CHARACTER_EXPRESSION_SLOTS`)
| # | Slot Name | Default Tier | Badge | Typical Use |
|---:|---|---|---|---|
| 1 | `neutral` | `standard` | `4-step` | Baseline dialogue & calm beats |
| 2 | `cold_smirk` | `standard` | `4-step` | Power plays, veiled threats |
| 3 | `intense_glare` | `standard` | `4-step` | Confrontation, suspicion |
| 4 | `vulnerable` | `high` | `8-step` | Subtle tears, blush, quiet heartbreak |
| 5 | `shocked` | `standard` | `4-step` | Betrayal / reveal reactions |
| 6 | `furious` | `standard` | `4-step` | Climactic arguments |
| 7 | `soft_smile` | `standard` | `4-step` | Rare warmth, intimacy |
| 8 | `guarded` | `standard` | `4-step` | Defensive hesitation, secrets |

## 3-Tier Quality Routing & Batch Cap
Every edit slot requires a non-empty **`preserve_invariants`** lock (bone structure, hairstyle, eye color, wardrobe folds, posture, framing, art style):
- **`standard` (`4-step`):** Lightning 4-step LoRA (`Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors`, `true_cfg_scale=1.0`).
- **`high` (`8-step`):** Lightning 8-step LoRA (`Qwen-Image-Edit-2511-Lightning-8steps-V1.0-bf16.safetensors`, `true_cfg_scale=1.0`).
- **`ultra_detail` (`HD`):** Base pipeline (`Qwen/Qwen-Image-Edit-2511`, **NO** Lightning LoRA), `28–40` steps (default `32`), `true_cfg_scale=4.0`. Requires non-empty `detail_reason` and `detail_trigger` in:
  - `"micro_detail_refraction"`
  - `"hero_closeup_or_thumbnail"`
  - `"checkpoint2_regen_escalation"`
  - `"user_explicit_override"`
- **Batch Cap (`ULTRA_DETAIL_BATCH_CAP_RATIO = 0.25`):** Initial batch jobs reject `> ceil(slotCount * 0.25)` `ultra_detail` slots (min 1) unless `allow_ultra_detail_cap_override: true` is explicitly approved by the user.

## `mouth_anchor`, `voice_lock`, 8-Layer Wardrobe & Edge-Clip Gate
- `voice_lock`: Locks `Apache-2.0` engine, `voice_profile.json` reference, and language so character voice stays identical across seasons.
- `mouth_anchor` / `hand_prop_anchor` / `ground_anchor_y` / `waist_occlusion_y`: Normalized (`0..1`) placement metrics inside local `manifest.json` (Dark Romance defaults to `"expression_swaps"`, vector `mouth_flaps` OFF unless opted in).
- **Dark Romance 8-Layer Z-Stack (`wardrobe/`):** `hair_back`, `base_body`, `inner_garment`, `outerwear` (toggleable), `head_expression`, `hair_front`, `accessories_and_props`, `state_overlay` (`wet_rain`, `disheveled_collar_hair`, `glistening_tears`, `subtle_blush`, `obsessive_eye_shadow`), forged under neutral studio lighting for real-time `lighting_profile` relighting.
- **Anti-Bad-Crop & Layer B Scrubbing:** Forge with **`>= 15%` canvas breathing room** prior to `birefnet-general` alpha matting; auto-reject edge-clipped sprites before Checkpoint 2 and rebuild PNGs from raw pixels (`pnginfo=None` / `magick -strip`).
