---
name: add-category
description: "[Scope: shared] Scaffolds a brand-new genre/channel category (e.g., horror, sci_fi, mythology) into studio_config.json, creates its flat model_decision quality-bar rule in .agents/rules/, and emits a starter Remotion style pack stub. Use ONLY when the user asks to add a new channel, genre, or show category to the studio. Do NOT use when producing episodes inside existing categories (comedy, history, dark_romance)."
---

# Add Category Skill (`Scope: shared`)

Add a brand-new commercial-safe genre category cleanly so `studio_config.json`, `studio_config.schema.json`, `.agents/rules/`, `GEMINI.md` routing, and `@animation-studio/renderer` remain synchronized with zero core rewrites or regressions.

## Target Outcomes
- **Validated Category Parameters & Dry-Run Preview:** Confirm `category_id` (unique lowercase `snake_case`, e.g. `horror`, `sci_fi`, `mythology`), optional `--name "<Display Name>"`, optional `--style <style_pack>` (defaults to `<category_id>_style`), and `--lang <en|hi|hinglish>` (exactly one default `active_language`). Preview first with `npm run add:category -- <category_id> [--style <style_pack>] [--lang <en|hi|hinglish>] [--name "<Display Name>"] --dry-run` to verify `studio_config.json` defaults (`en` captions ON, `hi`/`hinglish` OFF, `export_srt: true`, shared `brand_profile`, format presets), then scaffold without `--dry-run`.
- **Scoped Outcome-Driven Quality Bar:** Ensure `.agents/rules/<category_id>-quality-bar.md` stays flat, `< 5,120` bytes, uses `trigger: model_decision`, defines **Target Outcomes + Hard Never-Dos**, explicitly excludes unrelated genres, and is added to the Genre Routing Table in `GEMINI.md`.
- **Wired Style Pack:** Register the generated Remotion style pack in `packages/renderer/src/styles/index.ts` and customize its visual craft before real episode production (never ship raw stub cards to viewers).
- **Full Toolchain Verification & Hand-Off:** Run `npm run generate:schema && npm run verify:config && npm run build && npm run typecheck && npm test && npm run doctor` (`0 FAIL`, `< 5 KB` rule, `< 20,000` aggregate tokens), report the generated paths, and remind the user to replace `brand_profile` placeholders (channel name, logo/watermark, stings, palette) before Episode 1.

## Hard Never-Dos
- **NEVER** create nested folders under `.agents/rules/`, exceed the `5 KB` per-rule or `20,000` aggregate token budget, or omit strict single-genre negative triggers.
- **NEVER** render real episodes using an uncustomized placeholder style pack stub or placeholder channel names (`PLACEHOLDER_*`, `"My Channel"`, `"TBD"`).
- **NEVER** load this skill when producing episodes in existing categories (`comedy`, `history`, `dark_romance`).
