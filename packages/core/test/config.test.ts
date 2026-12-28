import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  MAYA2_MIMI_ATTRIBUTION,
  StudioConfigSchema,
  findWorkspaceRoot,
  loadStudioConfig,
  resolveCategoryConfig,
  type ComputeMode,
  type LanguageCode,
} from "../src/index.js";

const workspaceRoot = findWorkspaceRoot();
const configPath = join(workspaceRoot, "studio_config.json");

describe("studio_config.json & loader", () => {
  it("loads studio_config.json with expected launch invariants", () => {
    const config = loadStudioConfig(configPath);
    assert.equal(config.$schema, "./studio_config.schema.json");
    assert.equal(config.schema_version, "1.0.0");

    assert.equal(config.global.default_fps, 24);
    assert.equal(config.global.character_animation_cadence_fps, 12);
    assert.equal(config.global.audio_loudness_target_lufs, -14);
    assert.equal(config.global.compute_mode, "local");
    assert.equal(config.global.kaggle_quota_guard.max_weekly_quota_percent, 80);
    assert.equal(config.global.local_vlm.backend, "llama_cpp");
    assert.equal(config.global.local_vlm.server_binary, "llama.cpp/build/bin/llama-server");
    assert.equal(config.global.local_vlm.model_path, "models/Qwen3.5-4B-UD-Q8_K_XL.gguf");
    assert.equal(config.global.local_vlm.mmproj_path, "models/mmproj-F16.gguf");
    assert.equal(config.global.local_vlm.reasoning_budget, 0);
    assert.equal(config.global.local_vlm.lifecycle, "on_demand");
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
    assert.deepEqual(config.voice_routing.local.en.fallback_engines, ["voxcpm2"]);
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
    assert.equal(config.model_registry.voice.orpheus_3b.gated, true);
    assert.equal(config.model_registry.voice.orpheus_3b.gguf_repo_id, "unsloth/orpheus-3b-0.1-ft-GGUF");
    assert.equal(config.model_registry.voice.orpheus_3b.gguf_filename, "orpheus-3b-0.1-ft-Q8_0.gguf");
    assert.equal(config.model_registry.voice.orpheus_3b.gguf_quant, "Q8_0");
    assert.equal(config.model_registry.voice.indic_parler_tts.repo_id, "ai4bharat/indic-parler-tts");
    assert.equal(config.model_registry.voice.indic_speak.repo_id, "bodhan-ai/indic-speak");
    assert.equal(config.model_registry.voice.indic_speak.license, "Indic-Open-Model-1.0");
    assert.equal(config.model_registry.voice.indic_speak.supports_emotion_tags, false);
    assert.equal(config.model_registry.voice.indic_speak.supports_cloning, false);
    assert.equal(
      config.model_registry.voice.indic_speak.required_attribution,
      "Built with Indic-Speak from Bodhan AI / AI4Bharat.",
    );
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
    assert.equal(config.voice_routing.kaggle.en.repo_id, "openbmb/VoxCPM2");
    assert.equal(config.voice_routing.kaggle.hi.repo_url, "https://huggingface.co/maya-research/maya2-native");
    assert.equal(config.global.strict_commercial_licenses, true);

    const unburnedPresets = {
      en: { burn_captions_16x9: false, burn_captions_9x16: false, export_srt: true },
      hi: { burn_captions_16x9: false, burn_captions_9x16: false, export_srt: true },
      hinglish: { burn_captions_16x9: false, burn_captions_9x16: false, export_srt: true },
    };

    for (const id of ["comedy", "history", "dark_romance"] as const) {
      const cat = config.categories[id];
      assert.ok(cat, `missing category ${id}`);
      assert.ok(["en", "hi", "hinglish"].includes(cat.active_language));
      assert.deepEqual(cat.language_presets, unburnedPresets);
      assert.equal(cat.brand_profile.intro_style, "cold_open_then_sting");
      assert.equal(cat.brand_profile.burn_watermark_16x9, false);
      assert.equal(cat.brand_profile.burn_watermark_9x16, true);
      assert.equal(cat.brand_profile.watermark_opacity, 0.3);
      assert.equal(cat.brand_profile.outro_end_screen_sec, 10);
      assert.ok(cat.brand_profile.typography);
      assert.ok(cat.brand_profile.intro_sting_path.length > 0);
      assert.ok(cat.brand_profile.outro_sting_path.length > 0);
      assert.equal(cat.format_presets.shorts.aspect_ratio, "9:16");
      assert.equal(cat.format_presets.shorts.min_count_per_episode, 2);
      assert.equal(cat.format_presets.shorts.max_count_per_episode, 4);
      assert.equal(cat.format_presets.shorts.min_duration_seconds, 30);
      assert.equal(cat.format_presets.shorts.max_duration_seconds, 120);
    }

    // Locked channel brand profiles & palettes
    assert.equal(config.categories.comedy?.active_language, "hinglish");
    assert.equal(config.categories.comedy?.brand_profile.channel_name, "Zero Survival Skills");
    assert.equal(config.categories.comedy?.brand_profile.handle, "@zero_survivalskills");
    assert.equal(config.categories.comedy?.brand_profile.logo_path, "assets/shared/branding/zero-survival-skills.png");
    assert.equal(config.categories.comedy?.brand_profile.burn_captions_16x9, false);
    assert.equal(config.categories.comedy?.brand_profile.burn_captions_9x16, false);
    assert.equal(config.categories.comedy?.brand_profile.color_palette.primary, "#9E3E3F");
    assert.equal(config.categories.comedy?.brand_profile.color_palette.secondary, "#EFE3E3");
    assert.equal(config.categories.comedy?.brand_profile.color_palette.background, "#221D1D");
    assert.equal(config.categories.comedy?.brand_profile.color_palette.muted, "#5C5151");

    assert.equal(config.categories.history?.active_language, "en");
    assert.equal(config.categories.history?.brand_profile.channel_name, "Buried Timeline");
    assert.equal(config.categories.history?.brand_profile.handle, "@buriedtimeline_zero");
    assert.equal(config.categories.history?.brand_profile.logo_path, "assets/shared/branding/buried-timeline.png");
    assert.equal(config.categories.history?.brand_profile.burn_captions_16x9, false);
    assert.equal(config.categories.history?.brand_profile.burn_captions_9x16, false);
    assert.equal(config.categories.history?.brand_profile.color_palette.primary, "#E8B86D");
    assert.equal(config.categories.history?.brand_profile.color_palette.secondary, "#F5EAD4");
    assert.equal(config.categories.history?.brand_profile.color_palette.background, "#1C2522");
    assert.equal(config.categories.history?.brand_profile.color_palette.muted, "#5E7574");

    assert.equal(config.categories.dark_romance?.active_language, "en");
    assert.equal(config.categories.dark_romance?.brand_profile.channel_name, "Midnight Alibi");
    assert.equal(config.categories.dark_romance?.brand_profile.handle, "@midnight_alibi");
    assert.equal(config.categories.dark_romance?.brand_profile.logo_path, "assets/shared/branding/midnight-alibi.png");
    assert.equal(config.categories.dark_romance?.brand_profile.burn_captions_16x9, false);
    assert.equal(config.categories.dark_romance?.brand_profile.burn_captions_9x16, false);
    assert.equal(config.categories.dark_romance?.brand_profile.color_palette.primary, "#8B1E2D");
    assert.equal(config.categories.dark_romance?.brand_profile.color_palette.secondary, "#C8CCD2");
    assert.equal(config.categories.dark_romance?.brand_profile.color_palette.background, "#070709");
    assert.equal(config.categories.dark_romance?.brand_profile.color_palette.surface, "#1C1E22");
    assert.equal(config.categories.dark_romance?.brand_profile.color_palette.text, "#F2F4F7");

    assert.equal(config.categories.comedy?.format_presets.long_form.min_duration_minutes, 9);
    assert.equal(config.categories.comedy?.format_presets.long_form.max_duration_minutes, 13);
    assert.equal(config.categories.comedy?.brand_profile.mid_video_cta, "none");
    assert.equal(config.categories.history?.format_presets.long_form.min_duration_minutes, 10);
    assert.equal(config.categories.history?.format_presets.long_form.max_duration_minutes, 15);
    assert.equal(config.categories.history?.brand_profile.mid_video_cta, "subtle_lower_third");
    assert.equal(config.categories.dark_romance?.brand_profile.mid_video_cta, "none");

    const dr = config.categories.dark_romance;
    assert.ok(dr);
    assert.equal(dr.lip_sync_mode, "configurable_per_show");
    assert.deepEqual(dr.supported_show_lip_sync_modes, [
      "expression_swaps",
      "mouth_flaps",
      "motion_comic_cuts",
    ]);
    assert.equal(dr.default_show_lip_sync_mode, "expression_swaps");
    assert.equal(dr.format_presets.long_form.min_duration_minutes, 9);
    assert.equal(dr.format_presets.long_form.max_duration_minutes, 12);
    assert.deepEqual(dr.format_presets.long_form.episodes_per_season, { min: 10, max: 12 });
    assert.equal(dr.format_presets.long_form.auto_recap_previously_on, true);
    assert.equal(dr.format_presets.long_form.cliffhanger_endings, true);
  });

  it("rejects malformed JSON files with a clear error", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-cfg-"));
    try {
      const badJsonPath = join(dir, "bad.json");
      writeFileSync(badJsonPath, "{ not valid json", "utf8");
      assert.throws(() => loadStudioConfig(badJsonPath), /Failed to parse JSON/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects malformed schema configurations", () => {
    const valid = loadStudioConfig(configPath);

    assert.equal(
      StudioConfigSchema.safeParse({
        ...valid,
        global: { ...valid.global, strict_commercial_licenses: false },
      }).success,
      false,
    );

    assert.equal(
      StudioConfigSchema.safeParse({
        ...valid,
        unexpected_root_key: true,
      }).success,
      false,
    );

    assert.equal(
      StudioConfigSchema.safeParse({
        ...valid,
        global: { ...valid.global, character_animation_cadence_fps: 10 },
      }).success,
      false,
    );

    // Rejects mismatched voice_routing repo_id vs model_registry
    assert.equal(
      StudioConfigSchema.safeParse({
        ...valid,
        voice_routing: {
          ...valid.voice_routing,
          kaggle: {
            ...valid.voice_routing.kaggle,
            en: {
              ...valid.voice_routing.kaggle.en,
              repo_id: "someone/other-repo",
            },
          },
        },
      }).success,
      false,
    );

    // Rejects missing/mismatched required_attribution vs model_registry
    assert.equal(
      StudioConfigSchema.safeParse({
        ...valid,
        voice_routing: {
          ...valid.voice_routing,
          kaggle: {
            ...valid.voice_routing.kaggle,
            hinglish: {
              ...valid.voice_routing.kaggle.hinglish,
              required_attribution: undefined,
            },
          },
        },
      }).success,
      false,
    );

    // Rejects bria-rmbg in model_registry.forge.rembg and unlisted weights
    for (const badRembg of ["bria-rmbg", "briaai/RMBG-2.0", "unlisted-onnx"]) {
      assert.equal(
        StudioConfigSchema.safeParse({
          ...valid,
          model_registry: {
            ...valid.model_registry,
            forge: {
              ...valid.model_registry.forge,
              rembg: {
                ...valid.model_registry.forge.rembg,
                default_model: badRembg,
              },
            },
          },
        }).success,
        false,
        `expected rembg weight "${badRembg}" to be rejected`,
      );
    }

    // Rejects bria-rmbg in voice_routing.repo_url
    assert.equal(
      StudioConfigSchema.safeParse({
        ...valid,
        voice_routing: {
          ...valid.voice_routing,
          local: {
            ...valid.voice_routing.local,
            en: {
              ...valid.voice_routing.local.en,
              repo_url: "https://huggingface.co/briaai/RMBG-2.0",
            },
          },
        },
      }).success,
      false,
    );

    // Rejects banned model tokens in model_registry.audio_forge
    assert.equal(
      StudioConfigSchema.safeParse({
        ...valid,
        model_registry: {
          ...valid.model_registry,
          audio_forge: {
            ...valid.model_registry.audio_forge,
            moss_soundeffect_v2: {
              ...valid.model_registry.audio_forge.moss_soundeffect_v2,
              repo_id: "briaai/RMBG-2.0",
            },
          },
        },
      }).success,
      false,
    );

    assert.equal(
      StudioConfigSchema.safeParse({
        ...valid,
        categories: {
          ...valid.categories,
          comedy: {
            ...valid.categories.comedy,
            format_presets: {
              ...valid.categories.comedy!.format_presets,
              long_form: {
                ...valid.categories.comedy!.format_presets.long_form,
                min_duration_minutes: 10,
                max_duration_minutes: 5,
              },
            },
          },
        },
      }).success,
      false,
    );

    // Rejects Ollama backend in global.local_vlm
    assert.equal(
      StudioConfigSchema.safeParse({
        ...valid,
        global: {
          ...valid.global,
          local_vlm: { ...valid.global.local_vlm, backend: "ollama" },
        },
      }).success,
      false,
    );

    // Rejects Shorts > 120s at schema level
    assert.equal(
      StudioConfigSchema.safeParse({
        ...valid,
        categories: {
          ...valid.categories,
          comedy: {
            ...valid.categories.comedy,
            format_presets: {
              ...valid.categories.comedy!.format_presets,
              shorts: {
                ...valid.categories.comedy!.format_presets.shorts,
                max_duration_seconds: 125,
              },
            },
          },
        },
      }).success,
      false,
    );

    assert.equal(
      StudioConfigSchema.safeParse({
        ...valid,
        categories: {
          ...valid.categories,
          dark_romance: {
            ...valid.categories.dark_romance,
            supported_show_lip_sync_modes: undefined,
          },
        },
      }).success,
      false,
    );

    assert.equal(
      StudioConfigSchema.safeParse({
        ...valid,
        categories: {
          ...valid.categories,
          dark_romance: {
            ...valid.categories.dark_romance,
            supported_show_lip_sync_modes: ["motion_comic_cuts"],
            default_show_lip_sync_mode: "mouth_flaps",
          },
        },
      }).success,
      false,
    );

    // watermark_opacity must stay inside [0.1, 0.6]
    for (const badOpacity of [0.05, 0.75, 1.0]) {
      assert.equal(
        StudioConfigSchema.safeParse({
          ...valid,
          categories: {
            ...valid.categories,
            comedy: {
              ...valid.categories.comedy,
              brand_profile: {
                ...valid.categories.comedy!.brand_profile,
                watermark_opacity: badOpacity,
              },
            },
          },
        }).success,
        false,
        `expected watermark_opacity ${badOpacity} to be rejected`,
      );
    }

    assert.equal(
      StudioConfigSchema.safeParse({
        ...valid,
        categories: {
          ...valid.categories,
          history: {
            ...valid.categories.history,
            brand_profile: {
              ...valid.categories.history!.brand_profile,
              color_palette: {
                ...valid.categories.history!.brand_profile.color_palette,
                primary: "not-a-hex",
              },
            },
          },
        },
      }).success,
      false,
    );
  });

  it("applies ad-hoc overrides without mutating memory or disk", () => {
    const rawBefore = readFileSync(configPath, "utf8");
    const config = loadStudioConfig(configPath);
    const snapshot = structuredClone(config);

    // Comedy stays caption-free even under an ad-hoc en override
    const comedyEn = resolveCategoryConfig(config, "comedy", { language: "en" });
    assert.equal(comedyEn.captionPreset.burn_captions_16x9, false);
    assert.equal(comedyEn.captionPreset.burn_captions_9x16, false);
    assert.equal(comedyEn.captionPreset.export_srt, true);

    const resolved = resolveCategoryConfig(config, "history", {
      language: "hinglish",
      computeMode: "kaggle",
    });

    assert.equal(resolved.activeLanguage, "hinglish");
    assert.equal(resolved.isLanguageOverride, true);
    assert.equal(resolved.computeMode, "kaggle");
    assert.deepEqual(resolved.captionPreset, {
      burn_captions_16x9: false,
      burn_captions_9x16: false,
      export_srt: true,
    });

    // Non-mutating --burn-captions opt-in override
    const burned = resolveCategoryConfig(config, "comedy", { burnCaptions: true });
    assert.equal(burned.captionPreset.burn_captions_16x9, true);
    assert.equal(burned.captionPreset.burn_captions_9x16, true);
    assert.equal(burned.category.brand_profile.burn_captions_16x9, true);
    assert.equal(config.categories.comedy?.brand_profile.burn_captions_16x9, false);

    // Mutate returned objects and ensure original config remains untouched
    resolved.captionPreset.burn_captions_16x9 = true;
    resolved.category.active_language = "hi";
    resolved.category.brand_profile.channel_name = "MUTATED";

    assert.deepEqual(config, snapshot);
    assert.equal(readFileSync(configPath, "utf8"), rawBefore);
  });

  it("rejects unknown categories, prototype keys, unknown languages, and unknown compute modes", () => {
    const config = loadStudioConfig(configPath);

    for (const badCat of ["anime", "toString", "constructor", "__proto__"]) {
      assert.throws(() => resolveCategoryConfig(config, badCat), /Unknown category/);
    }

    assert.throws(
      () => resolveCategoryConfig(config, "comedy", { language: "fr" as LanguageCode }),
      /Invalid language override/,
    );

    assert.throws(
      () => resolveCategoryConfig(config, "comedy", { computeMode: "aws" as ComputeMode }),
      /Invalid compute mode override/,
    );
  });

  it("supports extensible categories while rejecting malformed custom category fields", () => {
    const config = loadStudioConfig(configPath);
    const template = config.categories.comedy!;

    const withHorror = {
      ...config,
      categories: {
        ...config.categories,
        horror: {
          ...template,
          display_name: "Horror",
          style_pack: "gothic_ink_noir",
        },
      },
    };
    assert.equal(StudioConfigSchema.safeParse(withHorror).success, true);

    // Unknown property inside custom category
    assert.equal(
      StudioConfigSchema.safeParse({
        ...config,
        categories: {
          ...config.categories,
          horror: { ...withHorror.categories.horror, bogus_field: 123 },
        },
      }).success,
      false,
    );

    // Invalid hex color inside custom category
    assert.equal(
      StudioConfigSchema.safeParse({
        ...config,
        categories: {
          ...config.categories,
          horror: {
            ...withHorror.categories.horror,
            brand_profile: {
              ...withHorror.categories.horror.brand_profile,
              color_palette: {
                ...withHorror.categories.horror.brand_profile.color_palette,
                accent: "#XYZ",
              },
            },
          },
        },
      }).success,
      false,
    );

    // Invalid category key format
    assert.equal(
      StudioConfigSchema.safeParse({
        ...config,
        categories: {
          ...config.categories,
          "Horror-1": withHorror.categories.horror,
        },
      }).success,
      false,
    );

    // Missing hinglish preset
    const { hinglish: _drop, ...partialPresets } = withHorror.categories.horror.language_presets;
    assert.equal(
      StudioConfigSchema.safeParse({
        ...config,
        categories: {
          ...config.categories,
          horror: {
            ...withHorror.categories.horror,
            language_presets: partialPresets,
          },
        },
      }).success,
      false,
    );
  });
});
