import { execFile } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import type { FramingMode } from "./schema.js";

const execFileAsync = promisify(execFile);

export interface BBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface AlphaNormalizationOptions {
  /** Target canonical canvas height in px (default 1000). */
  targetHeight?: number;
  /** Top transparent breathing margin in px when scaling subject (default 60). */
  topMarginPx?: number;
  /** Horizontal transparent margin on each side in px (default 40). */
  sideMarginPx?: number;
  /** Minimum output canvas width in px (default 600). */
  minWidth?: number;
  /** Minimum alpha value considered opaque (default 16). */
  alphaThreshold?: number;
  /** Framing mode: `full_body` enforces non-clipped bottom border too. */
  framingMode?: FramingMode;
  /** Allow bottom-edge contact in source image (e.g., waist-up portraits). */
  allowBottomTouch?: boolean;
  /** Write normalized file even if border clipping is flagged (default false). */
  forceWrite?: boolean;
}

export interface AlphaNormalizationResult {
  ok: boolean;
  inputPath: string;
  outputPath: string | null;
  originalSize: { width: number; height: number };
  normalizedSize: { width: number; height: number } | null;
  sourceBbox: BBox | null;
  normalizedBbox: BBox | null;
  /** Bottom anchor coordinate in px (equals targetHeight = 1000 when valid). */
  baseAnchorY: number | null;
  hasTrueAlpha: boolean;
  clippedBorders: Array<"top" | "bottom" | "left" | "right">;
  needsRetry: boolean;
  retryReason: string | null;
}

const NORMALIZE_PY = `
import json, sys
import numpy as np
from PIL import Image

cfg = json.loads(sys.argv[1])
in_path = cfg["input_path"]
out_path = cfg["output_path"]
target_h = int(cfg["target_height"])
top_margin = int(cfg["top_margin_px"])
side_margin = int(cfg["side_margin_px"])
min_w = int(cfg["min_width"])
alpha_thresh = int(cfg["alpha_threshold"])
framing = cfg["framing_mode"]
allow_bottom = bool(cfg["allow_bottom_touch"])
force_write = bool(cfg["force_write"])

with Image.open(in_path) as raw:
    orig_w, orig_h = raw.size
    mode = raw.mode
    has_alpha = ("A" in mode) or (mode == "P" and "transparency" in raw.info)
    if not has_alpha:
        print(json.dumps({
            "ok": False,
            "output_path": None,
            "original_size": {"width": orig_w, "height": orig_h},
            "normalized_size": None,
            "source_bbox": None,
            "normalized_bbox": None,
            "base_anchor_y": None,
            "has_true_alpha": False,
            "clipped_borders": [],
            "needs_retry": True,
            "retry_reason": f"Image lacks alpha channel (mode={mode}); expected transparent RGBA PNG."
        }))
        raise SystemExit(0)

    rgba = raw.convert("RGBA")
    arr = np.array(rgba, dtype=np.uint8)
    alpha = arr[:, :, 3]
    mask = alpha >= alpha_thresh

    if not mask.any():
        print(json.dumps({
            "ok": False,
            "output_path": None,
            "original_size": {"width": orig_w, "height": orig_h},
            "normalized_size": None,
            "source_bbox": None,
            "normalized_bbox": None,
            "base_anchor_y": None,
            "has_true_alpha": True,
            "clipped_borders": [],
            "needs_retry": True,
            "retry_reason": "Alpha channel is completely transparent (zero opaque pixels)."
        }))
        raise SystemExit(0)

    # Detect fake opaque-rectangle PNGs (no transparent pixels anywhere)
    transparent_ratio = float((alpha < alpha_thresh).sum()) / float(orig_w * orig_h)
    if transparent_ratio < 0.01:
        print(json.dumps({
            "ok": False,
            "output_path": None,
            "original_size": {"width": orig_w, "height": orig_h},
            "normalized_size": None,
            "source_bbox": None,
            "normalized_bbox": None,
            "base_anchor_y": None,
            "has_true_alpha": False,
            "clipped_borders": ["top", "bottom", "left", "right"],
            "needs_retry": True,
            "retry_reason": f"Fake alpha transparency detected ({transparent_ratio * 100:.2f}% transparent); subject fills solid rectangle."
        }))
        raise SystemExit(0)

    ys, xs = np.where(mask)
    left, right = int(xs.min()), int(xs.max())
    top, bottom = int(ys.min()), int(ys.max())
    src_bbox = {"left": left, "top": top, "right": right, "bottom": bottom}

    clipped = []
    if top == 0:
        clipped.append("top")
    if left == 0:
        clipped.append("left")
    if right == orig_w - 1:
        clipped.append("right")
    if framing == "full_body" and not allow_bottom and bottom == orig_h - 1:
        clipped.append("bottom")

    if clipped and not force_write:
        print(json.dumps({
            "ok": False,
            "output_path": None,
            "original_size": {"width": orig_w, "height": orig_h},
            "normalized_size": None,
            "source_bbox": src_bbox,
            "normalized_bbox": None,
            "base_anchor_y": None,
            "has_true_alpha": True,
            "clipped_borders": clipped,
            "needs_retry": True,
            "retry_reason": f"Subject is clipped at source border(s): {', '.join(clipped)}."
        }))
        raise SystemExit(0)

    crop = rgba.crop((left, top, right + 1, bottom + 1))
    cw, ch = crop.size
    avail_h = max(1, target_h - max(0, top_margin))
    scale = avail_h / float(ch)
    scaled_w = max(1, int(round(cw * scale)))
    scaled_h = max(1, int(round(ch * scale)))

    # Guard exact top boundary & exact base flush at y=target_h (row index target_h - 1)
    if scaled_h > avail_h:
        scaled_h = avail_h
    resample = getattr(getattr(Image, "Resampling", Image), "LANCZOS", 1)
    resized = crop.resize((scaled_w, scaled_h), resample=resample)

    out_w = max(min_w, scaled_w + 2 * side_margin)
    out_h = target_h
    canvas = Image.new("RGBA", (out_w, out_h), (0, 0, 0, 0))
    paste_x = (out_w - scaled_w) // 2
    paste_y = out_h - scaled_h  # feet/base anchored strictly at y=target_h (1000px)
    canvas.paste(resized, (paste_x, paste_y), resized)

    # Compute exact normalized opaque bbox
    out_arr = np.array(canvas, dtype=np.uint8)
    nys, nxs = np.where(out_arr[:, :, 3] >= alpha_thresh)
    if nys.size > 0:
        n_bbox = {
            "left": int(nxs.min()),
            "top": int(nys.min()),
            "right": int(nxs.max()),
            "bottom": int(nys.max()),
        }
        base_anchor = int(nys.max()) + 1  # 1-indexed bottom edge == target_h (1000)
    else:
        n_bbox = None
        base_anchor = None

    # Clean-Export raw pixel rebuild (strips EXIF/tEXt/iTXt/caBX)
    clean = Image.frombytes("RGBA", canvas.size, canvas.tobytes())
    clean.save(out_path, format="PNG", pnginfo=None)

    print(json.dumps({
        "ok": len(clipped) == 0,
        "output_path": out_path,
        "original_size": {"width": orig_w, "height": orig_h},
        "normalized_size": {"width": out_w, "height": out_h},
        "source_bbox": src_bbox,
        "normalized_bbox": n_bbox,
        "base_anchor_y": base_anchor,
        "has_true_alpha": True,
        "clipped_borders": clipped,
        "needs_retry": len(clipped) > 0,
        "retry_reason": (f"Clipped border(s): {', '.join(clipped)}" if clipped else None)
    }))
`;

/**
 * Deterministic Canonical Alpha-BBox Auto-Normalizer:
 * - Validates true RGBA transparency (rejects flat RGB and solid opaque rectangles).
 * - Flags clipped source borders for automatic retry/regeneration.
 * - Scales subject proportionally into canonical `1000px` height with feet/base anchored
 *   strictly at `y = 1000`, centered horizontally, and scrubbed via raw-pixel PNG rebuild.
 */
export async function normalizeCharacterOrPropPng(
  inputPath: string,
  outputPath?: string,
  options: AlphaNormalizationOptions = {},
): Promise<AlphaNormalizationResult> {
  const fullIn = resolve(inputPath);
  if (!existsSync(fullIn)) {
    throw new Error(`Alpha-BBox normalizer missing input PNG: ${fullIn}`);
  }
  const fullOut = resolve(outputPath ?? inputPath);
  mkdirSync(dirname(fullOut), { recursive: true });

  const framingMode: FramingMode = options.framingMode ?? "full_body";
  const payload = JSON.stringify({
    input_path: fullIn,
    output_path: fullOut,
    target_height: options.targetHeight ?? 1000,
    top_margin_px: options.topMarginPx ?? 60,
    side_margin_px: options.sideMarginPx ?? 40,
    min_width: options.minWidth ?? 600,
    alpha_threshold: options.alphaThreshold ?? 16,
    framing_mode: framingMode,
    allow_bottom_touch: options.allowBottomTouch ?? framingMode !== "full_body",
    force_write: options.forceWrite === true,
  });

  const { stdout } = await execFileAsync("python3", ["-c", NORMALIZE_PY, payload], {
    maxBuffer: 8 * 1024 * 1024,
  });
  const raw = JSON.parse(stdout) as {
    ok: boolean;
    output_path: string | null;
    original_size: { width: number; height: number };
    normalized_size: { width: number; height: number } | null;
    source_bbox: BBox | null;
    normalized_bbox: BBox | null;
    base_anchor_y: number | null;
    has_true_alpha: boolean;
    clipped_borders: Array<"top" | "bottom" | "left" | "right">;
    needs_retry: boolean;
    retry_reason: string | null;
  };

  return {
    ok: raw.ok,
    inputPath: fullIn,
    outputPath: raw.output_path,
    originalSize: raw.original_size,
    normalizedSize: raw.normalized_size,
    sourceBbox: raw.source_bbox,
    normalizedBbox: raw.normalized_bbox,
    baseAnchorY: raw.base_anchor_y,
    hasTrueAlpha: raw.has_true_alpha,
    clippedBorders: raw.clipped_borders,
    needsRetry: raw.needs_retry,
    retryReason: raw.retry_reason,
  };
}

export interface NormalizeWithRetryOptions extends AlphaNormalizationOptions {
  inputPath: string;
  outputPath?: string;
  maxRetries?: number;
  regenerateFn: (attempt: number, previous: AlphaNormalizationResult) => Promise<string>;
}

/**
 * Normalizes a generated PNG and automatically calls `regenerateFn` when malformed
 * (missing alpha, fake solid transparency, or clipped source borders), up to `maxRetries`.
 */
export async function normalizeWithRetry(
  options: NormalizeWithRetryOptions,
): Promise<{ result: AlphaNormalizationResult; attempts: number; succeeded: boolean }> {
  const maxRetries = Math.max(0, options.maxRetries ?? 2);
  let currentInput = options.inputPath;
  let attempts = 0;

  while (true) {
    attempts += 1;
    const result = await normalizeCharacterOrPropPng(currentInput, options.outputPath, options);
    if (result.ok || !result.needsRetry || attempts > maxRetries) {
      return { result, attempts, succeeded: result.ok };
    }
    currentInput = await options.regenerateFn(attempts, result);
  }
}
