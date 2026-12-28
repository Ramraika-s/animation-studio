---
name: add-category
description: "[Scope: shared] Scaffolds a brand-new genre/channel category (e.g., horror, sci_fi, mythology) into studio_config.json, creates its flat model_decision quality-bar rule in .agents/rules/, and emits a starter Remotion style pack stub. Use ONLY when the user asks to add a new channel, genre, or show category to the studio. Do NOT use when producing episodes inside existing categories (comedy, history, dark_romance)."
---

# Add Category Skill (`Scope: shared`, Engine v2)

Add a brand-new commercial-safe genre category cleanly so `studio_config.json`, `studio_config.schema.json`, `.agents/rules/`, `GEMINI.md` routing, sharded `assets/library/<id>/`, and `@animation-studio/renderer` remain synchronized with zero core rewrites.

## Target Outcomes
- **Validated Category Parameters & Dry-Run Preview:** Confirm unique lowercase `snake_case` `category_id`, optional `--name "<Display Name>"`, optional `--style <style_pack>`, and `--lang <en|hi|hinglish>`. Preview first with `npm run add:category -- <category_id> [--style <style_pack>] [--lang <en|hi|hinglish>] [--name "<Display Name>"] --dry-run`. Ensure v2 defaults apply (**`burn_captions_16x9: false`, `burn_captions_9x16: false`**, `export_srt: true`, Shorts up to **`120s` max**, shared `brand_profile`).
- **Scoped Outcome-Driven Quality Bar (`< 8 KB`):** Ensure `.agents/rules/<category_id>-quality-bar.md` stays flat, **`< 8,192` bytes**, uses `trigger: model_decision`, defines **Target Outcomes, Craft Standards, and Hard Never-Dos** (including universal Checkpoint 2, `>= 15%` Alpha Edge-Clip, and Clean-Export `verify:exports`), explicitly excludes unrelated genres, and is added to the Genre Routing Table in `GEMINI.md`.
- **Wired Style Pack & Sharded Library:** Register the generated Remotion style pack in `packages/renderer/src/styles/index.ts`, customize its visual craft before production, and scaffold `assets/library/<category_id>/` (`catalog_router.json`, `shards/`, `voices/`).
- **Full Toolchain Verification & Hand-Off:** Run `npm run generate:schema && npm run verify:config && npm run build && npm run typecheck && npm test && npm run doctor` (`0 FAIL`, `< 7 KB` charter, `< 8 KB`/rule, `< 20,000` aggregate tokens), and remind the user to finalize `brand_profile` (channel name, logo/watermark, stings, palette) before Episode 1.

## Hard Never-Dos
- **NEVER** create nested folders under `.agents/rules/`, exceed the `8 KB` (`8,192 B`) per-rule, `7 KB` (`7,168 B`) `GEMINI.md`, or `20,000` aggregate token budget, or omit strict single-genre negative triggers.
- **NEVER** ship burned-in dialogue captions by default, render real episodes with uncustomized stub cards or placeholder channel names (`PLACEHOLDER_*`, `"TBD"`), or skip universal Checkpoint 2 / `verify:exports`.
- **NEVER** load this skill when producing episodes in existing categories (`comedy`, `history`, `dark_romance`).
