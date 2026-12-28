---
name: forge-character
description: "[Scope: dark_romance] Creates, updates, approves, or surgically regenerates Dark Romance / 2.5D webtoon Character Bibles (character.json), expression PNGs, and Checkpoint 2 Contact Sheet PNGs. Use ONLY for Dark Romance 2.5D characters, expression sheets, or Checkpoint 2 slot approval/regen. Do NOT use for Comedy (rg_bucket_comic) or History (oversimplified_vector) SVG puppets, location backgrounds, audio indexing, or full episode scripting."
---

# Forge Character Skill (`Scope: dark_romance`)

Produce high-resolution, attractive, identity-locked illustrated characters (cinematic / manhwa-webtoon aesthetic) with crisp expression slots and a human-approved **Checkpoint 2 Contact Sheet** before any episode visuals render. For slot defaults, 3-tier routing (`standard` / `high` / `ultra_detail`), `preserve_invariants`, and the `<= 25%` HD batch cap, consult [tier-and-slot-spec.md](./references/tier-and-slot-spec.md).

## Target Outcomes
- **Attractive, Consistent 2.5D Illustrated Humans:** Save `character.json` under `shows/<category>/series/<series_id>/cast/<character_id>/` via `createCharacterBible(...)` (`style_prompt`, `master_seed`, `voice_lock`, and `mouth_anchor` required only when `lip_sync_mode: "mouth_flaps"`; all slots start `"pending"`). Master portrait and expressions render appealing, anatomically sound men and women with cohesive bone structure, hair, eye color, skin tone, wardrobe, and moody cinematic lighting.
- **Commercial-Safe Forge Stack (`@animation-studio/cloud`):**
  - Master: `black-forest-labs/FLUX.2-klein-4B` (`Apache-2.0`, 4 steps, `guidance_scale=1.0`, CPU offload).
  - Edits: `unsloth/Qwen-Image-Edit-2511-GGUF` (`qwen-image-edit-2511-Q4_K_M.gguf`, `Apache-2.0`) + `lightx2v/Qwen-Image-Edit-2511-Lightning` (`Apache-2.0`), single-process on `cuda:0` to protect Kaggle's 30 GB host RAM.
  - Cutouts: `rembg` (`MIT`, `birefnet-general` default).
  - Cloud guard: Build `forge_job.json` via `createInitialForgeJob(...)` with Kaggle T4 default `5400s` wall-clock cutoff; check `.cache/cloud/kaggle_quota.json` first and **STOP to ask the user** (`colab_fallback` vs `local`) if weekly quota is `>= 80%`.
- **Mandatory Checkpoint 2 Review & Surgical Regen:** Unpack outputs via `ingestForgeOutput(...)`, compose labeled `contact_sheet.png` via `composeBibleContactSheet(...)` (`4-step` / `8-step` / `HD` badges + slot numbers + status), and **STOP** for human approval. Regenerate only rejected slots via `createSurgicalRegenJob(biblePath, slotOverrides)`—auto-escalating to `ultra_detail` (`checkpoint2_regen_escalation`, 32 steps) unless the user requests `"standard"` or `"high"`—while leaving `"approved"` PNGs, `master_seed`, `voice_lock`, and `mouth_anchor` untouched. Re-ingest and re-present `contact_sheet.png`.
- **Clean Asset Indexing:** Approve final slots via `approveBibleSlots(...)`, validate against `CharacterBibleSchema`, and run `npm run sync:assets` so `assets/assets_index.json` lists `approved_expressions`.

## Hard Never-Dos
- **NEVER** fall back to circle-head puppets, geometric placeholder silhouettes, or unapproved `"pending"` / `"needs_regen"` slots in `scene.json`.
- **NEVER** use banned models (`FLUX.2 Klein 9B`, `bria-rmbg` / `rmbg-1.4` / `rmbg-2.0`, or non-commercial checkpoints).
- **NEVER** omit `preserve_invariants` on edit slots, exceed the 25% initial `ultra_detail` cap without explicit user approval, or bypass Checkpoint 2 Contact Sheet sign-off.
- **NEVER** load this skill when working on `comedy` or `history`.
