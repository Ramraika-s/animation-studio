import { geoGraticule10, geoPath } from "d3-geo";
import type { ReactNode } from "react";
import { Internals, interpolate, spring } from "remotion";
import { SHORTS_SAFE_ZONE } from "../engine/layout.js";
import { quantizeAnimFrame } from "../engine/motion.js";
import {
  buildSvgPath,
  buildTaperedArrowPolygon,
  computePolylineLength,
  computeUnitPopScale,
  createAtlasProjection,
  getMergedAllianceGeometry,
  getWorldCountriesCollection,
  interpolateAtlasView,
  matchCountryFeature,
  pointAndAngleAtFraction,
  projectRoutePoints,
  resolveAtlasLabels,
  slicePolylineToFraction,
  type AtlasBox,
  type AtlasLabelCandidate,
} from "./geo.js";
import type {
  AtlasPin,
  AtlasRoute,
  AtlasTerritoryHighlight,
  AtlasUnitToken,
  VintageAtlasMapSpec,
} from "./schema.js";

export interface VintageAtlasMapProps {
  spec: VintageAtlasMapSpec;
  width: number;
  height: number;
  progress?: number;
  frame?: number;
  fps?: number;
  isVertical?: boolean;
  fontFamily?: string;
  accentColor?: string;
  uid?: string;
  /** When true, omits outer HUD badges & compass so the map embeds cleanly inside a war-room wall board. */
  embedded?: boolean;
}

const PARCHMENT_LAND = "#EFE4CC";
const PARCHMENT_LAND_ALT = "#E8DABF";
const OCEAN_INNER = "#8EA8A3";
const OCEAN_MID = "#718C8A";
const OCEAN_EDGE = "#516A6C";
const SEPIA_INK = "#1C1815";
const BADGE_BG = "#1C2522";
const BADGE_TEXT = "#F5EAD4";

function getTerritoryFillRef(t: AtlasTerritoryHighlight, uid: string): string {
  if (t.fill_pattern === "solid") return t.color;
  return `url(#${uid}-pat-${t.id.replace(/[^a-zA-Z0-9_-]/g, "")})`;
}

function renderTerritoryPattern(t: AtlasTerritoryHighlight, uid: string): ReactNode {
  if (t.fill_pattern === "solid") return null;
  const patId = `${uid}-pat-${t.id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const c1 = t.color;
  const c2 = t.secondary_color ?? "#F5EAD4";
  const c3 = t.tertiary_color ?? "#1D3557";

  if (t.fill_pattern === "diagonal_hatch") {
    return (
      <pattern key={patId} id={patId} width={16} height={16} patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
        <rect width={16} height={16} fill={c1} fillOpacity={0.35} />
        <line x1={0} y1={0} x2={0} y2={16} stroke={c2} strokeWidth={5} strokeOpacity={0.85} />
      </pattern>
    );
  }
  if (t.fill_pattern === "crosshatch") {
    return (
      <pattern key={patId} id={patId} width={16} height={16} patternUnits="userSpaceOnUse">
        <rect width={16} height={16} fill={c1} fillOpacity={0.3} />
        <line x1={0} y1={0} x2={16} y2={16} stroke={c2} strokeWidth={2.5} strokeOpacity={0.75} />
        <line x1={16} y1={0} x2={0} y2={16} stroke={c2} strokeWidth={2.5} strokeOpacity={0.75} />
      </pattern>
    );
  }
  if (t.fill_pattern === "flag_stripes") {
    return (
      <pattern
        key={patId}
        id={patId}
        width={1}
        height={1}
        patternContentUnits="objectBoundingBox"
      >
        <rect x={0} y={0} width={1} height={0.34} fill={c2} />
        <rect x={0} y={0.33} width={1} height={0.34} fill={c3} />
        <rect x={0} y={0.66} width={1} height={0.34} fill={c1} />
      </pattern>
    );
  }
  // rising_sun single centered crisp emblem per territory
  return (
    <pattern
      key={patId}
      id={patId}
      width={1}
      height={1}
      patternContentUnits="objectBoundingBox"
    >
      <rect width={1} height={1} fill={c2} />
      <circle cx={0.5} cy={0.5} r={0.28} fill={c1} />
    </pattern>
  );
}

function renderRouteMarker(mode: AtlasRoute["mode"], color: string): ReactNode {
  if (mode === "naval") {
    return (
      <g>
        <path
          d="M -11 3 L 10 3 L 14 -2 L -8 -2 Z"
          fill={color}
          stroke={SEPIA_INK}
          strokeWidth={1.8}
          strokeLinejoin="round"
        />
        <polygon
          points="-3,-2 -3,-13 7,-4"
          fill="#F5EAD4"
          stroke={SEPIA_INK}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      </g>
    );
  }
  if (mode === "air") {
    return (
      <polygon
        points="11,0 -8,-7 -4,0 -8,7"
        fill={color}
        stroke={SEPIA_INK}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
    );
  }
  return (
    <g>
      <circle cx={0} cy={0} r={8} fill={color} stroke={SEPIA_INK} strokeWidth={2} />
      <polygon points="-3,-4 5,0 -3,4" fill="#F5EAD4" />
    </g>
  );
}

function renderUnitTokenGlyph(token: AtlasUnitToken, scale: number): ReactNode {
  const flip = token.facing === "left" ? -1 : 1;
  const s = scale * token.scale;
  return (
    <g transform={`scale(${(s * flip).toFixed(3)}, ${s.toFixed(3)})`}>
      {token.kind === "battleship" ? (
        <g>
          <path d="M -28 2 L 28 2 L 20 12 L -22 12 Z" fill="#263330" stroke={SEPIA_INK} strokeWidth={2.8} strokeLinejoin="round" />
          <rect x={-12} y={-8} width={16} height={10} fill="#5E7574" stroke={SEPIA_INK} strokeWidth={2.4} />
          <rect x={-6} y={-16} width={5} height={8} fill={token.color} stroke={SEPIA_INK} strokeWidth={2} />
          <rect x={2} y={-14} width={4} height={6} fill={token.color} stroke={SEPIA_INK} strokeWidth={2} />
          <line x1={12} y1={-3} x2={24} y2={-6} stroke={SEPIA_INK} strokeWidth={2.6} strokeLinecap="round" />
          <circle cx={-10} cy={-22} r={4} fill="#F6EFE2" fillOpacity={0.85} stroke={SEPIA_INK} strokeWidth={1.4} />
        </g>
      ) : token.kind === "trawler" ? (
        <g>
          <path d="M -18 2 L 18 2 L 12 10 L -14 10 Z" fill="#8C6A47" stroke={SEPIA_INK} strokeWidth={2.5} strokeLinejoin="round" />
          <rect x={-6} y={-6} width={10} height={8} fill="#F5EAD4" stroke={SEPIA_INK} strokeWidth={2.2} />
          <line x1={7} y1={-15} x2={7} y2={2} stroke={SEPIA_INK} strokeWidth={2.5} />
          <polygon points="7,-15 18,-6 7,-4" fill={token.color} stroke={SEPIA_INK} strokeWidth={1.8} />
        </g>
      ) : token.kind === "fleet_flag" ? (
        <g>
          <line x1={-8} y1={-28} x2={-8} y2={10} stroke={SEPIA_INK} strokeWidth={3.5} strokeLinecap="round" />
          <path d="M -8 -26 L 18 -20 L 12 -12 L 18 -4 L -8 -8 Z" fill={token.color} stroke={SEPIA_INK} strokeWidth={2.6} strokeLinejoin="round" />
        </g>
      ) : token.kind === "cannon_battery" ? (
        <g>
          <circle cx={0} cy={4} r={11} fill="#6A543E" stroke={SEPIA_INK} strokeWidth={2.6} />
          <rect x={-4} y={-10} width={22} height={8} rx={2} fill="#3A4745" stroke={SEPIA_INK} strokeWidth={2.4} transform="rotate(-18)" />
        </g>
      ) : (
        <g>
          <rect x={-18} y={-10} width={36} height={20} rx={3} fill={token.color} stroke={SEPIA_INK} strokeWidth={2.6} />
          <line x1={-18} y1={-10} x2={18} y2={10} stroke={SEPIA_INK} strokeWidth={2.4} />
          <line x1={18} y1={-10} x2={-18} y2={10} stroke={SEPIA_INK} strokeWidth={2.4} />
        </g>
      )}
    </g>
  );
}

function renderPinGlyph(pin: AtlasPin, scale: number): ReactNode {
  if (pin.kind === "battle") {
    return (
      <g transform={`scale(${scale.toFixed(3)})`}>
        <polygon
          points="0,-16 4,-5 15,-6 6,2 10,13 0,6 -10,13 -6,2 -15,-6 -4,-5"
          fill="#B83B3B"
          stroke={SEPIA_INK}
          strokeWidth={2.2}
          strokeLinejoin="round"
        />
        <circle cx={0} cy={0} r={3.5} fill="#F5EAD4" />
      </g>
    );
  }
  if (pin.kind === "port") {
    return (
      <g transform={`scale(${scale.toFixed(3)})`}>
        <circle cx={0} cy={0} r={11} fill={pin.color} stroke={SEPIA_INK} strokeWidth={2.6} />
        <rect x={-4} y={-4} width={8} height={8} fill={SEPIA_INK} transform="rotate(45)" />
      </g>
    );
  }
  if (pin.kind === "event") {
    return (
      <g transform={`scale(${scale.toFixed(3)})`}>
        <polygon
          points="0,-13 11,0 0,13 -11,0"
          fill={pin.color}
          stroke={SEPIA_INK}
          strokeWidth={2.6}
          strokeLinejoin="round"
        />
        <circle cx={0} cy={0} r={3.5} fill={SEPIA_INK} />
      </g>
    );
  }
  return (
    <g transform={`scale(${scale.toFixed(3)})`}>
      <circle cx={0} cy={0} r={10} fill={pin.color} stroke={SEPIA_INK} strokeWidth={2.8} />
      <circle cx={0} cy={0} r={3.8} fill={SEPIA_INK} />
    </g>
  );
}

/**
 * 100% offline, deterministic `d3-geo` Living Vintage Atlas Map Engine for Remotion.
 * Supports:
 * - Animated country fills (solid, hatch, crosshatch, flag stripes, rising sun) + pulse
 * - Seamless merged alliance/empire outer borders (`topojson.merge`)
 * - Progressive territory expansion / frontline sweeps
 * - Bold curved tapered tactical invasion/fleet arrows (`d3.geoContains`-validated)
 * - Popping `12 fps` map unit tokens, impact bursts, and crosshair lock-on reticles
 * - Optional subtle `2.5D` perspective table tilt with un-tilted HUD inside safe margins
 * Zero network fetches, zero `Math.random()`, zero CSS transitions.
 */
export function VintageAtlasMap(props: VintageAtlasMapProps): ReactNode {
  const {
    spec,
    width,
    height,
    accentColor = "#E8B86D",
    fontFamily = "Cinzel, serif",
    embedded = false,
  } = props;
  const isVertical = props.isVertical ?? height > width;
  const uid = (props.uid ?? "vintage-atlas").replace(/[^a-zA-Z0-9_-]/g, "");

  const videoConfig = Internals.useUnsafeVideoConfig();
  const fps = props.fps ?? videoConfig?.fps ?? 24;
  const durationInFrames = Math.max(1, videoConfig?.durationInFrames ?? 120);
  const currentFrame =
    props.frame !== undefined
      ? props.frame
      : props.progress !== undefined
        ? Math.round(Math.min(1, Math.max(0, props.progress)) * Math.max(1, durationInFrames - 1))
        : 0;
  const animFrame = quantizeAnimFrame(currentFrame, fps, 12);

  const progress =
    props.progress !== undefined
      ? Math.min(1, Math.max(0, props.progress))
      : interpolate(currentFrame, [0, Math.max(1, durationInFrames - 1)], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });

  const activeView = interpolateAtlasView(spec.from_view, spec.to_view, progress);
  const projection = createAtlasProjection({
    projection: spec.projection,
    width,
    height,
    view: activeView,
    isVertical,
  });
  const pathGen = geoPath(projection);
  const countries = getWorldCountriesCollection();
  const graticulePath = spec.show_graticule ? pathGen(geoGraticule10()) ?? "" : "";
  const spherePath = pathGen({ type: "Sphere" }) ?? "";

  // Explicit non-zooming HUD safe-zone insets (>= 5.5% on 16:9; YouTube Shorts safe zone on 9:16)
  const hudInsetX = isVertical ? SHORTS_SAFE_ZONE.left + 16 : Math.round(width * 0.055);
  const hudRight = isVertical ? SHORTS_SAFE_ZONE.right + 16 : Math.round(width * 0.055);
  const hudTop = isVertical ? SHORTS_SAFE_ZONE.top + 48 : Math.round(height * 0.055);
  const hudBottom = isVertical ? SHORTS_SAFE_ZONE.bottom + 32 : Math.round(height * 0.055);
  const compassSize = 116;
  const compassCenterX = hudInsetX + compassSize / 2;
  const compassCenterY = height - hudBottom - compassSize / 2;

  const projectedPins: Array<{
    pin: AtlasPin;
    x: number;
    y: number;
    scale: number;
    visible: boolean;
  }> = [];
  const labelCandidates: AtlasLabelCandidate[] = [];
  const labelFontSize = isVertical ? 22 : 20;

  if (!embedded) {
    for (const pin of spec.pins) {
      const pt = projection(pin.coordinates);
      if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
      const appearFrame = Math.round(pin.appear_at_progress * Math.max(1, durationInFrames - 1));
      const localProgress =
        pin.appear_at_progress >= 1
          ? progress >= 1
            ? 1
            : 0
          : Math.max(0, (progress - pin.appear_at_progress) / Math.max(0.05, 1 - pin.appear_at_progress));
      const popScale =
        videoConfig && props.progress === undefined
          ? spring({
            frame: Math.max(0, currentFrame - appearFrame),
            fps,
            config: { damping: 12, stiffness: 170, mass: 0.7 },
          })
          : Math.min(1, localProgress * 4.2);

      const visible = progress >= pin.appear_at_progress - 0.001;
      const scale = visible ? Math.max(0, Math.min(1.25, popScale)) : 0;
      projectedPins.push({ pin, x: pt[0], y: pt[1], scale, visible });

      if (
        visible &&
        pt[0] >= -20 &&
        pt[0] <= width + 20 &&
        pt[1] >= -20 &&
        pt[1] <= height + 20
      ) {
        labelCandidates.push({
          id: `atlas-pin-${pin.id}`,
          anchorX: pt[0],
          anchorY: pt[1],
          text: pin.label,
          ...(pin.era_label ? { subtext: pin.era_label } : {}),
          color: pin.color,
          fontSize: labelFontSize,
        });
      }
    }
  } else {
    for (const pin of spec.pins) {
      const pt = projection(pin.coordinates);
      if (!pt || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
      projectedPins.push({ pin, x: pt[0], y: pt[1], scale: 0.78, visible: progress >= pin.appear_at_progress - 0.001 });
    }
  }

  const labelBounds = isVertical
    ? {
      minX: hudInsetX + 6,
      maxX: width - hudRight - 6,
      minY: hudTop + 132,
      maxY: height - hudBottom - 16,
    }
    : {
      minX: hudInsetX + 8,
      maxX: width - hudInsetX - 8,
      minY: hudTop + 76,
      maxY: height - hudBottom - 8,
    };

  const reservedBoxes: AtlasBox[] = projectedPins
    .filter((p) => p.visible)
    .map((p) => ({ x: p.x, y: p.y, width: 34, height: 34 }));
  if (spec.show_compass && !embedded) {
    reservedBoxes.push({
      x: compassCenterX,
      y: compassCenterY,
      width: compassSize + 12,
      height: compassSize + 12,
    });
  }

  const { placed: placedLabels } = embedded
    ? { placed: [] }
    : resolveAtlasLabels(labelCandidates, labelBounds, reservedBoxes);

  // Compute frontline sweep clip bounds deterministically from matching countries' path bounding boxes
  const frontlineElements = (spec.frontline_sweeps ?? []).map((sweep) => {
    const matchedFeats = countries.features.filter((f) =>
      sweep.match_countries.some((mk) => matchCountryFeature(f, mk)),
    );
    const sweepFrac = interpolate(
      progress,
      [sweep.start_progress, Math.max(sweep.start_progress + 0.01, sweep.end_progress)],
      [0, 1],
      { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
    );
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const paths: string[] = [];
    for (const f of matchedFeats) {
      const d = pathGen(f);
      if (d) paths.push(d);
      const b = pathGen.bounds(f);
      if (Number.isFinite(b[0][0])) minX = Math.min(minX, b[0][0]);
      if (Number.isFinite(b[0][1])) minY = Math.min(minY, b[0][1]);
      if (Number.isFinite(b[1][0])) maxX = Math.max(maxX, b[1][0]);
      if (Number.isFinite(b[1][1])) maxY = Math.max(maxY, b[1][1]);
    }
    const bw = Math.max(1, Number.isFinite(maxX - minX) ? maxX - minX : width);
    const bh = Math.max(1, Number.isFinite(maxY - minY) ? maxY - minY : height);
    const originPt = sweep.origin ? projection(sweep.origin) : null;
    return {
      sweep,
      sweepFrac,
      paths,
      minX: Number.isFinite(minX) ? minX : 0,
      minY: Number.isFinite(minY) ? minY : 0,
      bw,
      bh,
      originPt,
      clipId: `${uid}-fs-${sweep.id.replace(/[^a-zA-Z0-9_-]/g, "")}`,
    };
  });

  const tiltEnabled = Boolean(spec.perspective_tilt?.enabled && !embedded);
  const tiltDeg = tiltEnabled ? spec.perspective_tilt!.rotate_x_deg : 0;
  const perspPx = tiltEnabled ? spec.perspective_tilt!.perspective_px : 1200;
  const tiltScale = tiltEnabled ? spec.perspective_tilt!.scale_compensation : 1;

  return (
    <div
      data-component="vintage-atlas-map"
      data-projection={spec.projection}
      data-embedded={embedded ? "true" : "false"}
      style={{
        position: "relative",
        width,
        height,
        overflow: "hidden",
        backgroundColor: OCEAN_EDGE,
      }}
    >
      {/* Inner map plane (receives optional 2.5D perspective tilt; HUD stays strictly un-tilted!) */}
      <div
        data-layer="atlas-stage-25d"
        data-tilt-deg={tiltDeg}
        style={{
          position: "absolute",
          inset: 0,
          transform: tiltEnabled
            ? `perspective(${perspPx}px) rotateX(${tiltDeg}deg) scale(${tiltScale})`
            : undefined,
          transformOrigin: "center center",
        }}
      >
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          style={{ display: "block" }}
        >
          <defs>
            <radialGradient id={`${uid}-sea`} cx="50%" cy="46%" r="72%">
              <stop offset="0%" stopColor={OCEAN_INNER} />
              <stop offset="58%" stopColor={OCEAN_MID} />
              <stop offset="100%" stopColor={OCEAN_EDGE} />
            </radialGradient>
            <radialGradient id={`${uid}-parchment`} cx="50%" cy="50%" r="70%">
              <stop offset="0%" stopColor={PARCHMENT_LAND} />
              <stop offset="100%" stopColor={PARCHMENT_LAND_ALT} />
            </radialGradient>
            <radialGradient id={`${uid}-vignette`} cx="50%" cy="50%" r="68%">
              <stop offset="62%" stopColor="#1C1815" stopOpacity="0" />
              <stop offset="100%" stopColor="#1C1815" stopOpacity={spec.vignette} />
            </radialGradient>
            <clipPath id={`${uid}-sphere-clip`}>
              <path d={spherePath} />
            </clipPath>
            {spec.territories.map((t) => renderTerritoryPattern(t, uid))}
            {frontlineElements.map((fe) => {
              const { sweep, sweepFrac, paths, minX, minY, bw, bh, originPt, clipId } = fe;
              const shapeClip = (
                <clipPath key={`${clipId}-shape`} id={`${clipId}-shape`}>
                  {paths.map((pd, i) => (
                    <path key={`sc-${i}`} d={pd} />
                  ))}
                </clipPath>
              );
              if (sweep.direction === "radial") {
                const cx = originPt?.[0] ?? minX + bw / 2;
                const cy = originPt?.[1] ?? minY + bh / 2;
                const r = Math.hypot(bw, bh) * 0.65 * sweepFrac;
                return [
                  shapeClip,
                  <clipPath key={clipId} id={clipId}>
                    <circle cx={cx} cy={cy} r={Math.max(0, r)} />
                  </clipPath>,
                ];
              }
              if (sweep.direction === "east_to_west") {
                const w = bw * sweepFrac;
                return [
                  shapeClip,
                  <clipPath key={clipId} id={clipId}>
                    <rect x={minX + bw - w} y={minY} width={w} height={bh} />
                  </clipPath>,
                ];
              }
              if (sweep.direction === "north_to_south") {
                return [
                  shapeClip,
                  <clipPath key={clipId} id={clipId}>
                    <rect x={minX} y={minY} width={bw} height={bh * sweepFrac} />
                  </clipPath>,
                ];
              }
              if (sweep.direction === "south_to_north") {
                const h = bh * sweepFrac;
                return [
                  shapeClip,
                  <clipPath key={clipId} id={clipId}>
                    <rect x={minX} y={minY + bh - h} width={bw} height={h} />
                  </clipPath>,
                ];
              }
              return [
                shapeClip,
                <clipPath key={clipId} id={clipId}>
                  <rect x={minX} y={minY} width={bw * sweepFrac} height={bh} />
                </clipPath>,
              ];
            })}
          </defs>

          {/* Outer antique sea border */}
          <rect x={0} y={0} width={width} height={height} fill={`url(#${uid}-sea)`} />

          {/* Clipped map projection plane */}
          <g clipPath={`url(#${uid}-sphere-clip)`}>
            <path d={spherePath} fill={`url(#${uid}-sea)`} />

            {/* Subtle lat/lon graticule grid */}
            {spec.show_graticule && graticulePath ? (
              <path
                d={graticulePath}
                fill="none"
                stroke="#F5EAD4"
                strokeOpacity={0.22}
                strokeWidth={1.1}
              />
            ) : null}

            {/* Hand-inked Natural Earth countries w/ animated fills, flag/hatch patterns & pulse */}
            <g data-layer="atlas-countries">
              {countries.features.map((feat, idx) => {
                const d = pathGen(feat);
                if (!d) return null;
                const match = spec.territories.find((t) => matchCountryFeature(feat, t.match));
                if (!match) {
                  return (
                    <path
                      key={`c-${String(feat.id ?? idx)}`}
                      d={d}
                      fill={`url(#${uid}-parchment)`}
                      fillOpacity={0.96}
                      stroke={SEPIA_INK}
                      strokeWidth={1.2}
                      strokeLinejoin="round"
                    />
                  );
                }
                const startP = Number.isFinite(match.highlight_at_progress) ? match.highlight_at_progress : 0;
                const durP = Math.max(
                  0.01,
                  Number.isFinite(match.reveal_duration) ? match.reveal_duration : 0.12,
                );
                const revealFrac = interpolate(
                  progress,
                  [startP, startP + durP],
                  [0, 1],
                  { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
                );
                const pulseAmp = match.pulse && revealFrac > 0.2 ? Math.sin(progress * Math.PI * 6) * 0.14 : 0;
                const overlayOpacity = Math.max(0, Math.min(1, revealFrac * (match.opacity + 0.35 + pulseAmp)));
                return (
                  <g
                    key={`c-${String(feat.id ?? idx)}`}
                    data-territory-id={match.id}
                    data-fill-pattern={match.fill_pattern}
                  >
                    <path
                      d={d}
                      fill={`url(#${uid}-parchment)`}
                      fillOpacity={0.96}
                      stroke={SEPIA_INK}
                      strokeWidth={1.2}
                      strokeLinejoin="round"
                    />
                    {revealFrac > 0.01 ? (
                      <path
                        d={d}
                        fill={getTerritoryFillRef(match, uid)}
                        fillOpacity={overlayOpacity}
                        stroke={SEPIA_INK}
                        strokeWidth={2.2}
                        strokeLinejoin="round"
                      />
                    ) : null}
                  </g>
                );
              })}
            </g>

            {/* Animated Territory Expansion / Frontline Sweeps */}
            {frontlineElements.length > 0 ? (
              <g data-layer="atlas-frontline-sweeps">
                {frontlineElements.map((fe) => {
                  if (fe.sweepFrac <= 0.01 || fe.paths.length === 0) return null;
                  const { sweep, sweepFrac, paths, minX, minY, bw, bh, clipId } = fe;
                  const lineX =
                    sweep.direction === "east_to_west"
                      ? minX + bw * (1 - sweepFrac)
                      : minX + bw * sweepFrac;
                  const lineY =
                    sweep.direction === "south_to_north"
                      ? minY + bh * (1 - sweepFrac)
                      : minY + bh * sweepFrac;
                  return (
                    <g key={`fsw-${sweep.id}`} data-frontline-id={sweep.id}>
                      <g clipPath={`url(#${clipId})`}>
                        {paths.map((pd, i) => (
                          <path
                            key={`fsp-${i}`}
                            d={pd}
                            fill={sweep.color}
                            fillOpacity={sweep.opacity}
                            stroke="none"
                          />
                        ))}
                      </g>
                      {sweep.direction === "west_to_east" || sweep.direction === "east_to_west" ? (
                        <g clipPath={`url(#${clipId}-shape)`}>
                          <line
                            x1={lineX}
                            y1={minY}
                            x2={lineX}
                            y2={minY + bh}
                            stroke={sweep.front_line_color}
                            strokeWidth={3.5}
                            strokeDasharray="10 6"
                            opacity={0.95}
                          />
                        </g>
                      ) : sweep.direction === "north_to_south" || sweep.direction === "south_to_north" ? (
                        <g clipPath={`url(#${clipId}-shape)`}>
                          <line
                            x1={minX}
                            y1={lineY}
                            x2={minX + bw}
                            y2={lineY}
                            stroke={sweep.front_line_color}
                            strokeWidth={3.5}
                            strokeDasharray="10 6"
                            opacity={0.95}
                          />
                        </g>
                      ) : null}
                    </g>
                  );
                })}
              </g>
            ) : null}

            {/* Seamless Merged Alliance / Empire Borders (`topojson.merge`) */}
            {spec.alliances && spec.alliances.length > 0 ? (
              <g data-layer="atlas-alliances">
                {spec.alliances.map((alliance) => {
                  const merged = getMergedAllianceGeometry(alliance.members);
                  if (!merged) return null;
                  const d = pathGen(merged);
                  if (!d) return null;
                  const drawP = interpolate(
                    progress,
                    [alliance.merge_at_progress, Math.min(1, alliance.merge_at_progress + 0.25)],
                    [0, 1],
                    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
                  );
                  if (drawP <= 0.01) return null;
                  return (
                    <path
                      key={`all-${alliance.id}`}
                      data-alliance-id={alliance.id}
                      d={d}
                      fill={alliance.fill_color ?? "none"}
                      fillOpacity={alliance.fill_color ? drawP * 0.22 : 0}
                      stroke={alliance.border_color}
                      strokeWidth={alliance.stroke_width}
                      strokeLinejoin="round"
                      strokeOpacity={drawP}
                      strokeDasharray={drawP < 0.99 ? "14 6" : undefined}
                    />
                  );
                })}
              </g>
            ) : null}

            {/* Animated progressive dashed sea/land routes */}
            <g data-layer="atlas-routes">
              {spec.routes.map((route) => {
                const pts = projectRoutePoints(route.waypoints, projection, 20);
                if (pts.length < 2) return null;
                const d = buildSvgPath(pts);
                const totalLen = computePolylineLength(pts);
                if (totalLen <= 1) return null;

                const drawFrac = interpolate(
                  progress,
                  [route.start_progress, Math.max(route.start_progress + 0.01, route.end_progress)],
                  [0, 1],
                  { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
                );
                const dashOffset = totalLen * (1 - drawFrac);
                const traveledPts = slicePolylineToFraction(pts, drawFrac);
                const traveledD = buildSvgPath(traveledPts);
                const tip = pointAndAngleAtFraction(pts, drawFrac);

                return (
                  <g key={`route-${route.id}`} data-route-id={route.id} data-route-mode={route.mode}>
                    <path
                      d={d}
                      fill="none"
                      stroke={SEPIA_INK}
                      strokeOpacity={0.36}
                      strokeWidth={route.stroke_width + 4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={totalLen}
                      strokeDashoffset={dashOffset}
                    />
                    {drawFrac > 0.005 && traveledPts.length >= 2 ? (
                      <path
                        d={traveledD}
                        fill="none"
                        stroke={route.color}
                        strokeWidth={route.stroke_width}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray={route.dash_pattern}
                      />
                    ) : null}
                    {tip && drawFrac > 0.01 ? (
                      <g
                        transform={`translate(${tip.x.toFixed(1)}, ${tip.y.toFixed(1)}) rotate(${tip.angleDeg.toFixed(1)})`}
                      >
                        {renderRouteMarker(route.mode, route.color)}
                      </g>
                    ) : null}
                  </g>
                );
              })}
            </g>

            {/* Bold Curved Tapered Tactical Invasion & Fleet Arrows */}
            {spec.tactical_arrows && spec.tactical_arrows.length > 0 ? (
              <g data-layer="atlas-tactical-arrows">
                {spec.tactical_arrows.map((arrow) => {
                  const pts = projectRoutePoints(arrow.waypoints, projection, 16);
                  if (pts.length < 2) return null;
                  const drawFrac = interpolate(
                    progress,
                    [arrow.start_progress, Math.max(arrow.start_progress + 0.01, arrow.end_progress)],
                    [0, 1],
                    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
                  );
                  const geom = buildTaperedArrowPolygon(
                    pts,
                    drawFrac,
                    arrow.base_width,
                    arrow.tip_width,
                    arrow.curve_bow,
                  );
                  if (!geom.bodyPath) return null;
                  return (
                    <g key={`ta-${arrow.id}`} data-tactical-arrow-id={arrow.id}>
                      <path
                        d={geom.bodyPath}
                        fill={arrow.color}
                        stroke={arrow.outline_color}
                        strokeWidth={3.2}
                        strokeLinejoin="round"
                      />
                      <polygon
                        points={geom.headPoints}
                        fill={arrow.color}
                        stroke={arrow.outline_color}
                        strokeWidth={3.2}
                        strokeLinejoin="round"
                      />
                    </g>
                  );
                })}
              </g>
            ) : null}
          </g>

          {/* Sphere ink outline */}
          <path d={spherePath} fill="none" stroke={SEPIA_INK} strokeWidth={2.5} opacity={0.65} />

          {/* Impact Bursts (explosion / cannon flash / splash ring on 12 fps twos) */}
          {spec.impact_bursts && spec.impact_bursts.length > 0 ? (
            <g data-layer="atlas-impact-bursts">
              {spec.impact_bursts.map((burst) => {
                const pt = projection(burst.coordinates);
                if (!pt) return null;
                const rel = (progress - burst.trigger_at_progress) / burst.duration_progress;
                if (rel < 0 || rel > 1) return null;
                const step = Math.floor(rel * 6) / 6;
                const ringR = burst.radius * (0.28 + step * 0.95);
                const opacity = Math.max(0.15, 1 - step * 0.85);
                return (
                  <g
                    key={`imp-${burst.id}`}
                    data-impact-id={burst.id}
                    transform={`translate(${pt[0].toFixed(1)}, ${pt[1].toFixed(1)})`}
                    opacity={opacity}
                  >
                    <circle cx={0} cy={0} r={ringR} fill="none" stroke={burst.color} strokeWidth={4} />
                    <circle cx={0} cy={0} r={ringR * 0.62} fill="none" stroke="#F5EAD4" strokeWidth={2.5} />
                    {burst.kind !== "splash_ring" ? (
                      <polygon
                        points={`0,${-ringR * 0.72} ${ringR * 0.18},${-ringR * 0.2} ${ringR * 0.68},${-ringR * 0.24} ${ringR * 0.26},${ringR * 0.12} ${ringR * 0.42},${ringR * 0.6} 0,${ringR * 0.28} ${-ringR * 0.42},${ringR * 0.6} ${-ringR * 0.26},${ringR * 0.12} ${-ringR * 0.68},${-ringR * 0.24} ${-ringR * 0.18},${-ringR * 0.2}`}
                        fill={burst.kind === "cannon_flash" ? "#E8B86D" : burst.color}
                        stroke={SEPIA_INK}
                        strokeWidth={2}
                      />
                    ) : null}
                  </g>
                );
              })}
            </g>
          ) : null}

          {/* Popping 12 fps Map Unit Tokens (battleship / trawler / fleet flag / army / cannon) */}
          {spec.unit_tokens && spec.unit_tokens.length > 0 ? (
            <g data-layer="atlas-unit-tokens">
              {spec.unit_tokens.map((token) => {
                const pt = projection(token.coordinates);
                if (!pt) return null;
                const appearFrame = Math.round(token.appear_at_progress * Math.max(1, durationInFrames - 1));
                const popScale =
                  props.progress !== undefined && !videoConfig
                    ? progress >= token.appear_at_progress
                      ? 1
                      : 0
                    : computeUnitPopScale(animFrame, appearFrame, fps, 12);
                if (popScale <= 0.01) return null;
                return (
                  <g
                    key={`unit-${token.id}`}
                    data-unit-id={token.id}
                    data-unit-kind={token.kind}
                    transform={`translate(${pt[0].toFixed(1)}, ${pt[1].toFixed(1)})`}
                  >
                    {renderUnitTokenGlyph(token, popScale)}
                  </g>
                );
              })}
            </g>
          ) : null}

          {/* Tactical Crosshair Lock-On Reticles */}
          {spec.crosshair_targets && spec.crosshair_targets.length > 0 ? (
            <g data-layer="atlas-crosshairs">
              {spec.crosshair_targets.map((target) => {
                const pt = projection(target.coordinates);
                if (!pt) return null;
                const lockP = interpolate(
                  progress,
                  [target.lock_at_progress, Math.min(1, target.lock_at_progress + 0.16)],
                  [0, 1],
                  { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
                );
                if (lockP <= 0.01) return null;
                const r = target.radius * (1.8 - lockP * 0.8);
                return (
                  <g
                    key={`xh-${target.id}`}
                    data-crosshair-id={target.id}
                    transform={`translate(${pt[0].toFixed(1)}, ${pt[1].toFixed(1)})`}
                    opacity={Math.min(1, lockP * 1.4)}
                  >
                    <circle cx={0} cy={0} r={r} fill="none" stroke={SEPIA_INK} strokeWidth={6} opacity={0.45} />
                    <circle cx={0} cy={0} r={r} fill="none" stroke={target.color} strokeWidth={3.5} strokeDasharray="10 6" />
                    <line x1={-r - 12} y1={0} x2={-r + 8} y2={0} stroke={target.color} strokeWidth={3.5} />
                    <line x1={r - 8} y1={0} x2={r + 12} y2={0} stroke={target.color} strokeWidth={3.5} />
                    <line x1={0} y1={-r - 12} x2={0} y2={-r + 8} stroke={target.color} strokeWidth={3.5} />
                    <line x1={0} y1={r - 8} x2={0} y2={r + 12} stroke={target.color} strokeWidth={3.5} />
                    <circle cx={0} cy={0} r={4.5} fill={target.color} stroke={SEPIA_INK} strokeWidth={1.6} />
                    {target.label && !embedded ? (
                      <g transform={`translate(0, ${(r + 22).toFixed(1)})`}>
                        <rect
                          x={-target.label.length * 6 - 12}
                          y={-13}
                          width={target.label.length * 12 + 24}
                          height={26}
                          rx={4}
                          fill={BADGE_BG}
                          stroke={target.color}
                          strokeWidth={2}
                        />
                        <text
                          x={0}
                          y={5}
                          fill={BADGE_TEXT}
                          fontFamily={fontFamily}
                          fontSize={14}
                          fontWeight={900}
                          textAnchor="middle"
                        >
                          {target.label}
                        </text>
                      </g>
                    ) : null}
                  </g>
                );
              })}
            </g>
          ) : null}

          {/* Pins */}
          <g data-layer="atlas-pins">
            {projectedPins.map(({ pin, x, y, scale, visible }) =>
              visible ? (
                <g
                  key={`pin-${pin.id}`}
                  data-pin-id={pin.id}
                  transform={`translate(${x.toFixed(1)}, ${y.toFixed(1)})`}
                >
                  {renderPinGlyph(pin, scale)}
                </g>
              ) : null,
            )}
          </g>

          {/* Collision-resolved labels & dashed leader lines */}
          {!embedded ? (
            <g data-layer="atlas-labels">
              {placedLabels.map((lbl) => (
                <g key={lbl.id}>
                  {lbl.moved ? (
                    <line
                      x1={lbl.anchorX}
                      y1={lbl.anchorY}
                      x2={lbl.x}
                      y2={lbl.y}
                      stroke={SEPIA_INK}
                      strokeWidth={1.8}
                      strokeDasharray="4 3"
                      opacity={0.75}
                    />
                  ) : null}
                  <g transform={`translate(${lbl.x.toFixed(1)}, ${lbl.y.toFixed(1)})`}>
                    <rect
                      x={-lbl.width / 2}
                      y={-lbl.height / 2}
                      width={lbl.width}
                      height={lbl.height}
                      rx={6}
                      fill={BADGE_BG}
                      fillOpacity={0.94}
                      stroke={lbl.color}
                      strokeWidth={2.4}
                    />
                    <text
                      x={0}
                      y={lbl.subtext ? -lbl.fontSize * 0.28 : lbl.fontSize * 0.34}
                      fill={BADGE_TEXT}
                      fontFamily={fontFamily}
                      fontWeight={800}
                      fontSize={lbl.fontSize}
                      textAnchor="middle"
                    >
                      {lbl.text}
                    </text>
                    {lbl.subtext ? (
                      <text
                        x={0}
                        y={lbl.fontSize * 0.78}
                        fill="#E8B86D"
                        fontFamily={fontFamily}
                        fontWeight={700}
                        fontSize={Math.max(12, Math.round(lbl.fontSize * 0.72))}
                        textAnchor="middle"
                      >
                        {lbl.subtext}
                      </text>
                    ) : null}
                  </g>
                </g>
              ))}
            </g>
          ) : null}

          {/* Subtle warm vignette */}
          {spec.vignette > 0 ? (
            <rect
              x={0}
              y={0}
              width={width}
              height={height}
              fill={`url(#${uid}-vignette)`}
              pointerEvents="none"
            />
          ) : null}
        </svg>
      </div>

      {/* Fixed non-zooming, non-tilted HUD layer pinned strictly inside safe margins */}
      {!embedded ? (
        <div
          data-layer="atlas-hud"
          data-hud-inset-x={hudInsetX}
          data-hud-inset-top={hudTop}
          data-hud-inset-bottom={hudBottom}
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            zIndex: 10,
          }}
        >
          {(spec.year_label || spec.era_label) ? (
            <div
              data-hud-widget="year-badge"
              style={{
                position: "absolute",
                top: hudTop,
                left: hudInsetX,
                padding: isVertical ? "10px 20px" : "12px 28px",
                backgroundColor: BADGE_BG,
                color: BADGE_TEXT,
                border: `3px solid ${accentColor}`,
                boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
                fontFamily,
                fontWeight: 900,
                fontSize: isVertical ? 28 : 34,
                letterSpacing: 1.4,
                whiteSpace: "nowrap",
              }}
            >
              {spec.year_label ?? spec.era_label}
            </div>
          ) : null}

          {spec.stat_callout ? (
            <div
              data-hud-widget="stat-callout"
              style={{
                position: "absolute",
                top: isVertical ? hudTop + 68 : hudTop,
                left: isVertical ? hudInsetX : undefined,
                right: isVertical ? undefined : hudInsetX,
                padding: isVertical ? "10px 20px" : "12px 28px",
                backgroundColor: accentColor,
                color: SEPIA_INK,
                border: `3px solid ${SEPIA_INK}`,
                boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
                fontFamily,
                fontWeight: 900,
                fontSize: isVertical ? 26 : 30,
                letterSpacing: 1.2,
                whiteSpace: "nowrap",
              }}
            >
              {spec.stat_callout}
            </div>
          ) : null}

          {spec.show_compass ? (
            <div
              data-layer="atlas-compass"
              data-hud-widget="compass"
              style={{
                position: "absolute",
                left: hudInsetX,
                bottom: hudBottom,
                width: compassSize,
                height: compassSize,
              }}
            >
              <svg
                width={compassSize}
                height={compassSize}
                viewBox="-58 -58 116 116"
                style={{ display: "block" }}
              >
                <circle cx={0} cy={4} r={38} fill={BADGE_BG} fillOpacity={0.86} stroke={accentColor} strokeWidth={2.4} />
                <circle cx={0} cy={4} r={30} fill="none" stroke={BADGE_TEXT} strokeOpacity={0.45} strokeWidth={1.2} />
                <polygon points="0,-24 7,-3 0,4 -7,-3" fill="#B83B3B" stroke={SEPIA_INK} strokeWidth={1} />
                <polygon points="0,32 7,11 0,4 -7,11" fill={BADGE_TEXT} stroke={SEPIA_INK} strokeWidth={1} />
                <polygon points="-28,4 -7,-3 0,4 -7,11" fill={BADGE_TEXT} stroke={SEPIA_INK} strokeWidth={1} />
                <polygon points="28,4 7,-3 0,4 7,11" fill={BADGE_TEXT} stroke={SEPIA_INK} strokeWidth={1} />
                <text
                  x={0}
                  y={-38}
                  fill={BADGE_TEXT}
                  stroke={SEPIA_INK}
                  strokeWidth={4}
                  paintOrder="stroke"
                  fontFamily={fontFamily}
                  fontWeight={900}
                  fontSize={16}
                  textAnchor="middle"
                >
                  N
                </text>
              </svg>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
