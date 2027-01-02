import type { ReactNode } from "react";
import { Img, Internals } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import { PoofCloudSwap } from "../engine/PoofCloudSwap.js";
import {
  computeBlinkState,
  computeBreathingOffset,
  computeLineBoilSeed,
  computeSpeakingCadenceTransform,
  computeSquashStretch,
  isSpeakingAtMs,
  seededRandom,
} from "../engine/motion.js";
import { getGenreTypography } from "../overlays/fonts.js";
import type { ShotCharacter } from "../scene/schema.js";
import type { StylePackDefinition, StylePackRendererProps } from "./registry.js";

function SafeToonImg(props: { src: string; alt: string; style: React.CSSProperties }): ReactNode {
  const hasCfg = Boolean(Internals.useUnsafeVideoConfig());
  return hasCfg ? <Img src={props.src} alt={props.alt} style={props.style} /> : <img src={props.src} alt={props.alt} style={props.style} />;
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

export function ComicPuppetSvg(props: {
  character: ShotCharacter;
  frame: number;
  localFrame: number;
  fps: number;
  animFps: number;
  isSpeakingNow: boolean;
  shotId?: string;
}): ReactNode {
  const { character, frame, localFrame, fps, animFps, isSpeakingNow } = props;
  const boilSeed = computeLineBoilSeed(frame, fps, animFps);
  const filterId = `rg-boil-${(props.shotId ?? "shot").replace(/[^a-z0-9_-]+/gi, "_")}-${character.character_id.replace(/[^a-z0-9_-]+/gi, "_")}-${boilSeed}`;
  const ov = character.rig_overrides;
  const ink = ov?.ink_color ?? "#1A1A1A";
  const skin = ov?.skin_color ?? "#FBF9F6";
  const outfit = ov?.outfit_color ?? (seededRandom(`outfit:${character.character_id}`) > 0.5 ? "#EF476F" : "#3A86FF");
  const headShape = ov?.head_shape ?? "round";
  const blink = computeBlinkState(frame, character.character_id, fps);
  const breathe = computeBreathingOffset(frame, character.character_id, fps);
  const squash = computeSquashStretch(localFrame, fps, isSpeakingNow ? 0.06 : 0.03);
  const cadence = computeSpeakingCadenceTransform(frame, fps, animFps, isSpeakingNow, character.character_id);
  const flipX = character.facing === "left" ? -1 : 1;
  const eyeRy = Math.max(1.5, 11 * blink.eyeOpenness);

  return (
    <svg viewBox="-160 -200 320 460" width="100%" height="100%" style={{ overflow: "visible" }} data-style-pack="snappy_flat_toon" data-character-id={character.character_id} data-speaking-cadence={cadence.active ? "active" : "idle"}>
      <defs>
        <filter id={filterId}>
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves={2} seed={boilSeed} result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale={2.2} />
        </filter>
      </defs>
      <g filter={`url(#${filterId})`} transform={`translate(0, ${(breathe.translateY + cadence.headBobY).toFixed(2)}) rotate(${cadence.tiltDeg}) scale(${(flipX * squash.scaleX * cadence.scaleX).toFixed(4)}, ${(squash.scaleY * breathe.scaleY * cadence.scaleY).toFixed(4)})`}>
        <path d="M -68 70 Q -76 210 -56 245 L 56 245 Q 76 210 68 70 Q 0 42 -68 70 Z" fill={outfit} stroke={ink} strokeWidth={7} strokeLinejoin="round" />
        {headShape === "square" ? (
          <rect x={-78} y={-110} width={156} height={156} rx={36} fill={skin} stroke={ink} strokeWidth={7} />
        ) : headShape === "oval" ? (
          <ellipse cx={0} cy={-30} rx={72} ry={88} fill={skin} stroke={ink} strokeWidth={7} />
        ) : (
          <circle cx={0} cy={-30} r={80} fill={skin} stroke={ink} strokeWidth={7} />
        )}
        <path d={ov?.hair_style === "spiky" ? "M -76 -58 L -64 -132 L -28 -108 L 0 -146 L 28 -108 L 64 -132 L 76 -58 Q 0 -92 -76 -58 Z" : "M -78 -56 Q -72 -128 0 -122 Q 72 -128 78 -56 Q 0 -86 -78 -56 Z"} fill="#22222B" stroke={ink} strokeWidth={6} strokeLinejoin="round" />
        <g transform="translate(0, -14)">
          <ellipse cx={-30} cy={0} rx={9} ry={eyeRy} fill={ink} />
          <ellipse cx={30} cy={0} rx={9} ry={eyeRy} fill={ink} />
          {renderEyebrows(character.expression, ink)}
        </g>
        <path d={character.expression === "shocked" ? "M -14 24 Q 0 38 14 24" : character.expression === "smirk" ? "M -16 24 Q 6 30 20 18" : "M -16 24 L 16 24"} stroke={ink} strokeWidth={5} fill="none" strokeLinecap="round" />
      </g>
      <desc>{`boil:${boilSeed}`}</desc>
    </svg>
  );
}

function renderSnappyFlatToonShot(props: StylePackRendererProps): ReactNode {
  const { scene, shot, frame, localFrame, timeMs, layout, brand, speechIntervalsByCharacter } = props;
  const typo = getGenreTypography("snappy_flat_toon", scene.language);
  const isWhipPan = shot.camera.transition === "whip_pan" && localFrame < 6;
  const whipOffset = isWhipPan ? (6 - localFrame) * 45 : 0;
  const bgSrc = shot.location_layers?.background ?? shot.location_image_src ?? shot.cg_plate_src;

  return (
    <div style={{ position: "relative", width: layout.canvasWidth, height: layout.canvasHeight, backgroundColor: brand.background, overflow: "hidden" }} data-style-pack="snappy_flat_toon" data-backdrop-mode={shot.backdrop_mode ?? "location"}>
      {bgSrc ? (
        <SafeToonImg src={resolveAssetUrl(bgSrc)} alt={shot.location_id} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
      ) : (
        <div style={{ position: "absolute", inset: 0, backgroundImage: `radial-gradient(${brand.muted ?? "#5C5151"}44 1.25px, transparent 1.25px)`, backgroundSize: "14px 14px" }} />
      )}

      <div style={{ position: "absolute", inset: 0, transform: `translate(${layout.cameraTranslateX + whipOffset}px, ${layout.cameraTranslateY}px) scale(${layout.cameraScale})`, transformOrigin: "center center" }}>
        {layout.placements.map((placement) => {
          const character = shot.characters.find((c) => c.character_id === placement.character_id);
          if (!character) return null;
          const speakingNow = character.is_speaking || isSpeakingAtMs(speechIntervalsByCharacter?.[character.character_id], timeMs);
          const cadence = computeSpeakingCadenceTransform(frame, scene.fps, scene.anim_fps, speakingNow, character.character_id);
          return (
            <div key={`${shot.shot_id}-${character.character_id}`} style={{ position: "absolute", left: placement.x, top: placement.y, width: placement.width, height: placement.height, zIndex: placement.zIndex }}>
              {character.image_src ? (
                <div style={{ position: "relative", width: "100%", height: "100%", transform: `translateY(${cadence.headBobY}px) rotate(${cadence.tiltDeg}deg) scale(${(character.facing === "left" ? -1 : 1) * cadence.scaleX}, ${cadence.scaleY})`, transformOrigin: "center bottom" }}>
                  <SafeToonImg src={resolveAssetUrl(character.image_src)} alt={character.character_id} style={{ width: "100%", height: "100%", objectFit: "contain", objectPosition: "center bottom" }} />
                </div>
              ) : (
                <ComicPuppetSvg character={character} shotId={shot.shot_id} frame={frame} localFrame={localFrame} fps={scene.fps} animFps={scene.anim_fps} isSpeakingNow={speakingNow} />
              )}
              {character.pose_swap ? <PoofCloudSwap framesSinceSwap={localFrame - character.pose_swap.at_frame} durationFrames={8} fillColor="#EFE3E3" strokeColor="#1E1B1B" accentColor="#9E3E3F" /> : null}
            </div>
          );
        })}
      </div>

      {layout.dividerY !== null ? (
        <div style={{ position: "absolute", left: layout.safeZone.x, width: layout.safeZone.width, top: layout.dividerY - 3, height: 6, backgroundColor: brand.primary }} />
      ) : null}

      {shot.cutaway_text ? (
        <div style={{ position: "absolute", top: layout.safeZone.y + 18, left: "50%", transform: "translateX(-50%) rotate(-1.5deg)", padding: "10px 26px", backgroundColor: brand.primary, border: `4px solid ${brand.secondary}`, color: brand.text, fontFamily: typo.displayStack, fontSize: 38, zIndex: 10, boxShadow: `6px 6px 0 ${brand.muted ?? "#5C5151"}` }}>
          {shot.cutaway_text}
        </div>
      ) : null}
    </div>
  );
}

export const snappyFlatToonStylePack: StylePackDefinition = {
  id: "snappy_flat_toon",
  displayName: "Snappy Flat Toon (Zero Survival Skills v3)",
  renderShot: renderSnappyFlatToonShot,
};
