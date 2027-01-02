import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { findWorkspaceRoot, loadStudioConfig } from "@dark-romance-studio/core";
import { buildSpeechIntervalsFromWords, fromAsrJsonToWords } from "../src/captions/index.js";
import { normalizeTextForMaya2Native, resolveVoiceForLine } from "../src/tts/index.js";

test("voice routing maps en->voxcpm2 and hi/hinglish->maya2_native", () => {
  const cfg = loadStudioConfig();
  const en = resolveVoiceForLine({ line_id: "l1", character_id: "narr", text: "Hello", speed: 1, pause_after_ms: 200 }, { config: cfg, language: "en" });
  const hi = resolveVoiceForLine({ line_id: "l2", character_id: "lead", text: "Rs 500 de", speed: 1, pause_after_ms: 200 }, { config: cfg, language: "hinglish" });
  assert.equal(en.engine, "voxcpm2");
  assert.equal(hi.engine, "maya2_native");
  assert.match(normalizeTextForMaya2Native("₹500", "hinglish"), /paanch sau rupaye/i);
});

test("faster-whisper align_worker mock emits valid word timings and speech intervals", () => {
  const root = findWorkspaceRoot();
  const dir = mkdtempSync(join(tmpdir(), "whisper-mock-"));
  try {
    const wav = join(dir, "sample.wav");
    const out = join(dir, "align.json");
    execFileSync("python3", ["-c", `import wave, struct; w=wave.open(${JSON.stringify(wav)},'w'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes(struct.pack('<16000h', *([0]*16000))); w.close()`]);
    execFileSync("python3", [join(root, "packages/audio/python/align_worker.py"), "--wav", wav, "--output", out, "--text", "one two three four", "--mock-backend"]);
    const words = fromAsrJsonToWords(JSON.parse(readFileSync(out, "utf8")));
    assert.equal(words.length, 4);
    const intervals = buildSpeechIntervalsFromWords(words, { pauseThresholdMs: 180 });
    assert.ok(intervals.length >= 1);
    assert.equal(intervals[0]!.wordCount, 4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
