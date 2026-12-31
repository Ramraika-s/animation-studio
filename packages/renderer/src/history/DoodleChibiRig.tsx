import type { CSSProperties, ReactNode } from "react";
import { Img, Internals } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import {
  computeBreathingOffset,
  quantizeAnimFrame,
  type RhubarbMouthShape,
} from "../engine/motion.js";
import type { ShotCharacter } from "../scene/schema.js";
import { computeScaledMouthAnchor } from "../styles/noirManhwaCinema.js";
import {
  computeActionPairFrameIndex,
  computeHistoryBlinkState,
  computeMiniCycleIndex,
  computeMiniCycleKinematics,
  computePoseSwapSpring,
  computeSyllableHeadBob,
  computeWalkHopSlideKinematics,
} from "./motion.js";
import type {
  HistoryComicFxKind,
  HistoryHeadAngle,
} from "./schema.js";
import { HISTORY_PALETTE } from "./theme.js";

function SafeHistoryImg(props: {
  src: string;
  alt: string;
  style: CSSProperties;
}): ReactNode {
  const hasVideoConfig = Boolean(Internals.useUnsafeVideoConfig());
  return hasVideoConfig ? (
    <Img src={props.src} alt={props.alt} style={props.style} />
  ) : (
    <img src={props.src} alt={props.alt} style={props.style} />
  );
}

/**
 * Layer 3 — Hand-inked sepia-ink mouth shapes projected onto calibrated `mouth_anchor`
 * for forged transparent character sprites (`image_src`), using episode-absolute `timeMs`.
 */
export function HandInkedMouthOverlay(props: {
  character: ShotCharacter;
  mouthShape: RhubarbMouthShape;
  boxWidth: number;
  boxHeight: number;
}): ReactNode {
  const { character, mouthShape, boxWidth, boxHeight } = props;
  if (!character.mouth_anchor) return null;
  const activeMouth: RhubarbMouthShape = character.is_speaking ? mouthShape : "X";
  const projected = computeScaledMouthAnchor({
    anchor: character.mouth_anchor,
    sourceWidth: character.source_width ?? 768,
    sourceHeight: character.source_height ?? 1024,
    boxWidth,
    boxHeight,
    objectFit: "contain",
    mirrored: character.facing === "left",
  });
  if (!projected.visible) return null;
  const ink = HISTORY_PALETTE.sepiaInk;
  const sz = Math.max(20, Math.round(48 * projected.scale));

  return (
    <div
      data-overlay="history-inked-mouth"
      data-mouth-shape={activeMouth}
      style={{
        position: "absolute",
        left: projected.x,
        top: projected.y,
        width: sz,
        height: sz,
        transform: `translate(-50%, -50%) rotate(${projected.rotation}deg)`,
        pointerEvents: "none",
        zIndex: 6,
      }}
    >
      <svg width={sz} height={sz} viewBox="-26 -20 52 40" style={{ display: "block" }}>
        {activeMouth === "D" || activeMouth === "H" ? (
          <g>
            <ellipse cx={0} cy={2} rx={19} ry={13} fill="#6E1E22" stroke={ink} strokeWidth={4} />
            <rect x={-11} y={-8} width={22} height={5} rx={2} fill={HISTORY_PALETTE.parchmentIvory} />
          </g>
        ) : activeMouth === "C" || activeMouth === "E" ? (
          <ellipse cx={0} cy={2} rx={15} ry={9} fill="#7B2428" stroke={ink} strokeWidth={4} />
        ) : activeMouth === "B" || activeMouth === "F" ? (
          <rect x={-13} y={-4} width={26} height={8} rx={4} fill={HISTORY_PALETTE.parchmentIvory} stroke={ink} strokeWidth={3.5} />
        ) : activeMouth === "G" ? (
          <circle cx={0} cy={2} r={7} fill="#7B2428" stroke={ink} strokeWidth={3.8} />
        ) : (
          <line x1={-14} y1={2} x2={14} y2={2} stroke={ink} strokeWidth={4.8} strokeLinecap="round" />
        )}
      </svg>
    </div>
  );
}

/**
 * Layer 3 — `12 fps`-quantized hand-inked comic micro-FX framing the character's head.
 */
export function ComicMicroFx(props: {
  fx: HistoryComicFxKind;
  frame: number;
  fps: number;
  x?: number;
  y?: number;
}): ReactNode {
  const { fx, frame, fps, x = 84, y = -92 } = props;
  const animF = quantizeAnimFrame(frame, fps, 12);
  const step = Math.floor(animF / Math.max(1, Math.round(fps / 12)));
  const pulse = step % 2 === 0 ? 1 : 1.16;
  const drift = (step % 4) * 3;
  const ink = HISTORY_PALETTE.sepiaInk;

  return (
    <g
      data-component="comic-micro-fx"
      data-fx-kind={fx}
      transform={`translate(${x}, ${y - (fx === "sigh_cloud" ? drift : 0)}) scale(${fx === "anger_vein" ? pulse.toFixed(2) : "1"})`}
    >
      {fx === "anger_vein" ? (
        <g stroke={HISTORY_PALETTE.crimsonAlert} strokeWidth={5.5} strokeLinecap="round" fill="none">
          <path d="M -14 -4 Q -4 -4 -4 -14" />
          <path d="M 14 -4 Q 4 -4 4 -14" />
          <path d="M -14 4 Q -4 4 -4 14" />
          <path d="M 14 4 Q 4 4 4 14" />
        </g>
      ) : fx === "sweat_drop" ? (
        <path
          d={`M 0 ${-16 + drift} Q 13 6 0 18 Q -13 6 0 ${-16 + drift} Z`}
          fill="#8ECAE6"
          stroke={ink}
          strokeWidth={3.5}
          strokeLinejoin="round"
        />
      ) : fx === "sigh_cloud" ? (
        <path
          d="M -18 4 Q -24 -10 -8 -12 Q -2 -24 12 -14 Q 26 -14 22 4 Q 26 14 8 14 L -12 14 Q -22 14 -18 4 Z"
          fill={HISTORY_PALETTE.parchmentIvory}
          stroke={ink}
          strokeWidth={3.5}
          strokeLinejoin="round"
        />
      ) : fx === "exclamation" ? (
        <g>
          <rect x={-7} y={-28} width={14} height={32} rx={6} fill={HISTORY_PALETTE.crimsonAlert} stroke={ink} strokeWidth={3.5} />
          <circle cx={0} cy={14} r={7} fill={HISTORY_PALETTE.crimsonAlert} stroke={ink} strokeWidth={3.5} />
        </g>
      ) : fx === "question" ? (
        <text
          x={0}
          y={12}
          fill={HISTORY_PALETTE.brassGold}
          stroke={ink}
          strokeWidth={5}
          paintOrder="stroke"
          fontSize={46}
          fontWeight={900}
          textAnchor="middle"
        >
          ?
        </text>
      ) : fx === "sparkle" ? (
        <polygon
          points="0,-20 5,-5 20,0 5,5 0,20 -5,5 -20,0 -5,-5"
          fill={HISTORY_PALETTE.brassGold}
          stroke={ink}
          strokeWidth={3}
        />
      ) : (
        <g fill="#8ECAE6" stroke={ink} strokeWidth={3}>
          <circle cx={-10} cy={-4} r={7} />
          <circle cx={8} cy={-12} r={5} />
          <circle cx={14} cy={4} r={6} />
        </g>
      )}
    </g>
  );
}

/**
 * Layer 1 — Hand-inked smear / whoosh arcs shown strictly during `smear` and `overshoot` phases.
 */
export function PoseSmearArcs(props: {
  opacity: number;
  direction: "left" | "right" | "up" | "down";
}): ReactNode {
  if (props.opacity <= 0.01) return null;
  const side = props.direction === "left" ? 1 : -1;
  return (
    <g
      data-component="pose-smear-arcs"
      opacity={props.opacity}
      strokeLinecap="round"
      fill="none"
    >
      <path d={`M ${side * 86} -68 Q ${side * 124} -14 ${side * 96} 62`} stroke={HISTORY_PALETTE.sepiaInk} strokeWidth={6} />
      <path d={`M ${side * 102} -50 Q ${side * 138} -8 ${side * 112} 46`} stroke={HISTORY_PALETTE.brassGold} strokeWidth={4} />
      <path d={`M ${side * 72} -82 Q ${side * 108} -24 ${side * 82} 36`} stroke={HISTORY_PALETTE.agedParchment} strokeWidth={3.5} />
    </g>
  );
}

/**
 * Layer 2 — Planted 2-frame (or 2–4f) separate-PNG micro-beat action pair flipper
 * (`slam_up`/`slam_down`, `wave_l`/`wave_r`) with grounded `center bottom` stability.
 */
export function ActionPairFlip(props: {
  frameSrcs: string[];
  alt: string;
  frame: number;
  fps: number;
  cycleFps?: number;
}): ReactNode {
  const activeIdx = computeActionPairFrameIndex({
    frame: props.frame,
    fps: props.fps,
    ...(props.cycleFps !== undefined ? { cycleFps: props.cycleFps } : {}),
    frameCount: props.frameSrcs.length,
  });
  const activeSrc = props.frameSrcs[activeIdx] ?? props.frameSrcs[0]!;
  return (
    <div
      data-component="action-pair-flip"
      data-action-frame-index={activeIdx}
      data-action-frame-count={props.frameSrcs.length}
      style={{ position: "relative", width: "100%", height: "100%" }}
    >
      <SafeHistoryImg
        src={resolveAssetUrl(activeSrc)}
        alt={`${props.alt}_f${activeIdx + 1}`}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          objectPosition: "center bottom",
        }}
      />
    </div>
  );
}

/**
 * Layer 2 — Deterministic `2x2` or `2x1` sprite-sheet cropper playing on `12 fps` twos.
 */
export function MiniCycleSpriteSheet(props: {
  src: string;
  alt: string;
  frame: number;
  fps: number;
  animFps: number;
  layout: "2x2" | "2x1";
  frameCount: 2 | 4;
  holdSteps: number;
}): ReactNode {
  const idx = computeMiniCycleIndex({
    frame: props.frame,
    fps: props.fps,
    animFps: props.animFps,
    layout: props.layout,
    frameCount: props.frameCount,
    holdSteps: props.holdSteps,
  });
  return (
    <div
      data-component="mini-cycle-sheet"
      data-cycle-step={idx.stepIndex}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
      }}
    >
      <SafeHistoryImg
        src={resolveAssetUrl(props.src)}
        alt={props.alt}
        style={{
          position: "absolute",
          width: `${idx.cols * 100}%`,
          height: `${idx.rows * 100}%`,
          left: `${-idx.col * 100}%`,
          top: `${-idx.row * 100}%`,
          maxWidth: "none",
          objectFit: "contain",
        }}
      />
    </div>
  );
}

function getHeadAngleOffset(headAngle: HistoryHeadAngle): {
  shiftX: number;
  shiftY: number;
  tiltDeg: number;
} {
  switch (headAngle) {
    case "three_quarter_left":
      return { shiftX: -10, shiftY: 0, tiltDeg: -3 };
    case "three_quarter_right":
      return { shiftX: 10, shiftY: 0, tiltDeg: 3 };
    case "tilt_left":
      return { shiftX: -3, shiftY: 2, tiltDeg: -10 };
    case "tilt_right":
      return { shiftX: 3, shiftY: 2, tiltDeg: 10 };
    case "gaze_up":
      return { shiftX: 0, shiftY: -7, tiltDeg: -2 };
    case "gaze_down":
      return { shiftX: 0, shiftY: 7, tiltDeg: 4 };
    default:
      return { shiftX: 0, shiftY: 0, tiltDeg: 0 };
  }
}

export function CharacterNameplateBadge(props: {
  nameplate: NonNullable<ShotCharacter["nameplate"]>;
  fontFamily: string;
  bottomPx?: number;
}): ReactNode {
  const { nameplate, fontFamily, bottomPx = -14 } = props;
  return (
    <div
      data-component="character-nameplate"
      style={{
        position: "absolute",
        left: "50%",
        bottom: bottomPx,
        transform: "translateX(-50%)",
        padding: "6px 16px",
        backgroundColor: HISTORY_PALETTE.maritimeSlate,
        border: `2.5px solid ${HISTORY_PALETTE.brassGold}`,
        boxShadow: "0 6px 16px rgba(0,0,0,0.45)",
        color: HISTORY_PALETTE.agedParchment,
        fontFamily,
        whiteSpace: "nowrap",
        textAlign: "center",
        zIndex: 8,
      }}
    >
      <div style={{ fontSize: 16, fontWeight: 900, letterSpacing: 1 }}>
        {nameplate.name}
      </div>
      {(nameplate.rank_badge || nameplate.title) ? (
        <div style={{ fontSize: 12, color: HISTORY_PALETTE.brassGold, fontWeight: 700, letterSpacing: 0.8 }}>
          {[nameplate.rank_badge, nameplate.title].filter(Boolean).join(" · ")}
        </div>
      ) : null}
    </div>
  );
}

/**
 * *Historically*-style acting & lip-sync gate:
 * Characters default to crisp `12 fps` pose/expression swaps with closed/styled mouths
 * during narration, activating punchy open-mouth lip-sync swaps ONLY when `is_speaking`
 * is true (and, if `lip_sync_segments` are provided, strictly inside an active segment).
 */
export function isCharacterActivelySpeakingAtMs(
  character: ShotCharacter,
  timeMs: number,
): boolean {
  if (!character.is_speaking) return false;
  if (character.acting_mode === "narrated_pose_swaps" && !character.lip_sync_segments) {
    return true;
  }
  if (character.lip_sync_segments && character.lip_sync_segments.length > 0) {
    return character.lip_sync_segments.some(
      (seg) => timeMs >= seg.start_ms && timeMs < seg.end_ms,
    );
  }
  return true;
}

/**
 * Full v2 Buried Timeline Doodle-Chibi character wrapper combining:
 * - Layer 1: `12 fps` pose-swap cartoon physics spring + smear arcs
 * - Layer 2: `2–4f` forged mini-cycle sprite sheet OR procedural kinematics
 * - Layer 3: `12 fps` auto-blinks, syllable head bob, hand-inked mouth swaps, comic micro-FX
 * - Grounding contact shadow ellipse + optional brass nameplate
 */
export function DoodleChibiCharacter(props: {
  character: ShotCharacter;
  frame: number;
  localFrame: number;
  fps: number;
  animFps: number;
  mouthShape: RhubarbMouthShape;
  boxWidth: number;
  boxHeight: number;
  displayFont: string;
  hideNameplate?: boolean;
  allowProceduralFallback?: boolean;
  isMouthActive?: boolean;
  renderProceduralPuppet: (opts: {
    animFrame: number;
    mouthShape: RhubarbMouthShape;
    extraHeadTiltDeg: number;
    extraHeadBobY: number;
    headOffsetX: number;
    headOffsetY: number;
    leftArmDeg: number;
    rightArmDeg: number;
    bodyTiltDeg: number;
    bodyOffsetX: number;
    bodyOffsetY: number;
    isBlinking: boolean;
    smearOpacity: number;
    smearDirection: "left" | "right" | "up" | "down";
    impactBurst: boolean;
  }) => ReactNode;
  ambientFilter?: string;
}): ReactNode {
  const { character, frame, localFrame, fps, animFps, mouthShape, boxWidth, boxHeight } = props;
  const animFrame = quantizeAnimFrame(frame, fps, animFps);

  // Layer 1: pose-swap spring
  const swapSpec = character.pose_swap;
  const spring = swapSpec
    ? computePoseSwapSpring({
        localFrame,
        swapFrame: swapSpec.at_frame,
        fps,
        animFps,
        direction: swapSpec.direction,
      })
    : {
        phase: "idle" as const,
        scaleX: 1,
        scaleY: 1,
        rotateDeg: 0,
        translateX: 0,
        translateY: 0,
        smearOpacity: 0,
        isSwapped: false,
      };

  // Layer 2: mini-cycle kinematics / sprite-sheet index
  const miniCycle = character.mini_cycle;
  const cycleIdx = miniCycle
    ? computeMiniCycleIndex({
        frame,
        fps,
        animFps,
        layout: miniCycle.layout,
        frameCount: miniCycle.frame_count,
        holdSteps: miniCycle.hold_steps,
      })
    : null;
  const kin = miniCycle && cycleIdx
    ? computeMiniCycleKinematics(miniCycle.kind, cycleIdx.stepIndex)
    : {
        bodyOffsetX: 0,
        bodyOffsetY: 0,
        bodyTiltDeg: 0,
        leftArmDeg: 0,
        rightArmDeg: 0,
        headTiltDeg: 0,
        impactBurst: false,
      };

  // Layer 3: secondary life
  const blink = computeHistoryBlinkState(frame, character.character_id, fps, animFps);
  const bob = computeSyllableHeadBob(mouthShape, animFrame, character.is_speaking, character.character_id);
  const breathe = computeBreathingOffset(animFrame, character.character_id, fps);
  const angle = getHeadAngleOffset(character.head_angle ?? "front");
  const facingScale = character.facing === "left" ? -1 : 1;

  const isWalkHopSlide =
    miniCycle?.mode === "single_stride_hop_slide" || miniCycle?.kind === "walk_hop_slide";
  const walkHop = isWalkHopSlide
    ? computeWalkHopSlideKinematics({
        localFrame,
        fps,
        animFps,
        ...(miniCycle?.hop_height_px !== undefined ? { hopHeightPx: miniCycle.hop_height_px } : {}),
        ...(miniCycle?.slide_distance_px !== undefined
          ? { slideDistancePx: miniCycle.slide_distance_px }
          : {}),
        facing: character.facing,
      })
    : { translateX: 0, translateY: 0, tiltDeg: 0, stepPhase: 0 };

  const transformStr =
    `scaleX(${facingScale}) ` +
    `translate(${(spring.translateX + kin.bodyOffsetX + walkHop.translateX).toFixed(2)}px, ${(spring.translateY + kin.bodyOffsetY + walkHop.translateY + breathe.translateY).toFixed(2)}px) ` +
    `rotate(${(spring.rotateDeg + kin.bodyTiltDeg + walkHop.tiltDeg).toFixed(2)}deg) ` +
    `scale(${spring.scaleX.toFixed(4)}, ${spring.scaleY.toFixed(4)})`;

  const isMouthActive = props.isMouthActive ?? character.is_speaking;
  const effectiveActingMode = isMouthActive ? "active_dialogue" : "narrated_pose_swaps";
  const hasActionPair = Boolean(miniCycle?.frame_srcs && miniCycle.frame_srcs.length >= 2);
  const hasForgedSprite = Boolean(
    hasActionPair || miniCycle?.sprite_sheet_src || character.image_src,
  );
  if (!hasForgedSprite && props.allowProceduralFallback === false) {
    throw new Error(
      `Procedural SVG fallback blocked for history character "${character.character_id}". Provide a forged image_src or set allow_procedural_fallback: true for dev/tests.`,
    );
  }

  return (
    <div
      data-component="doodle-chibi-character"
      data-rig-character={character.character_id}
      data-swap-phase={spring.phase}
      data-walk-hop-slide={isWalkHopSlide ? "true" : "false"}
      data-head-angle={character.head_angle ?? "front"}
      data-acting-mode={effectiveActingMode}
      data-mouth-active={isMouthActive ? "true" : "false"}
      data-procedural-fallback={hasForgedSprite ? "false" : "true"}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        transformOrigin: "center bottom",
      }}
    >
      {/* Grounding contact shadow ellipse */}
      <div
        data-layer="contact-shadow"
        style={{
          position: "absolute",
          left: "18%",
          right: "18%",
          bottom: 4,
          height: 22,
          borderRadius: "50%",
          backgroundColor: HISTORY_PALETTE.contactShadow,
          pointerEvents: "none",
          zIndex: 0,
        }}
      />

      <div
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          transform: transformStr,
          transformOrigin: "center bottom",
          zIndex: 2,
          ...(hasForgedSprite && props.ambientFilter ? { filter: props.ambientFilter } : {}),
        }}
      >
        {hasActionPair && miniCycle?.frame_srcs ? (
          <>
            <ActionPairFlip
              frameSrcs={miniCycle.frame_srcs}
              alt={character.character_id}
              frame={frame}
              fps={fps}
              {...(miniCycle.cycle_fps !== undefined ? { cycleFps: miniCycle.cycle_fps } : {})}
            />
            <HandInkedMouthOverlay
              character={character}
              mouthShape={mouthShape}
              boxWidth={boxWidth}
              boxHeight={boxHeight}
            />
          </>
        ) : miniCycle?.sprite_sheet_src ? (
          <>
            <MiniCycleSpriteSheet
              src={miniCycle.sprite_sheet_src}
              alt={character.character_id}
              frame={frame}
              fps={fps}
              animFps={animFps}
              layout={miniCycle.layout}
              frameCount={miniCycle.frame_count}
              holdSteps={miniCycle.hold_steps}
            />
            <HandInkedMouthOverlay
              character={character}
              mouthShape={mouthShape}
              boxWidth={boxWidth}
              boxHeight={boxHeight}
            />
          </>
        ) : character.image_src ? (
          <>
            <SafeHistoryImg
              src={resolveAssetUrl(character.image_src)}
              alt={character.character_id}
              style={{ width: "100%", height: "100%", objectFit: "contain", objectPosition: "center bottom" }}
            />
            <HandInkedMouthOverlay
              character={character}
              mouthShape={mouthShape}
              boxWidth={boxWidth}
              boxHeight={boxHeight}
            />
          </>
        ) : (
          props.renderProceduralPuppet({
            animFrame,
            mouthShape,
            extraHeadTiltDeg: angle.tiltDeg + bob.headTiltDeg + kin.headTiltDeg,
            extraHeadBobY: bob.headBobY,
            headOffsetX: angle.shiftX,
            headOffsetY: angle.shiftY,
            leftArmDeg: kin.leftArmDeg,
            rightArmDeg: kin.rightArmDeg,
            bodyTiltDeg: kin.bodyTiltDeg,
            bodyOffsetX: kin.bodyOffsetX,
            bodyOffsetY: kin.bodyOffsetY,
            isBlinking: blink.isBlinking,
            smearOpacity: swapSpec?.show_smear_accent === false ? 0 : spring.smearOpacity,
            smearDirection: swapSpec?.direction ?? "right",
            impactBurst: kin.impactBurst,
          })
        )}
      </div>

      {!props.hideNameplate && character.nameplate ? (
        <CharacterNameplateBadge nameplate={character.nameplate} fontFamily={props.displayFont} />
      ) : null}
    </div>
  );
}
