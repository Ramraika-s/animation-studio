import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { crc32 } from "node:zlib";
import {
  scrubAudioFile,
  scrubPngFile,
  scrubVideoFile,
  verifyExports,
} from "../src/index.js";

function buildPngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "latin1");
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput) >>> 0, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function injectPngChunks(pngPath: string, chunks: ReadonlyArray<{ type: string; data: Buffer }>): void {
  const orig = readFileSync(pngPath);
  const iendIdx = orig.lastIndexOf(Buffer.from([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44]));
  assert.ok(iendIdx > 8, "Expected valid PNG with IEND chunk");
  const injected = Buffer.concat(chunks.map((c) => buildPngChunk(c.type, c.data)));
  const combined = Buffer.concat([orig.subarray(0, iendIdx), injected, orig.subarray(iendIdx)]);
  writeFileSync(pngPath, combined);
}

describe("Clean-Export hygiene scrubbers & verify:exports gate", () => {
  it("detects and blocks dirty PNG/WAV/MP4 + stray sidecars, then passes cleanly after scrubbing", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "anim-studio-hygiene-"));
    const rendersDir = join(tmp, "renders");
    mkdirSync(rendersDir, { recursive: true });

    try {
      const pngPath = join(rendersDir, "thumb_dirty.png");
      const wavPath = join(rendersDir, "master_dirty.wav");
      const mp4Path = join(rendersDir, "short_dirty.mp4");
      const xmpPath = join(rendersDir, "sidecar.xmp");
      const genJsonPath = join(rendersDir, "comfy_workflow.json");

      // 1. Create clean baseline PNG, then inject tEXt prompt/seed & caBX C2PA chunks
      execFileSync("ffmpeg", [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=0x1C2522:s=64x64:d=1",
        "-frames:v",
        "1",
        pngPath,
      ]);
      injectPngChunks(pngPath, [
        { type: "tEXt", data: Buffer.from("parameters\0prompt: noir alley, seed: 4242, ComfyUI", "latin1") },
        { type: "caBX", data: Buffer.from("c2pa jumbf fake provenance manifest", "latin1") },
      ]);

      // 2. Create WAV with RIFF INFO metadata tags
      execFileSync("ffmpeg", [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=0.4",
        "-ar",
        "48000",
        "-c:a",
        "pcm_s16le",
        "-metadata",
        "title=Dirty Audio",
        "-metadata",
        "artist=ComfyUI Audio",
        "-metadata",
        "comment=SynthID test tag",
        wavPath,
      ]);

      // 3. Create H.264 MP4 with x264 SEI ("x264 - core"), Lavf, and Remotion comment
      execFileSync("ffmpeg", [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=0x221D1D:s=160x90:r=24:d=0.5",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=520:duration=0.5",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-ar",
        "48000",
        "-metadata",
        "comment=Made with Remotion 4.0.551",
        "-metadata",
        "encoder=Lavf61.7.100",
        mp4Path,
      ]);

      // 4. Stray sidecars inside renders/
      writeFileSync(xmpPath, "<x:xmpmeta/>", "utf8");
      writeFileSync(genJsonPath, JSON.stringify({ prompt: "secret", seed: 99 }), "utf8");

      // Expect hard FAIL catching every single leak
      const dirtyReport = await verifyExports(rendersDir);
      assert.equal(dirtyReport.passed, false);
      assert.equal(dirtyReport.failedFiles.length, 5);

      const pngFindings = dirtyReport.findings.filter((f) => f.file === pngPath);
      assert.ok(pngFindings.some((f) => f.marker === "tEXt"));
      assert.ok(pngFindings.some((f) => f.marker === "caBX"));
      assert.ok(pngFindings.some((f) => /ComfyUI/i.test(f.marker)));

      const wavFindings = dirtyReport.findings.filter((f) => f.file === wavPath);
      assert.ok(wavFindings.length > 0, "Expected dirty WAV findings");

      const mp4Findings = dirtyReport.findings.filter((f) => f.file === mp4Path);
      assert.ok(mp4Findings.some((f) => /Made with Remotion/i.test(f.detail) || /Made with Remotion/i.test(f.marker)));
      assert.ok(mp4Findings.some((f) => /Lavf/i.test(f.detail) || /Lavf/i.test(f.marker)));
      assert.ok(mp4Findings.some((f) => /x264 - core/i.test(f.detail) || /x264 - core/i.test(f.marker)));

      const sidecarFindings = dirtyReport.findings.filter((f) => f.layer === "sidecar");
      assert.ok(sidecarFindings.some((f) => f.marker === ".xmp"));
      assert.ok(sidecarFindings.some((f) => f.marker === "comfy_workflow.json"));

      // Scrub all 3 media files and delete stray sidecars
      await scrubPngFile(pngPath);
      await scrubAudioFile(wavPath);
      const vidRes = await scrubVideoFile(mp4Path);
      assert.equal(vidRes.strippedSei, true);
      rmSync(xmpPath, { force: true });
      rmSync(genJsonPath, { force: true });

      // Expect clean PASS with 0 findings
      const cleanReport = await verifyExports(rendersDir);
      assert.equal(
        cleanReport.passed,
        true,
        `Expected clean PASS, got findings:\n${cleanReport.findings.map((f) => `  [${f.layer}] ${f.file}: ${f.detail}`).join("\n")}`,
      );
      assert.equal(cleanReport.findings.length, 0);
      assert.equal(cleanReport.scannedFiles.length, 3);

      // Confirm scrubbed MP4 remains valid h264 + aac @ 48 kHz
      const streamsJson = execFileSync(
        "ffprobe",
        ["-v", "quiet", "-print_format", "json", "-show_streams", mp4Path],
        { encoding: "utf8" },
      );
      const parsedStreams = JSON.parse(streamsJson) as {
        streams: Array<{ codec_type: string; codec_name: string; sample_rate?: string }>;
      };
      const vStream = parsedStreams.streams.find((s) => s.codec_type === "video");
      const aStream = parsedStreams.streams.find((s) => s.codec_type === "audio");
      assert.equal(vStream?.codec_name, "h264");
      assert.equal(aStream?.codec_name, "aac");
      assert.equal(aStream?.sample_rate, "48000");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
