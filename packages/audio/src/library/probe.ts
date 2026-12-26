import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface AudioProbeResult {
  duration_sec: number;
  sample_rate_hz: number;
  channels: number;
  integrated_lufs: number | null;
}

interface FfprobeOutput {
  streams?: Array<{
    codec_type?: string;
    sample_rate?: string;
    channels?: number;
    duration?: string;
  }>;
  format?: {
    duration?: string;
  };
}

export function parseEbur128IntegratedLufs(stderr: string): number | null {
  // Prefer the Summary block's Integrated loudness line
  const summaryMatch = stderr.match(/Integrated loudness:\s*\n\s*I:\s*(-?\d+(?:\.\d+)?|-inf)\s*LUFS/i);
  if (summaryMatch?.[1]) {
    const raw = summaryMatch[1].toLowerCase();
    return raw === "-inf" ? null : Number(raw);
  }
  const fallbackMatches = [...stderr.matchAll(/\bI:\s*(-?\d+(?:\.\d+)?|-inf)\s*LUFS/gi)];
  const last = fallbackMatches[fallbackMatches.length - 1]?.[1];
  if (!last) {
    return null;
  }
  return last.toLowerCase() === "-inf" ? null : Number(last);
}

export async function probeAudioFile(filePath: string): Promise<AudioProbeResult> {
  const { stdout: probeStdout } = await execFileAsync(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", filePath],
    { maxBuffer: 4 * 1024 * 1024 },
  );

  const parsed = JSON.parse(probeStdout) as FfprobeOutput;
  const audioStream = parsed.streams?.find((s) => s.codec_type === "audio");
  if (!audioStream) {
    throw new Error(`No audio stream found in ${filePath}`);
  }

  const sampleRate = Number(audioStream.sample_rate ?? 0);
  const channels = Number(audioStream.channels ?? 0);
  const duration = Number(audioStream.duration ?? parsed.format?.duration ?? 0);

  if (!Number.isFinite(sampleRate) || sampleRate <= 0 || !Number.isFinite(channels) || channels <= 0) {
    throw new Error(`Invalid audio stream metadata in ${filePath}`);
  }

  let integratedLufs: number | null = null;
  try {
    const { stderr } = await execFileAsync(
      "ffmpeg",
      ["-nostats", "-i", filePath, "-af", "ebur128=framelog=quiet", "-f", "null", "-"],
      { maxBuffer: 8 * 1024 * 1024 },
    );
    integratedLufs = parseEbur128IntegratedLufs(stderr);
  } catch {
    integratedLufs = null;
  }

  return {
    duration_sec: Number(duration.toFixed(4)),
    sample_rate_hz: sampleRate,
    channels,
    integrated_lufs: integratedLufs,
  };
}
