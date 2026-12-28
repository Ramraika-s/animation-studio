---
name: forge-character
description: "[Scope: shared-forge] Creates, updates, approves, or surgically regenerates identity-locked Character Bibles, layered wardrobes, action poses, mini-cycles, hero CG panels, and Checkpoint 2 Contact Sheet PNGs with >= 15% alpha edge-clip checks and raw-pixel PNG scrubbing. Use when forging or approving character raster assets for dark_romance, history (Doodle-Chibi), or comedy (flat-cartoon). Do NOT use for location backgrounds, audio indexing, or full episode scripting."
---

# Forge Character Skill (`Scope: shared-forge`, Engine v2)

Produce crisp, identity-locked, art-bible-faithful character packs (Dark Romance sleek Korean manhwa + 8-layer neutral-key wardrobes; History `#F6EFE2`/`#1C1815` Doodle-Chibi `6–8` named / `3–4` archetype poses + `2–4f` mini-cycles; Comedy `#FBF9F6`/`#1E1B1B` flat-cartoon `8–10` series / `4–6` one-off poses + comedy mini-cycles) with mandatory **universal Checkpoint 2 Contact Sheet** approval and clean-room PNG hygiene. For slot defaults, 3-tier routing, and `preserve_invariants`, consult [tier-and-slot-spec.md](./references/tier-and-slot-spec.md).

## Target Outcomes
- **Sharded Library & Identity Lock:** Save series-isolated Dark Romance Leads under `shows/dark_romance/series/<series_id>/cast/<char_id>/` (and `mini_stories/` using the same schema); save reusable History/Comedy packs under `assets/library/<genre>/` (`catalog_router.json`, `<= 25`/shard, local `manifest.json` with `visual_descriptors`, `layout_metrics` incl. `ground_anchor_y`, `waist_occlusion_y`, `mouth_anchor`, `hand_prop_anchor`, `associated_sfx[]`, `origin_type`, `reusable_as_cameo`, and license sidecar). All slots start `"pending"`.
- **Commercial-Safe Forge Stack (`@animation-studio/cloud`):**
  - Master: `black-forest-labs/FLUX.2-klein-4B` (`Apache-2.0`, 4 steps, `guidance_scale=1.0`, CPU offload).
  - Edits / Append-Only Poses / Wardrobe Layers: `unsloth/Qwen-Image-Edit-2511-GGUF` + `lightx2v/Qwen-Image-Edit-2511-Lightning` (`Apache-2.0`), single-process on `cuda:0` to protect Kaggle's 30 GB host RAM.
  - Cutouts: `rembg` (`MIT`, `birefnet-general` default).
  - Video Bridges (Hero ~15–20%): `Wan 2.1/2.2` or `LTX-Video` (`Apache-2.0`), quantized to `12 fps` for History/Comedy FLF2V and smooth `24 fps` for Dark Romance I2V.
  - **Cloud Guard & Kaggle GUI-vs-API Checkpoint:** Default `5400s` cutoff; check `.cache/cloud/kaggle_quota.json` and **STOP to ask** (`colab_fallback` vs `local`) at `>= 80%`. Before ANY Kaggle run, generate the ready-to-run `.ipynb` + job bundle locally and **STOP to ask the user**: *"Do you want to run this notebook yourself in the Kaggle Web GUI (and return the outputs), or should I push it via the Kaggle API?"* Use **`GPU T4 x2`** (`1×` weekly quota clock; shard heavy single-model batches across `cuda:0` + `cuda:1` for `2×` speed at `1×` cost; run multi-model runs sequentially to stay safely under `30 GiB` host RAM).
- **Dark Romance 8-Layer Neutral-Key Wardrobe:** Forge modular garments inpaint-first onto locked `base_body` under neutral studio lighting (`hair_back`, `base_body`, `inner_garment`, `outerwear`, `head_expression`, `hair_front`, `accessories_and_props`, `state_overlay`: `wet_rain`, `disheveled_collar_hair`, `glistening_tears`, `subtle_blush`, `obsessive_eye_shadow`). Forge full-scene Tier 2 CG interaction plates directly in scene lighting.
- **Anti-Bad-Crop Gate (`>= 15%`) & Layer B PNG Scrubbing:** Forge sprites with **`>= 15%` transparent canvas breathing room** before matting. Run the automated **Alpha Edge-Clip Detector** (`top`/`left`/`right`, plus `bottom` unless waist-up/desk-lean); auto-reject clipped hats/hands/props to surgical regen before Contact Sheet review. Scrub every PNG from raw pixel buffers (`Pillow` `pnginfo=None` or `magick -strip`) to strip `tEXt`/`iTXt`/`zTXt`/`eXIf`/`caBX` (C2PA), prompts, and seeds—keeping generation logs private.
- **Mandatory Checkpoint 2 Review & Surgical Regen:** Unpack via `ingestForgeOutput`, compose labeled `contact_sheet.png`, and **STOP** for human approval. Surgically regenerate only rejected slots (auto-escalating to `ultra_detail` `32 steps` unless overridden) without altering `"approved"` slots, `master_seed`, or locked voices. Approve slots and run `npm run sync:assets`.

## Hard Never-Dos
- **NEVER** enter unapproved `"pending"` / `"needs_regen"` slots into `scene.json`, skip `>= 15%` Alpha Edge-Clip checks, or ship unscrubbed PNGs containing C2PA/prompts/seeds.
- **NEVER** use banned models (`FLUX.2 Klein 9B`, `bria-rmbg`/`rmbg-1.4`/`rmbg-2.0`, non-commercial checkpoints), omit `preserve_invariants`, or bypass the `25%` initial `ultra_detail` cap without user approval.
- **NEVER** cross-bleed art styles across genres, leak Dark Romance Lead faces/voices across series, or auto-push a Kaggle kernel via API without explicit per-run user approval.
