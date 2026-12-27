---
name: add-category
description: Scaffolds a brand-new genre/channel category (e.g., horror, sci_fi, mythology) into studio_config.json, creates its flat model_decision quality-bar rule in .agents/rules/, and emits a starter Remotion style pack stub. Use when the user asks to add a new channel, genre, or show category to the studio. Do NOT use when producing episodes inside existing categories (comedy, history, dark_romance).
---

# Add Category Skill

## Purpose & Outcome
Add a commercial-safe genre category cleanly in under 2 minutes without core code rewrites, keeping `studio_config.json`, `studio_config.schema.json`, `.agents/rules/`, and `@animation-studio/renderer` synchronized.

## Outcome Flow
1. **Confirm Category Parameters:**
   - `category_id` (unique lowercase `snake_case`, e.g., `horror`, `sci_fi`, `mythology`)
   - `--name "<Display Name>"` (optional human-readable label)
   - `--style <style_pack>` (optional lowercase `snake_case`, defaults to `<category_id>_style`)
   - `--lang <en|hi|hinglish>` (default `active_language` — exactly one active by default)
2. **Preview First (`--dry-run`):**
   ```bash
   npm run add:category -- <category_id> [--style <style_pack>] [--lang <en|hi|hinglish>] [--name "<Display Name>"] --dry-run
   ```
   Verify planned `studio_config.json` defaults (`en` captions ON, `hi`/`hinglish` captions OFF, `export_srt: true`, shared `brand_profile`, format presets).
3. **Scaffold & Wire Style Pack:**
   - Re-run without `--dry-run`.
   - Register the generated style pack stub in `packages/renderer/src/styles/index.ts`.
   - Ensure the generated `.agents/rules/<category_id>-quality-bar.md` stays flat, `< 4,096` bytes, with `trigger: model_decision` and a clear `description`.
4. **Validate Full Toolchain:**
   ```bash
   npm run generate:schema && npm run verify:config && npm run build && npm run typecheck && npm test && npm run doctor
   ```

## Verification & Hand-Off
- [ ] `npm run doctor` reports `0 FAIL` (schema in sync, rule budget `< 4 KB`, aggregate tokens `< 20,000`).
- [ ] Report the new `studio_config.json` entry, generated `.agents/rules/<category_id>-quality-bar.md`, and style pack path, and remind the user to replace `brand_profile` placeholders (channel name, logo/watermark, stings, palette) before their first episode.
