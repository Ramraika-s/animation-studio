---
name: forge-character
description: Create, update, approve, or surgically regenerate Dark Romance / 2.5D webtoon Character Bible sheets (`character.json`), expression PNGs, and Contact Sheet PNGs. Do NOT use for Comedy (`rg_bucket_comic`) or History (`oversimplified_vector`) parametric SVG puppets, location backgrounds, or full episode scripting.
---

# Forge Character Skill (Dark Romance / 2.5D)

## Purpose & Outcome
Produce a consistent, commercial-safe 2.5D Character Bible under `shows/<category>/series/<series_id>/cast/<character_id>/` with an approved **Checkpoint 2 Contact Sheet PNG**, locked `voice_lock`, optional `mouth_anchor`, and valid `Apache-2.0` / `MIT` license records.

## Approved Stack & Safety
- Master portrait & consistent edits: **FLUX.2 Klein 4B** (`Apache-2.0`) + **Qwen-Image-Edit** (`Apache-2.0`) + **`rembg`** (`MIT`) via `@animation-studio/cloud` Forge workers.
- Never use banned models (especially `FLUX.2 Klein 9B`, `XTTS-v2`, `edge-tts`, `Fish Audio S2-Pro`) or `Kokoro-82M`.
- Before pushing to Kaggle, check the 80% weekly GPU quota guard. **If usage `>= 80%`, STOP and ask the user whether to use Google Colab (`colab_fallback`) or Local compute (`local`).** Never silently switch backends.

## Outcome Flow

### 1. Define Character Bible (`character.json`)
- Confirm `series_id`, `character_id` (safe lowercase slug), `name`, locked `style_prompt`, `master_seed`, and commercial-safe `voice_lock` (validated against `studio_config.json` and disallowed models).
- Include default expression slots (`neutral`, `cold_smirk`, `intense_glare`, `vulnerable`, `shocked`, `furious`, `soft_smile`, `guarded`), each starting as `"pending"`.
- If the show uses `lip_sync_mode: "mouth_flaps"`, capture `mouth_anchor` (`{ x, y, scale, rotation }`). Keep `mouth_anchor` optional for `"motion_comic_cuts"`.

### 2. Generate via Quota-Guarded Cloud Worker
- Build `forge_job.json` through `@animation-studio/cloud` Forge manager.
- Execute via Kaggle T4 × 2 (when quota `< 80%`) or generate a self-contained Colab `.ipynb` fallback when the user selects `colab_fallback`.
- Ingest completed outputs with `ingestForgeOutput(...)` so licenses are validated, transparent PNGs are unpacked safely, and the Contact Sheet PNG is generated automatically with labeled slot numbers, names, and statuses.

### 3. Checkpoint 2 — Contact Sheet PNG Review (HARD STOP)
- Present the composited `contact_sheet.png` to the user.
- **STOP** and wait for approval or surgical slot feedback (e.g., `"regenerate #4 vulnerable softer with subtle tears"`).

### 4. Surgical Slot Regeneration (If Requested)
- Use `createSurgicalRegenJob(biblePath, slotOverrides)` targeting slots by 1-based index (`#4`) or name (`"vulnerable"`).
- Keep all untouched `"approved"` PNGs, `master_seed`, `voice_lock`, and `mouth_anchor` strictly unchanged.
- Re-ingest and re-present the updated `contact_sheet.png` until every required slot is approved.

### 5. Finalize & Index
- Mark approved slots `"approved"` in `character.json`.
- Run `npm run sync:assets` so `assets/assets_index.json` exposes the newly approved expressions to `produce-episode` and `verify:scene`.
