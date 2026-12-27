---
name: forge-character
description: Creates, updates, approves, or surgically regenerates Dark Romance / 2.5D webtoon Character Bibles (character.json), expression PNGs, and Checkpoint 2 Contact Sheet PNGs. Use when the user asks to design a 2.5D character, generate character expressions, review or approve a character Contact Sheet, or regenerate specific character slots. Do NOT use for Comedy (rg_bucket_comic) or History (oversimplified_vector) SVG puppets, location backgrounds, audio indexing, or full episode scripting.
---

# Forge Character Skill (Dark Romance / 2.5D)

## Approved Stack & Quota Guard
- **Master generator:** `black-forest-labs/FLUX.2-klein-4B` (`Apache-2.0`, 4 steps, `guidance_scale=1.0`, CPU offload).
- **Edit engine:** `unsloth/Qwen-Image-Edit-2511-GGUF` (`qwen-image-edit-2511-Q4_K_M.gguf`, `Apache-2.0`) + `lightx2v/Qwen-Image-Edit-2511-Lightning` (`Apache-2.0`), single-process on `cuda:0`.
- **Cutouts:** `rembg` (`MIT`, `birefnet-general` default). Never use `FLUX.2 Klein 9B`, `bria-rmbg`, or banned models.
- **80% Quota Guard:** Before pushing to Kaggle, check weekly GPU usage; if `>= 80%`, **STOP and ask the user** to choose `colab_fallback` or `local`.

For exact default slots, 3-tier routing (`standard` / `high` / `ultra_detail`), `preserve_invariants`, and the `<= 25%` HD batch cap, read [tier-and-slot-spec.md](./references/tier-and-slot-spec.md).

## Outcome Flow (`@animation-studio/cloud`)
1. **Define Character Bible (`character.json`):** Save under `shows/<category>/series/<series_id>/cast/<character_id>/` via `createCharacterBible(...)` with `style_prompt`, `master_seed`, `voice_lock`, and `mouth_anchor` (required only when `lip_sync_mode` is `"mouth_flaps"`). All slots start `"pending"`.
2. **Generate & Ingest:** Build `forge_job.json` with `createInitialForgeJob(...)`, execute on Kaggle T4 (quota `< 80%`) or Colab fallback, then unpack safely via `ingestForgeOutput(...)` and compose `contact_sheet.png` via `composeBibleContactSheet(...)` (labeled with `4-step`, `8-step`, `HD` badges).
3. **Checkpoint 2 — Contact Sheet Review (HARD STOP):** Present `contact_sheet.png` to the user and **STOP** for approval or slot-level feedback.
4. **Surgical Slot Regeneration (Auto-`HD`):** For rejected slots, call `createSurgicalRegenJob(biblePath, slotOverrides)`—auto-escalates to `ultra_detail` (`checkpoint2_regen_escalation`, 32 steps) unless the user requests `"standard"` or `"high"`. Untouched `"approved"` PNGs, `master_seed`, `voice_lock`, and `mouth_anchor` remain unchanged. Re-ingest and re-present `contact_sheet.png`.
5. **Approve & Index:** Mark approved slots via `approveBibleSlots(...)` and run `npm run sync:assets`.

## Verification Checklist
- [ ] `character.json` validates against `CharacterBibleSchema` with zero banned models.
- [ ] `contact_sheet.png` rendered with slot numbers, status, and tier badges, and explicitly approved by the user.
- [ ] `npm run sync:assets` lists the character and its `approved_expressions` in `assets/assets_index.json`.
