import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { promisify } from "node:util";
import type { FramingMode } from "@animation-studio/core";
import type { UltraDetailTrigger } from "./schema.js";

const execFileAsync = promisify(execFile);

export interface EdgeClipAnchorInput {
  name: string;
  x: number;
  y: number;
  normalized?: boolean;
}

export interface DetectAlphaEdgeClipOptions {
  framingMode?: FramingMode;
  alphaThreshold?: number;
  minMarginRatio?: number;
  anchorPoints?: ReadonlyArray<EdgeClipAnchorInput>;
  canvasWidth?: number;
  canvasHeight?: number;
}

export type EdgeClipBorder = "top" | "bottom" | "left" | "right";

export interface EdgeClipViolation {
  code:
    | "missing_alpha_channel"
    | "empty_transparent_image"
    | "border_clipped"
    | "insufficient_margin"
    | "anchor_out_of_bounds"
    | "anchor_on_transparent";
  border?: EdgeClipBorder;
  anchor_name?: string;
  actual?: number;
  threshold?: number;
  message: string;
}

export interface EdgeClipMargins {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface EdgeClipReport {
  ok: boolean;
  path: string;
  framing_mode: FramingMode;
  width: number;
  height: number;
  has_alpha: boolean;
  opaque_pixel_count: number;
  opaque_bbox: { left: number; top: number; right: number; bottom: number } | null;
  border_opaque_counts: EdgeClipMargins;
  margin_ratios: EdgeClipMargins;
  violations: EdgeClipViolation[];
  surgical_regen_prompt_hint: string | null;
}

export interface EdgeClipEscalation {
  slot_name: string;
  slot_number: number;
  status: "needs_regen";
  quality_tier: "ultra_detail";
  detail_trigger: UltraDetailTrigger;
  detail_reason: string;
  prompt_adjustment: string;
  violations: EdgeClipViolation[];
}

const INSPECT_ALPHA_PY = [
  "import json, sys",
  "from PIL import Image",
  "cfg = json.loads(sys.argv[1])",
  "path = cfg['path']",
  "framing = cfg['framing_mode']",
  "alpha_thresh = int(cfg['alpha_threshold'])",
  "min_margin = float(cfg['min_margin_ratio'])",
  "anchors = cfg.get('anchor_points') or []",
  "canvas_w = cfg.get('canvas_width')",
  "canvas_h = cfg.get('canvas_height')",
  "with Image.open(path) as im:",
  "    w, h = im.size",
  "    mode = im.mode",
  "    has_alpha = ('A' in mode) or (mode == 'P' and 'transparency' in im.info)",
  "    if framing == 'full_bleed_cg':",
  "        print(json.dumps({'width': w, 'height': h, 'has_alpha': has_alpha, 'opaque_pixel_count': w * h, 'opaque_bbox': {'left': 0, 'top': 0, 'right': w - 1, 'bottom': h - 1}, 'border_opaque_counts': {'top': 0, 'bottom': 0, 'left': 0, 'right': 0}, 'margin_ratios': {'top': 1.0, 'bottom': 1.0, 'left': 1.0, 'right': 1.0}, 'violations': []}))",
  "        raise SystemExit(0)",
  "    violations = []",
  "    if not has_alpha:",
  "        violations.append({'code': 'missing_alpha_channel', 'message': f'Expected transparent PNG with alpha channel (got mode={mode})'})",
  "        print(json.dumps({'width': w, 'height': h, 'has_alpha': False, 'opaque_pixel_count': 0, 'opaque_bbox': None, 'border_opaque_counts': {'top': 0, 'bottom': 0, 'left': 0, 'right': 0}, 'margin_ratios': {'top': 0.0, 'bottom': 0.0, 'left': 0.0, 'right': 0.0}, 'violations': violations}))",
  "        raise SystemExit(0)",
  "    rgba = im.convert('RGBA')",
  "    alpha = rgba.getchannel('A')",
  "    mask = alpha.point(lambda p: 255 if p >= alpha_thresh else 0)",
  "    bbox = mask.getbbox()",
  "    if bbox is None:",
  "        violations.append({'code': 'empty_transparent_image', 'message': 'Sprite alpha channel contains zero opaque pixels'})",
  "        print(json.dumps({'width': w, 'height': h, 'has_alpha': True, 'opaque_pixel_count': 0, 'opaque_bbox': None, 'border_opaque_counts': {'top': 0, 'bottom': 0, 'left': 0, 'right': 0}, 'margin_ratios': {'top': 0.0, 'bottom': 0.0, 'left': 0.0, 'right': 0.0}, 'violations': violations}))",
  "        raise SystemExit(0)",
  "    data = alpha.tobytes()",
  "    opaque_count = sum(1 for v in data if v >= alpha_thresh)",
  "    top_cnt = sum(1 for x in range(w) if data[x] >= alpha_thresh)",
  "    bot_row = (h - 1) * w",
  "    bot_cnt = sum(1 for x in range(w) if data[bot_row + x] >= alpha_thresh)",
  "    left_cnt = sum(1 for y in range(h) if data[y * w] >= alpha_thresh)",
  "    right_cnt = sum(1 for y in range(h) if data[y * w + (w - 1)] >= alpha_thresh)",
  "    left_b, top_b, right_ex, bot_ex = bbox",
  "    right_b = right_ex - 1",
  "    bot_b = bot_ex - 1",
  "    m_top = round(top_b / max(1, h), 4)",
  "    m_bot = round((h - 1 - bot_b) / max(1, h), 4)",
  "    m_left = round(left_b / max(1, w), 4)",
  "    m_right = round((w - 1 - right_b) / max(1, w), 4)",
  "    check_bottom = framing == 'full_body'",
  "    borders = [('top', top_cnt, m_top), ('left', left_cnt, m_left), ('right', right_cnt, m_right)]",
  "    if check_bottom:",
  "        borders.append(('bottom', bot_cnt, m_bot))",
  "    for name, cnt, margin in borders:",
  "        if cnt > 0:",
  "            violations.append({'code': 'border_clipped', 'border': name, 'actual': cnt, 'threshold': 0, 'message': f'Opaque sprite touches {name} border ({cnt} px >= alpha {alpha_thresh})'})",
  "        elif margin < min_margin:",
  "            violations.append({'code': 'insufficient_margin', 'border': name, 'actual': margin, 'threshold': min_margin, 'message': f'{name} breathing-room margin {margin:.3f} is below required {min_margin:.3f}'})",
  "    for anc in anchors:",
  "        aname = str(anc.get('name', 'anchor'))",
  "        ax = float(anc['x'])",
  "        ay = float(anc['y'])",
  "        if anc.get('normalized'):",
  "            px = int(round(ax * (w - 1)))",
  "            py = int(round(ay * (h - 1)))",
  "        elif canvas_w and canvas_h and (canvas_w != w or canvas_h != h):",
  "            px = int(round((ax / float(canvas_w)) * w))",
  "            py = int(round((ay / float(canvas_h)) * h))",
  "        else:",
  "            px = int(round(ax))",
  "            py = int(round(ay))",
  "        if px < 0 or py < 0 or px >= w or py >= h:",
  "            violations.append({'code': 'anchor_out_of_bounds', 'anchor_name': aname, 'message': f'Anchor \"{aname}\" ({px},{py}) lies outside {w}x{h} bounds'})",
  "        else:",
  "            aval = data[py * w + px]",
  "            if aval < alpha_thresh:",
  "                violations.append({'code': 'anchor_on_transparent', 'anchor_name': aname, 'actual': aval, 'threshold': alpha_thresh, 'message': f'Anchor \"{aname}\" ({px},{py}) lands on transparent pixel (alpha={aval} < {alpha_thresh})'})",
  "    print(json.dumps({'width': w, 'height': h, 'has_alpha': True, 'opaque_pixel_count': opaque_count, 'opaque_bbox': {'left': left_b, 'top': top_b, 'right': right_b, 'bottom': bot_b}, 'border_opaque_counts': {'top': top_cnt, 'bottom': bot_cnt, 'left': left_cnt, 'right': right_cnt}, 'margin_ratios': {'top': m_top, 'bottom': m_bot, 'left': m_left, 'right': m_right}, 'violations': violations}))",
].join("\n");

function buildPromptHintFromViolations(
  violations: ReadonlyArray<EdgeClipViolation>,
  framingMode: FramingMode,
  minMarginRatio: number,
): string | null {
  if (violations.length === 0) return null;
  const pct = Math.round(minMarginRatio * 100);
  const clipped = violations
    .filter((v) => v.code === "border_clipped" || v.code === "insufficient_margin")
    .map((v) => v.border)
    .filter((b): b is EdgeClipBorder => Boolean(b));
  const uniqueBorders = Array.from(new Set(clipped));

  const hints: string[] = [];
  if (uniqueBorders.length > 0) {
    hints.push(
      `Zoom out and re-center subject so ${uniqueBorders.join("/")} edge(s) have at least ${pct}% empty transparent margin (${framingMode} framing, no clipped hats/hands/props).`,
    );
  }
  if (violations.some((v) => v.code === "missing_alpha_channel")) {
    hints.push("Provide clean transparent RGBA cutout PNG before ingest.");
  }
  if (violations.some((v) => v.code === "empty_transparent_image")) {
    hints.push("Regenerate sprite; output alpha channel is completely empty.");
  }
  const badAnchors = violations
    .filter((v) => v.code === "anchor_out_of_bounds" || v.code === "anchor_on_transparent")
    .map((v) => v.anchor_name)
    .filter(Boolean);
  if (badAnchors.length > 0) {
    hints.push(`Recalibrate or center silhouette so anchor point(s) ${badAnchors.join(", ")} land on opaque sprite pixels.`);
  }
  return hints.join(" ");
}

/**
 * Inspects a transparent sprite PNG's alpha channel for border clipping and breathing-room margins
 * (`>= 15%` default) plus anchor-point opacity checks before Checkpoint 2 Contact Sheets.
 *
 * - `full_body`: checks `top`, `bottom`, `left`, `right` borders & margins.
 * - `waist_up` / `desk_lean`: checks `top`, `left`, `right` borders & margins (`bottom` exempt).
 * - `full_bleed_cg`: skips transparent border/margin checks entirely.
 */
export async function detectAlphaEdgeClip(
  pngPath: string,
  options: DetectAlphaEdgeClipOptions = {},
): Promise<EdgeClipReport> {
  const fullPath = resolve(pngPath);
  if (!existsSync(fullPath)) {
    throw new Error(`Cannot run Alpha Edge-Clip check: missing file ${fullPath}`);
  }
  const framingMode: FramingMode = options.framingMode ?? "full_body";
  const alphaThreshold = options.alphaThreshold ?? 16;
  const minMarginRatio = options.minMarginRatio ?? 0.15;

  const payload = JSON.stringify({
    path: fullPath,
    framing_mode: framingMode,
    alpha_threshold: alphaThreshold,
    min_margin_ratio: minMarginRatio,
    anchor_points: options.anchorPoints ?? [],
    canvas_width: options.canvasWidth ?? null,
    canvas_height: options.canvasHeight ?? null,
  });

  const { stdout } = await execFileAsync("python3", ["-c", INSPECT_ALPHA_PY, payload], {
    maxBuffer: 4 * 1024 * 1024,
  });

  const raw = JSON.parse(stdout) as {
    width: number;
    height: number;
    has_alpha: boolean;
    opaque_pixel_count: number;
    opaque_bbox: { left: number; top: number; right: number; bottom: number } | null;
    border_opaque_counts: EdgeClipMargins;
    margin_ratios: EdgeClipMargins;
    violations: EdgeClipViolation[];
  };

  return {
    ok: raw.violations.length === 0,
    path: fullPath,
    framing_mode: framingMode,
    width: raw.width,
    height: raw.height,
    has_alpha: raw.has_alpha,
    opaque_pixel_count: raw.opaque_pixel_count,
    opaque_bbox: raw.opaque_bbox,
    border_opaque_counts: raw.border_opaque_counts,
    margin_ratios: raw.margin_ratios,
    violations: raw.violations,
    surgical_regen_prompt_hint: buildPromptHintFromViolations(
      raw.violations,
      framingMode,
      minMarginRatio,
    ),
  };
}

export function buildSurgicalRegenEscalation(
  slotName: string,
  slotNumber: number,
  report: EdgeClipReport,
): EdgeClipEscalation {
  const summary = report.violations.map((v) => v.message).join("; ");
  return {
    slot_name: slotName,
    slot_number: slotNumber,
    status: "needs_regen",
    quality_tier: "ultra_detail",
    detail_trigger: "checkpoint2_regen_escalation",
    detail_reason: `Alpha Edge-Clip pre-flight failed for "${slotName}" (${report.framing_mode}): ${summary}`,
    prompt_adjustment:
      report.surgical_regen_prompt_hint ??
      `Re-center "${slotName}" with >= 15% breathing-room margin on transparent canvas.`,
    violations: report.violations,
  };
}
