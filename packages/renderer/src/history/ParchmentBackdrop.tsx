import type { ReactNode } from "react";
import { quantizeAnimFrame } from "../engine/motion.js";
import { VintageAtlasMap } from "../maps/VintageAtlasMap.js";
import type { VintageAtlasMapSpec } from "../maps/schema.js";
import { generateParchmentGrainSpec } from "./motion.js";
import type {
  HistoryBackdropPreset,
  HistoryOcclusionProp,
  HistoryVehicleRig,
} from "./schema.js";
import { HISTORY_PALETTE } from "./theme.js";

function sanitizeUid(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "");
}

/**
 * 3-Plane Plane 1 — Hand-inked archival paper & 2D room backdrop (zero solid voids).
 * Uses deterministic seeded parchment grain fibers and sepia-ink architectural lines.
 */
export function ParchmentBackdrop(props: {
  preset: HistoryBackdropPreset;
  width: number;
  height: number;
  frame: number;
  fps: number;
  seed: string;
  uid?: string;
  wallMapSpec?: VintageAtlasMapSpec;
  shotProgress?: number;
}): ReactNode {
  const { preset, width, height, frame, fps, seed, wallMapSpec } = props;
  const uid = sanitizeUid(props.uid ?? `hist-bg-${preset}`);
  const isVertical = height > width;
  const grain = generateParchmentGrainSpec(`paper:${seed}:${preset}`, 44);
  const animF = quantizeAnimFrame(frame, fps, 12);
  const cloudDrift = ((animF * 1.4) % (width + 260)) - 130;
  const boardX = Math.round(width * 0.14);
  const boardY = Math.round(height * 0.18);
  const boardW = Math.round(width * 0.72);
  const boardH = Math.round(height * (isVertical ? 0.24 : 0.34));
  const boardPad = 14;

  const paletteByPreset: Record<
    HistoryBackdropPreset,
    { wallTop: string; wallBot: string; floor: string; wainscot: string }
  > = {
    parchment_stage: {
      wallTop: "#F6EFE2",
      wallBot: "#E5D3B3",
      floor: "#CBB48C",
      wainscot: "#B89E74",
    },
    war_room: {
      wallTop: "#EFE2C8",
      wallBot: "#D9C39D",
      floor: "#6A543E",
      wainscot: "#7D644B",
    },
    battleship_bridge: {
      wallTop: "#A7BDB8",
      wallBot: "#7D9692",
      floor: "#4E5B59",
      wainscot: "#3A4745",
    },
    parliament_hall: {
      wallTop: "#F2E5CD",
      wallBot: "#DEC9A4",
      floor: "#7A3B36",
      wainscot: "#876342",
    },
    tavern: {
      wallTop: "#E7CEAB",
      wallBot: "#C9A57B",
      floor: "#5C402B",
      wainscot: "#725034",
    },
    archival_desk: {
      wallTop: "#F5EAD4",
      wallBot: "#E2D0AF",
      floor: "#B79A70",
      wainscot: "#9A7D56",
    },
  };

  const p = paletteByPreset[preset];
  const floorY = isVertical ? Math.round(height * 0.67) : Math.round(height * 0.74);
  const wainscotY = floorY - Math.round(height * 0.14);

  return (
    <div
      data-component="parchment-backdrop"
      data-backdrop-preset={preset}
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        overflow: "hidden",
      }}
    >
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid slice"
        style={{ display: "block" }}
      >
        <defs>
          <linearGradient id={`${uid}-wall`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={p.wallTop} />
            <stop offset="100%" stopColor={p.wallBot} />
          </linearGradient>
          <radialGradient id={`${uid}-vig`} cx="50%" cy="46%" r="72%">
            <stop offset="56%" stopColor={HISTORY_PALETTE.sepiaInk} stopOpacity="0" />
            <stop offset="100%" stopColor={HISTORY_PALETTE.sepiaInk} stopOpacity="0.28" />
          </radialGradient>
        </defs>

        {/* Base paper/wall */}
        <rect x={0} y={0} width={width} height={height} fill={`url(#${uid}-wall)`} />

        {/* Subtle hand-ruled drafting grid for archival feel */}
        <g stroke={HISTORY_PALETTE.sepiaInk} strokeOpacity={0.06} strokeWidth={1.2}>
          {Array.from({ length: Math.ceil(width / 120) + 1 }, (_, i) => (
            <line key={`vg-${i}`} x1={i * 120} y1={0} x2={i * 120} y2={height} />
          ))}
          {Array.from({ length: Math.ceil(height / 120) + 1 }, (_, i) => (
            <line key={`hg-${i}`} x1={0} y1={i * 120} x2={width} y2={i * 120} />
          ))}
        </g>

        {/* Preset-specific 2D inked architecture */}
        {preset === "war_room" ? (
          <g stroke={HISTORY_PALETTE.sepiaInk} strokeWidth={4} strokeLinejoin="round">
            {/* Wainscoting & floor */}
            <rect x={0} y={wainscotY} width={width} height={floorY - wainscotY} fill={p.wainscot} fillOpacity={0.42} />
            <rect x={0} y={floorY} width={width} height={height - floorY} fill={p.floor} />
            {/* Framed wall briefing board (real d3-geo VintageAtlasMap composited inside — ZERO fake SVG continent blobs!) */}
            <rect
              data-slot="war-room-wall-board"
              x={boardX}
              y={boardY}
              width={boardW}
              height={boardH}
              rx={8}
              fill="#D8C6A8"
              strokeWidth={6}
            />
            <rect
              x={boardX + boardPad}
              y={boardY + boardPad}
              width={boardW - boardPad * 2}
              height={boardH - boardPad * 2}
              fill={wallMapSpec ? "#516A6C" : "#C9B48E"}
              strokeWidth={2.5}
            />
            {/* Brass corner pins on wall board */}
            <circle cx={boardX + 24} cy={boardY + 24} r={6} fill={HISTORY_PALETTE.brassGold} strokeWidth={2.5} />
            <circle cx={boardX + boardW - 24} cy={boardY + 24} r={6} fill={HISTORY_PALETTE.brassGold} strokeWidth={2.5} />
            <circle cx={boardX + 24} cy={boardY + boardH - 24} r={6} fill={HISTORY_PALETTE.brassGold} strokeWidth={2.5} />
            <circle cx={boardX + boardW - 24} cy={boardY + boardH - 24} r={6} fill={HISTORY_PALETTE.brassGold} strokeWidth={2.5} />
            {/* Hanging lamp silhouettes */}
            <line x1={width * 0.3} y1={0} x2={width * 0.3} y2={height * 0.1} strokeWidth={4} />
            <polygon points={`${width * 0.3 - 34},${height * 0.12} ${width * 0.3 + 34},${height * 0.12} ${width * 0.3 + 12},${height * 0.085} ${width * 0.3 - 12},${height * 0.085}`} fill={HISTORY_PALETTE.brassGold} strokeWidth={3.5} />
            <line x1={width * 0.7} y1={0} x2={width * 0.7} y2={height * 0.1} strokeWidth={4} />
            <polygon points={`${width * 0.7 - 34},${height * 0.12} ${width * 0.7 + 34},${height * 0.12} ${width * 0.7 + 12},${height * 0.085} ${width * 0.7 - 12},${height * 0.085}`} fill={HISTORY_PALETTE.brassGold} strokeWidth={3.5} />
          </g>
        ) : preset === "battleship_bridge" ? (
          <g stroke={HISTORY_PALETTE.sepiaInk} strokeWidth={4} strokeLinejoin="round">
            {/* Sea horizon through bridge windows */}
            <rect x={0} y={Math.round(height * 0.42)} width={width} height={floorY - Math.round(height * 0.42)} fill="#4E6D6E" stroke="none" />
            {/* Drifting stylized ink clouds */}
            <g transform={`translate(${cloudDrift.toFixed(1)}, ${Math.round(height * 0.18)})`} opacity={0.7}>
              <path d="M 0 0 Q 28 -28 66 -12 Q 98 -32 132 -6 Q 158 -2 152 16 L -12 16 Z" fill={HISTORY_PALETTE.parchmentIvory} strokeWidth={3} />
            </g>
            {/* Wave lines */}
            <path d={`M 0 ${height * 0.50} Q ${width * 0.25} ${height * 0.48} ${width * 0.5} ${height * 0.50} T ${width} ${height * 0.50}`} fill="none" stroke={HISTORY_PALETTE.agedParchment} strokeWidth={2.5} strokeOpacity={0.5} />
            {/* Window mullions */}
            <rect x={0} y={0} width={width} height={Math.round(height * 0.1)} fill={p.wainscot} />
            <rect x={0} y={Math.round(height * 0.56)} width={width} height={height - Math.round(height * 0.56)} fill={p.floor} />
            {[0.25, 0.5, 0.75].map((pct) => (
              <rect key={`mul-${pct}`} x={Math.round(width * pct) - 10} y={0} width={20} height={Math.round(height * 0.58)} fill={p.wainscot} />
            ))}
            {/* Brass rivets */}
            {[0.12, 0.37, 0.62, 0.87].map((pct) => (
              <circle key={`rv-${pct}`} cx={Math.round(width * pct)} cy={Math.round(height * 0.59)} r={5} fill={HISTORY_PALETTE.brassGold} strokeWidth={2} />
            ))}
          </g>
        ) : preset === "parliament_hall" ? (
          <g stroke={HISTORY_PALETTE.sepiaInk} strokeWidth={4} strokeLinejoin="round">
            <rect x={0} y={floorY} width={width} height={height - floorY} fill={p.floor} />
            {/* Tall classical arches */}
            {[0.16, 0.4, 0.64, 0.84].map((pct) => {
              const ax = Math.round(width * pct);
              const aw = Math.round(width * 0.11);
              return (
                <g key={`arch-${pct}`}>
                  <path
                    d={`M ${ax - aw / 2} ${floorY} L ${ax - aw / 2} ${height * 0.28} A ${aw / 2} ${aw / 2} 0 0 1 ${ax + aw / 2} ${height * 0.28} L ${ax + aw / 2} ${floorY} Z`}
                    fill="#D5C09A"
                    strokeWidth={4}
                  />
                  <line x1={ax - aw / 2 - 12} y1={floorY} x2={ax - aw / 2 - 12} y2={height * 0.16} strokeWidth={5} />
                </g>
              );
            })}
            <rect x={0} y={wainscotY} width={width} height={floorY - wainscotY} fill={p.wainscot} fillOpacity={0.5} />
          </g>
        ) : preset === "tavern" ? (
          <g stroke={HISTORY_PALETTE.sepiaInk} strokeWidth={4} strokeLinejoin="round">
            <rect x={0} y={wainscotY} width={width} height={floorY - wainscotY} fill={p.wainscot} fillOpacity={0.62} />
            <rect x={0} y={floorY} width={width} height={height - floorY} fill={p.floor} />
            {/* Timber beams */}
            {[0.18, 0.5, 0.82].map((pct) => (
              <rect key={`beam-${pct}`} x={Math.round(width * pct) - 18} y={0} width={36} height={floorY} fill="#6E4E33" />
            ))}
            {/* Warm wall lantern glow */}
            <circle cx={width * 0.34} cy={height * 0.34} r={54} fill={HISTORY_PALETTE.brassGold} fillOpacity={0.22} stroke="none" />
            <circle cx={width * 0.66} cy={height * 0.34} r={54} fill={HISTORY_PALETTE.brassGold} fillOpacity={0.22} stroke="none" />
            <rect x={width * 0.34 - 14} y={height * 0.31} width={28} height={38} rx={5} fill={HISTORY_PALETTE.brassGold} strokeWidth={3.5} />
            <rect x={width * 0.66 - 14} y={height * 0.31} width={28} height={38} rx={5} fill={HISTORY_PALETTE.brassGold} strokeWidth={3.5} />
          </g>
        ) : preset === "archival_desk" ? (
          <g stroke={HISTORY_PALETTE.sepiaInk} strokeWidth={4} strokeLinejoin="round">
            <rect x={0} y={floorY} width={width} height={height - floorY} fill={p.floor} />
            {/* Decorative double-ruled folio frame */}
            <rect x={36} y={32} width={width - 72} height={height - 64} fill="none" strokeWidth={4} strokeOpacity={0.45} />
            <rect x={48} y={44} width={width - 96} height={height - 88} fill="none" strokeWidth={2} strokeOpacity={0.35} />
            {/* Corner brass flourishes */}
            <circle cx={48} cy={44} r={8} fill={HISTORY_PALETTE.brassGold} strokeWidth={2.5} />
            <circle cx={width - 48} cy={44} r={8} fill={HISTORY_PALETTE.brassGold} strokeWidth={2.5} />
            <circle cx={48} cy={height - 44} r={8} fill={HISTORY_PALETTE.brassGold} strokeWidth={2.5} />
            <circle cx={width - 48} cy={height - 44} r={8} fill={HISTORY_PALETTE.brassGold} strokeWidth={2.5} />
          </g>
        ) : (
          <g stroke={HISTORY_PALETTE.sepiaInk} strokeLinejoin="round">
            {/* Warm parchment_stage with horizon band & corner compass ticks */}
            <rect x={0} y={floorY} width={width} height={height - floorY} fill={p.floor} strokeWidth={4} />
            <ellipse cx={width * 0.5} cy={floorY + 2} rx={width * 0.44} ry={22} fill={HISTORY_PALETTE.brassGold} fillOpacity={0.18} stroke="none" />
            <rect x={28} y={28} width={width - 56} height={height - 56} fill="none" strokeWidth={3} strokeOpacity={0.28} />
          </g>
        )}

        {/* Deterministic archival parchment fibers & ink dust */}
        <g stroke={HISTORY_PALETTE.sepiaSoft} strokeLinecap="round" pointerEvents="none">
          {grain.fibers.map((f, idx) => (
            <line
              key={`fb-${idx}`}
              x1={(f.x1 * width).toFixed(1)}
              y1={(f.y1 * height).toFixed(1)}
              x2={(f.x2 * width).toFixed(1)}
              y2={(f.y2 * height).toFixed(1)}
              strokeOpacity={f.opacity}
              strokeWidth={f.strokeWidth}
            />
          ))}
        </g>
        <g fill={HISTORY_PALETTE.sepiaInk} pointerEvents="none">
          {grain.specks.map((s, idx) => (
            <circle
              key={`sp-${idx}`}
              cx={(s.cx * width).toFixed(1)}
              cy={(s.cy * height).toFixed(1)}
              r={s.r}
              opacity={s.opacity}
            />
          ))}
        </g>

        {/* Warm archival vignette */}
        <rect x={0} y={0} width={width} height={height} fill={`url(#${uid}-vig)`} pointerEvents="none" />
      </svg>

      {/* Embedded offline d3-geo VintageAtlasMap mounted cleanly inside war-room wall board */}
      {preset === "war_room" && wallMapSpec ? (
        <div
          data-layer="war-room-embedded-atlas"
          style={{
            position: "absolute",
            left: boardX + boardPad,
            top: boardY + boardPad,
            width: boardW - boardPad * 2,
            height: boardH - boardPad * 2,
            overflow: "hidden",
            border: `2.5px solid ${HISTORY_PALETTE.sepiaInk}`,
          }}
        >
          <VintageAtlasMap
            spec={wallMapSpec}
            width={boardW - boardPad * 2}
            height={boardH - boardPad * 2}
            progress={props.shotProgress ?? 0.5}
            frame={frame}
            fps={fps}
            isVertical={false}
            embedded
            uid={`${uid}-wall-atlas`}
          />
        </div>
      ) : null}
    </div>
  );
}

/**
 * 3-Plane Plane 3 — Foreground Occlusion Plate aligned to `waist_occlusion_y`
 * so Doodle-Chibi characters stand convincingly behind tables, ship railings, podiums, or counters.
 */
export function ForegroundOcclusionPlane(props: {
  prop: HistoryOcclusionProp;
  waistOcclusionY: number;
  width: number;
  height: number;
}): ReactNode {
  const { prop, width, height } = props;
  if (prop === "none") return null;
  const topY = Math.round(Math.min(0.92, Math.max(0.45, props.waistOcclusionY)) * height);
  const plateH = height - topY;
  const ink = HISTORY_PALETTE.sepiaInk;

  return (
    <div
      data-layer="foreground-occlusion"
      data-occlusion-prop={prop}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: topY,
        height: plateH,
        pointerEvents: "none",
        zIndex: 15,
      }}
    >
      <svg width={width} height={plateH} viewBox={`0 0 ${width} ${plateH}`} style={{ display: "block" }}>
        {prop === "map_table" ? (
          <g stroke={ink} strokeLinejoin="round">
            <rect x={-6} y={0} width={width + 12} height={36} fill="#8C6A47" strokeWidth={6} />
            <rect x={-6} y={36} width={width + 12} height={plateH} fill="#62462E" strokeWidth={6} />
            {/* Rolled parchment map & brass dividers sitting on foreground table */}
            <polygon
              points={`${width * 0.14},4 ${width * 0.42},4 ${width * 0.45},32 ${width * 0.11},32`}
              fill={HISTORY_PALETTE.agedParchment}
              strokeWidth={4}
            />
            <line x1={width * 0.18} y1={18} x2={width * 0.38} y2={18} stroke={HISTORY_PALETTE.crimsonAlert} strokeWidth={3} strokeDasharray="8 6" />
            <ellipse cx={width * 0.78} cy={18} rx={36} ry={10} fill={HISTORY_PALETTE.brassGold} strokeWidth={3.5} />
            <ellipse cx={width * 0.78} cy={15} rx={22} ry={5} fill={HISTORY_PALETTE.parchmentIvory} strokeWidth={2} />
          </g>
        ) : prop === "ship_railing" ? (
          <g stroke={ink} strokeLinejoin="round">
            <rect x={-6} y={0} width={width + 12} height={24} fill="#8C6A47" strokeWidth={6} />
            {Array.from({ length: 10 }, (_, i) => (
              <rect
                key={`bal-${i}`}
                x={Math.round((width / 9) * i) - 10}
                y={24}
                width={20}
                height={plateH}
                fill="#62462E"
                strokeWidth={4}
              />
            ))}
            <rect x={-6} y={plateH * 0.48} width={width + 12} height={plateH * 0.54} fill="#364240" strokeWidth={6} />
          </g>
        ) : prop === "podium" ? (
          <g stroke={ink} strokeLinejoin="round">
            <polygon
              points={`${width * 0.34},0 ${width * 0.66},0 ${width * 0.62},${plateH} ${width * 0.38},${plateH}`}
              fill="#7A5638"
              strokeWidth={6}
            />
            <rect x={width * 0.31} y={0} width={width * 0.38} height={26} rx={4} fill="#9A704B" strokeWidth={5} />
            <circle cx={width * 0.5} cy={Math.min(92, plateH * 0.42)} r={24} fill={HISTORY_PALETTE.brassGold} strokeWidth={4} />
          </g>
        ) : (
          <g stroke={ink} strokeLinejoin="round">
            <rect x={-6} y={0} width={width + 12} height={30} fill="#9A724B" strokeWidth={6} />
            <rect x={-6} y={30} width={width + 12} height={plateH} fill="#5C412B" strokeWidth={6} />
          </g>
        )}
      </svg>
    </div>
  );
}

/**
 * Modular Multi-Part Vehicle Rig (Doc #1): rotating turrets, smokestack puffs,
 * spinning propellers, fluttering flags, and recoiling cannons quantized to 12 fps.
 */
export function ModularVehicleRig(props: {
  rig: HistoryVehicleRig;
  width: number;
  height: number;
  frame: number;
  fps: number;
  index?: number;
}): ReactNode {
  const { rig, width, height, frame, fps } = props;
  const animF = quantizeAnimFrame(frame, fps, 12);
  const step = Math.floor(animF / Math.max(1, Math.round(fps / 12)));
  const ink = HISTORY_PALETTE.sepiaInk;
  const hull = rig.hull_color ?? HISTORY_PALETTE.slateSurface;
  const flagCol = rig.flag_color ?? HISTORY_PALETTE.crimsonAlert;
  const left = Math.round(rig.x_pct * width);
  const top = Math.round(rig.y_pct * height);
  const flip = rig.facing === "left" ? -1 : 1;

  const bobY = Math.sin(step * 0.55) * (rig.kind === "biplane" ? 7 : 3);
  const turretDeg = rig.turret_sweep ? Math.sin(step * 0.25) * 14 : 0;
  const propScaleY = Math.abs(Math.cos(step * 1.4)) * 0.85 + 0.15;
  const flagWave = Math.sin(step * 0.8) * 6;
  const recoilAge = rig.recoil_at_frame !== undefined ? animF - rig.recoil_at_frame : -1;
  const recoilX = recoilAge >= 0 && recoilAge < 6 ? -18 * Math.exp(-recoilAge * 0.55) : 0;

  return (
    <div
      data-component="modular-vehicle-rig"
      data-vehicle-kind={rig.kind}
      style={{
        position: "absolute",
        left,
        top,
        transform: `translate(-50%, -50%) translateY(${bobY.toFixed(1)}px) scale(${rig.scale}) scaleX(${flip})`,
        pointerEvents: "none",
        zIndex: 9,
      }}
    >
      {rig.kind === "battleship" ? (
        <svg width={320} height={150} viewBox="-160 -95 320 150" style={{ overflow: "visible" }}>
          {/* Animated smokestack puffs */}
          {rig.smoke_puffs
            ? [0, 1, 2].map((pIdx) => {
                const cycle = ((step + pIdx * 4) % 12) / 12;
                const px = -18 - cycle * 64;
                const py = -54 - cycle * 36;
                const pr = 9 + cycle * 14;
                return (
                  <circle
                    key={`sm-${pIdx}`}
                    cx={px}
                    cy={py}
                    r={pr}
                    fill={HISTORY_PALETTE.parchmentIvory}
                    fillOpacity={(1 - cycle) * 0.72}
                    stroke={ink}
                    strokeWidth={2.2}
                    strokeOpacity={(1 - cycle) * 0.65}
                  />
                );
              })
            : null}
          {/* Hull */}
          <path d="M -135 2 L 135 2 L 106 36 L -116 36 Z" fill={hull} stroke={ink} strokeWidth={5} strokeLinejoin="round" />
          <rect x={-112} y={24} width={218} height={12} fill={HISTORY_PALETTE.crimsonAlert} stroke={ink} strokeWidth={3} />
          {/* Bridge & funnels */}
          <rect x={-64} y={-28} width={68} height={30} rx={3} fill="#5E7574" stroke={ink} strokeWidth={4} />
          <rect x={-26} y={-52} width={18} height={26} fill={HISTORY_PALETTE.brassGold} stroke={ink} strokeWidth={3.5} />
          <rect x={2} y={-48} width={16} height={22} fill={HISTORY_PALETTE.brassGold} stroke={ink} strokeWidth={3.5} />
          {/* Fluttering stern flag */}
          <line x1={-106} y1={-40} x2={-106} y2={2} stroke={ink} strokeWidth={4} />
          <path
            d={`M -106 -40 Q -124 ${-40 + flagWave} -144 -34 L -144 -16 Q -124 ${-20 + flagWave} -106 -18 Z`}
            fill={flagCol}
            stroke={ink}
            strokeWidth={3}
          />
          {/* Rotating bow turret */}
          <g transform="translate(56, -8)">
            <g transform={`rotate(${turretDeg.toFixed(1)})`}>
              <rect x={0} y={-5} width={48} height={9} rx={3} fill="#3A4745" stroke={ink} strokeWidth={3.5} />
            </g>
            <path d="M -16 8 Q -14 -14 14 -14 L 18 8 Z" fill="#5E7574" stroke={ink} strokeWidth={4} />
          </g>
        </svg>
      ) : rig.kind === "biplane" ? (
        <svg width={240} height={110} viewBox="-120 -55 240 110" style={{ overflow: "visible" }}>
          <path d="M -88 -12 L 58 -10 Q 76 -4 72 10 L -88 12 Z" fill={hull} stroke={ink} strokeWidth={4.5} strokeLinejoin="round" />
          <polygon points="-92,-12 -72,-38 -56,-12" fill={flagCol} stroke={ink} strokeWidth={4} strokeLinejoin="round" />
          <rect x={-16} y={-28} width={66} height={12} rx={4} fill={HISTORY_PALETTE.agedParchment} stroke={ink} strokeWidth={4} />
          <rect x={-12} y={8} width={58} height={10} rx={4} fill={HISTORY_PALETTE.agedParchment} stroke={ink} strokeWidth={4} />
          <line x1={-4} y1={-16} x2={-4} y2={8} stroke={ink} strokeWidth={3.5} />
          <line x1={38} y1={-16} x2={38} y2={8} stroke={ink} strokeWidth={3.5} />
          {/* Spinning propeller */}
          <g transform={`translate(76, 0) scale(1, ${propScaleY.toFixed(2)})`}>
            <rect x={-4} y={-34} width={8} height={68} rx={4} fill={HISTORY_PALETTE.brassGold} stroke={ink} strokeWidth={3} />
          </g>
          <circle cx={75} cy={0} r={7} fill={HISTORY_PALETTE.crimsonAlert} stroke={ink} strokeWidth={3} />
        </svg>
      ) : (
        <svg width={220} height={120} viewBox="-110 -60 220 120" style={{ overflow: "visible" }}>
          {/* Muzzle flash puff */}
          {recoilAge >= 0 && recoilAge < 4 ? (
            <polygon
              points="78,-14 114,-28 100,-2 122,12 84,8 78,-14"
              fill={HISTORY_PALETTE.brassGold}
              stroke={ink}
              strokeWidth={3}
            />
          ) : null}
          {/* Recoiling barrel */}
          <g transform={`translate(${recoilX.toFixed(1)}, 0) rotate(-10)`}>
            <path d="M -52 -16 L 66 -11 L 66 9 L -52 16 Z" fill="#3A4745" stroke={ink} strokeWidth={4.5} strokeLinejoin="round" />
            <circle cx={-54} cy={0} r={10} fill="#3A4745" stroke={ink} strokeWidth={4} />
          </g>
          {/* Wooden carriage & spoked wheel */}
          <polygon points="-66,34 26,34 10,8 -48,14" fill="#7A5638" stroke={ink} strokeWidth={4.5} strokeLinejoin="round" />
          <circle cx={-6} cy={30} r={26} fill="#9A704B" stroke={ink} strokeWidth={5} />
          <circle cx={-6} cy={30} r={17} fill="none" stroke={ink} strokeWidth={3} />
          <circle cx={-6} cy={30} r={6} fill={HISTORY_PALETTE.brassGold} stroke={ink} strokeWidth={2.5} />
        </svg>
      )}
    </div>
  );
}
