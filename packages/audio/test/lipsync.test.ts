import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  buildRhubarbArgs,
  generateLipSync,
  selectRhubarbRecognizer,
} from "../src/index.js";

describe("Rhubarb lip-sync wrapper", () => {
  it("selects --recognizer pocketSphinx for en and --recognizer phonetic for hi/hinglish", () => {
    assert.equal(selectRhubarbRecognizer("en"), "pocketSphinx");
    assert.equal(selectRhubarbRecognizer("hi"), "phonetic");
    assert.equal(selectRhubarbRecognizer("hinglish"), "phonetic");

    const enArgs = buildRhubarbArgs({
      wavPath: "/tmp/a.wav",
      outputJsonPath: "/tmp/out.json",
      language: "en",
      dialogTxtPath: "/tmp/dialog.txt",
    });
    assert.deepEqual(enArgs, [
      "-f",
      "json",
      "--recognizer",
      "pocketSphinx",
      "-o",
      "/tmp/out.json",
      "-d",
      "/tmp/dialog.txt",
      "/tmp/a.wav",
    ]);

    for (const lang of ["hi", "hinglish"] as const) {
      const args = buildRhubarbArgs({
        wavPath: "/tmp/h.wav",
        outputJsonPath: "/tmp/out.json",
        language: lang,
        dialogTxtPath: "/tmp/ignored.txt",
      });
      assert.deepEqual(args, [
        "-f",
        "json",
        "--recognizer",
        "phonetic",
        "-o",
        "/tmp/out.json",
        "/tmp/h.wav",
      ]);
      assert.equal(args.includes("-d"), false);
    }
  });

  it("skips Rhubarb cleanly for motion_comic_cuts even with missing binary", async () => {
    const result = await generateLipSync({
      wavPath: "/nonexistent.wav",
      language: "en",
      lipSyncMode: "motion_comic_cuts",
      audioHash: "abc123",
      rhubarbPath: "/nonexistent/rhubarb-v1.14",
    });

    assert.equal(result.enabled, false);
    assert.equal(result.mode, "motion_comic_cuts");
    assert.equal(result.recognizer, null);
    assert.deepEqual(result.mouth_cues, []);
  });

  it("cleans up temporary dialog.txt even when Rhubarb fails or is missing", async () => {
    let capturedDialogPath = "";
    await assert.rejects(
      () =>
        generateLipSync({
          wavPath: "/tmp/line.wav",
          language: "en",
          lipSyncMode: "rhubarb_mouth_flaps",
          dialogueText: "[laughs] Testing cleanup!",
          execFileFn: async (_file, args) => {
            const dIdx = args.indexOf("-d");
            capturedDialogPath = args[dIdx + 1]!;
            assert.equal(existsSync(capturedDialogPath), true);
            const err = Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" });
            throw err;
          },
        }),
      /Rhubarb Lip Sync v1\.14\.0/,
    );
    assert.ok(capturedDialogPath.length > 0);
    assert.equal(existsSync(capturedDialogPath), false, "dialog.txt must be cleaned up on error");
  });

  it("strips emotion tags for dialog.txt, parses JSON cues, and caches by audioHash", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-lip-"));
    try {
      const cacheDir = join(dir, "cache");
      const audioHash = "a".repeat(64);
      let callCount = 0;
      let capturedDialog = "";
      let capturedArgs: string[] = [];

      const mockExec = async (_file: string, args: string[]) => {
        callCount += 1;
        capturedArgs = args;
        const dIdx = args.indexOf("-d");
        if (dIdx !== -1) {
          capturedDialog = readFileSync(args[dIdx + 1]!, "utf8").trim();
        }
        const outIdx = args.indexOf("-o");
        const outPath = args[outIdx + 1]!;
        writeFileSync(
          outPath,
          JSON.stringify({
            metadata: { duration: 1.2 },
            mouthCues: [
              { start: 0, end: 0.4, value: "X" },
              { start: 0.4, end: 0.8, value: "D" },
              { start: 0.8, end: 1.2, value: "A" },
            ],
          }),
        );
        return { stdout: "", stderr: "" };
      };

      const first = await generateLipSync({
        wavPath: join(dir, "line.wav"),
        language: "en",
        lipSyncMode: "rhubarb_mouth_flaps",
        dialogueText: "[laughs] Hello there!",
        audioHash,
        cacheDir,
        execFileFn: mockExec,
      });

      assert.equal(callCount, 1);
      assert.equal(capturedDialog, "Hello there!");
      assert.ok(capturedArgs.includes("--recognizer"));
      assert.ok(capturedArgs.includes("pocketSphinx"));
      assert.equal(first.enabled, true);
      assert.equal(first.mouth_cues.length, 3);

      const second = await generateLipSync({
        wavPath: join(dir, "line.wav"),
        language: "en",
        lipSyncMode: "rhubarb_mouth_flaps",
        dialogueText: "[laughs] Hello there!",
        audioHash,
        cacheDir,
        execFileFn: mockExec,
      });
      assert.equal(callCount, 1);
      assert.deepEqual(second, first);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
