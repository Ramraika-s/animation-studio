import type { ReactNode } from "react";
import { computeBlinkState, computeBreathingOffset, getMouthShapeAtMs, type RhubarbMouthShape } from "../engine/motion.js";
import { getGenreTypography } from "../overlays/fonts.js";
import type { MapOverlay, ShotCharacter } from "../scene/schema.js";
import type { StylePackDefinition, StylePackRendererProps } from "./registry.js";

export function AnimatedSvgMap(props: {
  overlay: MapOverlay;
  progress: number;
  accentColor: string;
  fontFamily: string;
}): ReactNode {
  const { overlay, progress, accentColor, fontFamily } = props;
  const clamped = Math.min(1, Math.max(0, progress));

  return (
    <div
      style={{ position: "relative", width: "100%", height: "100%" }}
      data-component="animated-svg-map"
    >
      <svg viewBox="0 0 1280 720" width="100%" height="100%">
        {/* Parchment ocean backdrop */}
        <rect x={0} y={0} width={1280} height={720} fill="#B8D4E3" />
        {/* Territories */}
        {overlay.territories.map((t) => {
          const active = clamped >= t.highlight_at_progress;
          return (
            <g key={t.id}>
              <path
                d={t.path}
                fill={t.color}
                fillOpacity={active ? 0.92 : 0.45}
                stroke="#1D2D35"
                strokeWidth={5}
                strokeLinejoin="round"
              />
              <text
                x={640}
                y={360}
                fill="#1D2D35"
                fontFamily={fontFamily}
                fontWeight={800}
                fontSize={26}
                textAnchor="middle"
                opacity={active ? 1 : 0.5}
              >
                {t.label}
              </text>
            </g>
          );
        })}

        {/* Animated marching arrows */}
        {overlay.arrows.map((arrow, idx) => {
          const [x1, y1] = arrow.from;
          const [x2, y2] = arrow.to;
          const dashLen = 600;
          const dashOffset = dashLen * (1 - clamped);
          return (
            <g key={`arrow-${idx}`}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={arrow.color}
                strokeWidth={10}
                strokeLinecap="round"
                strokeDasharray={dashLen}
                strokeDashoffset={dashOffset}
              />
              {arrow.label && (
                <text
                  x={(x1 + x2) / 2}
                  y={(y1 + y2) / 2 - 14}
                  fill="#1D2D35"
                  fontFamily={fontFamily}
                  fontWeight={800}
                  fontSize={20}
                  textAnchor="middle"
                >
                  {arrow.label}
                </text>
              )}
            </g>
          );
        })}

        {/* Pop-in location pins */}
        {overlay.pins.map((pin, idx) => {
          const scale = Math.min(1, clamped * 2);
          return (
            <g key={`pin-${idx}`} transform={`translate(${pin.x}, ${pin.y}) scale(${scale})`}>
              <circle cx={0} cy={0} r={14} fill={pin.color} stroke="#1D2D35" strokeWidth={4} />
              <text
                x={0}
                y={-22}
                fill="#1D2D35"
                fontFamily={fontFamily}
                fontWeight={800}
                fontSize={18}
                textAnchor="middle"
              >
                {pin.label}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Era / Year / Stat callout banners */}
      {(overlay.year_label || overlay.era_label) && (
        <div
          style={{
            position: "absolute",
            top: 28,
            left: 36,
            padding: "10px 22px",
            backgroundColor: "#1C2522",
            color: "#F5EAD4",
            border: `4px solid ${accentColor}`,
            fontFamily,
            fontWeight: 900,
            fontSize: 32,
          }}
        >
          {overlay.year_label ?? overlay.era_label}
        </div>
      )}
      {overlay.stat_callout && (
        <div
          style={{
            position: "absolute",
            top: 28,
            right: 36,
            padding: "10px 22px",
            backgroundColor: accentColor,
            color: "#1C2522",
            fontFamily,
            fontWeight: 900,
            fontSize: 28,
            border: "4px solid #1C2522",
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
        <path
          d="M -92 -82 Q 0 -150 92 -82 L 72 -62 Q 0 -76 -72 -62 Z"
          fill="#264653"
          stroke={ink}
          strokeWidth={7}
          strokeLinejoin="round"
        />
      );
    case "crown":
      return (
        <path
          d="M -62 -76 L -62 -128 L -28 -102 L 0 -138 L 28 -102 L 62 -128 L 62 -76 Z"
          fill="#E9C46A"
          stroke={ink}
          strokeWidth={6}
          strokeLinejoin="round"
        />
      );
    case "helmet":
      return (
        <path
          d="M -78 -68 Q 0 -148 78 -68 Z"
          fill="#6C757D"
          stroke={ink}
          strokeWidth={7}
        />
      );
    case "top_hat":
      return (
        <g>
          <rect x={-50} y={-152} width={100} height={82} rx={6} fill="#1D2D35" stroke={ink} strokeWidth={6} />
          <rect x={-78} y={-76} width={156} height={16} rx={6} fill="#1D2D35" stroke={ink} strokeWidth={6} />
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

export function HistoryPuppetSvg(props: {
  character: ShotCharacter;
  frame: number;
  fps: number;
  mouthShape: RhubarbMouthShape;
}): ReactNode {
  const { character, frame, fps, mouthShape } = props;
  const ink = character.rig_overrides?.ink_color ?? "#1D2D35";
  const outfit = character.rig_overrides?.outfit_color ?? "#264653";
  const hat = character.rig_overrides?.hat ?? "none";
  const blink = computeBlinkState(frame, character.character_id, fps);
  const breathe = computeBreathingOffset(frame, character.character_id, fps);
  const mouthOpen = mouthShape === "C" || mouthShape === "D" || mouthShape === "H";

  return (
    <svg
      viewBox="-150 -190 300 440"
      width="100%"
      height="100%"
      data-style-pack="oversimplified_vector"
      data-character-id={character.character_id}
    >
      <g transform={`translate(0, ${breathe.translateY})`}>
        {/* Chunky vector body */}
        <rect x={-64} y={56} width={128} height={180} rx={28} fill={outfit} stroke={ink} strokeWidth={8} />
        {/* Chunky round head */}
        <circle cx={0} cy={-20} r={76} fill="#F7D9B5" stroke={ink} strokeWidth={8} />
        {renderHat(hat, ink)}
        {/* Bold simple eyes */}
        <circle cx={-26} cy={-20} r={blink.isBlinking ? 3 : 8} fill={ink} />
        <circle cx={26} cy={-20} r={blink.isBlinking ? 3 : 8} fill={ink} />
        {/* Mouth */}
        {mouthOpen ? (
          <ellipse cx={0} cy={14} rx={18} ry={12} fill="#9E2A2B" stroke={ink} strokeWidth={5} />
        ) : (
          <line x1={-16} y1={14} x2={16} y2={14} stroke={ink} strokeWidth={6} strokeLinecap="round" />
        )}
      </g>
    </svg>
  );
}

function renderOversimplifiedShot(props: StylePackRendererProps): ReactNode {
  const { scene, shot, frame, timeMs, shotProgress, layout, brand, lipsyncByCharacter } = props;
  const typo = getGenreTypography("oversimplified_vector", scene.language);

  return (
    <div
      style={{
        position: "relative",
        width: layout.canvasWidth,
        height: layout.canvasHeight,
        backgroundColor: brand.background,
        overflow: "hidden",
      }}
      data-style-pack="oversimplified_vector"
    >
      {shot.map_overlay ? (
        <AnimatedSvgMap
          overlay={shot.map_overlay}
          progress={shotProgress}
          accentColor={brand.accent}
          fontFamily={typo.displayStack}
        />
      ) : null}

      <div
        style={{
          position: "absolute",
          inset: 0,
          transform: `translate(${layout.cameraTranslateX}px, ${layout.cameraTranslateY}px) scale(${layout.cameraScale})`,
          transformOrigin: "center center",
        }}
      >
        {layout.placements.map((placement) => {
          const character = shot.characters.find((c) => c.character_id === placement.character_id);
          if (!character) return null;
          const mouthShape = getMouthShapeAtMs(lipsyncByCharacter?.[character.character_id], timeMs);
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
              }}
            >
              <HistoryPuppetSvg
                character={character}
                frame={frame}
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
          }}
        />
      )}
    </div>
  );
}

export const oversimplifiedVectorStylePack: StylePackDefinition = {
  id: "oversimplified_vector",
  displayName: "OverSimplified Vector (Chunky Puppets & Animated SVG Maps)",
  renderShot: renderOversimplifiedShot,
};
