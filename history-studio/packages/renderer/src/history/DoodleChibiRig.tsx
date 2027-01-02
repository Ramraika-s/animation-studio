import type { CSSProperties, ReactNode } from "react";
import { Img, Internals } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import { PoofCloudSwap } from "../engine/PoofCloudSwap.js";
import { computeBreathingOffset, quantizeAnimFrame } from "../engine/motion.js";
import type { ShotCharacter } from "../scene/schema.js";
import { FlagFaceChibi } from "./HeyHistoricallyPrimitives.js";
import {
  computeActionPairFrameIndex,
  computeHistoryBlinkState,
  computeMiniCycleIndex,
  computeMiniCycleKinematics,
  computePoseSwapSpring,
  computeSyllableHeadBob,
  computeWalkHopSlideKinematics,
} from "./motion.js";
import type { HistoryComicFxKind, HistoryHeadAngle } from "./schema.js";
import { HISTORY_PALETTE } from "./theme.js";

function SafeHistoryImg(props: { src: string; alt: string; style: CSSProperties }): ReactNode {
  const hasVideoConfig = Boolean(Internals.useUnsafeVideoConfig());
  return hasVideoConfig ? <Img src={props.src} alt={props.alt} style={props.style} /> : <img src={props.src} alt={props.alt} style={props.style} />;
}

export function ComicMicroFx(props: { fx: HistoryComicFxKind; frame: number; fps: number; x?: number; y?: number }): ReactNode {
  const { fx, frame, fps, x = 84, y = -92 } = props;
  const animF = quantizeAnimFrame(frame, fps, 12);
  const step = Math.floor(animF / Math.max(1, Math.round(fps / 12)));
  const pulse = step % 2 === 0 ? 1 : 1.16;
  const drift = (step % 4) * 3;
  const ink = HISTORY_PALETTE.sepiaInk;
  return (
    <g data-component="comic-micro-fx" data-fx-kind={fx} transform={`translate(${x}, ${y - (fx === "sigh_cloud" ? drift : 0)}) scale(${fx === "anger_vein" ? pulse.toFixed(2) : "1"})`}>
      {fx === "anger_vein" ? (
        <g stroke={HISTORY_PALETTE.crimsonAlert} strokeWidth={5.5} strokeLinecap="round" fill="none">
          <path d="M -14 -4 Q -4 -4 -4 -14" /><path d="M 14 -4 Q 4 -4 4 -14" />
          <path d="M -14 4 Q -4 4 -4 14" /><path d="M 14 4 Q 4 4 4 14" />
        </g>
      ) : fx === "sweat_drop" ? (
        <path d={`M 0 ${-16 + drift} Q 13 6 0 18 Q -13 6 0 ${-16 + drift} Z`} fill="#8ECAE6" stroke={ink} strokeWidth={3.5} />
      ) : fx === "exclamation" ? (
        <g>
          <rect x={-7} y={-28} width={14} height={32} rx={6} fill={HISTORY_PALETTE.crimsonAlert} stroke={ink} strokeWidth={3.5} />
          <circle cx={0} cy={14} r={7} fill={HISTORY_PALETTE.crimsonAlert} stroke={ink} strokeWidth={3.5} />
        </g>
      ) : fx === "question" ? (
        <text x={0} y={12} fill={HISTORY_PALETTE.brassGold} stroke={ink} strokeWidth={5} paintOrder="stroke" fontSize={46} fontWeight={900} textAnchor="middle">?</text>
      ) : fx === "sparkle" ? (
        <polygon points="0,-20 5,-5 20,0 5,5 0,20 -5,5 -20,0 -5,-5" fill={HISTORY_PALETTE.brassGold} stroke={ink} strokeWidth={3} />
      ) : (
        <path d="M -18 4 Q -24 -10 -8 -12 Q -2 -24 12 -14 Q 26 -14 22 4 Q 26 14 8 14 L -12 14 Q -22 14 -18 4 Z" fill={HISTORY_PALETTE.parchmentIvory} stroke={ink} strokeWidth={3.5} />
      )}
    </g>
  );
}

export function PoseSmearArcs(props: { opacity: number; direction: "left" | "right" | "up" | "down" }): ReactNode {
  if (props.opacity <= 0.01) return null;
  const side = props.direction === "left" ? 1 : -1;
  return (
    <g data-component="pose-smear-arcs" opacity={props.opacity} strokeLinecap="round" fill="none">
      <path d={`M ${side * 86} -68 Q ${side * 124} -14 ${side * 96} 62`} stroke={HISTORY_PALETTE.sepiaInk} strokeWidth={6} />
      <path d={`M ${side * 102} -50 Q ${side * 138} -8 ${side * 112} 46`} stroke={HISTORY_PALETTE.brassGold} strokeWidth={4} />
    </g>
  );
}

export function ActionPairFlip(props: { frameSrcs: string[]; alt: string; frame: number; fps: number; cycleFps?: number }): ReactNode {
  const activeIdx = computeActionPairFrameIndex({
    frame: props.frame,
    fps: props.fps,
    ...(props.cycleFps !== undefined ? { cycleFps: props.cycleFps } : {}),
    frameCount: props.frameSrcs.length,
  });
  const activeSrc = props.frameSrcs[activeIdx] ?? props.frameSrcs[0]!;
  return (
    <div data-component="action-pair-flip" style={{ position: "relative", width: "100%", height: "100%" }}>
      <SafeHistoryImg src={resolveAssetUrl(activeSrc)} alt={`${props.alt}_f${activeIdx + 1}`} style={{ width: "100%", height: "100%", objectFit: "contain", objectPosition: "center bottom" }} />
    </div>
  );
}

export function MiniCycleSpriteSheet(props: { src: string; alt: string; frame: number; fps: number; animFps: number; layout: "2x2" | "2x1"; frameCount: 2 | 4; holdSteps: number }): ReactNode {
  const idx = computeMiniCycleIndex(props);
  return (
    <div data-component="mini-cycle-sheet" style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      <SafeHistoryImg src={resolveAssetUrl(props.src)} alt={props.alt} style={{ position: "absolute", width: `${idx.cols * 100}%`, height: `${idx.rows * 100}%`, left: `${-idx.col * 100}%`, top: `${-idx.row * 100}%`, maxWidth: "none", objectFit: "contain" }} />
    </div>
  );
}

function getHeadAngleOffset(headAngle: HistoryHeadAngle): { shiftX: number; shiftY: number; tiltDeg: number } {
  switch (headAngle) {
    case "three_quarter_left": return { shiftX: -10, shiftY: 0, tiltDeg: -3 };
    case "three_quarter_right": return { shiftX: 10, shiftY: 0, tiltDeg: 3 };
    case "tilt_left": return { shiftX: -3, shiftY: 2, tiltDeg: -10 };
    case "tilt_right": return { shiftX: 3, shiftY: 2, tiltDeg: 10 };
    case "gaze_up": return { shiftX: 0, shiftY: -7, tiltDeg: -2 };
    case "gaze_down": return { shiftX: 0, shiftY: 7, tiltDeg: 4 };
    default: return { shiftX: 0, shiftY: 0, tiltDeg: 0 };
  }
}

export function CharacterNameplateBadge(props: { nameplate: NonNullable<ShotCharacter["nameplate"]>; fontFamily: string; bottomPx?: number }): ReactNode {
  const { nameplate, fontFamily, bottomPx = -14 } = props;
  return (
    <div data-component="character-nameplate" style={{ position: "absolute", left: "50%", bottom: bottomPx, transform: "translateX(-50%)", padding: "6px 16px", backgroundColor: HISTORY_PALETTE.maritimeSlate, border: `2.5px solid ${HISTORY_PALETTE.brassGold}`, color: HISTORY_PALETTE.agedParchment, fontFamily, whiteSpace: "nowrap", textAlign: "center", zIndex: 8 }}>
      <div style={{ fontSize: 16, fontWeight: 900, letterSpacing: 1 }}>{nameplate.name}</div>
      {(nameplate.rank_badge || nameplate.title) ? (
        <div style={{ fontSize: 12, color: HISTORY_PALETTE.brassGold, fontWeight: 700 }}>{[nameplate.rank_badge, nameplate.title].filter(Boolean).join(" · ")}</div>
      ) : null}
    </div>
  );
}

export function isCharacterActivelySpeakingAtMs(character: ShotCharacter, timeMs: number): boolean {
  if (!character.is_speaking) return false;
  if (character.speech_segments && character.speech_segments.length > 0) {
    return character.speech_segments.some((seg) => timeMs >= seg.start_ms && timeMs < seg.end_ms);
  }
  return true;
}

export function DoodleChibiCharacter(props: {
  character: ShotCharacter;
  frame: number;
  localFrame: number;
  fps: number;
  animFps: number;
  isSpeakingNow: boolean;
  boxWidth: number;
  boxHeight: number;
  displayFont: string;
  hideNameplate?: boolean;
  ambientFilter?: string;
  renderProceduralPuppet: (opts: {
    animFrame: number;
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
}): ReactNode {
  const { character, frame, localFrame, fps, animFps, isSpeakingNow } = props;
  const animFrame = quantizeAnimFrame(frame, fps, animFps);
  const swapSpec = character.pose_swap;
  const spring = swapSpec
    ? computePoseSwapSpring({ localFrame, swapFrame: swapSpec.at_frame, fps, animFps, direction: swapSpec.direction })
    : { phase: "idle" as const, scaleX: 1, scaleY: 1, rotateDeg: 0, translateX: 0, translateY: 0, smearOpacity: 0, isSwapped: false };

  const miniCycle = character.mini_cycle;
  const cycleIdx = miniCycle ? computeMiniCycleIndex({ frame, fps, animFps, layout: miniCycle.layout, frameCount: miniCycle.frame_count, holdSteps: miniCycle.hold_steps }) : null;
  const kin = miniCycle && cycleIdx ? computeMiniCycleKinematics(miniCycle.kind, cycleIdx.stepIndex) : { bodyOffsetX: 0, bodyOffsetY: 0, bodyTiltDeg: 0, leftArmDeg: 0, rightArmDeg: 0, headTiltDeg: 0, impactBurst: false };
  const blink = computeHistoryBlinkState(frame, character.character_id, fps, animFps);
  const bob = computeSyllableHeadBob(isSpeakingNow, animFrame, character.character_id);
  const breathe = computeBreathingOffset(animFrame, character.character_id, fps);
  const angle = getHeadAngleOffset(character.head_angle ?? "front");
  const facingScale = character.facing === "left" ? -1 : 1;

  const isWalkHopSlide = miniCycle?.mode === "single_stride_hop_slide" || miniCycle?.kind === "walk_hop_slide";
  const walkHop = isWalkHopSlide
    ? computeWalkHopSlideKinematics({
        localFrame,
        fps,
        animFps,
        ...(miniCycle?.hop_height_px !== undefined ? { hopHeightPx: miniCycle.hop_height_px } : {}),
        ...(miniCycle?.slide_distance_px !== undefined ? { slideDistancePx: miniCycle.slide_distance_px } : {}),
        facing: character.facing,
      })
    : { translateX: 0, translateY: 0, tiltDeg: 0, stepPhase: 0 };

  const transformStr =
    `scaleX(${facingScale}) ` +
    `translate(${(spring.translateX + kin.bodyOffsetX + walkHop.translateX).toFixed(2)}px, ${(spring.translateY + kin.bodyOffsetY + walkHop.translateY + breathe.translateY + bob.headBobY).toFixed(2)}px) ` +
    `rotate(${(spring.rotateDeg + kin.bodyTiltDeg + walkHop.tiltDeg + bob.headTiltDeg).toFixed(2)}deg) ` +
    `scale(${spring.scaleX.toFixed(4)}, ${spring.scaleY.toFixed(4)})`;

  return (
    <div data-component="doodle-chibi-character" data-rig-character={character.character_id} data-swap-phase={spring.phase} data-speaking-cadence={isSpeakingNow ? "active" : "idle"} style={{ position: "relative", width: "100%", height: "100%", transformOrigin: "center bottom" }}>
      <div data-layer="contact-shadow" style={{ position: "absolute", left: "18%", right: "18%", bottom: 4, height: 22, borderRadius: "50%", backgroundColor: HISTORY_PALETTE.contactShadow, pointerEvents: "none", zIndex: 0 }} />
      <div style={{ position: "relative", width: "100%", height: "100%", transform: transformStr, transformOrigin: "center bottom", zIndex: 2, ...(props.ambientFilter ? { filter: props.ambientFilter } : {}) }}>
        {character.faction_flag ? (
          <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <FlagFaceChibi flag={character.faction_flag} uniformColor={character.rig_overrides?.outfit_color ?? "#355070"} size={Math.round(Math.min(props.boxWidth, props.boxHeight) * 0.72)} headBobY={bob.headBobY} uid={character.character_id} />
          </div>
        ) : miniCycle?.frame_srcs && miniCycle.frame_srcs.length >= 2 ? (
          <ActionPairFlip frameSrcs={miniCycle.frame_srcs} alt={character.character_id} frame={frame} fps={fps} {...(miniCycle.cycle_fps !== undefined ? { cycleFps: miniCycle.cycle_fps } : {})} />
        ) : miniCycle?.sprite_sheet_src ? (
          <MiniCycleSpriteSheet src={miniCycle.sprite_sheet_src} alt={character.character_id} frame={frame} fps={fps} animFps={animFps} layout={miniCycle.layout} frameCount={miniCycle.frame_count} holdSteps={miniCycle.hold_steps} />
        ) : character.image_src ? (
          <SafeHistoryImg src={resolveAssetUrl(character.image_src)} alt={character.character_id} style={{ width: "100%", height: "100%", objectFit: "contain", objectPosition: "center bottom" }} />
        ) : (
          props.renderProceduralPuppet({
            animFrame,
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
      {swapSpec ? <PoofCloudSwap framesSinceSwap={localFrame - swapSpec.at_frame} durationFrames={8} /> : null}
      {!props.hideNameplate && character.nameplate ? <CharacterNameplateBadge nameplate={character.nameplate} fontFamily={props.displayFont} /> : null}
    </div>
  );
}
