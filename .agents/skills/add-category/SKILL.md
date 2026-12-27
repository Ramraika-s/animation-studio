---
name: add-category
description: Scaffold a brand-new genre/channel category (e.g., horror, sci_fi, mythology) into `studio_config.json`, create its quality-bar rule in `.agents/rules/`, and emit a starter Remotion style pack stub. Do NOT use when producing episodes inside existing categories (`comedy`, `history`, `dark_romance`).
---

# Add Category Skill

## Purpose & Outcome
Add a new commercial-safe genre category cleanly in under 2 minutes with zero core code rewrites, preserving `studio_config.json` schema integrity and Antigravity rule discovery invariants.

## Outcome Flow

### 1. Confirm Category Details
Gather or confirm:
- `category_id` (lowercase `snake_case`, unique, e.g. `horror`, `sci_fi`, `mythology`)
- Optional `display_name`
- Optional `style_pack` (lowercase `snake_case`, defaults to `<category_id>_style`)
- Default `active_language` (`en`, `hi`, or `hinglish` — exactly one enabled by default)

### 2. Preview First with `--dry-run`
- Run: `npm run add:category -- <category_id> --style <style_pack> --lang <en|hi|hinglish> --dry-run`
- Verify the planned `studio_config.json` entry includes `en` captions ON, `hi`/`hinglish` captions OFF, `export_srt: true`, shared `brand_profile`, and valid format presets.

### 3. Scaffold & Validate
- Run without `--dry-run`: `npm run add:category -- <category_id> --style <style_pack> --lang <en|hi|hinglish>`
- Wire the generated style pack import/export into `packages/renderer/src/styles/index.ts`.
- Run `npm run generate:schema && npm run verify:config && npm run build && npm run typecheck && npm run doctor`.

### 4. Hand Off
- Report the new category config block, generated `.agents/rules/<category>-quality-bar.md`, starter style pack path, and remind the user to customize `brand_profile` placeholders (channel name, watermark, stings, palette) before their first episode.
