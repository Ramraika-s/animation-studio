---
name: forge-location
description: Creates, updates, approves, or surgically regenerates Dark Romance / 2.5D recurring Location Bibles (location.json) with lighting variants (day, night, rain) and Checkpoint 2 Contact Sheet PNGs. Use when the user asks to design a 2.5D location/background, generate lighting/weather variants, approve a location Contact Sheet, or regenerate specific location variants. Do NOT use for Comedy or History vector backdrops, character portraits, audio indexing, or full episode scripting.
---

# Forge Location Skill (Dark Romance / 2.5D)

## Approved Stack & Quota Guard
- **Master environment:** `black-forest-labs/FLUX.2-klein-4B` (`Apache-2.0`, 4 steps, `guidance_scale=1.0`, CPU offload).
- **Edit engine:** `unsloth/Qwen-Image-Edit-2511-GGUF` (`qwen-image-edit-2511-Q4_K_M.gguf`, `Apache-2.0`) + `lightx2v/Qwen-Image-Edit-2511-Lightning` (`Apache-2.0`), single-process on `cuda:0`.
- Never use `FLUX.2 Klein 9B` or any non-commercial model.
- **80% Quota Guard:** Before pushing to Kaggle, check weekly GPU usage; if `>= 80%`, **STOP and ask the user** to choose `colab_fallback` or `local`.

For exact default variants, 3-tier routing (`standard` / `high` / `ultra_detail`), `preserve_invariants`, and batch cap rules, read [tier-and-variant-spec.md](./references/tier-and-variant-spec.md).

## Outcome Flow (`@animation-studio/cloud`)
1. **Define Location Bible (`location.json`):** Save under `shows/<category>/series/<series_id>/locations/<location_id>/` via `createLocationBible(...)` with atmospheric `style_prompt`, `master_seed`, parallax layers, and variants (`day`, `night`, `rain` starting `"pending"`). Ensure composition works cleanly for both `16:9` scenes and native `9:16` Shorts reframing.
2. **Generate & Ingest:** Build `forge_job.json` via `createInitialForgeJob(...)`, execute on Kaggle T4 (quota `< 80%`) or Colab fallback, unpack safely via `ingestForgeOutput(...)`, and compose `contact_sheet.png` via `composeBibleContactSheet(...)` (labeled with `4-step`, `8-step`, `HD` badges).
3. **Checkpoint 2 — Contact Sheet Review (HARD STOP):** Present `contact_sheet.png` to the user and **STOP** for approval or variant feedback.
4. **Surgical Variant Regeneration (Auto-`HD`):** Call `createSurgicalRegenJob(biblePath, slotOverrides)`—auto-escalates rejected variants to `ultra_detail` (`checkpoint2_regen_escalation`, 32 steps) unless the user requests `"standard"` or `"high"`. Approved variants and `master_seed` stay untouched. Re-ingest and re-present `contact_sheet.png`.
5. **Approve & Index:** Mark approved variants via `approveBibleSlots(...)`, update `location_bible.json`, and run `npm run sync:assets`.

## Verification Checklist
- [ ] `location.json` validates against `LocationBibleSchema` with zero banned models.
- [ ] `contact_sheet.png` shows labeled lighting variants with tier badges and is explicitly approved.
- [ ] `location_bible.json` updated and `npm run sync:assets` lists `approved_variants` in `assets/assets_index.json`.
