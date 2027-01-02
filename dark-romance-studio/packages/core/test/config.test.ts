import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { findWorkspaceRoot, generateStudioConfigJsonSchema, loadStudioConfig, resolveCategoryConfig } from "../src/config/index.js";
import { ALLOWED_COMMERCIAL_LICENSES } from "../src/licenses/schema.js";

test("studio_config.json is valid v3 series mode and schema matches", () => {
  const root = findWorkspaceRoot();
  const cfg = loadStudioConfig();
  assert.equal(cfg.schema_version, "3.0.0");
  assert.equal(cfg.global.series_mode_default, true);
  assert.equal(cfg.global.kaggle.queue_stall_timeout_ms, 600_000);
  assert.equal(cfg.global.antigravity_image_forge.engine, "nano_banana_3");
  assert.equal(cfg.global.antigravity_image_forge.max_concurrent_calls, 3);
  const cat = resolveCategoryConfig(cfg, "dark_romance");
  assert.equal(cat.category.style_pack, "noir_manhwa_cinema");
  assert.equal(cat.activeLanguage, "en");
  assert.equal(cat.category.format_presets.series_mode, true);
  assert.equal(cat.category.format_presets.long_form.min_duration_minutes, 20);
  assert.equal(cat.category.format_presets.long_form.max_duration_minutes, 25);
  assert.ok(ALLOWED_COMMERCIAL_LICENSES.includes("CreativeML-Open-RAIL++-M" as never));
  const schemaPath = join(root, "studio_config.schema.json");
  if (existsSync(schemaPath)) {
    assert.equal(readFileSync(schemaPath, "utf8"), `${JSON.stringify(generateStudioConfigJsonSchema(), null, 2)}\n`);
  }
});
