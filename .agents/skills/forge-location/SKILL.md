---
name: forge-location
description: Create, update, approve, or surgically regenerate Dark Romance / 2.5D recurring Location Bibles (`location.json`) with lighting variants (`day`, `night`, `rain`) and Contact Sheet PNGs. Do NOT use for Comedy or History vector backdrops, character portraits, audio indexing, or full episode scripting.
---

# Forge Location Skill (Dark Romance / 2.5D)

## Purpose & Outcome
Produce a consistent, atmospheric 2.5D Location Bible under `shows/<category>/series/<series_id>/locations/<location_id>/` with approved lighting variants (`day`, `night`, `rain`), a **Checkpoint 2 Contact Sheet PNG**, updated `location_bible.json`, and valid commercial licenses.

## Approved Stack & Safety
- **Master environment:** `black-forest-labs/FLUX.2-klein-4B` (`Apache-2.0`, 4 steps, `guidance_scale=1.0`, CPU offload).
- **Default unified edit engine:** `unsloth/Qwen-Image-Edit-2511-GGUF` (`qwen-image-edit-2511-Q4_K_M.gguf`, `Apache-2.0`) + `lightx2v/Qwen-Image-Edit-2511-Lightning` (`Apache-2.0`), running single-process on `cuda:0` to stay safely inside Kaggle's 30 GB host RAM.
- Never use `FLUX.2 Klein 9B` or any non-commercial model.
- Before pushing to Kaggle, check the 80% weekly GPU quota guard. **If usage `>= 80%`, STOP and ask the user whether to use Google Colab (`colab_fallback`) or Local compute (`local`).**

## 3-Tier Quality Routing & Anti-Hallucination Guard
Every variant edit slot requires a non-empty **`preserve_invariants`** lock (architecture, furniture, camera framing, perspective, props, art style) and one tier:
- **`standard` (`4-step` badge):** Lightning 4-step LoRA (`true_cfg_scale=1.0`). Default for `day` and `night` lighting swaps.
- **`high` (`8-step` badge):** Lightning 8-step LoRA (`true_cfg_scale=1.0`). Default for `rain`, `storm`, and `fog` atmosphere swaps.
- **`ultra_detail` (`HD` badge):** Base model with NO Lightning LoRA (`28–40` steps, default `32`, `true_cfg_scale=4.0`). Allowed ONLY with non-empty `detail_reason` and explicit `detail_trigger` (`"micro_detail_refraction" | "hero_closeup_or_thumbnail" | "checkpoint2_regen_escalation" | "user_explicit_override"`).
- **Batch cap:** Initial batch jobs reject `> 25%` `ultra_detail` slots (rounded up, min 1) unless `allow_ultra_detail_cap_override: true` is explicitly approved by the user.

## Outcome Flow

### 1. Define Location Bible (`location.json`)
- Confirm `series_id`, `location_id`, `name`, atmospheric `style_prompt`, `master_seed`, parallax layers, and variants (`day`, `night`, `rain`), starting `"pending"` with `preserve_invariants` and smart tier defaults (`rain` → `high`, `day`/`night` → `standard`).
- Keep framing compatible with both `16:9` widescreen scenes and native `9:16` Shorts re-composition.

### 2. Generate & Ingest Variants
- Build `forge_job.json` via `createInitialForgeJob(...)`, run on Kaggle T4 (quota `< 80%`) or Colab `.ipynb` fallback.
- Ingest via `ingestForgeOutput(...)` to validate licenses, verify Zip-Slip-safe paths, and compose `contact_sheet.png` with tier badges (`4-step`, `8-step`, `HD`).

### 3. Checkpoint 2 — Contact Sheet PNG Review (HARD STOP)
- Present `contact_sheet.png` showing labeled variants with tier badges and **STOP** for approval or surgical regeneration feedback.

### 4. Surgical Variant Regeneration (Auto-Escalates to `HD`)
- Call `createSurgicalRegenJob(biblePath, slotOverrides)` — automatically escalates rejected variants to `quality_tier: "ultra_detail"` (`checkpoint2_regen_escalation`, 32 steps) unless the user explicitly asks for `"standard"` or `"high"`.
- Approved variants and `master_seed` stay untouched. Re-ingest and re-present `contact_sheet.png`.

### 5. Finalize & Index
- Mark approved variants `"approved"` in `location.json`, update `location_bible.json`, and run `npm run sync:assets`.
