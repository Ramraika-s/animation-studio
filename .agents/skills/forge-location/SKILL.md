---
name: forge-location
description: "[Scope: dark_romance] Creates, updates, approves, or surgically regenerates Dark Romance / 2.5D recurring Location Bibles (location.json) with lighting variants (day, night, rain) and Checkpoint 2 Contact Sheet PNGs. Use ONLY for Dark Romance 2.5D locations/backgrounds, lighting variants, or Checkpoint 2 approval/regen. Do NOT use for Comedy or History vector backdrops, character portraits, audio indexing, or full episode scripting."
---

# Forge Location Skill (`Scope: dark_romance`)

Produce rich, atmospheric, architecturally consistent 2.5D webtoon environments with lighting/weather variants (`day`, `night`, `rain`, etc.) and a human-approved **Checkpoint 2 Contact Sheet** before episode visuals render. For variant defaults, 3-tier routing (`standard` / `high` / `ultra_detail`), `preserve_invariants`, and batch cap rules, consult [tier-and-variant-spec.md](./references/tier-and-variant-spec.md).

## Target Outcomes
- **Cohesive Atmospheric Environments (`16:9` + `9:16` Ready):** Save `location.json` under `shows/<category>/series/<series_id>/locations/<location_id>/` via `createLocationBible(...)` (`style_prompt`, `master_seed`, `parallax_layers`, and variants `day`, `night`, `rain` starting `"pending"`). Render high-resolution painted backgrounds with consistent architecture, furniture, and perspective across lighting states, with focal composition that reframes cleanly into full-bleed `9:16` Shorts without losing environmental storytelling.
- **Commercial-Safe Forge Stack (`@animation-studio/cloud`):**
  - Master: `black-forest-labs/FLUX.2-klein-4B` (`Apache-2.0`, 4 steps, `guidance_scale=1.0`, CPU offload).
  - Edits: `unsloth/Qwen-Image-Edit-2511-GGUF` (`qwen-image-edit-2511-Q4_K_M.gguf`, `Apache-2.0`) + `lightx2v/Qwen-Image-Edit-2511-Lightning` (`Apache-2.0`), single-process on `cuda:0`.
  - Cloud guard: Build `forge_job.json` via `createInitialForgeJob(...)` with Kaggle T4 default `5400s` wall-clock cutoff; check `.cache/cloud/kaggle_quota.json` first and **STOP to ask the user** (`colab_fallback` vs `local`) if weekly quota is `>= 80%`.
- **Mandatory Checkpoint 2 Review & Surgical Regen:** Unpack via `ingestForgeOutput(...)`, compose labeled `contact_sheet.png` via `composeBibleContactSheet(...)` (`4-step` / `8-step` / `HD` badges), and **STOP** for human approval. Surgically regenerate only rejected variants via `createSurgicalRegenJob(biblePath, slotOverrides)`—auto-escalating to `ultra_detail` (`checkpoint2_regen_escalation`, 32 steps) unless the user requests `"standard"` or `"high"`—without touching approved variants or `master_seed`. Re-ingest and re-present `contact_sheet.png`.
- **Bible & Asset Sync:** Validate against `LocationBibleSchema`, approve final variants via `approveBibleSlots(...)`, update `location_bible.json`, and run `npm run sync:assets` so `assets/assets_index.json` lists `approved_variants`.

## Hard Never-Dos
- **NEVER** ship solid-color voids, placeholder rectangles, warped architecture between variants, or unapproved `"pending"` / `"needs_regen"` variants in `scene.json`.
- **NEVER** use banned models (`FLUX.2 Klein 9B` or any non-commercial checkpoint) or bypass Checkpoint 2 Contact Sheet sign-off.
- **NEVER** omit `preserve_invariants` on edit variants or silently auto-fallback past Kaggle's 80% GPU quota guard.
- **NEVER** load this skill when working on `comedy` or `history`.
