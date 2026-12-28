import type { CSSProperties, ReactNode } from "react";
import { Img, Internals } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import {
  computeBreathingOffset,
  getMouthShapeAtMs,
  mapMouthToAnimeState,
  seededRandom,
} from "../engine/motion.js";
import { getGenreTypography } from "../overlays/fonts.js";
import type { VisualBeatOverlay } from "../scene/schema.js";
import type { StylePackDefinition, StylePackRendererProps } from "./registry.js";

export const DEFAULT_CHARACTER_SOURCE_WIDTH = 768;
export const DEFAULT_CHARACTER_SOURCE_HEIGHT = 1024;
export const DEFAULT_COVER_FOCAL_X = 0.5;
export const DEFAULT_COVER_FOCAL_Y = 0.18;

export interface ScaledMouthAnchorInput {
  anchor: {
    x: number;
    y: number;
    scale?: number;
    rotation?: number;
  };
  sourceWidth?: number;
  sourceHeight?: number;
  boxWidth: number;
  boxHeight: number;
  objectFit: "contain" | "cover";
  focalX?: number;
  focalY?: number;
  mirrored?: boolean;
}

export interface ScaledMouthAnchorResult {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  visible: boolean;
}

/**
 * Projects a Character Bible `mouth_anchor` (either source-canvas pixels such as
 * `384, 520` on `768x1024` OR normalized `0..1` coordinates) into the exact rendered
 * pixel coordinates inside any 16:9 or 9:16 placement box, accounting for
 * `objectFit` (`contain` vs `cover`), `objectPosition` focal point, and horizontal mirroring.
 */
export function computeScaledMouthAnchor(
  input: ScaledMouthAnchorInput,
): ScaledMouthAnchorResult {
  const srcW = Math.max(1, input.sourceWidth ?? DEFAULT_CHARACTER_SOURCE_WIDTH);
  const srcH = Math.max(1, input.sourceHeight ?? DEFAULT_CHARACTER_SOURCE_HEIGHT);
  const boxW = Math.max(1, input.boxWidth);
  const boxH = Math.max(1, input.boxHeight);
  const isNormalized =
    input.anchor.x >= 0 &&
    input.anchor.x <= 1 &&
    input.anchor.y >= 0 &&
    input.anchor.y <= 1;

  const rawNx = isNormalized ? input.anchor.x : input.anchor.x / srcW;
  const ny = isNormalized ? input.anchor.y : input.anchor.y / srcH;
  const effNx = input.mirrored ? 1 - rawNx : rawNx;

  const scale =
    input.objectFit === "cover"
      ? Math.max(boxW / srcW, boxH / srcH)
      : Math.min(boxW / srcW, boxH / srcH);

  const drawnW = srcW * scale;
  const drawnH = srcH * scale;
  const fx = input.focalX ?? (input.objectFit === "cover" ? DEFAULT_COVER_FOCAL_X : 0.5);
  const fy = input.focalY ?? (input.objectFit === "cover" ? DEFAULT_COVER_FOCAL_Y : 0.5);
  const offsetX = (boxW - drawnW) * fx;
  const offsetY = (boxH - drawnH) * fy;

  const x = Number((offsetX + effNx * drawnW).toFixed(2));
  const y = Number((offsetY + ny * drawnH).toFixed(2));
  const effectiveScale = Number(((input.anchor.scale ?? 1) * scale).toFixed(4));
  const rotation = Number((input.mirrored ? -(input.anchor.rotation ?? 0) : (input.anchor.rotation ?? 0)).toFixed(2));
  const visible = x >= -24 && x <= boxW + 24 && y >= -24 && y <= boxH + 24;

  return { x, y, scale: effectiveScale, rotation, visible };
}

function SafeWebtoonImg(props: {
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

function renderAnimeMouthFlap(state: "closed" | "mid" | "open"): ReactNode {
  if (state === "open") {
    return <ellipse cx={0} cy={0} rx={11} ry={7} fill="#8C3A4E" stroke="#3B1A26" strokeWidth={1.6} />;
  }
  if (state === "mid") {
    return <ellipse cx={0} cy={0} rx={9} ry={3.2} fill="#8C3A4E" stroke="#3B1A26" strokeWidth={1.4} />;
  }
  return <path d="M -9 0 Q 0 1.2 9 0" stroke="#3B1A26" strokeWidth={1.8} fill="none" strokeLinecap="round" />;
}

function computeDramaPunchZoom(options: {
  motionPreset?: string;
  shake: number;
  localMs: number;
  visualBeats: ReadonlyArray<VisualBeatOverlay>;
  frame: number;
  shotId: string;
}): { scaleBoost: number; shakeX: number; shakeY: number } {
  const { motionPreset, shake, localMs, visualBeats, frame, shotId } = options;
  let scaleBoost = 0;

  if ((motionPreset === "punch_zoom" || shake > 0) && localMs >= 0 && localMs < 460) {
    const t = localMs / 460;
    const amp = motionPreset === "punch_zoom" ? 0.08 : 0.045;
    scaleBoost += amp * Math.exp(-t * 4.6) * Math.cos(t * Math.PI * 1.4);
  }

  for (const beat of visualBeats) {
    if (beat.kind !== "punch_zoom") continue;
    const dt = localMs - beat.at_ms;
    const dur = beat.duration_ms ?? 520;
    if (dt >= 0 && dt < dur) {
      const t = dt / dur;
      const amp = Math.min(0.14, beat.zoom_boost ?? 0.075);
      scaleBoost += amp * Math.exp(-t * 4.2) * Math.cos(t * Math.PI * 1.3);
    }
  }

  let shakeX = 0;
  let shakeY = 0;
  if (shake > 0) {
    const mag = Math.min(1, shake) * 7;
    shakeX = (seededRandom(`dr_shx:${shotId}:${frame}`) - 0.5) * 2 * mag;
    shakeY = (seededRandom(`dr_shy:${shotId}:${frame}`) - 0.5) * 2 * mag;
  }

  return {
    scaleBoost: Number(Math.max(-0.01, scaleBoost).toFixed(4)),
    shakeX: Number(shakeX.toFixed(2)),
    shakeY: Number(shakeY.toFixed(2)),
  };
}

function renderDramaVisualBeats(props: {
  beats: ReadonlyArray<VisualBeatOverlay>;
  localMs: number;
  shotDurationMs: number;
  isVertical: boolean;
  dividerY: number | null;
  primaryColor: string;
  secondaryColor: string;
  textColor: string;
  displayFont: string;
  bodyFont: string;
}): ReactNode {
  const {
    beats,
    localMs,
    shotDurationMs,
    isVertical,
    dividerY,
    primaryColor,
    secondaryColor,
    textColor,
    displayFont,
    bodyFont,
  } = props;
  const active = beats.filter((b) => {
    if (b.kind === "punch_zoom") return false;
    const end = b.duration_ms ? b.at_ms + b.duration_ms : shotDurationMs;
    return localMs >= b.at_ms && localMs < end;
  });
  if (active.length === 0) return null;

  return active.map((beat, idx) => {
    const elapsed = Math.max(0, localMs - beat.at_ms);
    const dur = Math.max(250, beat.duration_ms ?? Math.max(250, shotDurationMs - beat.at_ms));
    const p = Math.min(1, elapsed / dur);
    const fadeIn = Math.min(1, elapsed / 260);
    const accent = beat.accent_color ?? primaryColor;

    if (beat.kind === "stamp") {
      const scale = 1.24 - 0.24 * (1 - Math.pow(1 - fadeIn, 3));
      const stampTop = isVertical
        ? dividerY !== null
          ? dividerY - 46 + idx * 96
          : 228 + idx * 110
        : 62 + idx * 102;
      return (
        <div
          key={`dr-stamp-${idx}-${beat.at_ms}`}
          data-component="visual-beat-overlay"
          data-beat-kind="stamp"
          style={{
            position: "absolute",
            top: stampTop,
            left: isVertical ? 64 : undefined,
            right: isVertical ? 164 : 68,
            display: "flex",
            justifyContent: isVertical ? "center" : "flex-end",
            zIndex: 15,
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              transform: `scale(${scale.toFixed(4)})`,
              opacity: fadeIn,
              padding: isVertical ? "12px 24px" : "12px 28px",
              backgroundColor: "rgba(7, 7, 9, 0.88)",
              border: `2px solid ${accent}`,
              borderLeft: `6px solid ${accent}`,
              boxShadow: `0 14px 36px rgba(0,0,0,0.72), 0 0 22px ${accent}33`,
              color: textColor,
              fontFamily: displayFont,
              fontSize: isVertical ? 32 : 34,
              fontWeight: 700,
              letterSpacing: 3,
              textTransform: "uppercase",
              textAlign: "center",
            }}
          >
            <div>{beat.text ?? ""}</div>
            {beat.subtext ? (
              <div
                style={{
                  fontFamily: bodyFont,
                  fontSize: 18,
                  color: secondaryColor,
                  marginTop: 4,
                  letterSpacing: 2,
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
      const eased = 1 - Math.pow(1 - Math.min(1, p * 1.3), 3);
      const currentVal = Math.round(fromVal + (toVal - fromVal) * eased);
      const formatted = `${currentVal.toLocaleString("en-US")}${beat.unit ? ` ${beat.unit}` : ""}`;
      return (
        <div
          key={`dr-counter-${idx}-${beat.at_ms}`}
          data-component="visual-beat-overlay"
          data-beat-kind="counter"
          style={{
            position: "absolute",
            top: isVertical ? 228 : 54,
            left: isVertical ? 64 : 64,
            zIndex: 15,
            pointerEvents: "none",
            opacity: fadeIn,
          }}
        >
          <div
            style={{
              padding: "12px 24px",
              backgroundColor: "rgba(7, 7, 9, 0.86)",
              borderLeft: `4px solid ${accent}`,
              borderTop: `1px solid ${secondaryColor}44`,
              borderBottom: `1px solid ${secondaryColor}44`,
            }}
          >
            {beat.text ? (
              <div
                style={{
                  fontFamily: bodyFont,
                  fontSize: 16,
                  letterSpacing: 2.4,
                  textTransform: "uppercase",
                  color: secondaryColor,
                }}
              >
                {beat.text}
              </div>
            ) : null}
            <div
              style={{
                fontFamily: displayFont,
                fontSize: isVertical ? 44 : 48,
                fontWeight: 700,
                color: textColor,
                fontVariantNumeric: "tabular-nums",
                marginTop: 2,
              }}
            >
              {formatted}
            </div>
          </div>
        </div>
      );
    }

    // "headline" or "callout": restrained obsidian editorial card
    return (
      <div
        key={`dr-${beat.kind}-${idx}-${beat.at_ms}`}
        data-component="visual-beat-overlay"
        data-beat-kind={beat.kind}
        style={{
          position: "absolute",
          top: isVertical ? 226 + idx * 100 : 56 + idx * 96,
          left: isVertical ? 60 : 96,
          right: isVertical ? 160 : 96,
          display: "flex",
          justifyContent: "center",
          zIndex: 14,
          pointerEvents: "none",
          opacity: fadeIn,
          transform: `translateY(${((1 - fadeIn) * 10).toFixed(1)}px)`,
        }}
      >
        <div
          style={{
            padding: isVertical ? "14px 24px" : "14px 36px",
            backgroundColor: "rgba(7, 7, 9, 0.86)",
            borderTop: `2px solid ${accent}`,
            borderBottom: `1px solid ${secondaryColor}55`,
            boxShadow: "0 16px 36px rgba(0,0,0,0.68)",
            textAlign: "center",
          }}
        >
          <div
            style={{
              fontFamily: displayFont,
              fontSize: isVertical ? 30 : 34,
              fontWeight: 700,
              letterSpacing: 2.4,
              color: textColor,
              whiteSpace: "pre-line",
            }}
          >
            {beat.text ?? ""}
          </div>
          {beat.subtext ? (
            <div
              style={{
                fontFamily: bodyFont,
                fontSize: 20,
                color: secondaryColor,
                marginTop: 6,
                letterSpacing: 1.2,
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

function renderNoirManhwaCinemaShot(props: StylePackRendererProps): ReactNode {
  const { scene, shot, frame, localFrame, timeMs, shotProgress, layout, brand, lipsyncByCharacter } =
    props;
  const typo = getGenreTypography("noir_manhwa_cinema", scene.language);
  const isVertical = layout.canvasHeight > layout.canvasWidth;
  const localMs = Math.max(0, timeMs - shot.start_ms);
  const shotDurationMs = Math.max(1, shot.end_ms - shot.start_ms);
  const visualBeats = shot.visual_beats ?? [];
  const atmo = shot.atmosphere ?? { rain: false, dust: false, vignette: 0.45 };

  // Transitions: crossfade & fade_black
  const transitionMs =
    shot.camera.transition_duration_ms > 0
      ? shot.camera.transition_duration_ms
      : shot.camera.transition === "fade_black"
        ? 450
        : 350;
  const crossfadeOpacity =
    shot.camera.transition === "crossfade"
      ? Math.min(1, localFrame / Math.max(1, Math.round((transitionMs / 1000) * scene.fps)))
      : 1;
  const fadeBlackOverlayOpacity =
    shot.camera.transition === "fade_black"
      ? Math.max(0, 1 - localMs / Math.max(1, transitionMs))
      : 0;

  // Motion & punch-zoom
  const motionDir =
    shot.motion_preset === "pan_left"
      ? 1
      : shot.motion_preset === "pan_right"
        ? -1
        : seededRandom(`dr_dir:${shot.shot_id}`) >= 0.5
          ? -1
          : 1;
  const baseParallax = (shotProgress - 0.5) * 32 * motionDir;
  const kbZoom =
    shot.motion_preset === "none"
      ? 1.03
      : shot.motion_preset === "ken_burns_out"
        ? 1.08 - shotProgress * 0.04
        : 1.04 + shotProgress * 0.04;
  const punch = computeDramaPunchZoom({
    ...(shot.motion_preset ? { motionPreset: shot.motion_preset } : {}),
    shake: shot.camera.shake,
    localMs,
    visualBeats,
    frame,
    shotId: shot.shot_id,
  });

  // Differential multi-plane parallax layers (degrades cleanly to single location_image_src)
  const bgSrc = shot.location_layers?.background ?? shot.location_image_src;
  const mgSrc = shot.location_layers?.midground;
  const fgSrc = shot.location_layers?.foreground;
  const hasAnySpeaker = shot.characters.some((c) => c.is_speaking);
  const enableSpotlight = shot.characters.length >= 2 && hasAnySpeaker;
  const isRecap = scene.previously_on && timeMs < scene.previously_on.duration_ms;

  // Deterministic falling rain streaks (ZERO Math.random())
  const rainDrops = atmo.rain
    ? Array.from({ length: 28 }, (_, i) => {
        const x = seededRandom(`rain_x:${shot.shot_id}:${i}`) * layout.canvasWidth;
        const speed = 38 + seededRandom(`rain_s:${shot.shot_id}:${i}`) * 26;
        const offset = seededRandom(`rain_o:${shot.shot_id}:${i}`) * layout.canvasHeight;
        const y = (offset + frame * speed) % (layout.canvasHeight + 120) - 60;
        return { x, y, len: 28 + (i % 4) * 10 };
      })
    : [];

  // Deterministic floating dust motes
  const dustMotes = atmo.dust
    ? Array.from({ length: 18 }, (_, i) => {
        const bx = seededRandom(`dust_x:${shot.shot_id}:${i}`) * layout.canvasWidth;
        const by = seededRandom(`dust_y:${shot.shot_id}:${i}`) * layout.canvasHeight;
        const dx = Math.sin(frame * 0.03 + i) * 18;
        const dy = Math.cos(frame * 0.02 + i * 1.4) * 12;
        return { x: bx + dx, y: by + dy, r: 1.8 + (i % 3) * 1.1 };
      })
    : [];

  // 9:16-aware focal transform origin so faces stay inside safeZone during zoom/punch
  const safeCenterX = layout.safeZone.x + layout.safeZone.width / 2;
  const safeCenterY = layout.safeZone.y + (layout.captionRegion.y - layout.safeZone.y) * 0.42;
  const stageOrigin = isVertical
    ? `${Math.round(safeCenterX)}px ${Math.round(safeCenterY)}px`
    : "center center";

  return (
    <div
      style={{
        position: "relative",
        width: layout.canvasWidth,
        height: layout.canvasHeight,
        backgroundColor: brand.background,
        overflow: "hidden",
        opacity: crossfadeOpacity,
      }}
      data-style-pack="noir_manhwa_cinema"
      data-lipsync={scene.lip_sync_mode}
      data-transition={shot.camera.transition}
    >
      {/* Plane 1: Background parallax plane (0.30x drift) */}
      <div
        data-parallax-layer="background"
        style={{
          position: "absolute",
          inset: -44,
          zIndex: 1,
          transform: `translate(${(baseParallax * 0.3 + layout.cameraTranslateX * 0.25 + punch.shakeX * 0.4).toFixed(2)}px, ${(layout.cameraTranslateY * 0.2 + punch.shakeY * 0.4).toFixed(2)}px) scale(${(kbZoom + punch.scaleBoost * 0.4).toFixed(4)})`,
          background: `linear-gradient(180deg, ${brand.surface ?? brand.primary} 0%, ${brand.background} 100%)`,
        }}
      >
        {bgSrc ? (
          <SafeWebtoonImg
            src={resolveAssetUrl(bgSrc)}
            alt={`${shot.location_id}-${shot.location_variant}-bg`}
            style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 42%" }}
          />
        ) : null}
      </div>

      {/* Plane 2: Optional Midground parallax plane (0.60x drift) */}
      {mgSrc ? (
        <div
          data-parallax-layer="midground"
          style={{
            position: "absolute",
            inset: -48,
            zIndex: 2,
            pointerEvents: "none",
            transform: `translate(${(baseParallax * 0.6 + layout.cameraTranslateX * 0.55 + punch.shakeX * 0.7).toFixed(2)}px, ${(layout.cameraTranslateY * 0.45 + punch.shakeY * 0.7).toFixed(2)}px) scale(${(kbZoom + 0.015 + punch.scaleBoost * 0.7).toFixed(4)})`,
          }}
        >
          <SafeWebtoonImg
            src={resolveAssetUrl(mgSrc)}
            alt={`${shot.location_id}-${shot.location_variant}-mg`}
            style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 45%" }}
          />
        </div>
      ) : null}

      {/* Optional Full-Bleed CG Moment Plate */}
      {shot.cg_plate_src ? (
        <div
          data-layer="cg-plate"
          style={{
            position: "absolute",
            inset: -24,
            zIndex: 3,
            transform: `translate(${(baseParallax * 0.35 + punch.shakeX).toFixed(2)}px, ${punch.shakeY.toFixed(2)}px) scale(${(kbZoom + punch.scaleBoost).toFixed(4)})`,
            transformOrigin: stageOrigin,
          }}
        >
          <SafeWebtoonImg
            src={resolveAssetUrl(shot.cg_plate_src)}
            alt={`${shot.shot_id}-cg-plate`}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: isVertical ? "50% 22%" : "50% 30%",
            }}
          />
        </div>
      ) : null}

      {/* Plane 3: Character planes (1.0x stage, ZERO placeholder rectangles) */}
      <div
        data-layer="character-stage"
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 4,
          transform: `translate(${(layout.cameraTranslateX + punch.shakeX).toFixed(2)}px, ${(layout.cameraTranslateY + punch.shakeY).toFixed(2)}px) scale(${(layout.cameraScale + punch.scaleBoost).toFixed(4)})`,
          transformOrigin: stageOrigin,
        }}
      >
        {layout.placements.map((placement) => {
          const character = shot.characters.find((c) => c.character_id === placement.character_id);
          if (!character) return null;

          const breathe = computeBreathingOffset(frame, character.character_id, scene.fps);
          const srcW = character.source_width ?? DEFAULT_CHARACTER_SOURCE_WIDTH;
          const srcH = character.source_height ?? DEFAULT_CHARACTER_SOURCE_HEIGHT;
          const isSplitPanel = Boolean(placement.panelClip);
          const boxAspect = placement.width / Math.max(1, placement.height);
          const srcAspect = srcW / Math.max(1, srcH);

          // Use eye-level upper-body `cover` framing for 9:16 vertical_split_screen and wide portrait panels
          const useCover = isSplitPanel || (isVertical && boxAspect > srcAspect * 1.05);
          const objectFit: "contain" | "cover" = useCover ? "cover" : "contain";
          const focalX = character.focal_point?.[0] ?? (useCover ? DEFAULT_COVER_FOCAL_X : 0.5);
          const focalY = character.focal_point?.[1] ?? (useCover ? DEFAULT_COVER_FOCAL_Y : 0.5);
          const isMirrored = character.facing === "left";

          // Speaker spotlight / non-speaker dimming in two-shots
          const spotlightState = !enableSpotlight
            ? "neutral"
            : character.is_speaking
              ? "active"
              : "dimmed";
          const spotlightFilter =
            spotlightState === "active"
              ? "brightness(1.05) contrast(1.03)"
              : spotlightState === "dimmed"
                ? "brightness(0.68) saturate(0.84)"
                : undefined;
          const spotlightOpacity = spotlightState === "dimmed" ? 0.88 : 1;
          const spotlightScale = spotlightState === "active" ? 1.02 : 1;

          // Episode-absolute timeMs lip-sync strictly on speaking characters
          const mouthState =
            scene.lip_sync_mode === "mouth_flaps"
              ? character.is_speaking
                ? mapMouthToAnimeState(
                    getMouthShapeAtMs(lipsyncByCharacter?.[character.character_id], timeMs),
                  )
                : "closed"
              : null;

          const scaledMouth =
            scene.lip_sync_mode === "mouth_flaps" && character.mouth_anchor && mouthState
              ? computeScaledMouthAnchor({
                  anchor: character.mouth_anchor,
                  sourceWidth: srcW,
                  sourceHeight: srcH,
                  boxWidth: placement.width,
                  boxHeight: placement.height,
                  objectFit,
                  focalX,
                  focalY,
                  mirrored: isMirrored,
                })
              : null;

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
                transform: `translateY(${breathe.translateY}px) scale(${spotlightScale}, ${(breathe.scaleY * spotlightScale).toFixed(4)})`,
                transformOrigin: isSplitPanel ? "center center" : "bottom center",
                overflow: isSplitPanel ? "hidden" : "visible",
                filter: spotlightFilter,
                opacity: spotlightOpacity,
                ...(isSplitPanel
                  ? {
                      border: `2px solid ${brand.primary}88`,
                      boxShadow: "0 14px 36px rgba(0,0,0,0.65)",
                      backgroundColor: "rgba(7,7,9,0.55)",
                    }
                  : {}),
              }}
              data-character-id={character.character_id}
              data-expression={character.expression}
              data-facing={character.facing}
              data-object-fit={objectFit}
              data-spotlight={spotlightState}
            >
              {character.image_src ? (
                <SafeWebtoonImg
                  src={resolveAssetUrl(character.image_src)}
                  alt={`${character.character_id}-${character.plate_slot ?? character.expression}`}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit,
                    objectPosition: `${Math.round(focalX * 100)}% ${Math.round(focalY * 100)}%`,
                    transform: isMirrored ? "scaleX(-1)" : undefined,
                  }}
                />
              ) : null}

              {/* Proportionally scaled anime mouth overlay (ONLY when lip_sync_mode === "mouth_flaps") */}
              {scaledMouth && scaledMouth.visible && mouthState ? (
                <svg
                  data-overlay="anime-mouth-flap"
                  data-mouth-state={mouthState}
                  data-mouth-x={scaledMouth.x}
                  data-mouth-y={scaledMouth.y}
                  data-mouth-scale={scaledMouth.scale}
                  width={48}
                  height={28}
                  viewBox="-24 -14 48 28"
                  style={{
                    position: "absolute",
                    left: scaledMouth.x - 24,
                    top: scaledMouth.y - 14,
                    transform: `scale(${scaledMouth.scale}) rotate(${scaledMouth.rotation}deg)`,
                    transformOrigin: "center center",
                    pointerEvents: "none",
                  }}
                >
                  {renderAnimeMouthFlap(mouthState)}
                </svg>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* Plane 4: Optional Foreground parallax plane (1.45x drift) */}
      {fgSrc ? (
        <div
          data-parallax-layer="foreground"
          style={{
            position: "absolute",
            inset: -60,
            zIndex: 6,
            pointerEvents: "none",
            transform: `translate(${(baseParallax * 1.45 + layout.cameraTranslateX * 1.25 + punch.shakeX * 1.3).toFixed(2)}px, ${(layout.cameraTranslateY * 0.85 + punch.shakeY * 1.3).toFixed(2)}px) scale(${(kbZoom + 0.04 + punch.scaleBoost * 1.2).toFixed(4)})`,
          }}
        >
          <SafeWebtoonImg
            src={resolveAssetUrl(fgSrc)}
            alt={`${shot.location_id}-${shot.location_variant}-fg`}
            style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 50%" }}
          />
        </div>
      ) : null}

      {/* Atmospheric particles (rain / dust) */}
      {(rainDrops.length > 0 || dustMotes.length > 0) && (
        <svg
          width={layout.canvasWidth}
          height={layout.canvasHeight}
          style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 7 }}
        >
          {rainDrops.map((d, idx) => (
            <line
              key={`r-${idx}`}
              x1={d.x}
              y1={d.y}
              x2={d.x - 6}
              y2={d.y + d.len}
              stroke={brand.secondary ? `${brand.secondary}77` : "rgba(200,204,210,0.45)"}
              strokeWidth={1.6}
            />
          ))}
          {dustMotes.map((m, idx) => (
            <circle key={`d-${idx}`} cx={m.x} cy={m.y} r={m.r} fill="rgba(255,235,190,0.4)" />
          ))}
        </svg>
      )}

      {/* Rim-light & vignette */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          zIndex: 8,
          background:
            `radial-gradient(ellipse at center, transparent 48%, rgba(8,4,14,${Math.min(0.92, atmo.vignette)}) 100%)` +
            (atmo.rim_light
              ? `, linear-gradient(115deg, ${atmo.rim_light}33 0%, transparent 35%)`
              : ""),
        }}
      />

      {/* Split-screen panel divider in vertical 9:16 mode */}
      {layout.dividerY !== null && (
        <div
          style={{
            position: "absolute",
            left: layout.safeZone.x,
            width: layout.safeZone.width,
            top: layout.dividerY - 2,
            height: 4,
            backgroundColor: brand.accent,
            boxShadow: `0 0 14px ${brand.accent}`,
            zIndex: 9,
          }}
        />
      )}

      {/* Restrained Cinematic Cutaway / Intertitle Card */}
      {shot.cutaway_text ? (
        <div
          data-component="cutaway-card"
          style={{
            position: "absolute",
            left: isVertical ? 60 : 180,
            right: isVertical ? 160 : 180,
            top: isVertical ? 250 : 112,
            padding: isVertical ? "22px 28px" : "24px 44px",
            backgroundColor: "rgba(7, 7, 9, 0.88)",
            borderTop: `3px solid ${brand.primary}`,
            borderBottom: `1px solid ${brand.secondary}66`,
            boxShadow: "0 18px 46px rgba(0,0,0,0.75)",
            textAlign: "center",
            opacity: Math.min(1, localMs / 280),
            zIndex: 13,
          }}
        >
          <div
            style={{
              fontFamily: typo.displayStack,
              fontSize: isVertical ? 36 : 42,
              fontWeight: 700,
              color: brand.text,
              letterSpacing: 3,
              lineHeight: 1.24,
              whiteSpace: "pre-line",
            }}
          >
            {shot.cutaway_text}
          </div>
        </div>
      ) : null}

      {/* Cinematic Dark Romance visual_beats overlays */}
      {renderDramaVisualBeats({
        beats: visualBeats,
        localMs,
        shotDurationMs,
        isVertical,
        dividerY: layout.dividerY,
        primaryColor: brand.primary,
        secondaryColor: brand.secondary,
        textColor: brand.text,
        displayFont: typo.displayStack,
        bodyFont: typo.bodyStack,
      })}

      {/* Optional "Previously on..." recap banner */}
      {isRecap && scene.previously_on && (
        <div
          style={{
            position: "absolute",
            top: layout.safeZone.y + 24,
            left: "50%",
            transform: "translateX(-50%)",
            padding: "14px 32px",
            backgroundColor: `${brand.surface ?? brand.background}dd`,
            border: `2px solid ${brand.accent}`,
            color: brand.text,
            fontFamily: typo.displayStack,
            textAlign: "center",
            zIndex: 16,
          }}
          data-overlay="previously-on"
        >
          <div style={{ fontSize: 24, letterSpacing: 3, color: brand.accent }}>
            {scene.previously_on.heading.toUpperCase()}
          </div>
          <div style={{ fontSize: 20, marginTop: 6 }}>{scene.previously_on.summary}</div>
        </div>
      )}

      {/* fade_black transition curtain */}
      {fadeBlackOverlayOpacity > 0.001 ? (
        <div
          data-overlay="fade-black"
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: "#000000",
            opacity: Number(fadeBlackOverlayOpacity.toFixed(3)),
            pointerEvents: "none",
            zIndex: 19,
          }}
        />
      ) : null}
    </div>
  );
}

export const noirManhwaCinemaStylePack: StylePackDefinition = {
  id: "noir_manhwa_cinema",
  displayName: "Noir Manhwa Cinema (Motion Comic & Parallax)",
  renderShot: renderNoirManhwaCinemaShot,
};
