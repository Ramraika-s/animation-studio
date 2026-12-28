import type { ReactNode } from "react";
import { Img, Internals } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import {
  computeBlinkState,
  computeBreathingOffset,
  getMouthShapeAtMs,
  quantizeAnimFrame,
  seededRandom,
  type RhubarbMouthShape,
} from "../engine/motion.js";
import { getGenreTypography } from "../overlays/fonts.js";
import { VintageAtlasMap } from "../maps/VintageAtlasMap.js";
import type { MapOverlay, ShotCharacter, VisualBeatOverlay } from "../scene/schema.js";
import type { StylePackDefinition, StylePackRendererProps } from "./registry.js";

interface LabelCandidate {
  id: string;
  anchorX: number;
  anchorY: number;
  text: string;
  kind: "territory" | "arrow" | "pin";
  color: string;
  preferredX: number;
  preferredY: number;
  fontSize: number;
  bold: boolean;
}

interface PlacedLabel {
  id: string;
  anchorX: number;
  anchorY: number;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  kind: "territory" | "arrow" | "pin";
  color: string;
  fontSize: number;
  moved: boolean;
}

function estimatePathCenter(d: string): [number, number] {
  const nums = d.match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 2) {
    return [640, 360];
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = Number(nums[i]);
    const y = Number(nums[i + 1]);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!Number.isFinite(minX)) {
    return [640, 360];
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  pad = 8,
): boolean {
  return !(
    a.x + a.width / 2 + pad <= b.x - b.width / 2 ||
    a.x - a.width / 2 - pad >= b.x + b.width / 2 ||
    a.y + a.height / 2 + pad <= b.y - b.height / 2 ||
    a.y - a.height / 2 - pad >= b.y + b.height / 2
  );
}

/**
 * Deterministic AABB collision resolver for SVG map labels.
 * Reserves banner & pin dot zones and nudges colliding labels to the nearest free offset
 * with a clean dashed leader line back to the anchor.
 */
function resolveMapLabels(
  candidates: ReadonlyArray<LabelCandidate>,
  viewBox: [number, number, number, number],
  reservedBoxes: ReadonlyArray<{ x: number; y: number; width: number; height: number }>,
): PlacedLabel[] {
  const [vx, vy, vw, vh] = viewBox;
  const placed: PlacedLabel[] = [];
  const occupied = [...reservedBoxes];

  // Radial search offsets (deterministic order favoring clean vertical/horizontal nudges)
  const offsets: Array<[number, number]> = [[0, 0]];
  for (const r of [28, 48, 70, 96, 126, 160]) {
    offsets.push(
      [0, -r],
      [0, r],
      [r * 1.25, 0],
      [-r * 1.25, 0],
      [r, -r * 0.72],
      [-r, -r * 0.72],
      [r, r * 0.72],
      [-r, r * 0.72],
      [r * 1.45, -r * 0.4],
      [-r * 1.45, -r * 0.4],
      [r * 1.45, r * 0.4],
      [-r * 1.45, r * 0.4],
    );
  }

  // Place pins first (tightest geographic specificity), then arrows, then territories
  const order = { pin: 0, arrow: 1, territory: 2 } as const;
  const sorted = [...candidates].sort((a, b) => order[a.kind] - order[b.kind]);

  for (const c of sorted) {
    const estW = Math.max(76, c.text.length * (c.fontSize * 0.66) + 26);
    const estH = c.fontSize + 14;
    const minX = vx + estW / 2 + 12;
    const maxX = vx + vw - estW / 2 - 12;
    const minY = vy + estH / 2 + 16;
    const maxY = vy + vh - estH / 2 - 16;

    let chosenX = Math.min(maxX, Math.max(minX, c.preferredX));
    let chosenY = Math.min(maxY, Math.max(minY, c.preferredY));
    let found = false;

    for (const [dx, dy] of offsets) {
      const cx = Math.min(maxX, Math.max(minX, c.preferredX + dx));
      const cy = Math.min(maxY, Math.max(minY, c.preferredY + dy));
      const box = { x: cx, y: cy, width: estW, height: estH };
      if (!occupied.some((o) => boxesOverlap(box, o, 6))) {
        chosenX = cx;
        chosenY = cy;
        found = true;
        break;
      }
    }

    if (!found) {
      chosenY = Math.min(maxY, Math.max(minY, c.preferredY + 42));
    }

    const dist = Math.hypot(chosenX - c.anchorX, chosenY - c.anchorY);
    const box = { x: chosenX, y: chosenY, width: estW, height: estH };
    occupied.push(box);
    placed.push({
      id: c.id,
      anchorX: c.anchorX,
      anchorY: c.anchorY,
      x: chosenX,
      y: chosenY,
      width: estW,
      height: estH,
      text: c.text,
      kind: c.kind,
      color: c.color,
      fontSize: c.fontSize,
      moved: c.kind !== "territory" && dist > (c.kind === "pin" ? 32 : 24),
    });
  }

  return placed;
}

export function AnimatedSvgMap(props: {
  overlay: MapOverlay;
  progress: number;
  accentColor: string;
  fontFamily: string;
  isVertical?: boolean;
  uid?: string;
}): ReactNode {
  const { overlay, progress, accentColor, fontFamily, isVertical = false } = props;
  const uid = (props.uid ?? "map").replace(/[^a-zA-Z0-9_-]/g, "");
  const clamped = Math.min(1, Math.max(0, progress));

  // ViewBox selection: full 1280x720 in 16:9, smart focus_box or full slice in 9:16
  let viewBox: [number, number, number, number] = [0, 0, 1280, 720];
  if (isVertical && overlay.focus_box) {
    viewBox = overlay.focus_box;
  } else if (isVertical && (overlay.pins.length > 0 || overlay.arrows.length > 0)) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of overlay.pins) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    for (const a of overlay.arrows) {
      minX = Math.min(minX, a.from[0], a.to[0]);
      maxX = Math.max(maxX, a.from[0], a.to[0]);
      minY = Math.min(minY, a.from[1], a.to[1]);
      maxY = Math.max(maxY, a.from[1], a.to[1]);
    }
    if (Number.isFinite(minX)) {
      const pad = 160;
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const contentH = Math.max(540, maxY - minY + pad * 2);
      const contentW = Math.max(360, maxX - minX + pad * 2);
      const targetRatio = 9 / 16;
      let vw = contentW;
      let vh = vw / targetRatio;
      if (vh < contentH) {
        vh = contentH;
        vw = vh * targetRatio;
      }
      vh = Math.min(720, vh);
      vw = Math.min(1280, Math.max(405, vw));
      const vx = Math.max(0, Math.min(1280 - vw, cx - vw / 2));
      const vy = Math.max(0, Math.min(720 - vh, cy - vh / 2));
      viewBox = [Math.round(vx), Math.round(vy), Math.round(vw), Math.round(vh)];
    }
  }

  const [vx, vy, vw, vh] = viewBox;
  // Compute actual visible viewport inside preserveAspectRatio="xMidYMid slice"
  const targetAr = isVertical ? 9 / 16 : 16 / 9;
  const vbAr = vw / Math.max(1, vh);
  let visX = vx;
  let visY = vy;
  let visW = vw;
  let visH = vh;
  if (vbAr > targetAr) {
    visW = vh * targetAr;
    visX = vx + (vw - visW) / 2;
  } else {
    visH = vw / targetAr;
    visY = vy + (vh - visH) / 2;
  }
  const visibleBox: [number, number, number, number] = [visX, visY, visW, visH];
  const labelScale = isVertical ? Math.max(0.68, Math.min(0.95, visW / 520)) : 1;

  // Build collision-free labels
  const candidates: LabelCandidate[] = [];
  overlay.territories.forEach((t, idx) => {
    const [cx, cy] = t.label_pos ?? estimatePathCenter(t.path);
    if (
      isVertical &&
      (cx < visX - 50 || cx > visX + visW + 50 || cy < visY - 50 || cy > visY + visH + 50)
    ) {
      return;
    }
    candidates.push({
      id: `ter-${t.id}-${idx}`,
      anchorX: cx,
      anchorY: cy,
      text: t.label,
      kind: "territory",
      color: t.color,
      preferredX: cx,
      preferredY: cy,
      fontSize: Math.round((isVertical ? 17 : 20) * labelScale),
      bold: true,
    });
  });

  overlay.arrows.forEach((arrow, idx) => {
    if (!arrow.label) return;
    const mx = (arrow.from[0] + arrow.to[0]) / 2;
    const my = (arrow.from[1] + arrow.to[1]) / 2;
    const dx = arrow.to[0] - arrow.from[0];
    const dy = arrow.to[1] - arrow.from[1];
    const len = Math.max(1, Math.hypot(dx, dy));
    // Perpendicular offset away from arrow stroke
    const nx = (-dy / len) * 28;
    const ny = (dx / len) * 28;
    candidates.push({
      id: `arr-${idx}`,
      anchorX: mx,
      anchorY: my,
      text: arrow.label,
      kind: "arrow",
      color: arrow.color,
      preferredX: mx + nx,
      preferredY: my + ny - 8,
      fontSize: Math.round((isVertical ? 13 : 15) * labelScale),
      bold: true,
    });
  });

  overlay.pins.forEach((pin, idx) => {
    candidates.push({
      id: `pin-${idx}`,
      anchorX: pin.x,
      anchorY: pin.y,
      text: pin.label,
      kind: "pin",
      color: pin.color,
      preferredX: pin.x,
      preferredY: pin.y - 26,
      fontSize: Math.round((isVertical ? 13 : 15) * labelScale),
      bold: true,
    });
  });

  // Reserve pin marker dots + top banner zone + bottom caption zone (in BOTH 9:16 and 16:9)
  const reserved: Array<{ x: number; y: number; width: number; height: number }> = [
    ...overlay.pins.map((p) => ({ x: p.x, y: p.y, width: 28, height: 28 })),
    ...(isVertical
      ? [
        { x: visX + visW * 0.5, y: visY + visH * 0.14, width: visW * 0.96, height: visH * 0.22 },
        { x: visX + visW * 0.5, y: visY + visH * 0.84, width: visW * 0.96, height: visH * 0.34 },
      ]
      : [
        { x: visX + visW * 0.22, y: visY + 52, width: visW * 0.42, height: 88 },
        { x: visX + visW * 0.78, y: visY + 52, width: visW * 0.42, height: 88 },
        { x: visX + visW * 0.5, y: visY + visH * 0.90, width: visW * 0.68, height: visH * 0.20 },
      ]),
  ];

  const placedLabels = resolveMapLabels(candidates, visibleBox, reserved);

  // Subtle continuous Ken Burns drift on maps so long geographic holds stay alive
  const mapBreathScale = 1 + clamped * (isVertical ? 0.032 : 0.028);
  const mapDriftX = (clamped - 0.5) * (isVertical ? -10 : -14);

  return (
    <div
      style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}
      data-component="animated-svg-map"
    >
      <svg
        viewBox={`${vx} ${vy} ${vw} ${vh}`}
        width="100%"
        height="100%"
        preserveAspectRatio="xMidYMid slice"
        style={{
          display: "block",
          transform: `scale(${mapBreathScale.toFixed(4)}) translateX(${mapDriftX.toFixed(2)}px)`,
          transformOrigin: "center center",
        }}
      >
        <defs>
          <radialGradient id={`${uid}-ocean`} cx="50%" cy="48%" r="72%">
            <stop offset="0%" stopColor="#355563" />
            <stop offset="65%" stopColor="#213742" />
            <stop offset="100%" stopColor="#142128" />
          </radialGradient>
          <pattern id={`${uid}-grid`} width="80" height="80" patternUnits="userSpaceOnUse">
            <path d="M 80 0 L 0 0 0 80" fill="none" stroke="#F5EAD4" strokeOpacity="0.09" strokeWidth="1" />
          </pattern>
          <filter id={`${uid}-shadow`} x="-15%" y="-15%" width="130%" height="130%">
            <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="#0A1012" floodOpacity="0.55" />
          </filter>
        </defs>

        {/* Nautical ocean backdrop & lat/lon graticule */}
        <rect x={-200} y={-200} width={1680} height={1120} fill={`url(#${uid}-ocean)`} />
        <rect x={-200} y={-200} width={1680} height={1120} fill={`url(#${uid}-grid)`} />

        {/* Subtle Compass Rose in lower-left */}
        <g transform={`translate(${visX + 68}, ${visY + visH - (isVertical ? visH * 0.28 : 68)})`} opacity={0.35}>
          <circle cx={0} cy={0} r={26} fill="none" stroke="#E8B86D" strokeWidth={1.5} />
          <polygon points="0,-32 6,-6 0,0 -6,-6" fill="#E8B86D" />
          <polygon points="0,32 6,6 0,0 -6,6" fill="#F5EAD4" />
          <polygon points="-32,0 -6,-6 0,0 -6,6" fill="#F5EAD4" />
          <polygon points="32,0 6,-6 0,0 6,6" fill="#F5EAD4" />
          <text x={0} y={-37} fill="#E8B86D" fontSize={11} fontWeight={800} textAnchor="middle" fontFamily={fontFamily}>N</text>
        </g>

        {/* Coastline territories */}
        {overlay.territories.map((t) => {
          const active = clamped >= t.highlight_at_progress;
          return (
            <path
              key={t.id}
              d={t.path}
              fill={t.color}
              fillOpacity={active ? 0.94 : 0.62}
              stroke="#141C1B"
              strokeWidth={3.5}
              strokeLinejoin="round"
              filter={`url(#${uid}-shadow)`}
            />
          );
        })}

        {/* Animated route / battle arrows with arrowheads */}
        {overlay.arrows.map((arrow, idx) => {
          const [x1, y1] = arrow.from;
          const [x2, y2] = arrow.to;
          const dx = x2 - x1;
          const dy = y2 - y1;
          const segLen = Math.max(1, Math.hypot(dx, dy));
          const drawFrac = Math.min(1, Math.max(0.08, clamped * 1.15));
          const ex = x1 + dx * drawFrac;
          const ey = y1 + dy * drawFrac;
          const ux = dx / segLen;
          const uy = dy / segLen;
          const ah = 14;
          const px = -uy * 7;
          const py = ux * 7;
          return (
            <g key={`arrow-${idx}`}>
              <line
                x1={x1}
                y1={y1}
                x2={ex}
                y2={ey}
                stroke="#0F171A"
                strokeWidth={9}
                strokeLinecap="round"
                opacity={0.45}
              />
              <line
                x1={x1}
                y1={y1}
                x2={ex}
                y2={ey}
                stroke={arrow.color}
                strokeWidth={5.5}
                strokeLinecap="round"
                strokeDasharray="14 8"
              />
              <polygon
                points={`${ex},${ey} ${ex - ux * ah + px},${ey - uy * ah + py} ${ex - ux * ah - px},${ey - uy * ah - py}`}
                fill={arrow.color}
                stroke="#141C1B"
                strokeWidth={1.8}
              />
            </g>
          );
        })}

        {/* Pop-in location pins */}
        {overlay.pins.map((pin, idx) => {
          const scale = Math.min(1, clamped * 2.2);
          return (
            <g key={`pin-${idx}`} transform={`translate(${pin.x}, ${pin.y}) scale(${scale})`}>
              <circle cx={0} cy={0} r={11} fill={pin.color} stroke="#141C1B" strokeWidth={3} />
              <circle cx={0} cy={0} r={4} fill="#141C1B" />
            </g>
          );
        })}

        {/* Collision-resolved labels & leader lines */}
        {placedLabels.map((lbl) => (
          <g key={lbl.id}>
            {lbl.moved ? (
              <line
                x1={lbl.anchorX}
                y1={lbl.anchorY}
                x2={lbl.x}
                y2={lbl.y}
                stroke="#E8B86D"
                strokeWidth={1.8}
                strokeDasharray="4 3"
                opacity={0.85}
              />
            ) : null}
            {lbl.kind === "territory" ? (
              <text
                x={lbl.x}
                y={lbl.y + 6}
                fill="#141C1B"
                stroke="#F5EAD4"
                strokeWidth={3.5}
                paintOrder="stroke"
                fontFamily={fontFamily}
                fontWeight={900}
                fontSize={lbl.fontSize}
                letterSpacing={1.4}
                textAnchor="middle"
                opacity={0.95}
              >
                {lbl.text}
              </text>
            ) : (
              <g transform={`translate(${lbl.x}, ${lbl.y})`}>
                <rect
                  x={-lbl.width / 2}
                  y={-lbl.height / 2}
                  width={lbl.width}
                  height={lbl.height}
                  rx={6}
                  fill="#1C2522"
                  fillOpacity={0.92}
                  stroke={lbl.kind === "pin" ? lbl.color : "#E8B86D"}
                  strokeWidth={2}
                />
                <text
                  x={0}
                  y={lbl.fontSize * 0.35}
                  fill="#F5EAD4"
                  fontFamily={fontFamily}
                  fontWeight={800}
                  fontSize={lbl.fontSize}
                  textAnchor="middle"
                >
                  {lbl.text}
                </text>
              </g>
            )}
          </g>
        ))}
      </svg>

      {/* Era / Year / Stat callout banners (safe-zone aware in 9:16) */}
      {(overlay.year_label || overlay.era_label) && (
        <div
          style={{
            position: "absolute",
            top: isVertical ? 236 : 28,
            left: isVertical ? 60 : 36,
            padding: isVertical ? "8px 18px" : "10px 22px",
            backgroundColor: "rgba(28, 37, 34, 0.94)",
            color: "#F5EAD4",
            border: `3px solid ${accentColor}`,
            fontFamily,
            fontWeight: 900,
            fontSize: isVertical ? 26 : 30,
            letterSpacing: 1.2,
            boxShadow: "0 6px 18px rgba(0,0,0,0.45)",
          }}
        >
          {overlay.year_label ?? overlay.era_label}
        </div>
      )}
      {overlay.stat_callout && (
        <div
          style={{
            position: "absolute",
            top: isVertical ? 298 : 28,
            left: isVertical ? 60 : undefined,
            right: isVertical ? undefined : 36,
            padding: isVertical ? "8px 18px" : "10px 22px",
            backgroundColor: accentColor,
            color: "#1C2522",
            fontFamily,
            fontWeight: 900,
            fontSize: isVertical ? 24 : 26,
            letterSpacing: 1,
            border: "3px solid #1C2522",
            boxShadow: "0 6px 18px rgba(0,0,0,0.45)",
          }}
        >
          {overlay.stat_callout}
        </div>
      )}
    </div>
  );
}

function renderHat(hat: string, ink: string): ReactNode {
  switch (hat) {
    case "bicorne":
      return (
        <g>
          <path
            d="M -98 -74 Q 0 -164 98 -74 L 78 -54 Q 0 -70 -78 -54 Z"
            fill="#1A2633"
            stroke={ink}
            strokeWidth={6}
            strokeLinejoin="round"
          />
          {/* Gold naval cockade & brim trim */}
          <path
            d="M -86 -72 Q 0 -138 86 -72"
            fill="none"
            stroke="#E8B86D"
            strokeWidth={5}
            strokeLinecap="round"
          />
          <circle cx={0} cy={-86} r={11} fill="#E8B86D" stroke={ink} strokeWidth={3} />
          <circle cx={0} cy={-86} r={4.5} fill="#B0413E" />
        </g>
      );
    case "crown":
      return (
        <g>
          <path
            d="M -64 -72 L -68 -132 L -30 -98 L 0 -144 L 30 -98 L 68 -132 L 64 -72 Z"
            fill="#E8B86D"
            stroke={ink}
            strokeWidth={6}
            strokeLinejoin="round"
          />
          <rect x={-64} y={-82} width={128} height={14} rx={4} fill="#D49A3A" stroke={ink} strokeWidth={3.5} />
          <circle cx={0} cy={-144} r={7} fill="#F5EAD4" stroke={ink} strokeWidth={3} />
          <circle cx={-32} cy={-75} r={5} fill="#B0413E" />
          <circle cx={0} cy={-75} r={5} fill="#5E7574" />
          <circle cx={32} cy={-75} r={5} fill="#B0413E" />
        </g>
      );
    case "helmet":
      return (
        <g>
          {/* Peaked officer cap */}
          <ellipse cx={0} cy={-82} rx={78} ry={34} fill="#264653" stroke={ink} strokeWidth={6} />
          <rect x={-72} y={-76} width={144} height={22} rx={6} fill="#162831" stroke={ink} strokeWidth={5} />
          <path d="M -62 -56 Q 0 -38 62 -56 Z" fill="#141C1B" stroke={ink} strokeWidth={4} />
          <circle cx={0} cy={-66} r={8} fill="#E8B86D" stroke={ink} strokeWidth={2.5} />
        </g>
      );
    case "top_hat":
      return (
        <g>
          {/* Fisherman oilskin sou'wester / brimmed cap */}
          <path d="M -88 -54 Q -52 -136 0 -132 Q 52 -136 88 -54 Q 0 -66 -88 -54 Z" fill="#C9A243" stroke={ink} strokeWidth={6} strokeLinejoin="round" />
          <path d="M -64 -76 Q 0 -90 64 -76" fill="none" stroke="#8C6D24" strokeWidth={5} />
        </g>
      );
    case "turban":
      return (
        <ellipse cx={0} cy={-96} rx={78} ry={40} fill="#E76F51" stroke={ink} strokeWidth={7} />
      );
    default:
      return null;
  }
}

function renderFacialHair(characterId: string, ink: string): ReactNode {
  if (characterId === "tsar_nicholas_ii") {
    return (
      <g>
        <path d="M -42 22 Q -46 66 0 74 Q 46 66 42 22 Q 20 34 0 28 Q -20 34 -42 22 Z" fill="#5A3D2B" stroke={ink} strokeWidth={4} strokeLinejoin="round" />
        <path d="M -32 8 Q -10 -2 0 10 Q 10 -2 32 8 Q 14 20 0 14 Q -14 20 -32 8 Z" fill="#4E3323" stroke={ink} strokeWidth={3.5} />
      </g>
    );
  }
  if (characterId === "rozhestvensky") {
    return (
      <g>
        <path d="M -46 20 Q -48 64 0 78 Q 48 64 46 20 Q 22 36 0 32 Q -22 36 -46 20 Z" fill="#3B3A38" stroke={ink} strokeWidth={4} strokeLinejoin="round" />
        <path d="M -34 6 Q -10 -4 0 8 Q 10 -4 34 6 Q 14 18 0 14 Q -14 18 -34 6 Z" fill="#2E2D2B" stroke={ink} strokeWidth={3.5} />
      </g>
    );
  }
  if (characterId === "admiral_togo") {
    return (
      <g>
        <path d="M -18 28 Q 0 60 18 28 Q 0 34 -18 28 Z" fill="#6E7072" stroke={ink} strokeWidth={3.5} />
        <path d="M -28 8 Q -10 -2 0 8 Q 10 -2 28 8 Q 10 18 0 12 Q -10 18 -28 8 Z" fill="#5B5D5F" stroke={ink} strokeWidth={3.5} />
      </g>
    );
  }
  if (characterId === "british_skipper") {
    return (
      <path d="M -52 16 Q -56 70 0 80 Q 56 70 52 16 Q 26 42 0 36 Q -26 42 -52 16 Z" fill="#A6743D" stroke={ink} strokeWidth={4} />
    );
  }
  return null;
}

function renderEyebrows(expression: string, ink: string): ReactNode {
  switch (expression) {
    case "furious":
      return (
        <g stroke={ink} strokeWidth={6} strokeLinecap="round">
          <line x1={-46} y1={-48} x2={-12} y2={-34} />
          <line x1={46} y1={-48} x2={12} y2={-34} />
        </g>
      );
    case "panicked":
    case "shocked":
      return (
        <g stroke={ink} strokeWidth={5.5} strokeLinecap="round" fill="none">
          <path d="M -44 -48 Q -28 -62 -12 -46" />
          <path d="M 12 -46 Q 28 -62 44 -48" />
        </g>
      );
    case "exhausted":
    case "deadpan":
      return (
        <g stroke={ink} strokeWidth={5.5} strokeLinecap="round">
          <line x1={-44} y1={-36} x2={-12} y2={-36} />
          <line x1={12} y1={-36} x2={44} y2={-36} />
        </g>
      );
    case "smug":
      return (
        <g stroke={ink} strokeWidth={5.5} strokeLinecap="round" fill="none">
          <path d="M -44 -42 Q -26 -54 -12 -40" />
          <line x1={12} y1={-38} x2={44} y2={-44} />
        </g>
      );
    default:
      return (
        <g stroke={ink} strokeWidth={5} strokeLinecap="round" fill="none">
          <path d="M -42 -42 Q -26 -48 -12 -42" />
          <path d="M 12 -42 Q 26 -48 42 -42" />
        </g>
      );
  }
}

function renderMouth(mouthShape: RhubarbMouthShape, ink: string): ReactNode {
  switch (mouthShape) {
    case "D":
    case "H":
      return (
        <g>
          <ellipse cx={0} cy={20} rx={21} ry={15} fill="#6E1E22" stroke={ink} strokeWidth={4.5} />
          <rect x={-13} y={9} width={26} height={6} rx={2} fill="#F5EAD4" />
        </g>
      );
    case "C":
    case "E":
      return <ellipse cx={0} cy={19} rx={16} ry={10} fill="#7B2428" stroke={ink} strokeWidth={4.5} />;
    case "B":
    case "F":
      return <rect x={-15} y={14} width={30} height={8} rx={4} fill="#F5EAD4" stroke={ink} strokeWidth={4} />;
    case "G":
      return <circle cx={0} cy={19} r={8} fill="#7B2428" stroke={ink} strokeWidth={4} />;
    default:
      return <line x1={-16} y1={18} x2={16} y2={18} stroke={ink} strokeWidth={5.5} strokeLinecap="round" />;
  }
}

function renderProp(propName: string, ink: string): ReactNode {
  switch (propName) {
    case "binoculars":
      return (
        <g transform="translate(86, 92) rotate(-14)">
          <rect x={-22} y={-10} width={18} height={36} rx={5} fill="#2A2F33" stroke={ink} strokeWidth={4} />
          <rect x={4} y={-10} width={18} height={36} rx={5} fill="#2A2F33" stroke={ink} strokeWidth={4} />
          <rect x={-6} y={2} width={12} height={8} fill="#E8B86D" stroke={ink} strokeWidth={3} />
          <ellipse cx={-13} cy={26} rx={8} ry={4} fill="#7FB8CC" stroke={ink} strokeWidth={2.5} />
          <ellipse cx={13} cy={26} rx={8} ry={4} fill="#7FB8CC" stroke={ink} strokeWidth={2.5} />
        </g>
      );
    case "z_flag":
      return (
        <g transform="translate(96, 12)">
          <line x1={0} y1={-60} x2={0} y2={180} stroke="#5C4026" strokeWidth={7} strokeLinecap="round" />
          <g transform="translate(3, -55)">
            <rect x={0} y={0} width={76} height={50} stroke={ink} strokeWidth={4} fill="#F5EAD4" />
            <polygon points="0,0 38,25 0,50" fill="#1D1F22" />
            <polygon points="0,0 76,0 38,25" fill="#E8B86D" />
            <polygon points="76,0 76,50 38,25" fill="#2B5B84" />
            <polygon points="0,50 76,50 38,25" fill="#B0413E" />
          </g>
        </g>
      );
    case "lantern":
      return (
        <g transform="translate(-96, 108)">
          <path d="M -12 0 Q 0 -18 12 0" fill="none" stroke={ink} strokeWidth={4} />
          <rect x={-16} y={0} width={32} height={42} rx={8} fill="#E8B86D" stroke={ink} strokeWidth={4} />
          <rect x={-10} y={8} width={20} height={26} rx={5} fill="#FFF2B2" opacity={0.9} />
          <rect x={-20} y={38} width={40} height={8} rx={3} fill="#3A3122" stroke={ink} strokeWidth={3} />
        </g>
      );
    case "codfish":
      return (
        <g transform="translate(92, 106) rotate(22)">
          <ellipse cx={0} cy={0} rx={38} ry={16} fill="#8FA8B2" stroke={ink} strokeWidth={4} />
          <polygon points="34,0 56,-14 56,14" fill="#708C96" stroke={ink} strokeWidth={4} strokeLinejoin="round" />
          <circle cx={-22} cy={-4} r={3.5} fill={ink} />
          <path d="M -10 -12 Q 8 -6 22 0" fill="none" stroke={ink} strokeWidth={2.5} opacity={0.5} />
        </g>
      );
    case "telegram":
      return (
        <g transform="translate(88, 104) rotate(8)">
          <rect x={-30} y={-22} width={60} height={44} rx={4} fill="#F5EAD4" stroke={ink} strokeWidth={4} />
          <line x1={-20} y1={-8} x2={20} y2={-8} stroke={ink} strokeWidth={3} />
          <line x1={-20} y1={2} x2={16} y2={2} stroke={ink} strokeWidth={3} />
          <line x1={-20} y1={12} x2={8} y2={12} stroke="#B0413E" strokeWidth={3.5} />
        </g>
      );
    case "snake":
      return (
        <g transform="translate(-86, 120)">
          <path
            d="M -28 24 Q -24 -12 0 -4 Q 24 4 16 -28 Q 8 -48 26 -42"
            fill="none"
            stroke="#3E824B"
            strokeWidth={13}
            strokeLinecap="round"
          />
          <path
            d="M -28 24 Q -24 -12 0 -4 Q 24 4 16 -28 Q 8 -48 26 -42"
            fill="none"
            stroke={ink}
            strokeWidth={16}
            strokeLinecap="round"
            opacity={0.28}
          />
          <circle cx={28} cy={-43} r={8} fill="#3E824B" stroke={ink} strokeWidth={3} />
          <path d="M 35 -43 L 46 -46 M 35 -43 L 46 -39" stroke="#D1495B" strokeWidth={2.5} strokeLinecap="round" />
        </g>
      );
    case "white_flag":
      return (
        <g transform="translate(96, 16)">
          <line x1={0} y1={-56} x2={0} y2={170} stroke="#5C4026" strokeWidth={7} strokeLinecap="round" />
          <rect x={3} y={-50} width={72} height={46} fill="#F5EAD4" stroke={ink} strokeWidth={4} rx={2} />
        </g>
      );
    case "tea_cup":
      return (
        <g transform="translate(88, 124)">
          <rect x={-16} y={-10} width={32} height={24} rx={5} fill="#F5EAD4" stroke={ink} strokeWidth={4} />
          <path d="M 16 -4 Q 26 -4 26 4 Q 26 10 16 10" fill="none" stroke={ink} strokeWidth={4} />
          <path d="M -8 -20 Q -4 -30 -8 -38 M 4 -20 Q 8 -30 4 -38" fill="none" stroke="#F5EAD4" strokeWidth={3} strokeLinecap="round" opacity={0.75} />
        </g>
      );
    default:
      return null;
  }
}

export function HistoryPuppetSvg(props: {
  character: ShotCharacter;
  frame: number;
  fps: number;
  mouthShape: RhubarbMouthShape;
}): ReactNode {
  const { character, frame, fps, mouthShape } = props;
  const ink = character.rig_overrides?.ink_color ?? "#1D2D35";
  const outfit = character.rig_overrides?.outfit_color ?? "#264653";
  const skin = character.rig_overrides?.skin_color ?? "#F5D4AE";
  const hat = character.rig_overrides?.hat ?? "none";
  const blink = computeBlinkState(frame, character.character_id, fps);
  const breathe = computeBreathingOffset(frame, character.character_id, fps);
  const isOfficer = hat === "bicorne" || hat === "crown";
  const isPanicked = character.expression === "panicked" || character.expression === "shocked";
  const armWave = character.is_speaking
    ? Math.sin(frame * 0.45) * 14
    : isPanicked
      ? -28
      : 0;
  // Strictly closed neutral mouth unless actively speaking
  const activeMouth: RhubarbMouthShape = character.is_speaking ? mouthShape : "X";

  return (
    <svg
      viewBox="-170 -200 340 460"
      width="100%"
      height="100%"
      data-style-pack="parchment_doodle_atlas"
      data-character-id={character.character_id}
      style={{ overflow: "visible", filter: "drop-shadow(0 12px 22px rgba(0,0,0,0.45))" }}
    >
      <g transform={`translate(0, ${breathe.translateY})`}>
        {/* Animated arms behind torso */}
        <g transform={`rotate(${-armWave * 0.7}, -68, 92)`}>
          <path d="M -68 92 Q -108 134 -90 188" fill="none" stroke={ink} strokeWidth={34} strokeLinecap="round" />
          <path d="M -68 92 Q -108 134 -90 188" fill="none" stroke={outfit} strokeWidth={22} strokeLinecap="round" />
          <circle cx={-90} cy={188} r={14} fill={skin} stroke={ink} strokeWidth={5} />
        </g>
        <g transform={`rotate(${armWave}, 68, 92)`}>
          <path d="M 68 92 Q 108 132 90 184" fill="none" stroke={ink} strokeWidth={34} strokeLinecap="round" />
          <path d="M 68 92 Q 108 132 90 184" fill="none" stroke={outfit} strokeWidth={22} strokeLinecap="round" />
          <circle cx={90} cy={184} r={14} fill={skin} stroke={ink} strokeWidth={5} />
        </g>

        {/* Rounded shoulders + chunky vector tunic */}
        <path
          d="M -78 96 Q -76 58 -36 56 L 36 56 Q 76 58 78 96 L 74 232 Q 74 246 56 246 L -56 246 Q -74 246 -74 232 Z"
          fill={outfit}
          stroke={ink}
          strokeWidth={7}
          strokeLinejoin="round"
        />
        {/* Uniform collar & brass buttons */}
        <polygon points="-24,56 0,88 24,56" fill="#F5EAD4" stroke={ink} strokeWidth={4} strokeLinejoin="round" />
        <line x1={0} y1={88} x2={0} y2={242} stroke={ink} strokeWidth={4} opacity={0.65} />
        <circle cx={-12} cy={112} r={5} fill="#E8B86D" stroke={ink} strokeWidth={2} />
        <circle cx={12} cy={112} r={5} fill="#E8B86D" stroke={ink} strokeWidth={2} />
        <circle cx={-12} cy={144} r={5} fill="#E8B86D" stroke={ink} strokeWidth={2} />
        <circle cx={12} cy={144} r={5} fill="#E8B86D" stroke={ink} strokeWidth={2} />
        <circle cx={-12} cy={176} r={5} fill="#E8B86D" stroke={ink} strokeWidth={2} />
        <circle cx={12} cy={176} r={5} fill="#E8B86D" stroke={ink} strokeWidth={2} />

        {/* Gold officer epaulets */}
        {isOfficer ? (
          <g>
            <ellipse cx={-60} cy={68} rx={24} ry={11} fill="#E8B86D" stroke={ink} strokeWidth={4} transform="rotate(-12, -60, 68)" />
            <ellipse cx={60} cy={68} rx={24} ry={11} fill="#E8B86D" stroke={ink} strokeWidth={4} transform="rotate(12, 60, 68)" />
            {/* Chest medal ribbon */}
            <rect x={-48} y={102} width={22} height={10} rx={2} fill="#B0413E" stroke={ink} strokeWidth={2} />
          </g>
        ) : null}

        {/* Chunky round head */}
        <circle cx={0} cy={-16} r={76} fill={skin} stroke={ink} strokeWidth={7} />
        {/* Warm cheek blush for comedy contrast */}
        {character.expression === "furious" || isPanicked ? (
          <g opacity={0.35}>
            <ellipse cx={-40} cy={2} rx={12} ry={7} fill="#B0413E" />
            <ellipse cx={40} cy={2} rx={12} ry={7} fill="#B0413E" />
          </g>
        ) : null}

        {renderHat(hat, ink)}
        {renderEyebrows(character.expression, ink)}

        {/* Expressive eyes */}
        {blink.isBlinking ? (
          <g stroke={ink} strokeWidth={6} strokeLinecap="round">
            <line x1={-36} y1={-18} x2={-16} y2={-18} />
            <line x1={16} y1={-18} x2={36} y2={-18} />
          </g>
        ) : isPanicked ? (
          <g>
            <circle cx={-26} cy={-18} r={13} fill="#FFFFFF" stroke={ink} strokeWidth={4} />
            <circle cx={26} cy={-18} r={13} fill="#FFFFFF" stroke={ink} strokeWidth={4} />
            <circle cx={-26} cy={-18} r={5} fill={ink} />
            <circle cx={26} cy={-18} r={5} fill={ink} />
          </g>
        ) : (
          <g>
            <circle cx={-26} cy={-18} r={8.5} fill={ink} />
            <circle cx={26} cy={-18} r={8.5} fill={ink} />
            <circle cx={-23.5} cy={-20.5} r={2.4} fill="#FFFFFF" />
            <circle cx={28.5} cy={-20.5} r={2.4} fill="#FFFFFF" />
          </g>
        )}

        {/* Beard / mustache underneath mouth */}
        {renderFacialHair(character.character_id, ink)}
        {/* Mouth (always closed unless actively speaking) */}
        {renderMouth(activeMouth, ink)}

        {/* Historical character props */}
        {character.props.map((p, idx) => (
          <g key={`${p}-${idx}`}>{renderProp(p, ink)}</g>
        ))}
      </g>
    </svg>
  );
}

function computeKenBurnsTransform(options: {
  shotId: string;
  motionPreset?: string;
  shotProgress: number;
  baseScale: number;
  baseTx: number;
  baseTy: number;
  isVertical: boolean;
}): { scale: number; tx: number; ty: number } {
  const { shotId, motionPreset, shotProgress, baseScale, baseTx, baseTy, isVertical } = options;
  if (motionPreset === "none") {
    return { scale: Math.max(1.02, baseScale * 0.98), tx: baseTx * 0.25, ty: baseTy * 0.25 };
  }
  const p = Math.min(1, Math.max(0, shotProgress));
  const dir = seededRandom(`kb_dir:${shotId}`) >= 0.5 ? 1 : -1;
  const panAmpX = isVertical ? 14 : 22;
  const panAmpY = isVertical ? 8 : 10;

  let zoomDelta = p * 0.065;
  let driftX = (p - 0.5) * panAmpX * dir;
  let driftY = (p - 0.5) * panAmpY * -dir;

  if (motionPreset === "ken_burns_out") {
    zoomDelta = (1 - p) * 0.065;
  } else if (motionPreset === "pan_left") {
    zoomDelta = 0.04;
    driftX = (0.5 - p) * panAmpX * 1.4;
    driftY = 0;
  } else if (motionPreset === "pan_right") {
    zoomDelta = 0.04;
    driftX = (p - 0.5) * panAmpX * 1.4;
    driftY = 0;
  } else if (motionPreset === "punch_zoom") {
    zoomDelta = 0.05 + p * 0.04;
  } else if (seededRandom(`kb_mode:${shotId}`) < 0.35) {
    zoomDelta = (1 - p) * 0.055;
  }

  return {
    scale: Number((Math.max(1.04, baseScale * 0.98) + zoomDelta).toFixed(4)),
    tx: Number((baseTx * 0.25 + driftX).toFixed(2)),
    ty: Number((baseTy * 0.25 + driftY).toFixed(2)),
  };
}

function computeBeatPunchZoom(options: {
  shotType: string;
  motionPreset?: string;
  shake: number;
  localMs: number;
  visualBeats: ReadonlyArray<VisualBeatOverlay>;
  frame: number;
  shotId: string;
}): { scaleBoost: number; shakeX: number; shakeY: number } {
  const { shotType, motionPreset, shake, localMs, visualBeats, frame, shotId } = options;
  let scaleBoost = 0;

  // Deterministic punch-in spring on emphatic shot entries
  const entryPunch =
    motionPreset === "punch_zoom" ||
    shotType === "closeup" ||
    shotType === "extreme_closeup" ||
    shotType === "cutaway" ||
    shake > 0;
  if (entryPunch && localMs >= 0 && localMs < 420) {
    const t = localMs / 420;
    const amp = motionPreset === "punch_zoom" ? 0.11 : shotType === "extreme_closeup" ? 0.09 : 0.065;
    scaleBoost += amp * Math.exp(-t * 5.2) * Math.cos(t * Math.PI * 1.6);
  }

  // Mid-shot scheduled punch_zoom visual beats
  for (const beat of visualBeats) {
    if (beat.kind !== "punch_zoom") continue;
    const dt = localMs - beat.at_ms;
    const dur = beat.duration_ms ?? 450;
    if (dt >= 0 && dt < dur) {
      const t = dt / dur;
      const amp = beat.zoom_boost ?? 0.1;
      scaleBoost += amp * Math.exp(-t * 4.5) * Math.cos(t * Math.PI * 1.5);
    }
  }

  let shakeX = 0;
  let shakeY = 0;
  if (shake > 0) {
    const mag = Math.min(1, shake) * 10;
    shakeX = (seededRandom(`shx:${shotId}:${frame}`) - 0.5) * 2 * mag;
    shakeY = (seededRandom(`shy:${shotId}:${frame}`) - 0.5) * 2 * mag;
  }

  return {
    scaleBoost: Number(Math.max(-0.02, scaleBoost).toFixed(4)),
    shakeX: Number(shakeX.toFixed(2)),
    shakeY: Number(shakeY.toFixed(2)),
  };
}

function renderVisualBeatOverlays(props: {
  beats: ReadonlyArray<VisualBeatOverlay>;
  localMs: number;
  shotDurationMs: number;
  isVertical: boolean;
  accentColor: string;
  displayFont: string;
  bodyFont: string;
  hasMapOverlay?: boolean;
  hasCutaway?: boolean;
  dividerY?: number | null;
}): ReactNode {
  const {
    beats,
    localMs,
    shotDurationMs,
    isVertical,
    accentColor,
    displayFont,
    bodyFont,
    hasMapOverlay = false,
    hasCutaway = false,
    dividerY = null,
  } = props;
  const activeBeats = beats.filter((b) => {
    if (b.kind === "punch_zoom") return false;
    const end = b.duration_ms ? b.at_ms + b.duration_ms : shotDurationMs;
    return localMs >= b.at_ms && localMs < end;
  });
  if (activeBeats.length === 0) return null;

  const isSplitVertical = isVertical && dividerY !== null;

  return activeBeats.map((beat, idx) => {
    const elapsed = Math.max(0, localMs - beat.at_ms);
    const dur = Math.max(250, beat.duration_ms ?? Math.max(250, shotDurationMs - beat.at_ms));
    const p = Math.min(1, elapsed / dur);
    const popIn = Math.min(1, elapsed / 220);
    const accent = beat.accent_color ?? accentColor;

    if (beat.kind === "stamp") {
      const stampScale = 1.55 - 0.55 * (1 - Math.pow(1 - popIn, 3));
      const tilt = idx % 2 === 0 ? -5 : 4;
      const top = isSplitVertical
        ? dividerY - 58 + idx * 110
        : hasMapOverlay
          ? (isVertical ? 374 + idx * 114 : 108 + idx * 108)
          : hasCutaway
            ? (isVertical ? 540 + idx * 110 : 320 + idx * 100)
            : (isVertical ? 232 + idx * 124 : 56 + idx * 116);
      return (
        <div
          key={`beat-stamp-${idx}-${beat.at_ms}`}
          data-component="visual-beat-overlay"
          data-beat-kind="stamp"
          style={{
            position: "absolute",
            top,
            left: isVertical ? 68 : undefined,
            right: isVertical ? 168 : 68,
            display: "flex",
            justifyContent: isVertical ? "center" : "flex-end",
            zIndex: 24,
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              transform: `scale(${stampScale.toFixed(4)}) rotate(${tilt}deg)`,
              opacity: Math.min(1, popIn * 1.4),
              padding: isVertical ? "12px 26px" : "14px 32px",
              backgroundColor: "rgba(28, 37, 34, 0.94)",
              border: `5px solid ${accent}`,
              boxShadow: "0 12px 30px rgba(0,0,0,0.58)",
              color: accent,
              fontFamily: displayFont,
              fontWeight: 900,
              fontSize: isVertical ? 38 : 42,
              letterSpacing: 2.2,
              textTransform: "uppercase",
              textAlign: "center",
            }}
          >
            <div>{beat.text ?? "CONFIRMED"}</div>
            {beat.subtext ? (
              <div
                style={{
                  fontFamily: bodyFont,
                  fontSize: isVertical ? 22 : 22,
                  color: "#F5EAD4",
                  marginTop: 4,
                  letterSpacing: 1,
                }}
              >
                {beat.subtext}
              </div>
            ) : null}
          </div>
        </div>
      );
    }

    if (beat.kind === "counter") {
      const fromVal = beat.from_value ?? 0;
      const toVal = beat.to_value ?? 100;
      const eased = 1 - Math.pow(1 - Math.min(1, p * 1.35), 3);
      const currentVal = Math.round(fromVal + (toVal - fromVal) * eased);
      const formatted = `${currentVal.toLocaleString("en-US")}${beat.unit ? ` ${beat.unit}` : ""}`;
      const top = isSplitVertical
        ? dividerY - 58 + idx * 110
        : hasMapOverlay
          ? (isVertical ? 374 + idx * 114 : 108 + idx * 108)
          : hasCutaway
            ? (isVertical ? 540 + idx * 110 : 320 + idx * 100)
            : (isVertical ? 236 : 44);
      return (
        <div
          key={`beat-counter-${idx}-${beat.at_ms}`}
          data-component="visual-beat-overlay"
          data-beat-kind="counter"
          style={{
            position: "absolute",
            top,
            left: isVertical ? 64 : 56,
            right: isVertical ? 164 : undefined,
            zIndex: 23,
            pointerEvents: "none",
            opacity: popIn,
            transform: `translateY(${((1 - popIn) * 18).toFixed(1)}px)`,
          }}
        >
          <div
            style={{
              display: "inline-block",
              padding: isVertical ? "14px 24px" : "16px 30px",
              backgroundColor: "rgba(28, 37, 34, 0.94)",
              border: `4px solid ${accent}`,
              boxShadow: "0 12px 30px rgba(0,0,0,0.55)",
            }}
          >
            {beat.text ? (
              <div
                style={{
                  fontFamily: bodyFont,
                  fontSize: isVertical ? 22 : 20,
                  fontWeight: 700,
                  color: accent,
                  letterSpacing: 1.8,
                  textTransform: "uppercase",
                }}
              >
                {beat.text}
              </div>
            ) : null}
            <div
              style={{
                fontFamily: displayFont,
                fontSize: isVertical ? 54 : 58,
                fontWeight: 900,
                color: "#F5EAD4",
                fontVariantNumeric: "tabular-nums",
                lineHeight: 1.05,
                marginTop: 4,
              }}
            >
              {formatted}
            </div>
          </div>
        </div>
      );
    }

    // "headline" or "callout"
    const top = isSplitVertical
      ? dividerY - 58 + idx * 110
      : hasMapOverlay
        ? (isVertical ? 374 + idx * 114 : 108 + idx * 108)
        : hasCutaway
          ? (isVertical ? 540 + idx * 110 : 320 + idx * 100)
          : (isVertical ? 240 + idx * 110 : 54 + idx * 100);
    return (
      <div
        key={`beat-${beat.kind}-${idx}-${beat.at_ms}`}
        data-component="visual-beat-overlay"
        data-beat-kind={beat.kind}
        style={{
          position: "absolute",
          top,
          left: isVertical ? 60 : 88,
          right: isVertical ? 160 : 88,
          zIndex: 22,
          pointerEvents: "none",
          opacity: popIn,
          transform: `translateY(${((1 - popIn) * -16).toFixed(1)}px)`,
          display: "flex",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            padding: isVertical ? "14px 22px" : "14px 32px",
            backgroundColor: beat.kind === "callout" ? accent : "rgba(28, 37, 34, 0.93)",
            color: beat.kind === "callout" ? "#1C2522" : "#F5EAD4",
            border: `4px solid ${beat.kind === "callout" ? "#1C2522" : accent}`,
            boxShadow: "0 12px 32px rgba(0,0,0,0.52)",
            textAlign: "center",
            maxWidth: "100%",
          }}
        >
          <div
            style={{
              fontFamily: displayFont,
              fontWeight: 900,
              fontSize: isVertical ? 34 : 38,
              letterSpacing: 1.3,
              lineHeight: 1.15,
              whiteSpace: "pre-line",
            }}
          >
            {beat.text ?? ""}
          </div>
          {beat.subtext ? (
            <div
              style={{
                fontFamily: bodyFont,
                fontWeight: 700,
                fontSize: isVertical ? 22 : 22,
                marginTop: 4,
                opacity: 0.92,
              }}
            >
              {beat.subtext}
            </div>
          ) : null}
        </div>
      </div>
    );
  });
}

function SafeBackdropImg(props: {
  src: string;
  alt: string;
  style: React.CSSProperties;
}): ReactNode {
  const hasVideoConfig = Boolean(Internals.useUnsafeVideoConfig());
  return hasVideoConfig ? (
    <Img src={props.src} alt={props.alt} style={props.style} />
  ) : (
    <img src={props.src} alt={props.alt} style={props.style} />
  );
}

function renderParchmentDoodleAtlasShot(props: StylePackRendererProps): ReactNode {
  const { scene, shot, frame, timeMs, shotProgress, layout, brand, lipsyncByCharacter } = props;
  const typo = getGenreTypography("parchment_doodle_atlas", scene.language);
  const isVertical = layout.canvasHeight > layout.canvasWidth;
  const localMs = Math.max(0, timeMs - shot.start_ms);
  const shotDurationMs = Math.max(1, shot.end_ms - shot.start_ms);
  const visualBeats = shot.visual_beats ?? [];

  // Quantize character motion/lip-sync onto 12 fps cadence ("on twos")
  // using episode-absolute timeMs so Short9x16 stays synced to the master audio timeline.
  const animFrame = quantizeAnimFrame(frame, scene.fps, scene.anim_fps);
  const stepMs = 1000 / Math.max(1, scene.anim_fps);
  const quantizedTimeMs = Math.floor(timeMs / stepMs) * stepMs + stepMs * 0.5;

  const kb = computeKenBurnsTransform({
    shotId: shot.shot_id,
    ...(shot.motion_preset ? { motionPreset: shot.motion_preset } : {}),
    shotProgress,
    baseScale: layout.cameraScale,
    baseTx: layout.cameraTranslateX,
    baseTy: layout.cameraTranslateY,
    isVertical,
  });

  const punch = computeBeatPunchZoom({
    shotType: shot.camera.shot_type,
    ...(shot.motion_preset ? { motionPreset: shot.motion_preset } : {}),
    shake: shot.camera.shake,
    localMs,
    visualBeats,
    frame,
    shotId: shot.shot_id,
  });

  // 9:16-aware focal subject re-centering so zoom/punch-zoom keeps subjects strictly inside safeZone
  const safeCenterX = layout.safeZone.x + layout.safeZone.width / 2;
  const safeCenterY = layout.safeZone.y + (layout.captionRegion.y - layout.safeZone.y) / 2;
  const activePlacement =
    layout.placements.find((p) => {
      const ch = shot.characters.find((c) => c.character_id === p.character_id);
      return Boolean(ch?.is_speaking);
    }) ?? layout.placements[0];
  const stageOriginX = isVertical
    ? activePlacement
      ? activePlacement.x + activePlacement.width / 2
      : safeCenterX
    : layout.canvasWidth / 2;
  const stageOriginY = isVertical
    ? activePlacement
      ? activePlacement.y + activePlacement.height / 2
      : safeCenterY
    : layout.canvasHeight / 2;
  const effectiveStageScale = Number(
    (isVertical ? Math.min(1.26, layout.cameraScale + punch.scaleBoost) : layout.cameraScale + punch.scaleBoost).toFixed(4),
  );
  const stageTx = Number((layout.cameraTranslateX + punch.shakeX).toFixed(2));
  const stageTy = Number((layout.cameraTranslateY + punch.shakeY).toFixed(2));

  // Cutaway card entrance animation
  const cutawayPop = Math.min(1, localMs / 240);
  const cutawayScale = 0.92 + 0.08 * (1 - Math.pow(1 - cutawayPop, 3));

  return (
    <div
      style={{
        position: "relative",
        width: layout.canvasWidth,
        height: layout.canvasHeight,
        backgroundColor: brand.background,
        overflow: "hidden",
      }}
      data-style-pack="parchment_doodle_atlas"
      data-ken-burns={shot.motion_preset ?? "auto"}
    >
      {/* Full-bleed background plate with continuous deterministic Ken Burns drift */}
      {shot.location_image_src ? (
        <div
          data-layer="ken-burns-bg"
          style={{
            position: "absolute",
            inset: 0,
            overflow: "hidden",
            transform: `scale(${(kb.scale + punch.scaleBoost * 0.45).toFixed(4)}) translate(${(kb.tx + punch.shakeX * 0.5).toFixed(2)}px, ${(kb.ty + punch.shakeY * 0.5).toFixed(2)}px)`,
            transformOrigin: isVertical ? `${Math.round(safeCenterX)}px ${Math.round(safeCenterY)}px` : "center center",
          }}
        >
          <SafeBackdropImg
            src={resolveAssetUrl(shot.location_image_src)}
            alt={shot.location_id}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: isVertical ? "50% 44%" : "center",
            }}
          />
          <div
            style={{
              position: "absolute",
              inset: 0,
              background:
                "linear-gradient(180deg, rgba(16,22,20,0.34) 0%, rgba(16,22,20,0.12) 45%, rgba(16,22,20,0.58) 100%)",
            }}
          />
        </div>
      ) : null}

      {/* Full-bleed offline d3-geo Vintage Atlas Map */}
      {shot.vintage_atlas ? (
        <VintageAtlasMap
          spec={shot.vintage_atlas}
          width={layout.canvasWidth}
          height={layout.canvasHeight}
          progress={shotProgress}
          frame={frame}
          fps={scene.fps}
          isVertical={isVertical}
          fontFamily={typo.displayStack}
          accentColor={brand.accent}
          uid={`${shot.shot_id}-va-${isVertical ? "v" : "h"}`}
        />
      ) : null}

      {/* Legacy Animated SVG Map */}
      {!shot.vintage_atlas && shot.map_overlay ? (
        <AnimatedSvgMap
          overlay={shot.map_overlay}
          progress={shotProgress}
          accentColor={brand.accent}
          fontFamily={typo.displayStack}
          isVertical={isVertical}
          uid={`${shot.shot_id}-${isVertical ? "v" : "h"}`}
        />
      ) : null}

      {/* Cutaway Headline / Scorecard editorial card with crisp pop-in spring */}
      {shot.cutaway_text ? (
        <div
          data-component="cutaway-card"
          style={{
            position: "absolute",
            left: isVertical ? 60 : 120,
            right: isVertical ? 160 : 120,
            top: isVertical ? 260 : 96,
            padding: isVertical ? "22px 26px" : "26px 42px",
            backgroundColor: "rgba(28, 37, 34, 0.92)",
            border: `4px solid ${brand.accent}`,
            boxShadow: "0 16px 42px rgba(0,0,0,0.58)",
            textAlign: "center",
            opacity: cutawayPop,
            transform: `scale(${cutawayScale.toFixed(4)})`,
            transformOrigin: "center center",
            zIndex: 18,
          }}
        >
          <div
            style={{
              fontFamily: typo.displayStack,
              fontSize: isVertical ? 40 : 48,
              fontWeight: 900,
              color: "#F5EAD4",
              letterSpacing: 1.5,
              lineHeight: 1.2,
              whiteSpace: "pre-line",
            }}
          >
            {shot.cutaway_text}
          </div>
        </div>
      ) : null}

      {/* Kinetic visual beat overlays (stamps, counters, headlines, callouts) */}
      {renderVisualBeatOverlays({
        beats: visualBeats,
        localMs,
        shotDurationMs,
        isVertical,
        accentColor: brand.accent,
        displayFont: typo.displayStack,
        bodyFont: typo.bodyStack,
        hasMapOverlay: Boolean(shot.map_overlay),
        hasCutaway: Boolean(shot.cutaway_text),
        dividerY: layout.dividerY,
      })}

      {/* Character layer with 9:16-aware focal transform origin & punch-zoom */}
      <div
        data-layer="character-stage"
        style={{
          position: "absolute",
          inset: 0,
          transform: `translate(${stageTx}px, ${stageTy}px) scale(${effectiveStageScale})`,
          transformOrigin: `${Math.round(stageOriginX)}px ${Math.round(stageOriginY)}px`,
          zIndex: 12,
        }}
      >
        {layout.placements.map((placement) => {
          const character = shot.characters.find((c) => c.character_id === placement.character_id);
          if (!character) return null;
          // Use Rhubarb cues strictly when character.is_speaking is true
          const mouthShape = character.is_speaking
            ? getMouthShapeAtMs(lipsyncByCharacter?.[character.character_id], Math.max(0, quantizedTimeMs))
            : "X";
          return (
            <div
              key={`${shot.shot_id}-${character.character_id}`}
              style={{
                position: "absolute",
                left: placement.x,
                top: placement.y,
                width: placement.width,
                height: placement.height,
                zIndex: placement.zIndex,
                overflow: placement.panelClip ? "hidden" : "visible",
                transform: character.facing === "left" ? "scaleX(-1)" : undefined,
              }}
            >
              <HistoryPuppetSvg
                character={character}
                frame={animFrame}
                fps={scene.fps}
                mouthShape={mouthShape}
              />
            </div>
          );
        })}
      </div>

      {layout.dividerY !== null && (
        <div
          style={{
            position: "absolute",
            left: layout.safeZone.x,
            width: layout.safeZone.width,
            top: layout.dividerY - 3,
            height: 6,
            backgroundColor: brand.primary,
            zIndex: 20,
          }}
        />
      )}
    </div>
  );
}

export const parchmentDoodleAtlasStylePack: StylePackDefinition = {
  id: "parchment_doodle_atlas",
  displayName: "Parchment Doodle Atlas (Chunky Puppets & Animated SVG Maps)",
  renderShot: renderParchmentDoodleAtlasShot,
};
