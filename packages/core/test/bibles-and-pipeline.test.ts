import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  buildPreviouslyOnContext,
  canTransitionStage,
  createPipelineState,
  createSeriesLocationIndex,
  createStoryBible,
  loadPipelineState,
  loadSeriesLocationIndex,
  loadStoryBible,
  resolveLocationBiblePath,
  resolveSerializedEpisodeDir,
  resolveSeriesCharacterDir,
  resolveSeriesLocationDir,
  resolveStandaloneSkitDir,
  resolveStoryBiblePath,
  savePipelineState,
  saveSeriesLocationIndex,
  saveStoryBible,
  transitionPipelineStage,
  upsertEpisodeRecord,
  upsertSeriesLocation,
} from "../src/index.js";

describe("hierarchical show/episode paths", () => {
  it("resolves serialized episodes, skits, cast, and locations cleanly", () => {
    const root = "/studio";
    assert.equal(
      resolveSerializedEpisodeDir(root, "dark_romance", "crimson_vow", 1, 4),
      "/studio/shows/dark_romance/series/crimson_vow/season_01/ep_04",
    );
    assert.equal(
      resolveStandaloneSkitDir(root, "comedy", "office_chai_01"),
      "/studio/shows/comedy/skits/office_chai_01",
    );
    assert.equal(
      resolveSeriesCharacterDir(root, "dark_romance", "crimson_vow", "aria"),
      "/studio/shows/dark_romance/series/crimson_vow/cast/aria",
    );
    assert.equal(
      resolveSeriesLocationDir(root, "dark_romance", "crimson_vow", "penthouse"),
      "/studio/shows/dark_romance/series/crimson_vow/locations/penthouse",
    );
    assert.equal(
      resolveStoryBiblePath(root, "dark_romance", "crimson_vow"),
      "/studio/shows/dark_romance/series/crimson_vow/story_bible.json",
    );
    assert.equal(
      resolveLocationBiblePath(root, "dark_romance", "crimson_vow"),
      "/studio/shows/dark_romance/series/crimson_vow/location_bible.json",
    );
  });

  it("rejects path traversal, prototype keys, backslashes, empty, and malformed slugs", () => {
    const badSlugs = [
      "../escape",
      "/etc/passwd",
      "series/../../x",
      "Aria",
      "bad slug",
      "",
      "a\\b",
      "__proto__",
      "constructor",
      "prototype",
    ];
    for (const bad of badSlugs) {
      assert.throws(() => resolveSerializedEpisodeDir("/studio", bad, "s1", 1, 1), `category: ${bad}`);
      assert.throws(() => resolveStandaloneSkitDir("/studio", "comedy", bad), `episode_id: ${bad}`);
      assert.throws(() => resolveSeriesCharacterDir("/studio", "dark_romance", "s1", bad), `character_id: ${bad}`);
      assert.throws(() => resolveSeriesLocationDir("/studio", "dark_romance", "s1", bad), `location_id: ${bad}`);
    }
    assert.throws(() => resolveSerializedEpisodeDir("/studio", "dark_romance", "s1", 0, 1));
  });
});

describe("story bible continuity and previously-on context", () => {
  it("returns empty recap for Episode 1 and builds concise recap for Episode 4 and S2E1", () => {
    let bible = createStoryBible({
      seriesId: "crimson_vow",
      category: "dark_romance",
      title: "Crimson Vow",
      premise: "An heir and an investigator bound by a ledger.",
      lipSyncMode: "motion_comic_cuts",
      worldRules: ["No supernatural elements"],
    });

    const ep1Recap = buildPreviouslyOnContext(bible, 1, 1);
    assert.equal(ep1Recap.enabled, false);
    assert.equal(ep1Recap.target_duration_seconds, 0);
    assert.equal(ep1Recap.recap_prompt, "");

    bible = upsertEpisodeRecord(bible, 1, {
      episode_number: 1,
      episode_id: "ep_01",
      title: "The Auction",
      summary: "Aria confronts Viktor over the missing ledger.",
      key_reveals: ["Viktor bought the estate"],
      cliffhanger: "The lights cut out as a key slides under the door.",
      status: "rendered",
    });
    bible = upsertEpisodeRecord(bible, 1, {
      episode_number: 2,
      episode_id: "ep_02",
      title: "Rain on Glass",
      summary: "They decode the first ledger entry during a blackout.",
      key_reveals: ["A third heir exists"],
      cliffhanger: "Viktor receives a call from Aria's brother.",
      status: "rendered",
    });
    bible = upsertEpisodeRecord(bible, 1, {
      episode_number: 3,
      episode_id: "ep_03",
      title: "Broken Alibi",
      summary: "The penthouse safe turns up empty.",
      key_reveals: ["A third heir exists", "The butler burned the receipt"],
      cliffhanger: "Police sirens echo outside the lobby.",
      status: "rendered",
    });

    const ep4Recap = buildPreviouslyOnContext(bible, 1, 4);
    assert.equal(ep4Recap.enabled, true);
    assert.equal(ep4Recap.target_duration_seconds, 15);
    assert.equal(ep4Recap.prior_episodes_included.length, 3);
    assert.equal(ep4Recap.active_cliffhanger, "Police sirens echo outside the lobby.");
    assert.deepEqual(ep4Recap.key_reveals, [
      "Viktor bought the estate",
      "A third heir exists",
      "The butler burned the receipt",
    ]);
    assert.match(ep4Recap.recap_prompt, /Previously on Crimson Vow:/);
    assert.match(ep4Recap.recap_prompt, /S01E03 "Broken Alibi"/);

    // S2E1 should pull across season boundary including Season 1 finale summary & active cliffhanger
    const s2e1Recap = buildPreviouslyOnContext(bible, 2, 1, { maxPriorEpisodes: 2 });
    assert.equal(s2e1Recap.enabled, true);
    assert.deepEqual(
      s2e1Recap.prior_episodes_included.map((e) => e.episode_number),
      [2, 3],
    );
    assert.equal(s2e1Recap.active_cliffhanger, "Police sirens echo outside the lobby.");
    assert.match(s2e1Recap.recap_prompt, /S01E03 "Broken Alibi": The penthouse safe turns up empty\./);
    assert.match(s2e1Recap.recap_prompt, /Last cliffhanger: Police sirens echo outside the lobby\./);

    // Persistence round-trip
    const tmp = mkdtempSync(join(tmpdir(), "studio-story-"));
    try {
      const path = join(tmp, "story_bible.json");
      saveStoryBible(path, bible);
      const loaded = loadStoryBible(path);
      assert.deepEqual(loaded, bible);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("series location bible index", () => {
  it("persists and updates recurring location entries cleanly", () => {
    let idx = createSeriesLocationIndex({
      seriesId: "crimson_vow",
      category: "dark_romance",
    });
    idx = upsertSeriesLocation(idx, {
      location_id: "penthouse",
      name: "Viktor's Penthouse",
      location_json_path: "shows/dark_romance/series/crimson_vow/locations/penthouse/location.json",
      approved_variants: ["day", "night", "rain"],
      lighting_mood_notes: "Warm brass practicals contrasting cold blue rain glass",
      tags: ["interior", "luxury", "confrontation"],
    });

    const tmp = mkdtempSync(join(tmpdir(), "studio-loc-"));
    try {
      const path = join(tmp, "location_bible.json");
      saveSeriesLocationIndex(path, idx);
      const loaded = loadSeriesLocationIndex(path);
      assert.deepEqual(loaded, idx);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("resumable pipeline state machine", () => {
  it("enforces mandatory Checkpoint 1, optional/required Checkpoint 2, and Checkpoint 3 gates", () => {
    let state = createPipelineState({
      episodeId: "ep_01",
      category: "dark_romance",
      seriesId: "crimson_vow",
      season: 1,
      episodeNumber: 1,
      language: "hinglish",
      isLanguageOverride: true,
      computeMode: "kaggle",
    });

    // Cannot skip Checkpoint 1 straight to audio, scene_verified, or rendered
    assert.equal(canTransitionStage("idea", "audio_ready"), false);
    assert.equal(canTransitionStage("idea", "scene_verified"), false);
    assert.equal(canTransitionStage("idea", "rendered"), false);
    assert.throws(() => transitionPipelineStage(state, "audio_ready"));
    assert.throws(() => transitionPipelineStage(state, "scene_verified"));
    assert.throws(() => transitionPipelineStage(state, "rendered"));

    state = transitionPipelineStage(state, "checkpoint1_script_pending", {
      artifacts: { script_md: "script.md" },
    });
    assert.throws(() => transitionPipelineStage(state, "audio_ready"));
    state = transitionPipelineStage(state, "checkpoint1_approved");

    // Dark romance requires Checkpoint 2 when flag set
    assert.throws(
      () => transitionPipelineStage(state, "audio_ready", { requireCheckpoint2: true }),
      /Checkpoint 2/,
    );

    state = transitionPipelineStage(state, "checkpoint2_assets_pending");
    assert.throws(() => transitionPipelineStage(state, "audio_ready"));
    state = transitionPipelineStage(state, "checkpoint2_approved");
    state = transitionPipelineStage(state, "audio_ready");
    // Cannot skip Checkpoint 3 straight to rendered
    assert.throws(() => transitionPipelineStage(state, "rendered"));

    state = transitionPipelineStage(state, "scene_verified");
    state = transitionPipelineStage(state, "checkpoint3_preview_pending");
    state = transitionPipelineStage(state, "rendered");

    // Rollback allowed for revision
    state = transitionPipelineStage(state, "checkpoint1_script_pending", {
      note: "User requested tighter ending",
    });
    assert.equal(state.stage, "checkpoint1_script_pending");

    const tmp = mkdtempSync(join(tmpdir(), "studio-pipe-"));
    try {
      const path = join(tmp, "pipeline_state.json");
      savePipelineState(path, state);
      const loaded = loadPipelineState(path);
      assert.deepEqual(loaded, state);
      assert.equal(loaded.is_language_override, true);
      assert.deepEqual(readdirSync(tmp), ["pipeline_state.json"]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
