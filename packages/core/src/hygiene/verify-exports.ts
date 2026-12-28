import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface ExportLeakFinding {
  file: string;
  layer: "sidecar" | "png_chunk" | "wav_chunk" | "mp4_box" | "binary_scan" | "ffprobe" | "exiftool";
  marker: string;
  detail: string;
}

export interface VerifyExportsResult {
  passed: boolean;
  scannedFiles: string[];
  failedFiles: string[];
  findings: ExportLeakFinding[];
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const FORBIDDEN_PNG_CHUNKS = new Set(["tEXt", "iTXt", "zTXt", "eXIf", "caBX"]);
const FORBIDDEN_WAV_CHUNKS = new Set(["LIST", "id3 ", "ID3 ", "bext", "iXML", "axml"]);
const FORBIDDEN_MP4_BOXES = new Set(["udta", "uuid", "c2pa", "caBX", "XMP_"]);
const CONTAINER_MP4_BOXES = new Set(["moov", "trak", "mdia", "minf", "stbl", "meta"]);

const MEDIA_EXTENSIONS = new Set([".png", ".wav", ".aac", ".m4a", ".mp4", ".mov", ".mkv"]);
const ALLOWED_RENDER_JSONS = new Set([
  "metadata.json",
  "qa_report.json",
  "licenses.json",
  "captions.pages.json",
]);

const LEAK_PATTERNS: ReadonlyArray<{ marker: string; regex: RegExp }> = [
  { marker: "Lavf", regex: /Lavf/i },
  { marker: "Lavc", regex: /Lavc/i },
  { marker: "Made with Remotion", regex: /Made with Remotion/i },
  { marker: "x264 - core", regex: /x264\s*-\s*core/i },
  { marker: "c2pa", regex: /\bc2pa\b/i },
  { marker: "caBX", regex: /\bcaBX\b/ },
  { marker: "SynthID", regex: /SynthID/i },
  { marker: "ComfyUI", regex: /ComfyUI/i },
  { marker: "AUTOMATIC1111", regex: /AUTOMATIC1111/i },
];

const METADATA_KEYWORD_PATTERNS: ReadonlyArray<{ marker: string; regex: RegExp }> = [
  ...LEAK_PATTERNS,
  { marker: "prompt", regex: /\bprompt\b/i },
  { marker: "seed", regex: /\bseed\b/i },
  { marker: "workflow", regex: /\bworkflow\b/i },
];

const FORBIDDEN_FFPROBE_TAG_KEYS = new Set([
  "comment",
  "encoder",
  "description",
  "software",
  "artist",
  "title",
  "copyright",
  "album",
  "composer",
  "creation_tool",
]);

const FORBIDDEN_EXIF_GROUPS = [
  "PNG-tEXt",
  "PNG-iTXt",
  "PNG-zTXt",
  "EXIF",
  "XMP",
  "IPTC",
  "RIFF",
  "ID3",
];

const FORBIDDEN_EXIF_TAGS = new Set([
  "Comment",
  "Encoder",
  "Software",
  "UserData",
  "Prompt",
  "Seed",
  "Workflow",
  "C2PA",
  "JUMBF",
  "Parameters",
  "Artist",
  "Title",
  "Description",
  "Copyright",
  "Warning",
]);

const SAFE_RIFF_EXIF_KEYS = new Set([
  "RIFF:NumChannels",
  "RIFF:SampleRate",
  "RIFF:AvgBytesPerSec",
  "RIFF:BitsPerSample",
  "RIFF:Encoding",
]);

function scanTextForPatterns(
  file: string,
  layer: ExportLeakFinding["layer"],
  text: string,
  patterns: ReadonlyArray<{ marker: string; regex: RegExp }>,
  findings: ExportLeakFinding[],
  seen: Set<string>,
  contextLabel: string,
): void {
  for (const pat of patterns) {
    if (pat.regex.test(text)) {
      const key = `${layer}:${pat.marker}:${contextLabel}`;
      if (!seen.has(key)) {
        seen.add(key);
        findings.push({
          file,
          layer,
          marker: pat.marker,
          detail: `Detected "${pat.marker}" in ${contextLabel}`,
        });
      }
    }
  }
}

function scanPngBinary(file: string, buf: Buffer, findings: ExportLeakFinding[], seen: Set<string>): void {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return;
  }
  let offset = 8;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("latin1");
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buf.length) break;

    if (FORBIDDEN_PNG_CHUNKS.has(type)) {
      const key = `png_chunk:${type}`;
      if (!seen.has(key)) {
        seen.add(key);
        const snippet = buf.subarray(dataStart, Math.min(dataEnd, dataStart + 120)).toString("latin1");
        findings.push({
          file,
          layer: "png_chunk",
          marker: type,
          detail: `Forbidden PNG chunk "${type}" (${length} bytes)`,
        });
        scanTextForPatterns(file, "png_chunk", snippet, METADATA_KEYWORD_PATTERNS, findings, seen, `PNG chunk ${type}`);
      }
    } else if (type !== "IDAT" && type !== "IEND" && type !== "IHDR") {
      const payload = buf.subarray(dataStart, dataEnd).toString("latin1");
      scanTextForPatterns(file, "binary_scan", payload, METADATA_KEYWORD_PATTERNS, findings, seen, `PNG chunk ${type}`);
    }

    offset = dataEnd + 4;
    if (type === "IEND") break;
  }
}

function scanWavBinary(file: string, buf: Buffer, findings: ExportLeakFinding[], seen: Set<string>): void {
  if (
    buf.length < 12 ||
    buf.subarray(0, 4).toString("latin1") !== "RIFF" ||
    buf.subarray(8, 12).toString("latin1") !== "WAVE"
  ) {
    return;
  }
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.subarray(offset, offset + 4).toString("latin1");
    const size = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(buf.length, dataStart + size);
    if (FORBIDDEN_WAV_CHUNKS.has(id)) {
      const key = `wav_chunk:${id}`;
      if (!seen.has(key)) {
        seen.add(key);
        const snippet = buf.subarray(dataStart, Math.min(dataEnd, dataStart + 256)).toString("latin1");
        findings.push({
          file,
          layer: "wav_chunk",
          marker: id.trim() || id,
          detail: `Forbidden WAV RIFF chunk "${id}" (${size} bytes)`,
        });
        scanTextForPatterns(file, "wav_chunk", snippet, METADATA_KEYWORD_PATTERNS, findings, seen, `WAV chunk ${id}`);
      }
    } else if (id !== "data" && id !== "fmt ") {
      const payload = buf.subarray(dataStart, dataEnd).toString("latin1");
      scanTextForPatterns(file, "binary_scan", payload, METADATA_KEYWORD_PATTERNS, findings, seen, `WAV chunk ${id}`);
    }
    offset = dataStart + size + (size % 2);
  }
}

function scanMp4BoxesRecursive(
  file: string,
  buf: Buffer,
  start: number,
  end: number,
  depth: number,
  findings: ExportLeakFinding[],
  seen: Set<string>,
): void {
  if (depth > 8) return;
  let offset = start;
  while (offset + 8 <= end) {
    let size = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("latin1");
    let headerSize = 8;

    if (size === 1) {
      if (offset + 16 > end) break;
      const big = buf.readBigUInt64BE(offset + 8);
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) break;
      size = Number(big);
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }

    if (size < headerSize || offset + size > end) break;

    const payloadStart = offset + headerSize;
    const boxEnd = offset + size;

    if (FORBIDDEN_MP4_BOXES.has(type)) {
      const key = `mp4_box:${type}`;
      if (!seen.has(key)) {
        seen.add(key);
        const snippet = buf.subarray(payloadStart, Math.min(boxEnd, payloadStart + 256)).toString("latin1");
        findings.push({
          file,
          layer: "mp4_box",
          marker: type,
          detail: `Forbidden MP4 atom "${type}" (${size} bytes)`,
        });
        scanTextForPatterns(file, "mp4_box", snippet, METADATA_KEYWORD_PATTERNS, findings, seen, `MP4 atom ${type}`);
      }
    } else if (CONTAINER_MP4_BOXES.has(type)) {
      // `meta` is a FullBox with 4 bytes of version/flags before child boxes.
      const childStart = type === "meta" ? payloadStart + 4 : payloadStart;
      scanMp4BoxesRecursive(file, buf, childStart, boxEnd, depth + 1, findings, seen);
    }

    offset = boxEnd;
  }
}

async function runFfprobeCheck(
  file: string,
  findings: ExportLeakFinding[],
  seen: Set<string>,
): Promise<void> {
  let stdout = "";
  try {
    const res = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        "-show_chapters",
        file,
      ],
      { maxBuffer: 4 * 1024 * 1024 },
    );
    stdout = res.stdout;
  } catch {
    return;
  }

  let parsed: {
    chapters?: unknown[];
    format?: { tags?: Record<string, string> };
    streams?: Array<{ index?: number; codec_type?: string; tags?: Record<string, string> }>;
  };
  try {
    parsed = JSON.parse(stdout) as typeof parsed;
  } catch {
    return;
  }

  if (Array.isArray(parsed.chapters) && parsed.chapters.length > 0) {
    findings.push({
      file,
      layer: "ffprobe",
      marker: "chapters",
      detail: `Found ${parsed.chapters.length} embedded chapter entries`,
    });
  }

  const checkTags = (scope: string, tags: Record<string, string> | undefined) => {
    if (!tags) return;
    for (const [rawKey, rawVal] of Object.entries(tags)) {
      const lowerKey = rawKey.toLowerCase();
      const val = String(rawVal ?? "");
      if (FORBIDDEN_FFPROBE_TAG_KEYS.has(lowerKey)) {
        const dedupe = `ffprobe:${scope}:${lowerKey}`;
        if (!seen.has(dedupe)) {
          seen.add(dedupe);
          findings.push({
            file,
            layer: "ffprobe",
            marker: `${rawKey}=${val}`,
            detail: `Forbidden ${scope} tag "${rawKey}"="${val}"`,
          });
        }
      }
      scanTextForPatterns(file, "ffprobe", `${rawKey}=${val}`, METADATA_KEYWORD_PATTERNS, findings, seen, `${scope} tag ${rawKey}`);
    }
  };

  checkTags("format", parsed.format?.tags);
  for (const stream of parsed.streams ?? []) {
    checkTags(`stream:${stream.codec_type ?? stream.index ?? "?"}`, stream.tags);
  }
}

async function runExiftoolCheck(
  file: string,
  findings: ExportLeakFinding[],
  seen: Set<string>,
): Promise<void> {
  let stdout = "";
  try {
    const res = await execFileAsync("exiftool", ["-json", "-G1", "-s", file], {
      maxBuffer: 4 * 1024 * 1024,
    });
    stdout = res.stdout;
  } catch {
    // exiftool optional at runtime (flagged in doctor)
    return;
  }

  let parsed: Array<Record<string, unknown>>;
  try {
    parsed = JSON.parse(stdout) as Array<Record<string, unknown>>;
  } catch {
    return;
  }
  const obj = parsed[0];
  if (!obj) return;

  for (const [fullKey, rawVal] of Object.entries(obj)) {
    if (SAFE_RIFF_EXIF_KEYS.has(fullKey)) continue;
    const colonIdx = fullKey.indexOf(":");
    const group = colonIdx >= 0 ? fullKey.slice(0, colonIdx) : "";
    const tag = colonIdx >= 0 ? fullKey.slice(colonIdx + 1) : fullKey;
    const valStr = typeof rawVal === "string" ? rawVal : JSON.stringify(rawVal);

    if (group === "File" || group === "System" || group === "ExifTool") continue;

    if (
      group === "RIFF" &&
      (tag === "DateTimeOriginal" || tag === "Comment" || tag === "Artist" || tag === "Software" || tag === "Title")
    ) {
      const dedupe = `exiftool:${fullKey}`;
      if (!seen.has(dedupe)) {
        seen.add(dedupe);
        findings.push({
          file,
          layer: "exiftool",
          marker: fullKey,
          detail: `Forbidden RIFF metadata tag ${fullKey}="${valStr}"`,
        });
      }
      continue;
    }

    if (
      FORBIDDEN_EXIF_GROUPS.some((g) => group === g || group.startsWith(`${g}-`)) &&
      group !== "RIFF"
    ) {
      const dedupe = `exiftool:${fullKey}`;
      if (!seen.has(dedupe)) {
        seen.add(dedupe);
        findings.push({
          file,
          layer: "exiftool",
          marker: fullKey,
          detail: `Forbidden metadata tag ${fullKey}="${valStr}"`,
        });
      }
      continue;
    }

    if (FORBIDDEN_EXIF_TAGS.has(tag)) {
      const dedupe = `exiftool:${fullKey}`;
      if (!seen.has(dedupe)) {
        seen.add(dedupe);
        findings.push({
          file,
          layer: "exiftool",
          marker: fullKey,
          detail: `Forbidden metadata tag ${fullKey}="${valStr}"`,
        });
      }
      continue;
    }

    // Check values for known provenance/encoder markers
    if (typeof rawVal === "string" && tag !== "FileName" && tag !== "Directory" && tag !== "SourceFile") {
      scanTextForPatterns(file, "exiftool", rawVal, LEAK_PATTERNS, findings, seen, `exiftool ${fullKey}`);
    }
  }
}

function checkStraySidecar(file: string, isRendersDir: boolean): ExportLeakFinding[] {
  const name = basename(file);
  const lower = name.toLowerCase();
  const findings: ExportLeakFinding[] = [];

  if (lower.endsWith(".xmp")) {
    findings.push({
      file,
      layer: "sidecar",
      marker: ".xmp",
      detail: "Stray XMP metadata sidecar file is forbidden in deliverable exports",
    });
    return findings;
  }

  if (lower.endsWith(".meta.json")) {
    if (isRendersDir) {
      findings.push({
        file,
        layer: "sidecar",
        marker: ".meta.json",
        detail: "Stray .meta.json sidecar inside renders/ directory",
      });
    }
    return findings;
  }

  if (lower.endsWith(".json") && isRendersDir && !ALLOWED_RENDER_JSONS.has(lower)) {
    findings.push({
      file,
      layer: "sidecar",
      marker: name,
      detail: `Unexpected/generator JSON sidecar "${name}" inside renders/ directory`,
    });
  } else if (lower.endsWith(".json") && isRendersDir && ALLOWED_RENDER_JSONS.has(lower)) {
    try {
      const text = readFileSync(file, "utf8");
      if (/ComfyUI|AUTOMATIC1111|SynthID/i.test(text)) {
        findings.push({
          file,
          layer: "sidecar",
          marker: "generator_json",
          detail: `Generator signature detected inside ${name}`,
        });
      }
    } catch {
      // ignore read errors here
    }
  }

  return findings;
}

/**
 * Layer E — Automated Clean-Export Leak Check on a single media file.
 */
export async function verifyExportFile(filePath: string): Promise<ExportLeakFinding[]> {
  const file = resolve(filePath);
  const ext = extname(file).toLowerCase();
  const findings: ExportLeakFinding[] = [];
  const seen = new Set<string>();

  if (!MEDIA_EXTENSIONS.has(ext)) {
    return findings;
  }

  const buf = readFileSync(file);

  if (ext === ".png") {
    scanPngBinary(file, buf, findings, seen);
  } else if (ext === ".wav") {
    scanWavBinary(file, buf, findings, seen);
  } else if (ext === ".mp4" || ext === ".mov" || ext === ".m4a") {
    scanMp4BoxesRecursive(file, buf, 0, buf.length, 0, findings, seen);
  }

  // Raw binary signature / SEI scan (catches x264 SEI NAL strings, Remotion comment, Lavf, c2pa, etc.)
  const latin1 = buf.toString("latin1");
  scanTextForPatterns(file, "binary_scan", latin1, LEAK_PATTERNS, findings, seen, "raw binary/SEI");

  if (ext !== ".png") {
    await runFfprobeCheck(file, findings, seen);
  }
  await runExiftoolCheck(file, findings, seen);

  return findings;
}

function collectFilesRecursively(dir: string, out: string[] = []): string[] {
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursively(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Scans a single file or recursively scans an export directory (e.g., `renders/`)
 * and fails hard on any metadata, C2PA, prompt, seed, encoder, SEI, or stray sidecar leak.
 */
export async function verifyExports(targetPath: string): Promise<VerifyExportsResult> {
  const fullTarget = resolve(targetPath);
  if (!existsSync(fullTarget)) {
    return {
      passed: false,
      scannedFiles: [],
      failedFiles: [fullTarget],
      findings: [
        {
          file: fullTarget,
          layer: "sidecar",
          marker: "missing",
          detail: `Target path does not exist: ${fullTarget}`,
        },
      ],
    };
  }

  const stat = statSync(fullTarget);
  const files = stat.isDirectory() ? collectFilesRecursively(fullTarget) : [fullTarget];
  const findings: ExportLeakFinding[] = [];
  const scannedFiles: string[] = [];

  for (const file of files) {
    const normalized = file.replace(/\\/g, "/");
    const isRendersDir =
      normalized.includes("/renders/") || basename(fullTarget).toLowerCase() === "renders";
    const ext = extname(file).toLowerCase();

    if (ext === ".xmp" || ext === ".json") {
      scannedFiles.push(file);
      findings.push(...checkStraySidecar(file, isRendersDir));
      continue;
    }

    if (MEDIA_EXTENSIONS.has(ext)) {
      scannedFiles.push(file);
      findings.push(...(await verifyExportFile(file)));
    }
  }

  const failedFiles = Array.from(new Set(findings.map((f) => f.file)));
  return {
    passed: findings.length === 0,
    scannedFiles,
    failedFiles,
    findings,
  };
}
