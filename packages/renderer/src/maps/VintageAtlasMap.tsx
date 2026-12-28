import { geoGraticule10, geoPath } from "d3-geo";
import type { ReactNode } from "react";
import { Internals, interpolate, spring } from "remotion";
import { SHORTS_SAFE_ZONE } from "../engine/layout.js";
import {
  buildSvgPath,
  computePolylineLength,
  createAtlasProjection,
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
import type { AtlasPin, AtlasRoute, VintageAtlasMapSpec } from "./schema.js";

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
}

const PARCHMENT_LAND = "#EFE4CC";
const PARCHMENT_LAND_ALT = "#E8DABF";
const OCEAN_INNER = "#8EA8A3";
const OCEAN_MID = "#718C8A";
const OCEAN_EDGE = "#516A6C";
const SEPIA_INK = "#1C1815";
const BADGE_BG = "#1C2522";
const BADGE_TEXT = "#F5EAD4";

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
 * 100% offline, deterministic `d3-geo` Vintage Atlas Map component for Remotion.
 * Zero network fetches, zero `Math.random()`, zero CSS transitions.
 */
export function VintageAtlasMap(props: VintageAtlasMapProps): ReactNode {
  const {
    spec,
    width,
    height,
    accentColor = "#E8B86D",
    fontFamily = "Cinzel, serif",
  } = props;
  const isVertical = props.isVertical ?? height > width;
  const uid = (props.uid ?? "vintage-atlas").replace(/[^a-zA-Z0-9_-]/g, "");

  // Safely read Remotion frame/fps when mounted inside a Composition, while staying SSR-testable.
  const videoConfig = Internals.useUnsafeVideoConfig();
  const fps = props.fps ?? videoConfig?.fps ?? 24;
  const durationInFrames = Math.max(1, videoConfig?.durationInFrames ?? 120);
  const currentFrame =
    props.frame !== undefined
      ? props.frame
      : props.progress !== undefined
        ? Math.round(Math.min(1, Math.max(0, props.progress)) * Math.max(1, durationInFrames - 1))
        : 0;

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

  // Project pins & compute deterministic collision-free label placements
  const projectedPins: Array<{
    pin: AtlasPin;
    x: number;
    y: number;
    scale: number;
    visible: boolean;
  }> = [];
  const labelCandidates: AtlasLabelCandidate[] = [];
  const labelFontSize = isVertical ? 22 : 20;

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

  // Explicit non-zooming HUD safe-zone insets (>= 5% on 16:9; YouTube Shorts safe zone on 9:16)
  const hudInsetX = isVertical ? SHORTS_SAFE_ZONE.left + 16 : Math.round(width * 0.055);
  const hudRight = isVertical ? SHORTS_SAFE_ZONE.right + 16 : Math.round(width * 0.055);
  const hudTop = isVertical ? SHORTS_SAFE_ZONE.top + 48 : Math.round(height * 0.055);
  const hudBottom = isVertical ? SHORTS_SAFE_ZONE.bottom + 32 : Math.round(height * 0.055);
  const compassSize = 116;
  const compassCenterX = hudInsetX + compassSize / 2;
  const compassCenterY = height - hudBottom - compassSize / 2;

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
  if (spec.show_compass) {
    reservedBoxes.push({
      x: compassCenterX,
      y: compassCenterY,
      width: compassSize + 12,
      height: compassSize + 12,
    });
  }

  const { placed: placedLabels } = resolveAtlasLabels(
    labelCandidates,
    labelBounds,
    reservedBoxes,
  );

  return (
    <div
      data-component="vintage-atlas-map"
      data-projection={spec.projection}
      style={{
        position: "relative",
        width,
        height,
        overflow: "hidden",
        backgroundColor: OCEAN_EDGE,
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

          {/* Hand-inked Natural Earth countries */}
          <g data-layer="atlas-countries">
            {countries.features.map((feat, idx) => {
              const d = pathGen(feat);
              if (!d) return null;
              const match = spec.territories.find((t) => matchCountryFeature(feat, t.match));
              const highlighted = Boolean(match && progress >= match.highlight_at_progress);
              return (
                <path
                  key={`c-${String(feat.id ?? idx)}`}
                  d={d}
                  fill={highlighted && match ? match.color : `url(#${uid}-parchment)`}
                  fillOpacity={highlighted && match ? match.opacity + 0.35 : 0.96}
                  stroke={SEPIA_INK}
                  strokeWidth={highlighted ? 2.1 : 1.2}
                  strokeLinejoin="round"
                />
              );
            })}
          </g>

          {/* Animated progressive dashed routes via stroke-dashoffset */}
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
                  {/* Ink casing animated via exact stroke-dashoffset */}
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
                  {/* Primary progressive dashed route — strictly traveled prefix, zero ghost dash ahead of ship */}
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
        </g>

        {/* Sphere ink outline */}
        <path d={spherePath} fill="none" stroke={SEPIA_INK} strokeWidth={2.5} opacity={0.65} />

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

      {/* Fixed non-zooming HUD layer pinned strictly inside safe margins */}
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
    </div>
  );
}
