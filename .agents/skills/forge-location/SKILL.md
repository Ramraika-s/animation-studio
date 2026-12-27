---
name: forge-location
description: Create, update, approve, or surgically regenerate Dark Romance / 2.5D recurring Location Bibles (`location.json`) with lighting variants (`day`, `night`, `rain`) and Contact Sheet PNGs. Do NOT use for Comedy or History vector backdrops, character portraits, audio indexing, or full episode scripting.
---

# Forge Location Skill (Dark Romance / 2.5D)

## Purpose & Outcome
Produce a consistent, atmospheric 2.5D Location Bible under `shows/<category>/series/<series_id>/locations/<location_id>/` with approved lighting variants (`day`, `night`, `rain` — extensible), a **Checkpoint 2 Contact Sheet PNG**, updated `location_bible.json`, and valid commercial licenses.

## Approved Stack & Safety
- Master environment & lighting variants: **FLUX.2 Klein 4B** (`Apache-2.0`) + **Qwen-Image-Edit** (`Apache-2.0`) via `@animation-studio/cloud`.
- Never use `FLUX.2 Klein 9B` or any non-commercial model.
- Before pushing to Kaggle, check the 80% weekly GPU quota guard. **If usage `>= 80%`, STOP and ask the user whether to use Google Colab (`colab_fallback`) or Local compute (`local`).**

## Outcome Flow

### 1. Define Location Bible (`location.json`)
- Confirm `series_id`, `location_id` (safe lowercase slug), `name`, atmospheric `style_prompt`, `master_seed`, parallax layer hints, and variants (`day`, `night`, `rain` by default), each starting as `"pending"`.
- Maintain framing compatible with both `16:9` widescreen scenes and native `9:16` Shorts re-composition.

### 2. Generate & Ingest Variants
- Create `forge_job.json` via `@animation-studio/cloud` Forge manager.
- Run on Kaggle T4 × 2 (quota `< 80%`) or emit a Colab `.ipynb` fallback when chosen by the user.
- Ingest via `ingestForgeOutput(...)` to validate commercial licenses, verify Zip-Slip-safe paths, and auto-compose `contact_sheet.png`.

### 3. Checkpoint 2 — Contact Sheet PNG Review (HARD STOP)
- Present `contact_sheet.png` showing labeled lighting variants (`[1: day]`, `[2: night]`, `[3: rain]`).
- **STOP** for explicit approval or surgical regeneration requests (e.g., `"make #2 night moodier with warm window rim light"`).

### 4. Surgical Variant Regeneration (If Requested)
- Call `createSurgicalRegenJob(biblePath, slotOverrides)` to regenerate only the requested lighting slot(s) from the locked master image, preserving approved variants and `master_seed`.
- Re-ingest and present the updated `contact_sheet.png`.

### 5. Finalize & Index
- Mark approved variants `"approved"` in `location.json`.
- Update the series `location_bible.json` index entry (lighting/mood notes and approved variants).
- Run `npm run sync:assets` so `assets/assets_index.json` publishes the approved variants for episode production.
