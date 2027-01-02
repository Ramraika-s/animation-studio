import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { promisify } from "node:util";
import type { FramingMode } from "./schema.js";

const execFileAsync = promisify(execFile);

export type LibraryEdgeClipBorder = "top" | "bottom" | "left" | "right";

export interface LibraryEdgeClipMargins {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface LibraryEdgeClipViolation {
  code: "border_clipped" | "insufficient_margin" | "empty_transparent_image";
  border?: LibraryEdgeClipBorder;
  actual?: number;
  threshold?: number;
  message: string;
}

export interface LibraryEdgeClipResult {
  ok: boolean;
  path: string;
  framing_mode: FramingMode;
  width: number;
  height: number;
  mode: string;
  has_alpha: boolean;
  border_opaque_counts: LibraryEdgeClipMargins;
  margin_ratios: LibraryEdgeClipMargins;
  violations: LibraryEdgeClipViolation[];
  warnings: LibraryEdgeClipViolation[];
}

const INSPECT_CUTOUT_PY = [
  "import json, sys",
  "from PIL import Image",
  "cfg = json.loads(sys.argv[1])",
  "path = cfg['path']",
  "framing = cfg['framing_mode']",
  "alpha_thresh = int(cfg['alpha_threshold'])",
  "min_margin = float(cfg['min_margin_ratio'])",
  "advisory_margin = float(cfg['advisory_margin_ratio'])",
  "with Image.open(path) as im:",
  "    w, h = im.size",
  "    mode = im.mode",
  "    has_alpha = ('A' in mode) or (mode == 'P' and 'transparency' in im.info)",
  "    if not has_alpha:",
  "        print(json.dumps({'width': w, 'height': h, 'mode': mode, 'has_alpha': False, 'border_opaque_counts': {'top': 0, 'bottom': 0, 'left': 0, 'right': 0}, 'margin_ratios': {'top': 0.0, 'bottom': 0.0, 'left': 0.0, 'right': 0.0}, 'violations': [], 'warnings': []}))",
  "        raise SystemExit(0)",
  "    alpha = im.convert('RGBA').getchannel('A')",
  "    mask = alpha.point(lambda p: 255 if p >= alpha_thresh else 0)",
  "    bbox = mask.getbbox()",
  "    if bbox is None:",
  "        print(json.dumps({'width': w, 'height': h, 'mode': mode, 'has_alpha': True, 'border_opaque_counts': {'top': 0, 'bottom': 0, 'left': 0, 'right': 0}, 'margin_ratios': {'top': 0.0, 'bottom': 0.0, 'left': 0.0, 'right': 0.0}, 'violations': [{'code': 'empty_transparent_image', 'message': 'Alpha channel contains zero opaque pixels'}], 'warnings': []}))",
  "        raise SystemExit(0)",
  "    data = alpha.tobytes()",
  "    top_cnt = sum(1 for x in range(w) if data[x] >= alpha_thresh)",
  "    bot_row = (h - 1) * w",
  "    bot_cnt = sum(1 for x in range(w) if data[bot_row + x] >= alpha_thresh)",
  "    left_cnt = sum(1 for y in range(h) if data[y * w] >= alpha_thresh)",
  "    right_cnt = sum(1 for y in range(h) if data[y * w + (w - 1)] >= alpha_thresh)",
  "    left_b, top_b, right_ex, bot_ex = bbox",
  "    m_top = round(top_b / max(1, h), 4)",
  "    m_bot = round((h - bot_ex) / max(1, h), 4)",
  "    m_left = round(left_b / max(1, w), 4)",
  "    m_right = round((w - right_ex) / max(1, w), 4)",
  "    check_bottom = (framing == 'full_body')",
  "    borders = [('top', top_cnt, m_top), ('left', left_cnt, m_left), ('right', right_cnt, m_right)]",
  "    if check_bottom:",
  "        borders.append(('bottom', bot_cnt, m_bot))",
  "    violations = []",
  "    warnings = []",
  "    for name, cnt, margin in borders:",
  "        if cnt > 0:",
  "            pct = round((cnt / max(1, (w if name in ('top', 'bottom') else h))) * 100.0, 2)",
  "            violations.append({'code': 'border_clipped', 'border': name, 'actual': pct, 'threshold': 0.0, 'message': f'{name} border clipped ({cnt} px / {pct:.2f}% opaque)'})",
  "        elif margin < min_margin:",
  "            violations.append({'code': 'insufficient_margin', 'border': name, 'actual': margin, 'threshold': min_margin, 'message': f'{name} margin {margin * 100:.1f}% < required {min_margin * 100:.1f}%'})",
  "        elif margin < advisory_margin:",
  "            warnings.append({'code': 'insufficient_margin', 'border': name, 'actual': margin, 'threshold': advisory_margin, 'message': f'{name} margin {margin * 100:.1f}% < advisory {advisory_margin * 100:.1f}% (pass: 0 border pixels clipped)'})",
  "    print(json.dumps({'width': w, 'height': h, 'mode': mode, 'has_alpha': True, 'border_opaque_counts': {'top': top_cnt, 'bottom': bot_cnt, 'left': left_cnt, 'right': right_cnt}, 'margin_ratios': {'top': m_top, 'bottom': m_bot, 'left': m_left, 'right': m_right}, 'violations': violations, 'warnings': warnings}))",
].join("\n");

/**
 * Calibrated Alpha Edge-Clip check for `ingestForgeBundle` / `npm run library:ingest`.
 * - Hard-blocks true border clipping (`border_opaque_counts > 0`) or kiss-margins (`< 3%` default).
 * - Passes healthy studio framing (`0` clipped border pixels and `>= 3%` clean breathing room),
 *   emitting soft advisory `warnings` whenever any checked side is `< 10%`.
 * Returns `has_alpha: false` cleanly for flat RGB Kaggle Forge PNGs so callers can warn or hard-fail
 * via `--require-alpha`.
 */
export async function inspectCutoutAlphaEdgeClip(
  pngPath: string,
  options: {
    framingMode?: FramingMode;
    minMarginRatio?: number;
    advisoryMarginRatio?: number;
    alphaThreshold?: number;
  } = {},
): Promise<LibraryEdgeClipResult> {
  const fullPath = resolve(pngPath);
  if (!existsSync(fullPath)) {
    throw new Error(`Alpha Edge-Clip check missing PNG: ${fullPath}`);
  }
  const framingMode: FramingMode = options.framingMode ?? "full_body";
  const minMarginRatio = options.minMarginRatio ?? 0.03;
  const advisoryMarginRatio = options.advisoryMarginRatio ?? 0.1;
  const alphaThreshold = options.alphaThreshold ?? 16;

  const payload = JSON.stringify({
    path: fullPath,
    framing_mode: framingMode,
    min_margin_ratio: minMarginRatio,
    advisory_margin_ratio: advisoryMarginRatio,
    alpha_threshold: alphaThreshold,
  });

  const { stdout } = await execFileAsync("python3", ["-c", INSPECT_CUTOUT_PY, payload], {
    maxBuffer: 4 * 1024 * 1024,
  });
  const raw = JSON.parse(stdout) as Omit<LibraryEdgeClipResult, "ok" | "path" | "framing_mode">;
  return {
    ok: raw.violations.length === 0,
    path: fullPath,
    framing_mode: framingMode,
    ...raw,
  };
}
