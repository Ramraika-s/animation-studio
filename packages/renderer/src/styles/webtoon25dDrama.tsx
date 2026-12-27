import type { ReactNode } from "react";
import { Img } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import {
  computeBreathingOffset,
  getMouthShapeAtMs,
  mapMouthToAnimeState,
  seededRandom,
} from "../engine/motion.js";
import { getGenreTypography } from "../overlays/fonts.js";
import type { StylePackDefinition, StylePackRendererProps } from "./registry.js";

function renderAnimeMouthFlap(state: "closed" | "mid" | "open"): ReactNode {
  if (state === "open") {
    return <ellipse cx={0} cy={0} rx={11} ry={7} fill="#8C3A4E" stroke="#3B1A26" strokeWidth={1.6} />;
  }
  if (state === "mid") {
    return <ellipse cx={0} cy={0} rx={9} ry={3.2} fill="#8C3A4E" stroke="#3B1A26" strokeWidth={1.4} />;
  }
  return <path d="M -9 0 Q 0 1.2 9 0" stroke="#3B1A26" strokeWidth={1.8} fill="none" strokeLinecap="round" />;
}

function renderWebtoonShot(props: StylePackRendererProps): ReactNode {
  const { scene, shot, frame, localFrame, timeMs, shotProgress, layout, brand, lipsyncByCharacter } =
    props;
  const typo = getGenreTypography("webtoon_2_5d_drama", scene.language);
  const atmo = shot.atmosphere ?? { rain: false, dust: false, vignette: 0.45 };
  const crossfadeOpacity =
    shot.camera.transition === "crossfade" ? Math.min(1, localFrame / Math.max(1, Math.round(scene.fps * 0.35))) : 1;
  const bgParallaxX = (shotProgress - 0.5) * -28 + layout.cameraTranslateX * 0.35;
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
      data-style-pack="webtoon_2_5d_drama"
      data-lipsync={scene.lip_sync_mode}
    >
      {/* Background parallax plane */}
      <div
        style={{
          position: "absolute",
          inset: -40,
          transform: `translate(${bgParallaxX}px, ${layout.cameraTranslateY * 0.25}px) scale(${1.05 + shotProgress * 0.03})`,
          background: `linear-gradient(180deg, ${brand.surface ?? brand.primary} 0%, ${brand.background} 100%)`,
        }}
      >
        {shot.location_image_src ? (
          <Img
            src={resolveAssetUrl(shot.location_image_src)}
            alt={`${shot.location_id}-${shot.location_variant}`}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        ) : null}
      </div>

      {/* Character planes */}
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
          const breathe = computeBreathingOffset(frame, character.character_id, scene.fps);
          const mouthState =
            scene.lip_sync_mode === "mouth_flaps"
              ? mapMouthToAnimeState(
                  getMouthShapeAtMs(lipsyncByCharacter?.[character.character_id], timeMs),
                )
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
                transform: `translateY(${breathe.translateY}px) scaleY(${breathe.scaleY})`,
                transformOrigin: "bottom center",
                overflow: placement.panelClip ? "hidden" : "visible",
              }}
              data-character-id={character.character_id}
              data-expression={character.expression}
            >
              {character.image_src ? (
                <Img
                  src={resolveAssetUrl(character.image_src)}
                  alt={`${character.character_id}-${character.expression}`}
                  style={{ width: "100%", height: "100%", objectFit: "contain" }}
                />
              ) : (
                <div
                  style={{
                    width: "100%",
                    height: "100%",
                    borderRadius: 12,
                    border: `2px solid ${brand.accent}`,
                    backgroundColor: `${brand.surface ?? "#1C1E22"}cc`,
                  }}
                />
              )}

              {/* Configurable lip-sync: ONLY render overlaid mouth flap when lip_sync_mode === "mouth_flaps" */}
              {scene.lip_sync_mode === "mouth_flaps" && character.mouth_anchor && mouthState && (
                <svg
                  data-overlay="anime-mouth-flap"
                  data-mouth-state={mouthState}
                  width={48}
                  height={28}
                  viewBox="-24 -14 48 28"
                  style={{
                    position: "absolute",
                    left: character.mouth_anchor.x - 24,
                    top: character.mouth_anchor.y - 14,
                    transform: `scale(${character.mouth_anchor.scale}) rotate(${character.mouth_anchor.rotation}deg)`,
                    pointerEvents: "none",
                  }}
                >
                  {renderAnimeMouthFlap(mouthState)}
                </svg>
              )}
            </div>
          );
        })}
      </div>

      {/* Atmospheric particles (rain / dust) */}
      {(rainDrops.length > 0 || dustMotes.length > 0) && (
        <svg
          width={layout.canvasWidth}
          height={layout.canvasHeight}
          style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 6 }}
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
            <circle
              key={`d-${idx}`}
              cx={m.x}
              cy={m.y}
              r={m.r}
              fill="rgba(255,235,190,0.4)"
            />
          ))}
        </svg>
      )}

      {/* Rim-light & vignette */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          zIndex: 7,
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
            zIndex: 8,
          }}
        />
      )}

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
            zIndex: 12,
          }}
          data-overlay="previously-on"
        >
          <div style={{ fontSize: 24, letterSpacing: 3, color: brand.accent }}>
            {scene.previously_on.heading.toUpperCase()}
          </div>
          <div style={{ fontSize: 20, marginTop: 6 }}>{scene.previously_on.summary}</div>
        </div>
      )}
    </div>
  );
}

export const webtoon25dDramaStylePack: StylePackDefinition = {
  id: "webtoon_2_5d_drama",
  displayName: "Webtoon 2.5D Drama (Motion Comic & Parallax)",
  renderShot: renderWebtoonShot,
};
