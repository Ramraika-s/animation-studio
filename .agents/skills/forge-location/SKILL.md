---
name: forge-location
description: "[Scope: shared-forge] Creates, updates, approves, or surgically regenerates 3-plane Location Bibles, lighting variants (day, night, rain), lighting_profile definitions, and Checkpoint 2 Contact Sheet PNGs with raw-pixel PNG scrubbing. Use when forging or approving environment/background raster assets for dark_romance, history (2D inked rooms), or comedy (soft flat-cartoon interiors). Do NOT use for character portraits, audio indexing, or full episode scripting."
---

# Forge Location Skill (`Scope: shared-forge`, Engine v2)

Produce rich, cohesive, art-bible-faithful **3-plane environments** (`Background -> Action Plane -> Foreground Occlusion Plane` aligned to `ground_anchor_y` and `waist_occlusion_y`) with lighting/weather variants, `world_tag` era isolation, clean-room PNG scrubbing, and mandatory **universal Checkpoint 2 Contact Sheet** approval. For variant defaults, 3-tier routing, and `preserve_invariants`, consult [tier-and-variant-spec.md](./references/tier-and-variant-spec.md).

## Target Outcomes
- **Genre-Matched 3-Plane Environments (`16:9` + `9:16` Ready):**
  - **History:** `#1C1815` sepia-inked cel-shaded 2D rooms & exteriors (`war_room`, `battleship_bridge`, `tavern`, etc.)—never realistic oil paintings or photos behind Doodle-Chibi characters.
  - **Comedy:** Softer, lower-contrast flat/pastel everyday interiors with thinner muted outlines so `#1E1B1B` thick-outlined characters pop on mobile `9:16`.
  - **Dark Romance:** Atmospheric Korean manhwa 3-plane parallax locations (`0.30x` / `0.60x` / `1.45x`) declaring a **`lighting_profile`** (key light direction, color temperature, shadow tint) for real-time Remotion relighting of neutral-key wardrobe layers.
- **Sharded Storage & Metadata:** Save series-specific locations under `shows/<category>/series/<series_id>/locations/<location_id>/`; save shared locations under `assets/library/<genre>/locations/<location_id>/` (`catalog_router.json`, `<= 25`/shard, local `manifest.json` with `world_tag`, `associated_sfx[]` ambient beds, `ground_anchor_y`, `waist_occlusion_y`, and license sidecar).
- **Commercial-Safe Forge Stack (`@animation-studio/cloud`):** `FLUX.2-klein-4B` master (`Apache-2.0`, 4 steps), `Qwen-Image-Edit-2511-GGUF` + Lightning edits (`Apache-2.0`, single-process `cuda:0`), `5400s` default cutoff, and strict 80% weekly GPU quota stop (`colab_fallback` vs `local`).
- **Mandatory Kaggle GUI-vs-API Checkpoint:** Before ANY Kaggle Forge run, generate the ready-to-run `.ipynb` + job bundle locally and **STOP to ask the user**: *"Do you want to run this notebook yourself in the Kaggle Web GUI (and return the outputs), or should I push it via the Kaggle API?"* Use **`GPU T4 x2`** (`1×` weekly quota clock; shard heavy single-model batches across `cuda:0` + `cuda:1` for `2×` speed at `1×` cost; run multi-model runs sequentially to stay safely under `30 GiB` host RAM).
- **Layer B Raw-Pixel PNG Scrubbing & Checkpoint 2 Gate:** Rebuild every output PNG from raw pixels (`Pillow` `pnginfo=None` or `magick -strip`) to strip `tEXt`/`iTXt`/`zTXt`/`eXIf`/`caBX` (C2PA), prompts, and seeds before staging. Compose labeled `contact_sheet.png` and **STOP** for human approval. Surgically regenerate only rejected variants (auto-escalating to `ultra_detail` `32 steps` unless overridden) without touching approved variants or `master_seed`. Update `location_bible.json` and run `npm run sync:assets`.

## Hard Never-Dos
- **NEVER** ship solid-color voids (only Comedy `backdrop_mode: "emotion_stage"` is whitelisted), warped architecture across variants, mismatched realism-vs-vector backdrops, or unapproved `"pending"`/`"needs_regen"` variants in `scene.json`.
- **NEVER** use banned models (`FLUX.2 Klein 9B`, non-commercial checkpoints), mix cross-era `world_tag` assets, ship unscrubbed C2PA/prompt PNGs, omit `preserve_invariants`, bypass Kaggle's 80% quota prompt, or auto-push a Kaggle kernel via API without explicit per-run user approval.
