import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ALLOWED_COMMERCIAL_LICENSES,
  BANNED_NON_COMMERCIAL_MODELS,
  LicenseEntrySchema,
  MAYA2_MIMI_ATTRIBUTION,
  createEpisodeLicenseManifest,
  isBannedModelName,
  isCommercialSafeLicense,
} from "../src/index.js";

const NOW = "2026-12-27T00:00:00.000Z";

function baseEntry(overrides: Record<string, unknown> = {}) {
  return {
    asset_id: "asset_01",
    kind: "voice_model" as const,
    name: "Maya 2 Native",
    provider_or_author: "Maya Research",
    license: "Apache-2.0" as const,
    verified_at: NOW,
    ...overrides,
  };
}

describe("license ledger security", () => {
  it("accepts all 10 commercial-safe licenses (incl. CC-BY-4.0 w/ required attribution) and rejects CC-BY-4.0 without attribution", () => {
    assert.equal(ALLOWED_COMMERCIAL_LICENSES.length, 10);
    assert.equal(isCommercialSafeLicense("Royalty-Free-Commercial"), true);
    assert.equal(isCommercialSafeLicense("Indic-Open-Model-1.0"), true);
    assert.equal(isCommercialSafeLicense("SIL-OFL-1.1"), true);
    assert.equal(isCommercialSafeLicense("CC-BY-4.0"), true);
    const entries = ALLOWED_COMMERCIAL_LICENSES.map((license, idx) => {
      assert.equal(isCommercialSafeLicense(license), true);
      const needsAttr = idx === 0 || license === "CC-BY-4.0";
      return {
        ...baseEntry({
          asset_id: `ok_${idx}`,
          name: `Approved Asset ${idx}`,
          attribution_required: needsAttr,
          ...(needsAttr
            ? {
                attribution_text:
                  license === "CC-BY-4.0"
                    ? MAYA2_MIMI_ATTRIBUTION
                    : "Credit: Approved Creator (Apache-2.0)",
              }
            : {}),
        }),
        license,
      };
    });

    const manifest = createEpisodeLicenseManifest({
      episode_id: "ep_ok_01",
      category: "comedy",
      language: "en",
      entries,
    });
    assert.equal(manifest.commercial_safe, true);
    assert.equal(manifest.entries.length, ALLOWED_COMMERCIAL_LICENSES.length);

    // CC-BY-4.0 MUST fail without attribution_required: true & attribution_text
    assert.equal(
      LicenseEntrySchema.safeParse(baseEntry({ license: "CC-BY-4.0" })).success,
      false,
    );
    assert.equal(
      LicenseEntrySchema.safeParse(
        baseEntry({ license: "CC-BY-4.0", attribution_required: true }),
      ).success,
      false,
    );
  });

  it("rejects empty, unknown, non-commercial, and Coqui licenses", () => {
    const rejectedLicenses = [
      "",
      "Unknown",
      "BBC-RemArc",
      "CC-BY-NC-4.0",
      "CC-BY-NC-SA-4.0",
      "Coqui-Public-Model-License",
      "CPML",
      "Research-Only",
      "GPL-3.0-NC",
    ];

    for (const license of rejectedLicenses) {
      assert.equal(isCommercialSafeLicense(license), false, `${license} must be rejected`);
      const res = LicenseEntrySchema.safeParse(baseEntry({ license }));
      assert.equal(res.success, false, `entry with license "${license}" must fail validation`);
    }

    // Missing attribution_text when attribution_required is true
    assert.equal(
      LicenseEntrySchema.safeParse(baseEntry({ attribution_required: true })).success,
      false,
    );
  });

  it("blocks all 11 banned models across mixed casing, separators, and repo prefixes", () => {
    assert.equal(BANNED_NON_COMMERCIAL_MODELS.length, 11);

    const bannedVariants = [
      "XTTS-v2",
      "coqui/XTTS-v2",
      "xtts_v2",
      "MMS-TTS",
      "facebook/mms-tts-hin",
      "MMS TTS",
      "Dia2",
      "nari-labs/Dia2-2B",
      "dia_2",
      "VibeVoice",
      "microsoft/VibeVoice-1.5B",
      "vibe-voice",
      "Fish Audio S2-Pro",
      "fishaudio/s2-pro",
      "fishaudio/fish-speech-s2-pro",
      "Voxtral",
      "mistralai/Voxtral-Small-24B",
      "Higgs TTS 3",
      "bosonai/higgs-tts-3",
      "higgs_tts_3",
      "Chatterbox",
      "ResembleAI/chatterbox",
      "chatterbox_multilingual",
      "FLUX.2 Klein 9B",
      "black-forest-labs/FLUX.2-klein-9B",
      "flux 2 klein 9b",
      "edge-tts",
      "rany2/edge-tts",
      "Edge_TTS",
      "bria-rmbg",
      "bria_rmbg",
      "briaai/RMBG",
      "briaai/RMBG-1.4",
      "briaai/RMBG-2.0",
      "rmbg-1.4",
      "rmbg-2.0",
    ];

    for (const name of bannedVariants) {
      assert.equal(isBannedModelName(name), true, `expected "${name}" to be flagged as banned`);
      const entryResult = LicenseEntrySchema.safeParse(baseEntry({ name }));
      assert.equal(entryResult.success, false, `entry "${name}" must fail validation`);
    }

    // Commercial-safe rembg ONNX weights must NOT be flagged
    for (const safeName of ["rembg", "birefnet-general", "u2net", "isnet-general-use"]) {
      assert.equal(isBannedModelName(safeName), false, `expected "${safeName}" to be allowed`);
    }

    // Banned model smuggled inside source_url
    const urlResult = LicenseEntrySchema.safeParse(
      baseEntry({
        name: "Innocuous Alias",
        source_url: "https://huggingface.co/coqui/XTTS-v2",
      }),
    );
    assert.equal(urlResult.success, false, "banned model in source_url must be rejected");

    const briaUrlResult = LicenseEntrySchema.safeParse(
      baseEntry({
        name: "Cutout Alias",
        kind: "other",
        license: "MIT",
        source_url: "https://huggingface.co/briaai/RMBG-2.0",
      }),
    );
    assert.equal(briaUrlResult.success, false, "bria-rmbg in source_url must be rejected");
  });

  it("validates all 5 approved v2 Apache-2.0 voice models plus Indic-Speak", () => {
    const approvedModels = [
      { name: "VoxCPM2 2B", provider_or_author: "OpenBMB", license: "Apache-2.0" as const, language: "hinglish" as const },
      { name: "Qwen3-TTS 1.7B", provider_or_author: "Alibaba Qwen", license: "Apache-2.0" as const, language: "en" as const },
      { name: "Dia 1.6B", provider_or_author: "Nari Labs", license: "Apache-2.0" as const, language: "en" as const },
      { name: "Orpheus 3B", provider_or_author: "Canopy Labs", license: "Apache-2.0" as const, language: "en" as const },
      { name: "Indic Parler-TTS", provider_or_author: "AI4Bharat", license: "Apache-2.0" as const, language: "hi" as const },
      { name: "Indic-Speak", provider_or_author: "Bodhan AI / AI4Bharat", license: "Indic-Open-Model-1.0" as const, language: "hi" as const },
    ];

    const manifest = createEpisodeLicenseManifest({
      episode_id: "ep_voices_01",
      category: "comedy",
      entries: approvedModels.map((model, idx) =>
        baseEntry({
          asset_id: `voice_${idx + 1}`,
          name: model.name,
          provider_or_author: model.provider_or_author,
          license: model.license,
          language: model.language,
          ...(model.name === "Indic-Speak"
            ? {
                attribution_required: true,
                attribution_text: "Built with Indic-Speak from Bodhan AI / AI4Bharat.",
              }
            : {}),
        }),
      ),
    });

    assert.equal(manifest.commercial_safe, true);
    assert.equal(manifest.entries.length, 6);
  });
});
