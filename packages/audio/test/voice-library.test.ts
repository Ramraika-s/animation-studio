import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadStudioConfig } from "@animation-studio/core";
import {
  VoiceProfileSchema,
  applyPronunciationLexicon,
  fromAsrJsonToWords,
  groupLinesIntoThoughtChunks,
  loadPronunciationLexicon,
  resolveVoiceForLine,
  resolveVoiceProfile,
  resolveVoiceProfilePath,
  saveVoiceProfile,
  splitChunkTimingsToLines,
  voiceProfileToCharacterLock,
} from "../src/index.js";

describe("Voice library, pronunciation lexicon & thought-chunking (v2)", () => {
  const config = loadStudioConfig();

  it("resolves sharded library voices and Dark Romance series/mini-story isolated cast profiles", () => {
    const tmp = mkdtempSync(join(tmpdir(), "studio-voice-lib-"));
    try {
      const libPath = resolveVoiceProfilePath({
        workspaceRoot: tmp,
        category: "history",
        characterId: "narrator",
        voiceId: "buried_narrator_us",
      });
      saveVoiceProfile(libPath, {
        schema_version: "2.0.0",
        voice_id: "buried_narrator_us",
        character_id: "narrator",
        category: "history",
        model_preference: "qwen3_tts",
        fallback_engines: ["voxcpm2", "orpheus_3b"],
        language: "en",
        reference_wav: "reference.wav",
        reference_transcript: "Welcome back to Buried Timeline.",
        accent: "neutral_american",
        default_wpm: 170,
        speed: 1.0,
      });

      const resolvedLib = resolveVoiceProfile({
        workspaceRoot: tmp,
        category: "history",
        characterId: "narrator",
        voiceId: "buried_narrator_us",
      });
      assert.ok(resolvedLib);
      assert.equal(resolvedLib.scope, "library");
      assert.equal(resolvedLib.profile.model_preference, "qwen3_tts");

      const drSeriesPath = resolveVoiceProfilePath({
        workspaceRoot: tmp,
        category: "dark_romance",
        seriesId: "midnight_heir",
        characterId: "kael",
      });
      saveVoiceProfile(drSeriesPath, {
        schema_version: "2.0.0",
        voice_id: "kael_baritone",
        character_id: "kael",
        category: "dark_romance",
        model_preference: "voxcpm2",
        fallback_engines: ["qwen3_tts"],
        series_id: "midnight_heir",
        world_tag: "midnight_heir_s1",
        reference_wav: "ref_kael.wav",
        reference_transcript: "Lock the door.",
        register: "deep_baritone",
        speed: 0.94,
      });

      const resolvedDr = resolveVoiceProfile({
        workspaceRoot: tmp,
        category: "dark_romance",
        seriesId: "midnight_heir",
        characterId: "kael",
      });
      assert.ok(resolvedDr);
      assert.equal(resolvedDr.scope, "series");
      const lock = voiceProfileToCharacterLock(resolvedDr.profile, resolvedDr.path);
      assert.equal(lock.engine, "voxcpm2");
      assert.ok(lock.reference_audio_path?.endsWith("cast/kael/ref_kael.wav"));

      // Reject banned model inside voice_profile.json
      assert.equal(
        VoiceProfileSchema.safeParse({
          ...resolvedDr.profile,
          model_preference: "chatterbox",
        }).success,
        false,
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("applies dual-field pronunciation_lexicon.json keeping subtitle_text canonical", () => {
    const tmp = mkdtempSync(join(tmpdir(), "studio-lexicon-"));
    try {
      const lexPath = join(tmp, "pronunciation_lexicon.json");
      writeFileSync(
        lexPath,
        JSON.stringify({
          schema_version: "2.0.0",
          entries: [
            {
              term: "Rozhestvensky",
              tts_hint: "Roh-zhest-VEN-skee",
              subtitle_canonical: "Rozhestvensky",
              languages: ["en"],
            },
            {
              term: "jugaad",
              tts_hint: "जुगाड़",
              subtitle_canonical: "jugaad",
              languages: ["hinglish"],
            },
          ],
        }),
      );
      const lexicon = loadPronunciationLexicon(lexPath);
      const enDual = applyPronunciationLexicon(
        "Admiral Rozhestvensky threw binoculars.",
        lexicon,
        "en",
      );
      assert.equal(enDual.ttsText, "Admiral Roh-zhest-VEN-skee threw binoculars.");
      assert.equal(enDual.subtitleText, "Admiral Rozhestvensky threw binoculars.");
      assert.deepEqual(enDual.appliedTerms, ["Rozhestvensky"]);

      const hinglishLine = resolveVoiceForLine(
        { line_id: "h1", character_id: "rohan", text: "Bhai, yeh full jugaad hai!" },
        { config, language: "hinglish", computeTarget: "kaggle", lexicon },
      );
      assert.equal(hinglishLine.engine, "voxcpm2");
      assert.equal(hinglishLine.ttsText, "Bhai, yeh full जुगाड़ hai!");
      assert.equal(hinglishLine.subtitleText, "Bhai, yeh full jugaad hai!");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("groups 2-4 consecutive same-speaker lines into thought-chunks and splits ASR timings back cleanly", () => {
    const l1 = resolveVoiceForLine(
      { line_id: "l1", character_id: "narrator", text: "First sentence here.", pause_after_ms: 200 },
      { config, language: "en", computeTarget: "kaggle" },
    );
    const l2 = resolveVoiceForLine(
      { line_id: "l2", character_id: "narrator", text: "Second sentence builds up.", pause_after_ms: 200 },
      { config, language: "en", computeTarget: "kaggle" },
    );
    const l3 = resolveVoiceForLine(
      { line_id: "l3", character_id: "narrator", text: "Third sentence lands.", pause_after_ms: 1000 }, // mid-roll breather!
      { config, language: "en", computeTarget: "kaggle" },
    );
    const l4 = resolveVoiceForLine(
      { line_id: "l4", character_id: "narrator", text: "After the mid-roll.", pause_after_ms: 200 },
      { config, language: "en", computeTarget: "kaggle" },
    );
    const l5 = resolveVoiceForLine(
      { line_id: "l5", character_id: "sidekick", text: "Interrupting speaker!", pause_after_ms: 200 },
      { config, language: "en", computeTarget: "kaggle" },
    );

    const chunks = groupLinesIntoThoughtChunks([l1, l2, l3, l4, l5]);
    assert.equal(chunks.length, 3);
    assert.deepEqual(chunks[0]?.line_ids, ["l1", "l2", "l3"]);
    assert.deepEqual(chunks[1]?.line_ids, ["l4"]);
    assert.deepEqual(chunks[2]?.line_ids, ["l5"]);

    const asrWords = fromAsrJsonToWords({
      words: [
        { word: "First", start: 0.0, end: 0.3 },
        { word: "sentence", start: 0.3, end: 0.7 },
        { word: "here.", start: 0.7, end: 1.0 },
        { word: "Second", start: 1.2, end: 1.5 },
        { word: "sentence", start: 1.5, end: 1.9 },
        { word: "builds", start: 1.9, end: 2.2 },
        { word: "up.", start: 2.2, end: 2.5 },
        { word: "Third", start: 2.7, end: 3.0 },
        { word: "sentence", start: 3.0, end: 3.4 },
        { word: "lands.", start: 3.4, end: 3.8 },
      ],
    });
    const split = splitChunkTimingsToLines(chunks[0]!, asrWords);
    assert.equal(split.length, 3);
    assert.equal(split[0]?.line_id, "l1");
    assert.equal(split[0]?.start_ms, 0);
    assert.equal(split[0]?.end_ms, 1000);
    assert.equal(split[2]?.line_id, "l3");
    assert.equal(split[2]?.end_ms, 3800);
  });
});
