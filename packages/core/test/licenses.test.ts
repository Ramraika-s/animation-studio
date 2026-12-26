import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ALLOWED_COMMERCIAL_LICENSES,
  BANNED_NON_COMMERCIAL_MODELS,
  EpisodeLicenseManifestSchema,
  LicenseEntrySchema,
  createEpisodeLicenseManifest,
  isBannedModelName,
  isCommercialSafeLicense,
  isKokoroModelName,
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
  it("accepts all 6 commercial-safe licenses and valid attribution", () => {
    const entries = ALLOWED_COMMERCIAL_LICENSES.map((license, idx) => {
      assert.equal(isCommercialSafeLicense(license), true);
      return {
        ...baseEntry({
          asset_id: `ok_${idx}`,
          name: `Approved Asset ${idx}`,
          attribution_required: idx === 0,
          ...(idx === 0 ? { attribution_text: "Credit: Approved Creator (Apache-2.0)" } : {}),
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
  });

  it("rejects empty, unknown, non-commercial, and Coqui licenses", () => {
    const rejectedLicenses = [
      "",
      "Unknown",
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

  it("blocks all 7 banned models across mixed casing, separators, and repo prefixes", () => {
    assert.equal(BANNED_NON_COMMERCIAL_MODELS.length, 7);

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
      "FLUX.2 Klein 9B",
      "black-forest-labs/FLUX.2-klein-9B",
      "flux 2 klein 9b",
      "edge-tts",
      "rany2/edge-tts",
      "Edge_TTS",
    ];

    for (const name of bannedVariants) {
      assert.equal(isBannedModelName(name), true, `expected "${name}" to be flagged as banned`);
      const entryResult = LicenseEntrySchema.safeParse(baseEntry({ name }));
      assert.equal(entryResult.success, false, `entry "${name}" must fail validation`);
    }

    // Banned model smuggled inside source_url
    const urlResult = LicenseEntrySchema.safeParse(
      baseEntry({
        name: "Innocuous Alias",
        source_url: "https://huggingface.co/coqui/XTTS-v2",
      }),
    );
    assert.equal(urlResult.success, false, "banned model in source_url must be rejected");
  });

  it("allows Kokoro-82M for English/drafts and blocks it as final Hindi/Hinglish voice model", () => {
    assert.equal(isKokoroModelName("Kokoro-82M"), true);
    assert.equal(isKokoroModelName("hexgrad/Kokoro-82M"), true);
    assert.equal(isKokoroModelName("kokoro_82m"), true);

    // Allowed: English final & draft
    assert.equal(
      LicenseEntrySchema.safeParse(
        baseEntry({ name: "Kokoro-82M", language: "en", usage_stage: "final" }),
      ).success,
      true,
    );
    assert.equal(
      LicenseEntrySchema.safeParse(
        baseEntry({ name: "hexgrad/Kokoro-82M", language: "en", usage_stage: "draft" }),
      ).success,
      true,
    );

    // Allowed: Hindi/Hinglish draft only
    assert.equal(
      LicenseEntrySchema.safeParse(
        baseEntry({ name: "Kokoro-82M", language: "hi", usage_stage: "draft" }),
      ).success,
      true,
    );
    assert.equal(
      LicenseEntrySchema.safeParse(
        baseEntry({ name: "Kokoro-82M", language: "hinglish", usage_stage: "draft" }),
      ).success,
      true,
    );

    // Rejected: entry-level final (explicit or default) for hi / hinglish
    for (const language of ["hi", "hinglish"] as const) {
      assert.equal(
        LicenseEntrySchema.safeParse(
          baseEntry({ name: "Kokoro-82M", language, usage_stage: "final" }),
        ).success,
        false,
        `Kokoro-82M final for ${language} must fail`,
      );
      assert.equal(
        LicenseEntrySchema.safeParse(baseEntry({ name: "hexgrad/Kokoro-82M", language })).success,
        false,
        `Kokoro-82M default stage (final) for ${language} must fail`,
      );

      // Rejected: manifest-level language inheritance
      assert.equal(
        EpisodeLicenseManifestSchema.safeParse({
          schema_version: "1.0.0",
          episode_id: "ep_kokoro_bad",
          category: "history",
          language,
          commercial_safe: true,
          generated_at: NOW,
          entries: [baseEntry({ name: "Kokoro-82M" })],
        }).success,
        false,
        `Manifest-level ${language} with Kokoro-82M final must fail`,
      );
    }

    // Allowed: manifest-level hi when entry is explicitly marked draft
    assert.equal(
      EpisodeLicenseManifestSchema.safeParse({
        schema_version: "1.0.0",
        episode_id: "ep_kokoro_draft",
        category: "history",
        language: "hi",
        commercial_safe: true,
        generated_at: NOW,
        entries: [baseEntry({ name: "Kokoro-82M", usage_stage: "draft" })],
      }).success,
      true,
    );
  });
});
