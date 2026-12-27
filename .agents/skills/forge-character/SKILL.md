---
name: forge-character
description: Create, update, approve, or surgically regenerate Dark Romance / 2.5D webtoon Character Bible sheets (`character.json`), expression PNGs, and Contact Sheet PNGs. Do NOT use for Comedy (`rg_bucket_comic`) or History (`oversimplified_vector`) parametric SVG puppets, location backgrounds, or full episode scripting.
---

# Forge Character Skill (Dark Romance / 2.5D)

## Purpose & Outcome
Produce a consistent, commercial-safe 2.5D Character Bible under `shows/<category>/series/<series_id>/cast/<character_id>/` with an approved **Checkpoint 2 Contact Sheet PNG**, locked `voice_lock`, optional `mouth_anchor`, and valid `Apache-2.0` / `MIT` license records.

## Approved Stack & Safety
- **Master generator:** `black-forest-labs/FLUX.2-klein-4B` (`Apache-2.0`, 4 steps, `guidance_scale=1.0`, CPU offload).
- **Default unified edit engine:** `unsloth/Qwen-Image-Edit-2511-GGUF` (`qwen-image-edit-2511-Q4_K_M.gguf`, `Apache-2.0`) + `lightx2v/Qwen-Image-Edit-2511-Lightning` (`Apache-2.0`), running single-process on `cuda:0` to stay safely inside Kaggle's 30 GB host RAM.
- **Cutouts:** `rembg` (`MIT`, `birefnet-general` default). Never use `FLUX.2 Klein 9B`, `bria-rmbg`, or banned models.
- Before pushing to Kaggle, check the 80% weekly GPU quota guard. **If usage `>= 80%`, STOP and ask the user whether to use Google Colab (`colab_fallback`) or Local compute (`local`).**

## 3-Tier Quality Routing & Anti-Hallucination Guard
Every edit slot requires a non-empty **`preserve_invariants`** lock (bone structure, hairstyle, eye color, clothing folds, posture, framing, art style) and one quality tier:
- **`standard` (`4-step` badge):** Lightning 4-step LoRA (`true_cfg_scale=1.0`). Default for `neutral`, `cold_smirk`, `intense_glare`, `furious`, `soft_smile`, `guarded`, `shocked`.
- **`high` (`8-step` badge):** Lightning 8-step LoRA (`true_cfg_scale=1.0`). Default for `vulnerable` and subtle tear/blush lighting.
- **`ultra_detail` (`HD` badge):** Base model with NO Lightning LoRA (`28–40` steps, default `32`, `true_cfg_scale=4.0`). Allowed ONLY with non-empty `detail_reason` and `detail_trigger` in `"micro_detail_refraction" | "hero_closeup_or_thumbnail" | "checkpoint2_regen_escalation" | "user_explicit_override"`.
- **Batch cap:** Initial batch jobs reject `> 25%` `ultra_detail` slots (rounded up, min 1) unless `allow_ultra_detail_cap_override: true` is explicitly approved by the user.

## Outcome Flow

### 1. Define Character Bible (`character.json`)
- Confirm `series_id`, `character_id`, `name`, locked `style_prompt`, `master_seed`, `voice_lock`, and optional `mouth_anchor` (required only for `lip_sync_mode: "mouth_flaps"`).
- Default expression slots start `"pending"` with `preserve_invariants` and smart tier defaults (`vulnerable` → `high`, others → `standard`).

### 2. Generate & Ingest via Quota-Guarded Cloud Worker
- Build `forge_job.json` with `createInitialForgeJob(...)`, run on Kaggle T4 (quota `< 80%`) or emit Colab `.ipynb` fallback.
- Ingest via `ingestForgeOutput(...)` to validate licenses, unpack PNGs safely, and compose `contact_sheet.png` showing tier badges (`4-step`, `8-step`, `HD`).

### 3. Checkpoint 2 — Contact Sheet PNG Review (HARD STOP)
- Present `contact_sheet.png` to the user and **STOP** for explicit approval or surgical slot feedback (e.g., `"regenerate #4 vulnerable softer with subtle tears"`).

### 4. Surgical Slot Regeneration (Auto-Escalates to `HD`)
- Call `createSurgicalRegenJob(biblePath, slotOverrides)` — automatically escalates rejected slots to `quality_tier: "ultra_detail"` (`checkpoint2_regen_escalation`, 32 steps) unless the user explicitly asks for `"standard"` or `"high"`.
- Untouched `"approved"` PNGs, `master_seed`, `voice_lock`, and `mouth_anchor` stay untouched. Re-ingest and re-present `contact_sheet.png`.

### 5. Finalize & Index
- Mark approved slots `"approved"` in `character.json` and run `npm run sync:assets`.
