import type { CSSProperties, ReactNode } from "react";
import { Img, Internals } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import { PoofCloudSwap } from "../engine/PoofCloudSwap.js";
import { computeBreathingOffset, computeSpeakingCadenceTransform, isSpeakingAtMs, seededRandom } from "../engine/motion.js";
import { getGenreTypography } from "../overlays/fonts.js";
import type { StylePackDefinition, StylePackRendererProps } from "./registry.js";

function SafeWebtoonImg(props: { src: string; alt: string; style: CSSProperties }): ReactNode {
  const hasCfg = Boolean(Internals.useUnsafeVideoConfig());
  return hasCfg ? <Img src={props.src} alt={props.alt} style={props.style} /> : <img src={props.src} alt={props.alt} style={props.style} />;
}

function renderNoirManhwaCinemaShot(props: StylePackRendererProps): ReactNode {
  const { scene, shot, frame, localFrame, timeMs, shotProgress, layout, brand, speechIntervalsByCharacter } = props;
  const typo = getGenreTypography("noir_manhwa_cinema", scene.language);
  const isVertical = layout.canvasHeight > layout.canvasWidth;
  const localMs = Math.max(0, timeMs - shot.start_ms);
  const atmo = shot.atmosphere ?? { rain: false, dust: false, vignette: 0.45 };
  const motionDir = shot.motion_preset === "pan_left" ? 1 : shot.motion_preset === "pan_right" ? -1 : seededRandom(`dr_dir:${shot.shot_id}`) >= 0.5 ? -1 : 1;
  const baseParallax = (shotProgress - 0.5) * 32 * motionDir;
  const kbZoom = shot.motion_preset === "none" ? 1.03 : shot.motion_preset === "ken_burns_out" ? 1.08 - shotProgress * 0.04 : 1.04 + shotProgress * 0.04;
  const bgSrc = shot.location_layers?.background ?? shot.location_image_src;
  const mgSrc = shot.location_layers?.midground;
  const fgSrc = shot.location_layers?.foreground;
  const enableSpotlight = shot.characters.length >= 2 && shot.characters.some((c) => c.is_speaking);

  const rainDrops = atmo.rain
    ? Array.from({ length: 28 }, (_, i) => ({
        x: seededRandom(`rain_x:${shot.shot_id}:${i}`) * layout.canvasWidth,
        y: ((seededRandom(`rain_o:${shot.shot_id}:${i}`) * layout.canvasHeight + frame * (38 + seededRandom(`rain_s:${shot.shot_id}:${i}`) * 26)) % (layout.canvasHeight + 120)) - 60,
        len: 28 + (i % 4) * 10,
      }))
    : [];

  return (
    <div style={{ position: "relative", width: layout.canvasWidth, height: layout.canvasHeight, backgroundColor: brand.background, overflow: "hidden" }} data-style-pack="noir_manhwa_cinema" data-lipsync={scene.lip_sync_mode}>
      <div data-parallax-layer="background" style={{ position: "absolute", inset: -44, zIndex: 1, transform: `translate(${(baseParallax * 0.3 + layout.cameraTranslateX * 0.25).toFixed(2)}px, ${(layout.cameraTranslateY * 0.2).toFixed(2)}px) scale(${kbZoom.toFixed(4)})`, background: `linear-gradient(180deg, ${brand.surface ?? brand.primary} 0%, ${brand.background} 100%)` }}>
        {bgSrc ? <SafeWebtoonImg src={resolveAssetUrl(bgSrc)} alt={`${shot.location_id}-bg`} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "50% 42%" }} /> : null}
      </div>
      {mgSrc ? (
        <div data-parallax-layer="midground" style={{ position: "absolute", inset: -48, zIndex: 2, pointerEvents: "none", transform: `translate(${(baseParallax * 0.6).toFixed(2)}px, 0) scale(${(kbZoom + 0.015).toFixed(4)})` }}>
          <SafeWebtoonImg src={resolveAssetUrl(mgSrc)} alt={`${shot.location_id}-mg`} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </div>
      ) : null}
      {shot.cg_plate_src ? (
        <div data-layer="cg-plate" style={{ position: "absolute", inset: -24, zIndex: 3, transform: `scale(${kbZoom.toFixed(4)})` }}>
          <SafeWebtoonImg src={resolveAssetUrl(shot.cg_plate_src)} alt={`${shot.shot_id}-cg`} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: isVertical ? "50% 22%" : "50% 30%" }} />
        </div>
      ) : null}

      <div data-layer="character-stage" style={{ position: "absolute", inset: 0, zIndex: 4, transform: `translate(${layout.cameraTranslateX.toFixed(2)}px, ${layout.cameraTranslateY.toFixed(2)}px) scale(${layout.cameraScale.toFixed(4)})` }}>
        {layout.placements.map((placement) => {
          const character = shot.characters.find((c) => c.character_id === placement.character_id);
          if (!character) return null;
          const breathe = computeBreathingOffset(frame, character.character_id, scene.fps);
          const speakingNow = character.is_speaking || isSpeakingAtMs(speechIntervalsByCharacter?.[character.character_id], timeMs);
          const cadence = computeSpeakingCadenceTransform(frame, scene.fps, scene.anim_fps, speakingNow, character.character_id, 0.45);
          const spotlightFilter = !enableSpotlight ? undefined : character.is_speaking ? "brightness(1.05) contrast(1.03)" : "brightness(0.68) saturate(0.84)";
          return (
            <div key={`${shot.shot_id}-${character.character_id}`} data-character-id={character.character_id} data-speaking-cadence={cadence.active ? "active" : "idle"} style={{ position: "absolute", left: placement.x, top: placement.y, width: placement.width, height: placement.height, zIndex: placement.zIndex, transform: `translateY(${(breathe.translateY + cadence.headBobY).toFixed(2)}px) scale(${cadence.scaleX}, ${(breathe.scaleY * cadence.scaleY).toFixed(4)})`, transformOrigin: "bottom center", filter: spotlightFilter }}>
              {character.image_src ? (
                <SafeWebtoonImg src={resolveAssetUrl(character.image_src)} alt={`${character.character_id}-${character.expression}`} style={{ width: "100%", height: "100%", objectFit: "contain", objectPosition: "center bottom", transform: character.facing === "left" ? "scaleX(-1)" : undefined }} />
              ) : null}
              {character.pose_swap ? <PoofCloudSwap framesSinceSwap={localFrame - character.pose_swap.at_frame} durationFrames={6} fillColor="#1C1E22" strokeColor="#C8CCD2" accentColor="#8B1E2D" label="" /> : null}
            </div>
          );
        })}
      </div>

      {fgSrc ? (
        <div data-parallax-layer="foreground" style={{ position: "absolute", inset: -60, zIndex: 6, pointerEvents: "none", transform: `translate(${(baseParallax * 1.45).toFixed(2)}px, 0) scale(${(kbZoom + 0.04).toFixed(4)})` }}>
          <SafeWebtoonImg src={resolveAssetUrl(fgSrc)} alt={`${shot.location_id}-fg`} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        </div>
      ) : null}

      {rainDrops.length > 0 ? (
        <svg width={layout.canvasWidth} height={layout.canvasHeight} style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 7 }}>
          {rainDrops.map((d, i) => <line key={i} x1={d.x} y1={d.y} x2={d.x - 6} y2={d.y + d.len} stroke="rgba(200,204,210,0.45)" strokeWidth={1.6} />)}
        </svg>
      ) : null}

      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 8, background: `radial-gradient(ellipse at center, transparent 48%, rgba(8,4,14,${Math.min(0.92, atmo.vignette)}) 100%)` }} />

      {shot.cutaway_text ? (
        <div data-component="cutaway-card" style={{ position: "absolute", left: isVertical ? 60 : 180, right: isVertical ? 160 : 180, top: isVertical ? 250 : 112, padding: "24px 40px", backgroundColor: "rgba(7,7,9,0.88)", borderTop: `3px solid ${brand.primary}`, color: brand.text, textAlign: "center", opacity: Math.min(1, localMs / 280), zIndex: 13 }}>
          <div style={{ fontFamily: typo.displayStack, fontSize: isVertical ? 36 : 42, fontWeight: 700, letterSpacing: 3 }}>{shot.cutaway_text}</div>
        </div>
      ) : null}
    </div>
  );
}

export const noirManhwaCinemaStylePack: StylePackDefinition = {
  id: "noir_manhwa_cinema",
  displayName: "Noir Manhwa Cinema (Midnight Alibi v3)",
  renderShot: renderNoirManhwaCinemaShot,
};
