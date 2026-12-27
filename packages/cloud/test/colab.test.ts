import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import {
  NbformatV4Schema,
  createAudioForgeJob,
  createCharacterBible,
  createInitialForgeJob,
  generateColabAudioForgeNotebook,
  generateColabForgeNotebook,
  generateColabTtsNotebook,
} from "../src/index.js";
import { loadStudioConfig } from "@animation-studio/core";

const execFileAsync = promisify(execFile);

function stripColabMagics(source: string): string {
  return source
    .split("\n")
    .map((line) => (line.trimStart().startsWith("!") || line.trimStart().startsWith("%") ? "pass" : line))
    .join("\n");
}

async function assertAllCodeCellsParseAsPython(cells: ReadonlyArray<{ cell_type: string; source: string[] }>) {
  for (let i = 0; i < cells.length; i += 1) {
    const cell = cells[i]!;
    if (cell.cell_type !== "code") continue;
    const cleaned = stripColabMagics(cell.source.join(""));
    await execFileAsync("python3", [
      "-c",
      `import ast, json; ast.parse(json.loads(${JSON.stringify(JSON.stringify(cleaned))}))`,
    ]).catch((err) => {
      throw new Error(`Cell ${i} failed ast.parse: ${String(err)}`);
    });
  }
}

describe("Google Colab nbformat v4 fallback notebook generator", () => {
  it("generates AST-valid, zero-local-path-leakage, zero-HF_TOKEN-leakage TTS and Forge .ipynb notebooks", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-colab-"));
    const prevHf = process.env.HF_TOKEN;
    const prevKaggle = process.env.KAGGLE_API_TOKEN;
    const dummySecret = "hf_test_secret_12345";
    const dummyKaggle = "KGAT_test_secret_67890";
    process.env.HF_TOKEN = dummySecret;
    process.env.KAGGLE_API_TOKEN = dummyKaggle;
    try {
      const ttsJobPath = join(dir, "dialogue_job.json");
      writeFileSync(
        ttsJobPath,
        JSON.stringify({
          schema_version: "1.0.0",
          job_id: "tts_colab_01",
          episode_id: "ep_01",
          category: "comedy",
          language: "hinglish",
          compute_target: "colab_fallback",
          created_at: "2026-12-27T00:00:00.000Z",
          total_lines: 1,
          cached_lines: 0,
          pending_lines: 1,
          lines: [
            {
              hash: "c".repeat(64),
              line_id: "l1",
              character_id: "hero",
              engine: "maya2_native",
              model: "Maya 2 Native (Maya3)",
              license: "Apache-2.0",
              voice_id: "maya_hinglish_default",
              language: "hinglish",
              emotion_tag: null,
              speed: 1.0,
              pause_after_ms: 250,
              text: "Arre bhai suno!",
              subtitle_text: "Arre bhai suno!",
              rhubarb_text: "Arre bhai suno!",
              output_relative_path: `${"c".repeat(64)}/audio.wav`,
            },
          ],
        }),
      );

      const ttsNbPath = join(dir, "tts.ipynb");
      const ttsNb = generateColabTtsNotebook(ttsJobPath, ttsNbPath, { enableAlignment: true });
      const parsedTts = NbformatV4Schema.parse(JSON.parse(readFileSync(ttsNbPath, "utf8")));
      assert.equal(parsedTts.nbformat, 4);
      assert.equal(parsedTts.metadata.accelerator, "GPU");
      const ttsRaw = readFileSync(ttsNbPath, "utf8");
      assert.doesNotMatch(ttsRaw, /\/home\//);
      assert.doesNotMatch(ttsRaw, /\/Users\//);
      assert.equal(ttsRaw.includes(dummySecret), false, "HF_TOKEN leaked into TTS .ipynb!");
      assert.match(ttsRaw, /userdata\.get/);
      assert.match(ttsRaw, /getpass\.getpass/);
      await assertAllCodeCellsParseAsPython(ttsNb.cells);

      // Forge notebook with a local absolute master_image_path — must NOT leak /home/... into .ipynb!
      const biblePath = join(dir, "character.json");
      const bible = createCharacterBible({
        characterId: "kael",
        seriesId: "crimson_vows",
        name: "Kael",
        stylePrompt: "Dark romance webtoon manhwa portrait, dramatic lighting",
        masterSeed: 4242,
        outputPath: biblePath,
      });
      bible.master_image_path = "/home/shivam/secret_local/master.png";
      writeFileSync(biblePath, JSON.stringify(bible, null, 2));

      const forgeJobPath = join(dir, "forge_job.json");
      createInitialForgeJob(biblePath, { jobId: "forge_kael_01", outputPath: forgeJobPath });

      const forgeNbPath = join(dir, "forge.ipynb");
      const forgeNb = generateColabForgeNotebook(forgeJobPath, forgeNbPath);
      const parsedForge = NbformatV4Schema.parse(JSON.parse(readFileSync(forgeNbPath, "utf8")));
      assert.equal(parsedForge.nbformat, 4);
      const forgeRaw = readFileSync(forgeNbPath, "utf8");
      assert.doesNotMatch(forgeRaw, /\/home\//);
      assert.doesNotMatch(forgeRaw, /\/Users\//);
      assert.doesNotMatch(forgeRaw, /C:\\\\/);
      assert.equal(forgeRaw.includes(dummySecret), false, "HF_TOKEN leaked into Forge .ipynb!");
      assert.equal(forgeRaw.includes(dummyKaggle), false, "KAGGLE_API_TOKEN leaked into Forge .ipynb!");
      assert.match(forgeRaw, /userdata\.get/);
      assert.match(forgeRaw, /getpass\.getpass/);
      assert.match(forgeRaw, /FLUX\.2 Klein 4B/);
      assert.match(forgeRaw, /Qwen-Image-Edit-2511-GGUF/);
      assert.match(forgeRaw, /gguf/);
      assert.match(forgeRaw, /peft/);
      assert.match(forgeRaw, /files\.download/);
      await assertAllCodeCellsParseAsPython(forgeNb.cells);

      // Audio Forge notebook (MOSS-SoundEffect-v2.0 + ACE-Step 1.5)
      const config = loadStudioConfig();
      const audioJobPath = join(dir, "audio_forge_job.json");
      const audioJobRes = createAudioForgeJob({
        jobId: "audio_colab_01",
        config,
        computeTarget: "colab_fallback",
        outputPath: audioJobPath,
        tasks: [
          {
            taskId: "sfx_1",
            kind: "sfx",
            bucket: "impacts",
            filename: "thunder_crack.wav",
            prompt: "Distant thunder crack in heavy rain",
            durationSec: 4,
          },
          {
            taskId: "bgm_1",
            kind: "bgm",
            bucket: "themes",
            filename: "noir_theme.wav",
            prompt: "Dark gothic cello piano loop",
            durationSec: 30,
          },
        ],
      });
      assert.equal(audioJobRes.allowed, true);
      const audioNbPath = join(dir, "audio_forge.ipynb");
      const audioNb = generateColabAudioForgeNotebook(audioJobPath, audioNbPath);
      const parsedAudioNb = NbformatV4Schema.parse(JSON.parse(readFileSync(audioNbPath, "utf8")));
      assert.equal(parsedAudioNb.nbformat, 4);
      const audioRaw = readFileSync(audioNbPath, "utf8");
      assert.equal(audioRaw.includes(dummySecret), false, "HF_TOKEN leaked into Audio Forge .ipynb!");
      assert.equal(audioRaw.includes(dummyKaggle), false, "KAGGLE_API_TOKEN leaked into Audio Forge .ipynb!");
      assert.match(audioRaw, /userdata\.get/);
      assert.match(audioRaw, /getpass\.getpass/);
      assert.match(audioRaw, /MOSS-SoundEffect-v2\.0/);
      assert.match(audioRaw, /ACE-Step\/acestep-v15-xl-turbo-diffusers/);
      assert.match(audioRaw, /TORCHDYNAMO_DISABLE/);
      await assertAllCodeCellsParseAsPython(audioNb.cells);
    } finally {
      if (prevHf === undefined) {
        delete process.env.HF_TOKEN;
      } else {
        process.env.HF_TOKEN = prevHf;
      }
      if (prevKaggle === undefined) {
        delete process.env.KAGGLE_API_TOKEN;
      } else {
        process.env.KAGGLE_API_TOKEN = prevKaggle;
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
