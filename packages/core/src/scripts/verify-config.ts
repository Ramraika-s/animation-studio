import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ALLOWED_COMMERCIAL_LICENSES,
  BANNED_NON_COMMERCIAL_MODELS,
  EpisodeLicenseManifestSchema,
  MAYA2_MIMI_ATTRIBUTION,
  StudioConfigSchema,
  createEpisodeLicenseManifest,
  findWorkspaceRoot,
  generateStudioConfigJsonSchema,
  isCommercialSafeLicense,
  loadStudioConfig,
  resolveCategoryConfig,
  type LanguagePreset,
} from "../index.js";

const workspaceRoot = findWorkspaceRoot();
const configPath = join(workspaceRoot, "studio_config.json");
const schemaPath = join(workspaceRoot, "studio_config.schema.json");

// 1. Validate studio_config.json against strict Zod schema
const config = loadStudioConfig(configPath);
assert.equal(config.global.default_fps, 24);
assert.equal(config.global.character_animation_cadence_fps, 12);
assert.equal(config.global.audio_loudness_target_lufs, -14);
assert.equal(config.global.kaggle_quota_guard.max_weekly_quota_percent, 80);
assert.equal(config.global.kaggle_quota_guard.on_quota_exceeded, "prompt_user");
assert.deepEqual(config.global.kaggle_quota_guard.quota_exceeded_choices, [
  "colab_fallback",
  "local",
]);
assert.equal(config.voice_routing.kaggle.en.engine, "voxcpm2");
assert.equal(config.voice_routing.kaggle.hi.engine, "maya2_native");
assert.equal(config.voice_routing.kaggle.hinglish.engine, "maya2_native");
assert.equal(config.voice_routing.kaggle.hi.required_attribution, MAYA2_MIMI_ATTRIBUTION);
assert.equal(config.voice_routing.kaggle.hinglish.required_attribution, MAYA2_MIMI_ATTRIBUTION);
assert.equal(config.voice_routing.local.en.engine, "orpheus_3b");
assert.equal(config.voice_routing.local.hi.engine, "indic_parler_tts");
assert.equal(config.voice_routing.local.hinglish.engine, "indic_parler_tts");
assert.equal(config.global.kaggle.secrets_dataset_slug, "animation-studio-secrets");
assert.equal(
  config.global.kaggle.secrets_dataset_ref,
  "shivamramraika/animation-studio-secrets",
);
assert.equal(
  config.model_registry.audio_forge.moss_soundeffect_v2.repo_id,
  "OpenMOSS-Team/MOSS-SoundEffect-v2.0",
);
assert.equal(config.model_registry.audio_forge.moss_soundeffect_v2.max_duration_sec, 30);
assert.equal(config.model_registry.audio_forge.moss_soundeffect_v2.sample_rate, 48000);
assert.equal(
  config.model_registry.audio_forge.ace_step_1_5.repo_id,
  "ACE-Step/acestep-v15-xl-turbo-diffusers",
);
assert.equal(config.model_registry.voice.voxcpm2.repo_id, "openbmb/VoxCPM2");
assert.equal(config.model_registry.voice.maya2_native.repo_id, "maya-research/maya2-native");
assert.equal(config.model_registry.voice.maya2_native.required_attribution, MAYA2_MIMI_ATTRIBUTION);
assert.equal(config.model_registry.voice.qwen3_tts.repo_id, "Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign");
assert.equal(config.model_registry.voice.dia_1_6b.repo_id, "nari-labs/dia");
assert.equal(config.model_registry.voice.orpheus_3b.repo_id, "canopylabs/orpheus-3b-0.1-ft");
assert.equal(config.model_registry.voice.orpheus_3b.gguf_repo_id, "unsloth/orpheus-3b-0.1-ft-GGUF");
assert.equal(config.model_registry.voice.orpheus_3b.gguf_filename, "orpheus-3b-0.1-ft-Q8_0.gguf");
assert.equal(config.model_registry.voice.orpheus_3b.gguf_quant, "Q8_0");
assert.equal(config.model_registry.voice.indic_parler_tts.repo_id, "ai4bharat/indic-parler-tts");
assert.equal(config.model_registry.voice.indic_speak.repo_id, "bodhan-ai/indic-speak");
assert.equal(config.model_registry.voice.indic_speak.license, "Indic-Open-Model-1.0");
assert.equal(config.model_registry.voice.indic_speak.supports_emotion_tags, false);
assert.equal(config.model_registry.voice.indic_speak.supports_cloning, false);
assert.equal(config.model_registry.alignment.maya_transcribe.repo_id, "maya-research/maya-transcribe");
assert.equal(config.model_registry.alignment.faster_whisper.repo_id, "SYSTRAN/faster-whisper");
assert.equal(config.model_registry.forge.flux2_klein_4b.repo_id, "black-forest-labs/FLUX.2-klein-4B");
assert.equal(
  config.model_registry.forge.qwen_image_edit.repo_id,
  "unsloth/Qwen-Image-Edit-2511-GGUF",
);
assert.equal(
  config.model_registry.forge.qwen_image_edit.gguf_filename,
  "qwen-image-edit-2511-Q4_K_M.gguf",
);
assert.equal(
  config.model_registry.forge.qwen_image_edit.lightning_repo_id,
  "lightx2v/Qwen-Image-Edit-2511-Lightning",
);
assert.equal(config.model_registry.forge.rembg.default_model, "birefnet-general");
assert.deepEqual(config.model_registry.forge.rembg.allowed_models, [
  "birefnet-general",
  "u2net",
  "isnet-general-use",
]);
for (const bucket of ["kaggle", "local"] as const) {
  for (const lang of ["en", "hi", "hinglish"] as const) {
    const route = config.voice_routing[bucket][lang];
    const reg = config.model_registry.voice[route.engine];
    assert.equal(route.repo_id, reg.repo_id);
    assert.equal(route.repo_url, reg.repo_url);
  }
}
assert.equal(config.global.local_vlm.backend, "llama_cpp");
assert.equal(config.global.local_vlm.server_binary, "llama.cpp/build/bin/llama-server");
assert.equal(config.global.local_vlm.model_path, "models/Qwen3.5-4B-UD-Q8_K_XL.gguf");
assert.equal(config.global.local_vlm.mmproj_path, "models/mmproj-F16.gguf");
assert.equal(config.global.local_vlm.reasoning_budget, 0);
assert.equal(config.global.local_vlm.lifecycle, "on_demand");
assert.equal(config.global.strict_commercial_licenses, true);
console.log("[PASS] studio_config.json validated against StudioConfigSchema (incl. model_registry, voice_routing, local_vlm & quota guard)");

// 2. Verify studio_config.schema.json is present and up to date
assert.ok(existsSync(schemaPath), `Missing ${schemaPath} — run npm run generate:schema`);
const expectedSchema = `${JSON.stringify(generateStudioConfigJsonSchema(), null, 2)}\n`;
const actualSchema = readFileSync(schemaPath, "utf8");
assert.equal(
  actualSchema,
  expectedSchema,
  "studio_config.schema.json is out of sync with StudioConfigSchema — run npm run generate:schema",
);
console.log("[PASS] studio_config.schema.json matches StudioConfigSchema");

// 3. Verify launch categories, locked brand profiles, style packs, lip sync, and caption presets
const unburnedLanguagePresets: Record<"en" | "hi" | "hinglish", LanguagePreset> = {
  en: { burn_captions_16x9: false, burn_captions_9x16: false, export_srt: true },
  hi: { burn_captions_16x9: false, burn_captions_9x16: false, export_srt: true },
  hinglish: { burn_captions_16x9: false, burn_captions_9x16: false, export_srt: true },
};

const launchExpectations = [
  {
    id: "comedy",
    style_pack: "snappy_flat_toon",
    lip_sync_mode: "rhubarb_mouth_flaps",
    active_language: "hinglish",
    channel_name: "Zero Survival Skills",
    handle: "@zero_survivalskills",
    logo_path: "assets/shared/branding/zero-survival-skills.png",
    burn_captions_16x9: false,
    burn_captions_9x16: false,
    mid_video_cta: "none",
    min_duration_minutes: 9,
    max_duration_minutes: 13,
    primary: "#9E3E3F",
    secondary: "#EFE3E3",
    background: "#221D1D",
    presets: unburnedLanguagePresets,
  },
  {
    id: "history",
    style_pack: "parchment_doodle_atlas",
    lip_sync_mode: "rhubarb_mouth_flaps",
    active_language: "en",
    channel_name: "Buried Timeline",
    handle: "@buriedtimeline_zero",
    logo_path: "assets/shared/branding/buried-timeline.png",
    burn_captions_16x9: false,
    burn_captions_9x16: false,
    mid_video_cta: "subtle_lower_third",
    min_duration_minutes: 10,
    max_duration_minutes: 15,
    primary: "#E8B86D",
    secondary: "#F5EAD4",
    background: "#1C2522",
    presets: unburnedLanguagePresets,
  },
  {
    id: "dark_romance",
    style_pack: "noir_manhwa_cinema",
    lip_sync_mode: "configurable_per_show",
    active_language: "en",
    channel_name: "Midnight Alibi",
    handle: "@midnight_alibi",
    logo_path: "assets/shared/branding/midnight-alibi.png",
    burn_captions_16x9: false,
    burn_captions_9x16: false,
    mid_video_cta: "none",
    min_duration_minutes: 9,
    max_duration_minutes: 12,
    primary: "#8B1E2D",
    secondary: "#C8CCD2",
    background: "#070709",
    presets: unburnedLanguagePresets,
  },
] as const;

for (const expected of launchExpectations) {
  const cat = config.categories[expected.id];
  assert.ok(cat, `Missing launch category: ${expected.id}`);
  assert.equal(cat.style_pack, expected.style_pack);
  assert.equal(cat.lip_sync_mode, expected.lip_sync_mode);
  assert.equal(cat.active_language, expected.active_language);
  assert.equal(cat.brand_profile.channel_name, expected.channel_name);
  assert.equal(cat.brand_profile.handle, expected.handle);
  assert.equal(cat.brand_profile.logo_path, expected.logo_path);
  assert.equal(cat.brand_profile.burn_captions_16x9, expected.burn_captions_16x9);
  assert.equal(cat.brand_profile.burn_captions_9x16, expected.burn_captions_9x16);
  assert.equal(cat.brand_profile.burn_watermark_16x9, false);
  assert.equal(cat.brand_profile.burn_watermark_9x16, true);
  assert.equal(cat.brand_profile.watermark_opacity, 0.3);
  assert.equal(cat.brand_profile.intro_style, "cold_open_then_sting");
  assert.equal(cat.brand_profile.outro_end_screen_sec, 10);
  assert.equal(cat.brand_profile.mid_video_cta, expected.mid_video_cta);
  assert.equal(cat.format_presets.long_form.min_duration_minutes, expected.min_duration_minutes);
  assert.equal(cat.format_presets.long_form.max_duration_minutes, expected.max_duration_minutes);
  assert.equal(cat.format_presets.shorts.min_count_per_episode, 2);
  assert.equal(cat.format_presets.shorts.max_count_per_episode, 4);
  assert.equal(cat.format_presets.shorts.min_duration_seconds, 30);
  assert.equal(cat.format_presets.shorts.max_duration_seconds, 120);
  assert.equal(cat.brand_profile.color_palette.primary, expected.primary);
  assert.equal(cat.brand_profile.color_palette.secondary, expected.secondary);
  assert.equal(cat.brand_profile.color_palette.background, expected.background);
  assert.deepEqual(cat.language_presets, expected.presets);
}
assert.equal(config.categories.comedy?.brand_profile.color_palette.muted, "#5C5151");
assert.equal(config.categories.history?.brand_profile.color_palette.muted, "#5E7574");
assert.equal(config.categories.dark_romance?.brand_profile.color_palette.surface, "#1C1E22");
assert.equal(config.categories.dark_romance?.brand_profile.color_palette.text, "#F2F4F7");
assert.deepEqual(
  config.categories.dark_romance?.supported_show_lip_sync_modes,
  ["expression_swaps", "mouth_flaps", "motion_comic_cuts"],
);
assert.equal(config.categories.dark_romance?.default_show_lip_sync_mode, "expression_swaps");
console.log("[PASS] Launch categories (Zero Survival Skills, Buried Timeline, Midnight Alibi) and v2 caption/watermark/Shorts presets verified");

// 4. Verify ad-hoc language & --burn-captions overrides do not mutate config
const historyBefore = config.categories.history?.active_language;
const resolvedOverride = resolveCategoryConfig(config, "history", { language: "hinglish" });
assert.equal(resolvedOverride.activeLanguage, "hinglish");
assert.equal(resolvedOverride.isLanguageOverride, true);
assert.equal(resolvedOverride.captionPreset.burn_captions_16x9, false);
assert.equal(resolvedOverride.captionPreset.burn_captions_9x16, false);
assert.equal(resolvedOverride.captionPreset.export_srt, true);
assert.equal(config.categories.history?.active_language, historyBefore);
const burnOverride = resolveCategoryConfig(config, "comedy", { burnCaptions: true });
assert.equal(burnOverride.captionPreset.burn_captions_16x9, true);
assert.equal(burnOverride.captionPreset.burn_captions_9x16, true);
assert.equal(config.categories.comedy?.brand_profile.burn_captions_16x9, false);
console.log("[PASS] Ad-hoc language and burnCaptions overrides work without mutating studio_config");

// 5. Verify extensible CategoryConfigSchema supports additional categories without core edits
const comedyTemplate = config.categories.comedy;
assert.ok(comedyTemplate);
const extendedConfig = {
  ...config,
  categories: {
    ...config.categories,
    sci_fi_demo: {
      ...comedyTemplate,
      display_name: "Sci-Fi Demo",
      style_pack: "retro_cel_scifi",
    },
  },
};
const extResult = StudioConfigSchema.safeParse(extendedConfig);
assert.ok(extResult.success, "Extended config with additional category should validate");
console.log("[PASS] Extensible CategoryConfigSchema accepts custom categories");

// 6. Verify commercial license ledger allowlist and non-commercial/banned rejections
const now = new Date().toISOString();
const allowedEntries = ALLOWED_COMMERCIAL_LICENSES.map((license, idx) => {
  assert.equal(isCommercialSafeLicense(license), true);
  const needsAttr = idx === 0 || license === "CC-BY-4.0";
  return {
    asset_id: `asset_${idx + 1}`,
    kind: "other" as const,
    name: `Commercial Safe Asset ${idx + 1}`,
    provider_or_author: "Studio Verification",
    license,
    attribution_required: needsAttr,
    ...(needsAttr
      ? {
          attribution_text:
            license === "CC-BY-4.0"
              ? MAYA2_MIMI_ATTRIBUTION
              : "Credit: Approved Creator (Apache-2.0)",
        }
      : {}),
    verified_at: now,
  };
});
const validManifest = createEpisodeLicenseManifest({
  episode_id: "verify_ep_01",
  category: "comedy",
  entries: allowedEntries,
});
assert.equal(validManifest.commercial_safe, true);
assert.equal(validManifest.entries.length, ALLOWED_COMMERCIAL_LICENSES.length);

for (const badLicense of ["CC-BY-NC-4.0", "Research-Only", "GPL-3.0-NC"]) {
  assert.equal(isCommercialSafeLicense(badLicense), false);
  const badResult = EpisodeLicenseManifestSchema.safeParse({
    schema_version: "1.0.0",
    episode_id: "bad_ep",
    category: "comedy",
    commercial_safe: true,
    generated_at: now,
    entries: [
      {
        asset_id: "bad_1",
        kind: "bgm",
        name: "Unauthorized Track",
        provider_or_author: "Unknown",
        license: badLicense,
        verified_at: now,
      },
    ],
  });
  assert.equal(badResult.success, false, `License ${badLicense} must be rejected`);
}

for (const bannedModel of BANNED_NON_COMMERCIAL_MODELS) {
  const badModelResult = EpisodeLicenseManifestSchema.safeParse({
    schema_version: "1.0.0",
    episode_id: "bad_model_ep",
    category: "history",
    commercial_safe: true,
    generated_at: now,
    entries: [
      {
        asset_id: "bad_model",
        kind: "voice_model",
        name: bannedModel,
        provider_or_author: "External",
        license: "MIT",
        verified_at: now,
      },
    ],
  });
  assert.equal(badModelResult.success, false, `Banned model ${bannedModel} must be rejected`);
}
console.log(
  `[PASS] License ledger allows ${ALLOWED_COMMERCIAL_LICENSES.length} commercial licenses and rejects non-commercial licenses + ${BANNED_NON_COMMERCIAL_MODELS.length} banned models`,
);

console.log("\nAll studio configuration and license ledger checks passed.");
