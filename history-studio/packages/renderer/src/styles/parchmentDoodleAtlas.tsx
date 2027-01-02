import type { ReactNode } from "react";
import { Img, Internals } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import { computeBlinkState, isSpeakingAtMs, quantizeAnimFrame } from "../engine/motion.js";
import { DoodleChibiCharacter, ComicMicroFx, PoseSmearArcs, isCharacterActivelySpeakingAtMs } from "../history/DoodleChibiRig.js";
import { CinematicSeriesOutro } from "../history/CinematicSeriesOutro.js";
import { ComicQuadMontage, EraMiniMapHud, MapChibiTokenOverlay, SoldierCloneFormation } from "../history/HeyHistoricallyPrimitives.js";
import { ForegroundSilhouetteFrame, computeRackFocusBlurs } from "../history/HistoryCinematography.js";
import { HistoryGagRenderer } from "../history/HistoryGags.js";
import { HistoryStoryOverlayRenderer, QuantizedFlf2vLayer } from "../history/HistoryStoryOverlays.js";
import { ForegroundOcclusionPlane, ModularVehicleRig, ParchmentBackdrop } from "../history/ParchmentBackdrop.js";
import { HISTORY_PALETTE } from "../history/theme.js";
import { getGenreTypography } from "../overlays/fonts.js";
import { VintageAtlasMap } from "../maps/VintageAtlasMap.js";
import type { ShotCharacter } from "../scene/schema.js";
import type { StylePackDefinition, StylePackRendererProps } from "./registry.js";

function SafeSceneImg(props: { src: string; alt: string; style: React.CSSProperties }): ReactNode {
  const hasCfg = Boolean(Internals.useUnsafeVideoConfig());
  return hasCfg ? <Img src={props.src} alt={props.alt} style={props.style} /> : <img src={props.src} alt={props.alt} style={props.style} />;
}

function ProceduralDoodlePuppet(props: {
  character: ShotCharacter;
  extraHeadTiltDeg: number;
  extraHeadBobY: number;
  headOffsetX: number;
  headOffsetY: number;
  isBlinking: boolean;
  smearOpacity: number;
  smearDirection: "left" | "right" | "up" | "down";
  frame: number;
  fps: number;
}): ReactNode {
  const ink = HISTORY_PALETTE.sepiaInk;
  const skin = props.character.rig_overrides?.skin_color ?? HISTORY_PALETTE.parchmentIvory;
  const outfit = props.character.rig_overrides?.outfit_color ?? "#355070";
  const eyeRy = props.isBlinking ? 1.5 : 8;
  return (
    <svg viewBox="-140 -180 280 420" width="100%" height="100%" style={{ overflow: "visible" }}>
      <PoseSmearArcs opacity={props.smearOpacity} direction={props.smearDirection} />
      <path d="M -56 64 Q -62 180 -44 218 L 44 218 Q 62 180 56 64 Q 0 42 -56 64 Z" fill={outfit} stroke={ink} strokeWidth={7} strokeLinejoin="round" />
      <g transform={`translate(${props.headOffsetX}, ${props.headOffsetY + props.extraHeadBobY}) rotate(${props.extraHeadTiltDeg})`}>
        <circle cx={0} cy={-26} r={68} fill={skin} stroke={ink} strokeWidth={7} />
        <ellipse cx={-24} cy={-22} rx={7} ry={eyeRy} fill={ink} />
        <ellipse cx={24} cy={-22} rx={7} ry={eyeRy} fill={ink} />
        <line x1={-14} y1={14} x2={14} y2={14} stroke={ink} strokeWidth={5} strokeLinecap="round" />
      </g>
      {props.character.comic_fx ? <ComicMicroFx fx={props.character.comic_fx} frame={props.frame} fps={props.fps} /> : null}
    </svg>
  );
}

function renderParchmentDoodleAtlasShot(props: StylePackRendererProps): ReactNode {
  const { scene, shot, frame, localFrame, timeMs, shotProgress, layout, brand, speechIntervalsByCharacter } = props;
  const typo = getGenreTypography("parchment_doodle_atlas", scene.language);
  const isVertical = layout.canvasHeight > layout.canvasWidth;
  const localMs = Math.max(0, timeMs - shot.start_ms);
  const shotDurationMs = Math.max(1, shot.end_ms - shot.start_ms);
  const shotDurationFrames = Math.max(1, Math.round((shotDurationMs / 1000) * scene.fps));
  const rf = computeRackFocusBlurs(shot.rack_focus, shotProgress);
  const bgSrc = shot.location_layers?.background ?? shot.location_image_src ?? shot.cg_plate_src;
  const miniHud = shot.era_minimap_hud ?? scene.era_minimap_hud;

  if (shot.series_outro) {
    return (
      <CinematicSeriesOutro
        spec={shot.series_outro}
        width={layout.canvasWidth}
        height={layout.canvasHeight}
        localMs={localMs}
        shotDurationMs={shotDurationMs}
        frame={frame}
        fps={scene.fps}
        isVertical={isVertical}
        displayFont={typo.displayStack}
        bodyFont={typo.bodyStack}
      />
    );
  }

  return (
    <div
      style={{ position: "relative", width: layout.canvasWidth, height: layout.canvasHeight, backgroundColor: HISTORY_PALETTE.agedParchment, overflow: "hidden" }}
      data-style-pack="parchment_doodle_atlas"
    >
      {/* Background plane with optional CSS rack-focus blur and wide-canvas pan */}
      <div
        data-layer="backdrop"
        style={{
          position: "absolute",
          inset: -24,
          transform: `translate(${layout.cameraTranslateX.toFixed(1)}px, ${layout.cameraTranslateY.toFixed(1)}px) scale(${layout.cameraScale.toFixed(4)})`,
          transformOrigin: "center center",
          filter: rf.bgBlurPx > 0.05 ? `blur(${rf.bgBlurPx}px)` : undefined,
        }}
      >
        {shot.vintage_atlas ? (
          <VintageAtlasMap spec={shot.vintage_atlas} progress={shotProgress} width={layout.canvasWidth} height={layout.canvasHeight} fontFamily={typo.displayStack} isVertical={isVertical} frame={frame} fps={scene.fps} />
        ) : bgSrc ? (
          <SafeSceneImg src={resolveAssetUrl(bgSrc)} alt={shot.location_id} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        ) : (
          <ParchmentBackdrop preset={shot.history_backdrop ?? "parchment_stage"} width={layout.canvasWidth} height={layout.canvasHeight} frame={frame} fps={scene.fps} seed={shot.shot_id} />
        )}
      </div>

      {/* Optional FLF2V quantized hero video */}
      {shot.flf2v_clip ? <QuantizedFlf2vLayer clip={shot.flf2v_clip} localFrame={localFrame} shotDurationFrames={shotDurationFrames} fps={scene.fps} /> : null}

      {/* Copy-paste soldier clone formations */}
      {shot.clone_formation ? (
        <SoldierCloneFormation spec={shot.clone_formation} canvasWidth={layout.canvasWidth} canvasHeight={layout.canvasHeight} frame={frame} fps={scene.fps} animFps={scene.anim_fps} />
      ) : null}

      {/* Vehicles */}
      {shot.history_vehicles?.map((v, idx) => (
        <ModularVehicleRig key={`vh-${idx}`} rig={v} width={layout.canvasWidth} height={layout.canvasHeight} frame={frame} fps={scene.fps} index={idx} />
      ))}

      {/* Character stage (flag-face chibis, forged RGBA cutouts, or procedural doodles) */}
      <div
        data-layer="character-stage"
        style={{
          position: "absolute",
          inset: 0,
          transform: `translate(${layout.cameraTranslateX.toFixed(1)}px, ${layout.cameraTranslateY.toFixed(1)}px) scale(${layout.cameraScale.toFixed(4)})`,
          transformOrigin: "center center",
          zIndex: 8,
        }}
      >
        {layout.placements.map((placement) => {
          const character = shot.characters.find((c) => c.character_id === placement.character_id);
          if (!character) return null;
          const intervals = speechIntervalsByCharacter?.[character.character_id];
          const speakingNow = isCharacterActivelySpeakingAtMs(character, timeMs) || isSpeakingAtMs(intervals, timeMs);
          return (
            <div key={`${shot.shot_id}-${character.character_id}`} style={{ position: "absolute", left: placement.x, top: placement.y, width: placement.width, height: placement.height, zIndex: placement.zIndex }}>
              <DoodleChibiCharacter
                character={character}
                frame={frame}
                localFrame={localFrame}
                fps={scene.fps}
                animFps={scene.anim_fps}
                isSpeakingNow={speakingNow}
                boxWidth={placement.width}
                boxHeight={placement.height}
                displayFont={typo.displayStack}
                renderProceduralPuppet={(opts) => (
                  <ProceduralDoodlePuppet
                    character={character}
                    extraHeadTiltDeg={opts.extraHeadTiltDeg}
                    extraHeadBobY={opts.extraHeadBobY}
                    headOffsetX={opts.headOffsetX}
                    headOffsetY={opts.headOffsetY}
                    isBlinking={opts.isBlinking || computeBlinkState(quantizeAnimFrame(frame, scene.fps, scene.anim_fps), character.character_id, scene.fps).isBlinking}
                    smearOpacity={opts.smearOpacity}
                    smearDirection={opts.smearDirection}
                    frame={frame}
                    fps={scene.fps}
                  />
                )}
              />
            </div>
          );
        })}
      </div>

      {/* Foreground occlusion props */}
      {shot.history_occlusion_prop && shot.history_occlusion_prop !== "none" ? (
        <ForegroundOcclusionPlane prop={shot.history_occlusion_prop} waistOcclusionY={0.72} width={layout.canvasWidth} height={layout.canvasHeight} />
      ) : null}

      {/* Chibis pinned on flat political maps */}
      {shot.map_chibis && shot.map_chibis.length > 0 ? (
        <MapChibiTokenOverlay tokens={shot.map_chibis} canvasWidth={layout.canvasWidth} canvasHeight={layout.canvasHeight} displayFont={typo.displayStack} />
      ) : null}

      {/* Rack-focus foreground silhouette frame */}
      {shot.rack_focus && shot.rack_focus.silhouette_frame !== "none" ? (
        <ForegroundSilhouetteFrame kind={shot.rack_focus.silhouette_frame} width={layout.canvasWidth} height={layout.canvasHeight} blurPx={rf.fgBlurPx} />
      ) : null}

      {/* 2x2 comic quad montage */}
      {shot.quad_montage ? (
        <ComicQuadMontage spec={shot.quad_montage} canvasWidth={layout.canvasWidth} canvasHeight={layout.canvasHeight} localMs={localMs} isVertical={isVertical} displayFont={typo.displayStack} bodyFont={typo.bodyStack} />
      ) : null}

      {/* Modern UI parody gags */}
      {shot.history_gag ? (
        <HistoryGagRenderer gag={shot.history_gag} width={layout.canvasWidth} height={layout.canvasHeight} localMs={localMs} frame={frame} fps={scene.fps} isVertical={isVertical} displayFont={typo.displayStack} bodyFont={typo.bodyStack} />
      ) : null}

      {/* Story overlays */}
      {shot.history_story_overlays?.map((ov, idx) => (
        <HistoryStoryOverlayRenderer key={`hso-${idx}`} overlay={ov} width={layout.canvasWidth} height={layout.canvasHeight} localMs={localMs} shotDurationMs={shotDurationMs} frame={frame} fps={scene.fps} isVertical={isVertical} displayFont={typo.displayStack} bodyFont={typo.bodyStack} />
      ))}

      {/* Persistent top-left era mini-map HUD */}
      {miniHud ? <EraMiniMapHud spec={miniHud} isVertical={isVertical} displayFont={typo.displayStack} bodyFont={typo.bodyStack} /> : null}

      {/* Cutaway banner */}
      {shot.cutaway_text ? (
        <div style={{ position: "absolute", top: isVertical ? 220 : 32, right: isVertical ? 60 : 40, padding: "10px 22px", backgroundColor: HISTORY_PALETTE.maritimeSlate, border: `4px solid ${brand.primary}`, color: HISTORY_PALETTE.parchmentIvory, fontFamily: typo.displayStack, fontSize: isVertical ? 28 : 34, fontWeight: 900, zIndex: 29 }}>
          {shot.cutaway_text}
        </div>
      ) : null}
    </div>
  );
}

export const parchmentDoodleAtlasStylePack: StylePackDefinition = {
  id: "parchment_doodle_atlas",
  displayName: "Parchment Doodle Atlas (Buried Timeline v3)",
  renderShot: renderParchmentDoodleAtlasShot,
};
