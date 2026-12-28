import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import { verifyExports } from "@animation-studio/core";
import {
  buildAcousticPerspectiveFilter,
  buildAgeCameoTuningFilter,
  buildMixFiltergraph,
  buildVelvetCloseMicFiltergraph,
  buildVelvetRainMixFiltergraph,
  computeJLCutOffsets,
  measureLoudness,
  mixAndMasterEpisode,
  parseLoudnormJson,
  probeAudioFile,
  resolveEntityAssociatedSfxCues,
  resolveMixPlanInputs,
  resolvePauseMsForBeat,
  semitonesToPitchRatio,
  sequenceDialogueCues,
} from "../src/index.js";

const execFileAsync = promisify(execFile);

function writeSineWav(
  filePath: string,
  freqHz: number,
  durationSec: number,
  amplitude: number,
): void {
  const sampleRate = 48000;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i += 1) {
    const val = Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * amplitude * 32767);
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, val)), 44 + i * 2);
  }
  writeFileSync(filePath, buf);
}

async function measureWindowMeanDb(wavPath: string, startSec: number, durSec: number): Promise<number> {
  const { stderr } = await execFileAsync("ffmpeg", [
    "-nostats",
    "-ss",
    String(startSec),
    "-t",
    String(durSec),
    "-i",
    wavPath,
    "-af",
    "volumedetect",
    "-f",
    "null",
    "-",
  ]);
  const match = stderr.match(/mean_volume:\s*(-?\d+(?:\.\d+)?|-inf)\s*dB/i);
  assert.ok(match?.[1], `could not parse mean_volume from ffmpeg stderr:\n${stderr}`);
  return match[1].toLowerCase() === "-inf" ? -Infinity : Number(match[1]);
}

describe("broadcast audio director, ducking, and -14 LUFS mastering", () => {
  it("handles all 4 mix permutations cleanly with real ffmpeg", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-master-perms-"));
    try {
      const dlg1 = join(dir, "dlg1.wav");
      const dlg2 = join(dir, "dlg2.wav");
      const shortBgm = join(dir, "bgm_short.wav");
      const bgmMood2 = join(dir, "bgm_mood2.wav");
      const sfx1 = join(dir, "sfx1.wav");
      const sfx2 = join(dir, "sfx2.wav");

      writeSineWav(dlg1, 330, 1.0, 0.35);
      writeSineWav(dlg2, 392, 1.0, 0.35);
      writeSineWav(shortBgm, 165, 0.5, 0.25); // deliberately shorter than dialogue
      writeSineWav(bgmMood2, 196, 0.6, 0.22);
      writeSineWav(sfx1, 880, 0.25, 0.3);
      writeSineWav(sfx2, 1100, 0.25, 0.25);

      const seq = sequenceDialogueCues([
        { line_id: "l1", wav_path: dlg1, duration_ms: 1000, pause_after_ms: 400 },
        { line_id: "l2", wav_path: dlg2, duration_ms: 1000, pause_after_ms: 600 },
      ]); // total = 3000ms

      // 1. Dialogue only (0 BGM, 0 SFX)
      const out1 = join(dir, "p1_dialogue_only.wav");
      const r1 = await mixAndMasterEpisode(
        { episode_id: "p1", total_duration_ms: seq.total_duration_ms, dialogue: seq.cues },
        out1,
      );
      assert.equal(r1.skippedLoudnormBecauseSilent, false);
      const m1 = await measureLoudness(out1);
      assert.ok(m1.input_i >= -15.0 && m1.input_i <= -13.0, `p1 LUFS out of ±1.0: ${m1.input_i}`);
      assert.ok(m1.input_tp <= -1.0, `p1 TP > -1.0 dBTP: ${m1.input_tp}`);

      // 2. Dialogue + 1 short BGM looped across entire 3.0s timeline
      const out2 = join(dir, "p2_short_bgm.wav");
      await mixAndMasterEpisode(
        {
          episode_id: "p2",
          total_duration_ms: seq.total_duration_ms,
          dialogue: seq.cues,
          bgm: [
            {
              segment_id: "bgm_loop",
              wav_path: shortBgm,
              start_ms: 0,
              duration_ms: seq.total_duration_ms,
              gain_db: -8,
              fade_in_ms: 100,
              fade_out_ms: 150,
            },
          ],
        },
        out2,
      );
      const p2Probe = await probeAudioFile(out2);
      assert.ok(
        p2Probe.duration_sec >= 2.9 && p2Probe.duration_sec <= 3.15,
        `expected looped BGM output ~3.0s, got ${p2Probe.duration_sec}s`,
      );

      // 3. Dialogue + multiple BGM mood segments with crossfade overlap
      const out3 = join(dir, "p3_multi_bgm.wav");
      await mixAndMasterEpisode(
        {
          episode_id: "p3",
          total_duration_ms: seq.total_duration_ms,
          dialogue: seq.cues,
          bgm: [
            {
              segment_id: "mood_a",
              wav_path: shortBgm,
              start_ms: 0,
              duration_ms: 1800,
              gain_db: -8,
              fade_in_ms: 150,
              fade_out_ms: 400,
            },
            {
              segment_id: "mood_b",
              wav_path: bgmMood2,
              start_ms: 1400,
              duration_ms: 1600,
              gain_db: -8,
              fade_in_ms: 400,
              fade_out_ms: 200,
            },
          ],
        },
        out3,
      );
      const m3 = await measureLoudness(out3);
      assert.ok(m3.input_i >= -15.0 && m3.input_i <= -13.0, `p3 LUFS out of ±1.0: ${m3.input_i}`);
      assert.ok(m3.input_tp <= -1.0, `p3 TP > -1.0 dBTP: ${m3.input_tp}`);

      // 4. Dialogue + overlapping SFX cues + BGM
      const out4 = join(dir, "p4_full_mix.wav");
      const fullPlan = {
        episode_id: "p4",
        total_duration_ms: seq.total_duration_ms,
        dialogue: seq.cues,
        sfx: [
          { cue_id: "s1", wav_path: sfx1, start_ms: 950, gain_db: -3 },
          { cue_id: "s2", wav_path: sfx2, start_ms: 1050, gain_db: -4 },
        ],
        bgm: [
          {
            segment_id: "bgm_main",
            wav_path: shortBgm,
            start_ms: 0,
            duration_ms: seq.total_duration_ms,
            gain_db: -10,
            fade_in_ms: 150,
            fade_out_ms: 250,
          },
        ],
      };
      const resolved = resolveMixPlanInputs(fullPlan);
      const graph = buildMixFiltergraph(resolved);
      assert.match(graph.filterComplex, /asplit=2\[dlg_mix\]\[dlg_sc\]/);
      assert.match(graph.filterComplex, /sidechaincompress/);
      assert.match(graph.filterComplex, /adelay=1400\|1400/);

      await mixAndMasterEpisode(fullPlan, out4);
      const m4 = await measureLoudness(out4);
      assert.ok(m4.input_i >= -15.0 && m4.input_i <= -13.0, `p4 LUFS out of ±1.0: ${m4.input_i}`);
      assert.ok(m4.input_tp <= -1.0, `p4 TP > -1.0 dBTP: ${m4.input_tp}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("proves measurable sidechain ducking on [bgm_ducked] during active speech vs silence", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-duck-"));
    try {
      const dlg = join(dir, "dlg.wav");
      const bgm = join(dir, "bgm.wav");
      const duckedOnly = join(dir, "bgm_ducked_only.wav");

      writeSineWav(dlg, 400, 1.0, 0.7); // active speech at [200ms..1200ms]
      writeSineWav(bgm, 150, 3.0, 0.4); // constant BGM for full 3.0s

      const resolved = resolveMixPlanInputs({
        episode_id: "duck_check",
        total_duration_ms: 3000,
        ducking_threshold: 0.02,
        ducking_ratio: 12,
        ducking_attack_ms: 15,
        ducking_release_ms: 150,
        dialogue: [{ line_id: "l1", wav_path: dlg, start_ms: 200, gain_db: 0 }],
        bgm: [
          {
            segment_id: "b1",
            wav_path: bgm,
            start_ms: 0,
            duration_ms: 3000,
            gain_db: 0,
            fade_in_ms: 0,
            fade_out_ms: 0,
          },
        ],
      });

      const { filterComplex, inputArgs } = buildMixFiltergraph(resolved);
      // Split the [bgm_ducked] node cleanly so we can measure BGM-only energy.
      const splitGraph =
        `${filterComplex.replace("makeup=1[bgm_ducked]", "makeup=1[bgm_ducked_raw]")};` +
        `[bgm_ducked_raw]asplit=2[bgm_ducked][bgm_inspect];` +
        `[master_pre]anullsink`;

      await execFileAsync("ffmpeg", [
        "-y",
        ...inputArgs,
        "-filter_complex",
        splitGraph,
        "-map",
        "[bgm_inspect]",
        "-c:a",
        "pcm_s24le",
        "-ar",
        "48000",
        duckedOnly,
      ]);

      const duringSpeechDb = await measureWindowMeanDb(duckedOnly, 0.4, 0.6);
      const duringSilenceDb = await measureWindowMeanDb(duckedOnly, 1.9, 0.8);
      const attenuationDb = duringSilenceDb - duringSpeechDb;

      assert.ok(
        attenuationDb >= 8,
        `expected >= 8 dB BGM ducking during speech; got speech=${duringSpeechDb} dB, silence=${duringSilenceDb} dB (delta=${attenuationDb.toFixed(2)} dB)`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("handles pure digital silence (-inf) and Devanagari/quote/space paths safely", async () => {
    const parsedSilent = parseLoudnormJson(
      `[Parsed_loudnorm_0] {\n  "input_i": "-inf",\n  "input_tp": "-inf",\n  "input_lra": "0.00",\n  "input_thresh": "-70.00",\n  "target_offset": "inf"\n}`,
    );
    assert.equal(parsedSilent.input_i, -Infinity);
    assert.equal(Number.isNaN(parsedSilent.input_i), false);
    assert.equal(parsedSilent.target_offset, Infinity);

    const dir = mkdtempSync(join(tmpdir(), "anim-studio-unicode-"));
    try {
      const silentWav = join(dir, "silent.wav");
      const outSilent = join(dir, "silent_out.wav");
      writeSineWav(silentWav, 440, 0.5, 0.0);

      const silentResult = await mixAndMasterEpisode(
        {
          episode_id: "silent_ep",
          dialogue: [{ line_id: "s1", wav_path: silentWav, start_ms: 0, gain_db: 0 }],
        },
        outSilent,
      );
      assert.equal(silentResult.skippedLoudnormBecauseSilent, true);
      assert.equal(silentResult.pass1.input_i, -Infinity);

      // Spaces, single quote, and Devanagari path safety (execFile array args, zero shell)
      const trickyInput = join(dir, "भाई's line 01.wav");
      const trickyOutput = join(dir, "मास्टर's final mix.wav");
      writeSineWav(trickyInput, 330, 0.8, 0.35);

      await mixAndMasterEpisode(
        {
          episode_id: "unicode_ep",
          dialogue: [{ line_id: "u1", wav_path: trickyInput, start_ms: 0, gain_db: 0 }],
        },
        trickyOutput,
      );
      const measured = await measureLoudness(trickyOutput);
      assert.ok(measured.input_i >= -15.0 && measured.input_i <= -13.0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("applies 4 acoustic perspectives, beat-tag dead-air trimming (protecting Dark Romance), [BGM CUT], associated_sfx, J/L-cuts & clean 48 kHz WAV export", async () => {
    assert.equal(buildAcousticPerspectiveFilter("clean_close"), "anull");
    assert.match(buildAcousticPerspectiveFilter("internal_thought"), /aecho=/);
    assert.match(buildAcousticPerspectiveFilter("radio_phone"), /highpass=f=300,lowpass=f=3400/);
    assert.match(buildAcousticPerspectiveFilter("hall_outdoor"), /aecho=/);

    assert.equal(resolvePauseMsForBeat({ beatTag: "fast_list", category: "comedy", requestedPauseMs: 500 }), 120);
    assert.equal(resolvePauseMsForBeat({ beatTag: "conversational", category: "history", requestedPauseMs: 600 }), 240);
    assert.equal(resolvePauseMsForBeat({ beatTag: "deadpan_beat", category: "comedy", requestedPauseMs: 100 }), 350);
    assert.equal(resolvePauseMsForBeat({ beatTag: "mid_roll_breather", category: "history", requestedPauseMs: 200 }), 1000);
    // HARD RULE: Never speed-trim Dark Romance slow-burn pauses
    assert.equal(resolvePauseMsForBeat({ beatTag: "fast_list", category: "dark_romance", requestedPauseMs: 850 }), 850);

    const jl = computeJLCutOffsets(2000, 5000, { audio_lead_ms: 180, visual_lead_ms: 200 });
    assert.equal(jl.audio_start_ms, 1820);
    assert.equal(jl.visual_end_ms, 5200);

    const entityCues = resolveEntityAssociatedSfxCues([
      {
        entity_id: "ship_01",
        start_ms: 1200,
        associated_sfx: [{ sfx_id: "ship_creak", trigger: "on_enter", gain_db: 0, loop: true }],
      },
    ]);
    assert.equal(entityCues[0]?.cue_id, "entity_ship_01_ship_creak_1");
    assert.equal(entityCues[0]?.gain_db, -17);

    const dir = mkdtempSync(join(tmpdir(), "anim-studio-v2-soundstage-"));
    try {
      const dlg = join(dir, "dlg.wav");
      const bgm = join(dir, "bgm.wav");
      const amb = join(dir, "amb.wav");
      const outWav = join(dir, "clean_master_48k.wav");
      writeSineWav(dlg, 350, 1.0, 0.4);
      writeSineWav(bgm, 196, 1.0, 0.2);
      writeSineWav(amb, 90, 1.0, 0.05);

      const plan = {
        episode_id: "v2_stage",
        total_duration_ms: 1500,
        enable_room_tone: true,
        room_tone_dbfs: -55,
        dialogue: [
          {
            line_id: "l1",
            wav_path: dlg,
            start_ms: 200,
            gain_db: 0,
            perspective: "internal_thought" as const,
            audio_lead_ms: 150,
            crossfade_ms: 12,
          },
        ],
        ambience: [{ bed_id: "rain_bed", wav_path: amb, start_ms: 0, duration_ms: 1500, gain_db: -37 }],
        bgm: [{ segment_id: "m1", wav_path: bgm, start_ms: 0, duration_ms: 1500, gain_db: -10, fade_in_ms: 50, fade_out_ms: 50 }],
        bgm_cuts: [{ start_ms: 1000, end_ms: 1220 }],
      };

      const graph = buildMixFiltergraph(resolveMixPlanInputs(plan));
      assert.match(graph.filterComplex, /adelay=50\|50/); // J-cut 200 - 150 = 50ms
      assert.match(graph.filterComplex, /afade=t=in:st=0:d=0\.012/);
      assert.match(graph.filterComplex, /volume=enable='between\(t,1\.000,1\.220\)':volume=0/);
      assert.match(graph.filterComplex, /anoisesrc=/);

      await mixAndMasterEpisode(plan, outWav);
      const probe = await probeAudioFile(outWav);
      assert.equal(probe.sample_rate_hz, 48000);
      const verify = await verifyExports(outWav);
      assert.equal(verify.passed, true, `Mastered WAV leaked metadata: ${JSON.stringify(verify.findings)}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("supports velvet_intimate (boy/girl, full/post_clone, WPM cadence guard), history_narrator, maya2_studio & formant-safe tuning presets", async () => {
    // Velvet boy/girl full vs post_clone
    const boyFull = buildAcousticPerspectiveFilter("velvet_intimate", {
      register: "velvet_boy",
      intensity: "full",
      measuredWpm: 148,
    });
    assert.match(boyFull, /equalizer=f=115:t=q:w=1\.1:g=2\.5/);
    assert.match(boyFull, /equalizer=f=310:t=q:w=1\.5:g=-2\.8/);
    assert.match(boyFull, /asoftclip=type=tanh/);
    assert.match(boyFull, /atempo=0\.95/);
    assert.match(boyFull, /aecho=/);

    const girlPost = buildAcousticPerspectiveFilter("velvet_intimate", {
      register: "velvet_girl",
      intensity: "post_clone",
      measuredWpm: 120,
    });
    assert.match(girlPost, /highpass=f=105:poles=2/);
    assert.match(girlPost, /equalizer=f=215:t=q:w=1\.2:g=1\.1/);
    assert.match(girlPost, /asoftclip=type=quintic/);
    assert.doesNotMatch(girlPost, /atempo=0\.95/);

    const velvetGraph = buildVelvetCloseMicFiltergraph({
      register: "velvet_girl",
      intensity: "post_clone",
      measuredWpm: 142,
    });
    assert.match(velvetGraph, /lowpass=f=3000/);
    assert.match(velvetGraph, /volume=-24dB/);
    assert.match(velvetGraph, /atempo=0\.95/);

    assert.match(buildAcousticPerspectiveFilter("history_narrator"), /equalizer=f=135/);
    assert.match(buildAcousticPerspectiveFilter("history_narrator", { measuredWpm: 174 }), /atempo=0\.95/);
    assert.doesNotMatch(buildAcousticPerspectiveFilter("history_narrator", { measuredWpm: 155 }), /atempo=0\.95/);
    assert.match(buildAcousticPerspectiveFilter("maya2_studio"), /equalizer=f=175/);

    // Charvi & Ahana MUST use ZERO rubberband / ZERO asetrate (clean leveling + presence EQ + Charvi 1.03x atempo)
    const charviClean = buildAgeCameoTuningFilter("charvi_teen_13_15");
    assert.doesNotMatch(charviClean, /rubberband|asetrate/i);
    assert.match(charviClean, /loudnorm=I=-16/);
    assert.match(charviClean, /atempo=1\.03/);
    const ahanaClean = buildAgeCameoTuningFilter("ahana_college_18_19");
    assert.doesNotMatch(ahanaClean, /rubberband|asetrate/i);
    assert.match(ahanaClean, /loudnorm=I=-16/);
    assert.match(ahanaClean, /equalizer=f=4500:t=q:w=1\.2:g=1\.5/);
    assert.doesNotMatch(ahanaClean, /atempo=/);

    // cameo_shift is strictly OFF by default (zero rubberband unless explicitly opted in), capped ±1.0 semitone
    const cameoDefault = buildAgeCameoTuningFilter("cameo_shift", { semitones: 0.8 });
    assert.doesNotMatch(cameoDefault, /rubberband|asetrate/i);
    const cameoClampedHigh = buildAgeCameoTuningFilter("cameo_shift", { semitones: 5.0, useRubberband: true });
    assert.equal(cameoClampedHigh, `rubberband=pitch=${semitonesToPitchRatio(1.0)}:formant=preserved`);
    const cameoClampedLow = buildAgeCameoTuningFilter("cameo_shift", { semitones: -4.0, useRubberband: true });
    assert.equal(cameoClampedLow, `rubberband=pitch=${semitonesToPitchRatio(-1.0)}:formant=preserved`);

    // Fallback NEVER uses raw asetrate chipmunk distortion
    for (const preset of ["charvi_teen_13_15", "ahana_college_18_19", "cameo_shift"] as const) {
      const fb = buildAgeCameoTuningFilter(preset, { semitones: 0.8, useRubberband: false });
      assert.doesNotMatch(fb, /asetrate/i);
    }

    // Real FFmpeg smoke render on velvet_intimate split graph, duration-exact rain mix & clean Charvi/Ahana presets
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-velvet-"));
    try {
      const src = join(dir, "src.wav");
      const outVelvet = join(dir, "velvet.wav");
      const outCharvi = join(dir, "charvi.wav");
      const outAhana = join(dir, "ahana.wav");
      const voice6s = join(dir, "voice_6s.wav");
      const rainLoop = join(dir, "rain_2p5s.wav");
      const outRainMix = join(dir, "velvet_rain_mix.wav");
      const outRainSlowMix = join(dir, "velvet_rain_slow_mix.wav");
      writeSineWav(src, 190, 0.8, 0.3);
      writeSineWav(voice6s, 200, 6.0, 0.28);
      writeSineWav(rainLoop, 80, 2.5, 0.06);

      await execFileAsync("ffmpeg", [
        "-y",
        "-i",
        src,
        "-filter_complex",
        velvetGraph,
        "-map",
        "[out]",
        "-ar",
        "48000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        "-map_metadata",
        "-1",
        "-fflags",
        "+bitexact",
        "-flags:a",
        "+bitexact",
        outVelvet,
      ]);
      const vProbe = await probeAudioFile(outVelvet);
      assert.equal(vProbe.sample_rate_hz, 48000);
      assert.equal((await verifyExports(outVelvet)).passed, true);

      // Duration-exact velvet + rain mix (MUST stay within ±0.15s — zero ~3s loudnorm truncation!)
      const rainFg = buildVelvetRainMixFiltergraph({
        register: "velvet_girl",
        intensity: "post_clone",
        measuredWpm: 120,
        voiceDurationSec: 6.0,
        rainGainDb: -36,
      });
      await execFileAsync("ffmpeg", [
        "-y",
        "-i",
        voice6s,
        "-stream_loop",
        "-1",
        "-i",
        rainLoop,
        "-filter_complex",
        rainFg,
        "-map",
        "[out]",
        "-ar",
        "48000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        "-map_metadata",
        "-1",
        "-fflags",
        "+bitexact",
        "-flags:a",
        "+bitexact",
        outRainMix,
      ]);
      const rmProbe = await probeAudioFile(outRainMix);
      assert.ok(
        Math.abs(rmProbe.duration_sec - 6.0) <= 0.15,
        `expected velvet+rain duration ~6.00s (±0.15s), got ${rmProbe.duration_sec}s`,
      );
      assert.equal((await verifyExports(outRainMix)).passed, true);

      // With WPM > 135 (atempo=0.95 -> ~6.316s expected duration)
      const rainSlowFg = buildVelvetRainMixFiltergraph({
        register: "velvet_boy",
        intensity: "post_clone",
        measuredWpm: 150,
        voiceDurationSec: 6.0,
        rainGainDb: -36,
      });
      await execFileAsync("ffmpeg", [
        "-y",
        "-i",
        voice6s,
        "-stream_loop",
        "-1",
        "-i",
        rainLoop,
        "-filter_complex",
        rainSlowFg,
        "-map",
        "[out]",
        "-ar",
        "48000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        outRainSlowMix,
      ]);
      const rmsProbe = await probeAudioFile(outRainSlowMix);
      assert.ok(
        Math.abs(rmsProbe.duration_sec - 6.0 / 0.95) <= 0.15,
        `expected slowed velvet+rain duration ~${(6.0 / 0.95).toFixed(3)}s (±0.15s), got ${rmsProbe.duration_sec}s`,
      );

      for (const [filter, dst] of [
        [charviClean, outCharvi],
        [ahanaClean, outAhana],
      ] as const) {
        await execFileAsync("ffmpeg", [
          "-y",
          "-i",
          src,
          "-af",
          filter,
          "-ar",
          "48000",
          "-ac",
          "1",
          "-c:a",
          "pcm_s16le",
          dst,
        ]);
        assert.equal((await probeAudioFile(dst)).sample_rate_hz, 48000);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("levels quiet Maya 2 Native built-in lines cleanly to match loud cloned lines via per-line loudnorm", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-line-level-"));
    try {
      const quietWav = join(dir, "quiet_builtin.wav");
      const loudWav = join(dir, "loud_clone.wav");
      const outWav = join(dir, "leveled_mix.wav");
      writeSineWav(quietWav, 300, 1.2, 0.05); // ~ -29 dBFS
      writeSineWav(loudWav, 300, 1.2, 0.45); // ~ -10 dBFS (~19 dB hotter!)

      await mixAndMasterEpisode(
        {
          episode_id: "line_level_test",
          normalize_dialogue_lines: true,
          dialogue_line_target_lufs: -16,
          total_duration_ms: 3200,
          dialogue: [
            { line_id: "quiet", wav_path: quietWav, start_ms: 100, gain_db: 0 },
            { line_id: "loud", wav_path: loudWav, start_ms: 1700, gain_db: 0 },
          ],
        },
        outWav,
      );

      const quietMean = await measureWindowMeanDb(outWav, 0.25, 0.8);
      const loudMean = await measureWindowMeanDb(outWav, 1.85, 0.8);
      const deltaDb = Math.abs(loudMean - quietMean);
      assert.ok(
        deltaDb <= 2.5,
        `expected per-line loudness delta <= 2.5 dB; got quiet=${quietMean.toFixed(1)} dB, loud=${loudMean.toFixed(1)} dB (delta=${deltaDb.toFixed(2)} dB)`,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
