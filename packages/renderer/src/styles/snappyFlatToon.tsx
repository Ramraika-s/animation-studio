import type { ReactNode } from "react";
import {
  computeBlinkState,
  computeBreathingOffset,
  computeLineBoilSeed,
  computeSquashStretch,
  getMouthShapeAtMs,
  seededRandom,
  type RhubarbMouthShape,
} from "../engine/motion.js";
import { getGenreTypography } from "../overlays/fonts.js";
import type { ShotCharacter } from "../scene/schema.js";
import type { StylePackDefinition, StylePackRendererProps } from "./registry.js";

function renderRhubarbMouth(shape: RhubarbMouthShape, ink: string): ReactNode {
  switch (shape) {
    case "A":
      return <path d="M -18 0 Q 0 2 18 0" stroke={ink} strokeWidth={4} fill="none" strokeLinecap="round" />;
    case "B":
      return <rect x={-20} y={-6} width={40} height={12} rx={5} fill="#FFFFFF" stroke={ink} strokeWidth={3.5} />;
    case "C":
      return <ellipse cx={0} cy={2} rx={22} ry={13} fill="#C93B4B" stroke={ink} strokeWidth={3.5} />;
    case "D":
      return <ellipse cx={0} cy={4} rx={24} ry={19} fill="#A32638" stroke={ink} strokeWidth={4} />;
    case "E":
      return <ellipse cx={0} cy={2} rx={16} ry={14} fill="#B83244" stroke={ink} strokeWidth={3.5} />;
    case "F":
      return <circle cx={0} cy={2} r={9} fill="#A32638" stroke={ink} strokeWidth={3.5} />;
    case "G":
      return (
        <g>
          <path d="M -19 -2 Q 0 12 19 -2 Z" fill="#FFFFFF" stroke={ink} strokeWidth={3.5} />
          <line x1={-16} y1={2} x2={16} y2={2} stroke={ink} strokeWidth={2.5} />
        </g>
      );
    case "H":
      return <path d="M -20 -4 Q 0 20 20 -4 Z" fill="#D94B5C" stroke={ink} strokeWidth={3.5} />;
    case "X":
    default:
      return <path d="M -16 2 Q 0 -1 16 2" stroke={ink} strokeWidth={4} fill="none" strokeLinecap="round" />;
  }
}

function renderEyebrows(expression: string, ink: string): ReactNode {
  if (expression === "angry" || expression === "furious") {
    return (
      <g stroke={ink} strokeWidth={5} strokeLinecap="round">
        <line x1={-46} y1={-42} x2={-16} y2={-30} />
        <line x1={46} y1={-42} x2={16} y2={-30} />
      </g>
    );
  }
  if (expression === "shocked" || expression === "surprised") {
    return (
      <g stroke={ink} strokeWidth={4.5} strokeLinecap="round" fill="none">
        <path d="M -46 -46 Q -31 -58 -16 -46" />
        <path d="M 16 -46 Q 31 -58 46 -46" />
      </g>
    );
  }
  if (expression === "deadpan" || expression === "tired") {
    return (
      <g stroke={ink} strokeWidth={5} strokeLinecap="round">
        <line x1={-46} y1={-32} x2={-16} y2={-32} />
        <line x1={16} y1={-32} x2={46} y2={-32} />
      </g>
    );
  }
  return (
    <g stroke={ink} strokeWidth={4.5} strokeLinecap="round" fill="none">
      <path d="M -44 -36 Q -30 -44 -16 -36" />
      <path d="M 16 -36 Q 30 -44 44 -36" />
    </g>
  );
}

function sanitizeSvgId(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9_-]+/g, "_");
}

export function ComicPuppetSvg(props: {
  character: ShotCharacter;
  frame: number;
  localFrame: number;
  fps: number;
  animFps: number;
  mouthShape: RhubarbMouthShape;
  shotId?: string;
  filterId?: string;
}): ReactNode {
  const { character, frame, localFrame, fps, animFps, mouthShape } = props;
  const boilSeed = computeLineBoilSeed(frame, fps, animFps);
  const filterId =
    props.filterId ??
    `rg-boil-${sanitizeSvgId(props.shotId ?? "shot")}-${sanitizeSvgId(character.character_id)}-${boilSeed}`;
  const ov = character.rig_overrides;
  const ink = ov?.ink_color ?? "#1A1A1A";
  const skin = ov?.skin_color ?? "#FFE0B5";
  const outfit =
    ov?.outfit_color ??
    (seededRandom(`outfit:${character.character_id}`) > 0.5 ? "#EF476F" : "#3A86FF");
  const headShape = ov?.head_shape ?? "round";
  const blink = computeBlinkState(frame, character.character_id, fps);
  const breathe = computeBreathingOffset(frame, character.character_id, fps);
  const squash = computeSquashStretch(localFrame, fps, character.is_speaking ? 0.06 : 0.03);
  const flipX = character.facing === "left" ? -1 : 1;
  const eyeRy = Math.max(1.5, 11 * blink.eyeOpenness);

  return (
    <svg
      viewBox="-160 -200 320 460"
      width="100%"
      height="100%"
      style={{ overflow: "visible" }}
      data-style-pack="snappy_flat_toon"
      data-character-id={character.character_id}
      data-mouth-shape={mouthShape}
    >
      <defs>
        <filter id={filterId}>
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.035"
            numOctaves={2}
            seed={boilSeed}
            result="noise"
          />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale={2.4} />
        </filter>
      </defs>
      <g
        filter={`url(#${filterId})`}
        transform={`translate(0, ${breathe.translateY}) scale(${flipX * squash.scaleX}, ${squash.scaleY * breathe.scaleY})`}
      >
        {/* Torso & outfit */}
        <path
          d="M -68 70 Q -76 210 -56 245 L 56 245 Q 76 210 68 70 Q 0 42 -68 70 Z"
          fill={outfit}
          stroke={ink}
          strokeWidth={7}
          strokeLinejoin="round"
        />
        {/* Head */}
        {headShape === "square" ? (
          <rect x={-78} y={-110} width={156} height={156} rx={36} fill={skin} stroke={ink} strokeWidth={7} />
        ) : headShape === "oval" ? (
          <ellipse cx={0} cy={-30} rx={72} ry={88} fill={skin} stroke={ink} strokeWidth={7} />
        ) : (
          <circle cx={0} cy={-30} r={80} fill={skin} stroke={ink} strokeWidth={7} />
        )}
        {/* Hair accent */}
        <path
          d={
            ov?.hair_style === "spiky"
              ? "M -76 -58 L -64 -132 L -28 -108 L 0 -146 L 28 -108 L 64 -132 L 76 -58 Q 0 -92 -76 -58 Z"
              : "M -78 -56 Q -72 -128 0 -122 Q 72 -128 78 -56 Q 0 -86 -78 -56 Z"
          }
          fill="#22222B"
          stroke={ink}
          strokeWidth={6}
          strokeLinejoin="round"
        />
        {/* Eyes */}
        <g transform="translate(0, -14)">
          <ellipse cx={-30} cy={0} rx={9} ry={eyeRy} fill={ink} />
          <ellipse cx={30} cy={0} rx={9} ry={eyeRy} fill={ink} />
          {renderEyebrows(character.expression, ink)}
        </g>
        {/* Mouth (Rhubarb A-H, X) */}
        <g transform="translate(0, 22)">
          {renderRhubarbMouth(mouthShape, ink)}
        </g>
        {/* Reaction accent for shocked/sweat */}
        {(character.expression === "shocked" || character.expression === "deadpan") && (
          <path
            d="M 62 -76 Q 74 -58 62 -48 Q 50 -58 62 -76 Z"
            fill="#66D9FF"
            stroke={ink}
            strokeWidth={3.5}
          />
        )}
      </g>
      <desc>{`boil:${computeLineBoilSeed(frame, fps, animFps)}`}</desc>
    </svg>
  );
}

function renderSnappyFlatToonShot(props: StylePackRendererProps): ReactNode {
  const { scene, shot, frame, localFrame, timeMs, layout, brand, lipsyncByCharacter } = props;
  const typo = getGenreTypography("snappy_flat_toon", scene.language);
  const isWhipPan = shot.camera.transition === "whip_pan" && localFrame < 6;
  const whipOffset = isWhipPan ? (6 - localFrame) * 45 : 0;

  return (
    <div
      style={{
        position: "relative",
        width: layout.canvasWidth,
        height: layout.canvasHeight,
        backgroundColor: brand.background,
        overflow: "hidden",
      }}
      data-style-pack="snappy_flat_toon"
    >
      {/* Subtle comic paper-grain backdrop */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage: `radial-gradient(${brand.muted ?? "#5C5151"}44 1.25px, transparent 1.25px)`,
          backgroundSize: "14px 14px",
        }}
      />

      {/* Camera stage */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          transform: `translate(${layout.cameraTranslateX + whipOffset}px, ${layout.cameraTranslateY}px) scale(${layout.cameraScale})`,
          transformOrigin: "center center",
        }}
      >
        {layout.placements.map((placement) => {
          const character = shot.characters.find((c) => c.character_id === placement.character_id);
          if (!character) return null;
          const cues = lipsyncByCharacter?.[character.character_id];
          const mouthShape =
            scene.lip_sync_mode === "expression_swaps" ||
            scene.lip_sync_mode === "motion_comic_cuts"
              ? "X"
              : getMouthShapeAtMs(cues, timeMs);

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
              <ComicPuppetSvg
                character={character}
                shotId={shot.shot_id}
                frame={frame}
                localFrame={localFrame}
                fps={scene.fps}
                animFps={scene.anim_fps}
                mouthShape={mouthShape}
              />
            </div>
          );
        })}
      </div>

      {/* Split-screen divider for vertical 9:16 two-speaker comedy */}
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

      {/* Cutaway gag banner */}
      {shot.cutaway_text && (
        <div
          style={{
            position: "absolute",
            top: layout.safeZone.y + 18,
            left: "50%",
            transform: "translateX(-50%) rotate(-1.5deg)",
            padding: "10px 26px",
            backgroundColor: brand.primary,
            border: `4px solid ${brand.secondary}`,
            color: brand.text,
            fontFamily: typo.displayStack,
            fontWeight: 400,
            fontSize: 38,
            zIndex: 10,
            boxShadow: `6px 6px 0 ${brand.muted ?? "#5C5151"}`,
          }}
        >
          {shot.cutaway_text}
        </div>
      )}
    </div>
  );
}

export const snappyFlatToonStylePack: StylePackDefinition = {
  id: "snappy_flat_toon",
  displayName: "Snappy Flat Toon (Expressive Ink & Line Boil)",
  renderShot: renderSnappyFlatToonShot,
};
