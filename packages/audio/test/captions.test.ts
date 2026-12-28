import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadStudioConfig, resolveCategoryConfig } from "@animation-studio/core";
import {
  alignScriptWordsToAsrTimings,
  ensureLeadingSpaces,
  fromAsrJsonToWords,
  generateCaptionPages,
  generateMultiTrackSrts,
  generateRebasedShortSrt,
  generateSrt,
  mergeCaptionSequences,
  proportionalAlignText,
  stripSubtitleControlTags,
  stylizeCaptionProfanity,
  wordsToRemotionCaptions,
} from "../src/index.js";

const SRT_TS_REGEX = /^\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}$/;

describe("caption alignment, multi-track SRT, and TikTok pages", () => {
  const config = loadStudioConfig();

  it("prevents word-gluing and preserves Devanagari graphemes across missing-space ASR inputs", () => {
    const asrWords = fromAsrJsonToWords({
      segments: [
        {
          words: [
            { word: "भाई,", start: 0.0, end: 0.35, probability: 0.98 },
            { word: "seriously?!", start: 0.3, end: 0.8, probability: 0.95 }, // slight overlap
            { word: "क्या", start: 0.85, end: 1.1, probability: 0.99 },
            { word: "बात", start: 1.12, end: 1.4, probability: 0.99 },
            { word: "है!", start: 1.42, end: 1.75, probability: 0.99 },
          ],
        },
      ],
    });

    // Simulate broken raw Caption[] missing leading spaces
    const rawGlued = asrWords.map((w) => ({
      text: w.text,
      startMs: w.startMs,
      endMs: w.endMs,
      timestampMs: null,
      confidence: w.confidence,
    }));
    const fixed = ensureLeadingSpaces(rawGlued);
    assert.equal(fixed[0]?.text, "भाई,");
    assert.equal(fixed[1]?.text, " seriously?!");
    assert.equal(fixed.map((c) => c.text).join(""), "भाई, seriously?! क्या बात है!");

    // Merged multi-line Caption[] sequences also retain boundary spacing
    const seqA = wordsToRemotionCaptions(proportionalAlignText("First line.", 0, 600, "en"));
    const seqB = wordsToRemotionCaptions(proportionalAlignText("Second line.", 1200, 1800, "en"));
    const merged = mergeCaptionSequences([seqA, seqB]);
    assert.equal(merged.map((c) => c.text).join(""), "First line. Second line.");
  });

  it("emits valid monotonic multi-track SRTs (hi-Latn, hi, en) with no stray leading spaces", () => {
    const hiLatn = wordsToRemotionCaptions(
      proportionalAlignText("Kya haal hai dost? Sab badiya chal raha hai!", 0, 2600, "hinglish"),
    );
    const hiDevanagari = wordsToRemotionCaptions(
      proportionalAlignText("क्या हाल है दोस्त? सब बढ़िया चल रहा है!", 0, 2600, "hi"),
    );
    const en = wordsToRemotionCaptions(
      proportionalAlignText("How are you my friend? Everything is going great!", 0, 2600, "en"),
    );

    const multi = generateMultiTrackSrts({
      maxCharsPerLine: 24,
      tracks: {
        "hi-Latn": hiLatn,
        hi: hiDevanagari,
        en,
      },
    });

    assert.deepEqual(Object.keys(multi).sort(), ["en", "hi", "hi-Latn"]);
    assert.ok(multi["hi-Latn"]?.includes("Kya haal hai"));
    assert.ok(multi.hi?.includes("क्या हाल है"));
    assert.ok(multi.en?.includes("How are you"));

    for (const [track, srt] of Object.entries(multi)) {
      const blocks = srt.trim().split(/\n\n+/);
      assert.ok(blocks.length >= 2, `expected multi-cue SRT for ${track}`);
      let prevEnd = "";
      for (const block of blocks) {
        const lines = block.split("\n");
        const tsLine = lines[1]!;
        assert.match(tsLine, SRT_TS_REGEX, `invalid SRT timestamp in ${track}: ${tsLine}`);
        const [startTs, endTs] = tsLine.split(" --> ");
        assert.ok(startTs! >= prevEnd, `non-monotonic cue start in ${track}: ${startTs} < ${prevEnd}`);
        prevEnd = endTs!;
        assert.equal(lines[2]?.startsWith(" "), false, `stray leading space in ${track}: "${lines[2]}"`);
      }
    }

    // Confirm overlapping ASR timestamps are clamped monotonically in single SRT
    const overlappingSrt = generateSrt(
      [
        { text: "One", startMs: 0, endMs: 600, timestampMs: null, confidence: null },
        { text: "two", startMs: 400, endMs: 900, timestampMs: null, confidence: null },
      ],
      { maxCharsPerLine: 3 },
    );
    assert.match(overlappingSrt, /00:00:00,000 --> 00:00:00,600/);
    assert.match(overlappingSrt, /00:00:00,600 --> 00:00:00,900/);
  });

  it("breaks pages on silence beats and obeys resolved config + ad-hoc overrides", () => {
    const captions = [
      { text: "Hold", startMs: 0, endMs: 300, timestampMs: null, confidence: 0.99 },
      { text: "on...", startMs: 320, endMs: 600, timestampMs: null, confidence: 0.99 },
      // 900ms dramatic deadpan pause with NO leading space on input token
      { text: "Seriously?", startMs: 1500, endMs: 2100, timestampMs: null, confidence: 0.99 },
    ];

    const historyEnResolved = resolveCategoryConfig(config, "history");
    const historyEnPages = generateCaptionPages({
      captions,
      languagePreset: historyEnResolved.captionPreset,
      combineTokensWithinMilliseconds: 5000,
      breakOnSilenceAfterMilliseconds: 500,
    });
    assert.equal(historyEnPages.burn_16x9, false);
    assert.equal(historyEnPages.burn_9x16, false);
    assert.equal(historyEnPages.export_srt, true);
    assert.equal(historyEnPages.pages.length, 2);

    // Non-mutating --burn-captions opt-in override
    const historyBurned = resolveCategoryConfig(config, "history", { burnCaptions: true });
    assert.equal(historyBurned.captionPreset.burn_captions_16x9, true);
    assert.equal(historyBurned.captionPreset.burn_captions_9x16, true);
    assert.equal(config.categories.history?.brand_profile.burn_captions_16x9, false);

    const hinglishOverride = resolveCategoryConfig(config, "history", { language: "hinglish" });
    const hinglishPages = generateCaptionPages({
      captions,
      languagePreset: hinglishOverride.captionPreset,
      combineTokensWithinMilliseconds: 5000,
      breakOnSilenceAfterMilliseconds: 500,
    });
    assert.equal(hinglishPages.burn_16x9, false);
    assert.equal(hinglishPages.burn_9x16, false);
    assert.equal(hinglishPages.export_srt, true);

    // Comedy (Zero Survival Skills) keeps burned captions strictly OFF in both default hinglish and en override
    const comedyDefault = resolveCategoryConfig(config, "comedy");
    assert.equal(comedyDefault.activeLanguage, "hinglish");
    assert.equal(comedyDefault.captionPreset.burn_captions_16x9, false);
    assert.equal(comedyDefault.captionPreset.burn_captions_9x16, false);
    assert.equal(comedyDefault.captionPreset.export_srt, true);

    const comedyEnOverride = resolveCategoryConfig(config, "comedy", { language: "en" });
    assert.equal(comedyEnOverride.captionPreset.burn_captions_16x9, false);
    assert.equal(comedyEnOverride.captionPreset.burn_captions_9x16, false);
    assert.equal(comedyEnOverride.captionPreset.export_srt, true);
  });

  it("locks displayed captions strictly to script spelling while borrowing Whisper timestamps", () => {
    const scriptText = "Admiral Tōgō spotted Oryol while Kamchatka and Rozhestvensky panicked.";
    const asrWords = fromAsrJsonToWords({
      words: [
        { word: "Admiral", start: 0.0, end: 0.4, probability: 0.99 },
        { word: "Togo", start: 0.42, end: 0.85, probability: 0.91 },
        { word: "spotted", start: 0.9, end: 1.3, probability: 0.98 },
        { word: "Oriole", start: 1.35, end: 1.8, probability: 0.88 },
        { word: "while", start: 1.85, end: 2.1, probability: 0.99 },
        { word: "Comchatka", start: 2.15, end: 2.75, probability: 0.85 },
        { word: "and", start: 2.8, end: 2.95, probability: 0.99 },
        { word: "Rozhest", start: 3.0, end: 3.35, probability: 0.72 },
        { word: "vensky", start: 3.36, end: 3.8, probability: 0.78 },
        { word: "panicked.", start: 3.85, end: 4.3, probability: 0.99 },
      ],
    });

    const locked = alignScriptWordsToAsrTimings(scriptText, asrWords, 0, 4400, "en");
    assert.deepEqual(
      locked.map((w) => w.text),
      ["Admiral", "Tōgō", "spotted", "Oryol", "while", "Kamchatka", "and", "Rozhestvensky", "panicked."],
    );
    assert.equal(locked[1]?.startMs, 420);
    assert.equal(locked[1]?.endMs, 850);
    assert.equal(locked[3]?.startMs, 1350);
    assert.equal(locked[3]?.endMs, 1800);
    assert.equal(locked[5]?.startMs, 2150);
    assert.equal(locked[5]?.endMs, 2750);
    // Split Whisper proper noun merges seamlessly onto single script token
    assert.equal(locked[7]?.startMs, 3000);
    assert.equal(locked[7]?.endMs, 3800);

    // Empty ASR falls back cleanly to proportional alignment
    const fallback = alignScriptWordsToAsrTimings("Kamchatka fired again.", [], 100, 1600, "en");
    assert.deepEqual(
      fallback.map((w) => w.text),
      ["Kamchatka", "fired", "again."],
    );
  });

  it("masks hard profanity display-only (preserving blood/kill/war), strips TTS tags, and rebases Short SRT to 00:00:00,000", () => {
    assert.equal(
      stylizeCaptionProfanity("What the fucking shit! Blood and war kill no one."),
      "What the f*cking sh*t! Blood and war kill no one.",
    );
    assert.equal(
      stripSubtitleControlTags("[DEADPAN] <laugh> [BGM CUT] Wait (sighs) what? [BEAT 0.4s]"),
      "Wait what?",
    );

    const masterCaptions = [
      { text: "Intro", startMs: 0, endMs: 800, timestampMs: 0, confidence: 1 },
      { text: "[BGM CUT]", startMs: 9900, endMs: 10000, timestampMs: 9900, confidence: 1 },
      { text: "Fucking", startMs: 10000, endMs: 10500, timestampMs: 10000, confidence: 1 },
      { text: "blood", startMs: 10550, endMs: 11000, timestampMs: 10550, confidence: 1 },
      { text: "<laugh>", startMs: 11010, endMs: 11100, timestampMs: 11010, confidence: 1 },
      { text: "war!", startMs: 11150, endMs: 11800, timestampMs: 11150, confidence: 1 },
    ];
    const shortSrt = generateRebasedShortSrt(masterCaptions, 10000, 12000);
    assert.match(shortSrt, /^1\n00:00:00,000 --> 00:00:01,800/m);
    assert.ok(shortSrt.includes("F*cking blood war!"));
    assert.equal(shortSrt.includes("BGM CUT"), false);
    assert.equal(shortSrt.includes("<laugh>"), false);
    assert.equal(shortSrt.includes("Intro"), false);
  });
});
