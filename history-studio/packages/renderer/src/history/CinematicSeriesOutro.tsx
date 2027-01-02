import type { CSSProperties, ReactNode } from "react";
import { Img, Internals, interpolate } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import { quantizeAnimFrame } from "../engine/motion.js";
import type { SeriesOutroSpec } from "./schema.js";
import { HISTORY_PALETTE, getHistorySafeInsets } from "./theme.js";

export interface SeriesOutroBeatFrame {
  at_ms: number;
  image_src: string;
  focal_x?: number | undefined;
  zoom_boost?: number | undefined;
  shake_px?: number | undefined;
}

export interface CinematicSeriesOutroProps {
  spec: SeriesOutroSpec;
  width: number;
  height: number;
  localMs: number;
  shotDurationMs: number;
  frame: number;
  fps: number;
  isVertical: boolean;
  displayFont: string;
  bodyFont: string;
  beatFrames?: ReadonlyArray<SeriesOutroBeatFrame> | undefined;
  fallbackImageSrc?: string | undefined;
}

const OUTRO_SCRIM_BG = "#0E0D0C";

function SafeOutroImg(props: {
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
 * Studio-grade serialized documentary outro for Buried Timeline (`history`).
 *
 * Replaces fake YouTube end-card boxes and subscribe circles with a full-bleed
 * whole-scene teaser plate (1344x768, supporting 2-beat `--ci` sky/lighting shift
 * and subtle 1.0 -> 1.05 cinematic zoom), animated 16:9 letterbox mattes or clean
 * 9:16 theatrical gradient veil, and high-contrast WCAG >= 4.5:1 serif typography.
 */
export function CinematicSeriesOutro(props: CinematicSeriesOutroProps): ReactNode {
  const {
    spec,
    width,
    height,
    localMs,
    shotDurationMs,
    frame,
    fps,
    isVertical,
    displayFont,
    bodyFont,
    beatFrames,
    fallbackImageSrc,
  } = props;

  const insets = getHistorySafeInsets(width, height, isVertical);
  const clampedMs = Math.max(0, Math.min(shotDurationMs, localMs));
  const progress = Math.min(1, Math.max(0, clampedMs / Math.max(1, shotDurationMs)));
  const animFps = 12;
  const quantizedLocalMs = Math.round((quantizeAnimFrame(frame, fps, animFps) / fps) * 1000);
  const beatLookupMs = Math.max(0, Math.min(clampedMs, quantizedLocalMs >= 0 ? clampedMs : clampedMs));

  // Resolve active plate (supports 2-beat `--ci` sky/lighting shift cleanly)
  const sortedBeats =
    beatFrames && beatFrames.length > 0
      ? [...beatFrames].sort((a, b) => a.at_ms - b.at_ms)
      : [];
  const activeBeat =
    sortedBeats.length > 0
      ? sortedBeats.reduce<SeriesOutroBeatFrame | undefined>(
          (acc, cur) => (cur.at_ms <= beatLookupMs ? cur : acc),
          undefined,
        ) ?? sortedBeats[0]
      : undefined;
  const prevBeat =
    activeBeat && sortedBeats.length > 1
      ? sortedBeats[Math.max(0, sortedBeats.indexOf(activeBeat) - 1)]
      : undefined;
  const activePlateSrc = activeBeat?.image_src ?? spec.plate_image_src ?? fallbackImageSrc;
  const hasBeatCrossfade = Boolean(
    activeBeat && prevBeat && prevBeat.image_src !== activeBeat.image_src && beatLookupMs >= activeBeat.at_ms,
  );
  const beatCrossfadeOpacity = hasBeatCrossfade && activeBeat
    ? interpolate(beatLookupMs - activeBeat.at_ms, [0, 650], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 1;

  // Smooth subtle zoom (1.0 -> 1.05 default)
  const zoomStart = spec.zoom_from ?? 1.0;
  const zoomEnd = spec.zoom_to ?? 1.05;
  const zoomScale = Number(
    (
      interpolate(progress, [0, 1], [zoomStart, zoomEnd], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      }) + (activeBeat?.zoom_boost ?? 0)
    ).toFixed(4),
  );
  const focalX = activeBeat?.focal_x ?? 0.5;

  // Staggered serif entrance transitions
  const introFade = interpolate(clampedMs, [0, 550], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const eyebrowReveal = interpolate(clampedMs, [220, 760], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const titleReveal = interpolate(clampedMs, [420, 1020], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const teaserReveal = interpolate(clampedMs, [720, 1320], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const ctaReveal = interpolate(clampedMs, [1050, 1650], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  // Gentle fade-out at tail of episode outro
  const fadeOutMs = Math.max(0, spec.fade_out_ms ?? 900);
  const tailOpacity =
    fadeOutMs > 0 && shotDurationMs > fadeOutMs
      ? interpolate(clampedMs, [shotDurationMs - fadeOutMs, shotDurationMs], [1, 0], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;

  // Animated 16:9 letterbox mattes (disabled in 9:16 where full-bleed theatrical gradient veil is used)
  const letterboxEnabled = !isVertical && spec.letterbox !== false;
  const letterboxProgress = interpolate(clampedMs, [0, 850], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const letterboxBarPx = letterboxEnabled ? Math.round(height * 0.088 * letterboxProgress) : 0;

  const eyebrowColor = spec.accent_color ?? HISTORY_PALETTE.brassGold;
  const titleColor = spec.title_color ?? HISTORY_PALETTE.agedParchment;
  const teaserColor = HISTORY_PALETTE.parchmentMid;

  return (
    <div
      data-component="cinematic-series-outro"
      data-aspect={isVertical ? "9:16" : "16:9"}
      data-active-plate-src={activePlateSrc}
      data-zoom-scale={zoomScale.toFixed(4)}
      data-letterbox-bar-px={letterboxBarPx}
      data-endcard-boxes="none"
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        backgroundColor: OUTRO_SCRIM_BG,
        opacity: tailOpacity,
        zIndex: 30,
      }}
    >
      {/* Full-bleed teaser plate with smooth 1.0 -> 1.05 zoom & 2-beat lighting shift */}
      <div
        data-layer="series-outro-plate"
        style={{
          position: "absolute",
          inset: 0,
          overflow: "hidden",
          transform: `scale(${zoomScale})`,
          transformOrigin: `${Math.round(focalX * 100)}% 48%`,
          opacity: Math.max(0.28, introFade),
        }}
      >
        {hasBeatCrossfade && prevBeat ? (
          <SafeOutroImg
            src={resolveAssetUrl(prevBeat.image_src)}
            alt={`${spec.next_episode_title} previous beat`}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: `${Math.round(focalX * 100)}% 48%`,
            }}
          />
        ) : null}
        {activePlateSrc ? (
          <SafeOutroImg
            src={resolveAssetUrl(activePlateSrc)}
            alt={spec.next_episode_title}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: `${Math.round(focalX * 100)}% 48%`,
              opacity: hasBeatCrossfade ? beatCrossfadeOpacity : 1,
            }}
          />
        ) : (
          <div
            data-layer="series-outro-sky-fallback"
            style={{
              position: "absolute",
              inset: 0,
              background:
                "linear-gradient(180deg, #1E2124 0%, #3E2F24 44%, #8A532B 74%, #1A1614 100%)",
            }}
          />
        )}
      </div>

      {/* Theatrical gradient veil guaranteeing WCAG >= 4.5:1 typography readability */}
      <div
        data-layer="series-outro-veil"
        style={{
          position: "absolute",
          inset: 0,
          background: isVertical
            ? "linear-gradient(180deg, rgba(14,13,12,0.72) 0%, rgba(14,13,12,0.28) 38%, rgba(14,13,12,0.76) 72%, rgba(14,13,12,0.94) 100%)"
            : "linear-gradient(180deg, rgba(14,13,12,0.44) 0%, rgba(14,13,12,0.18) 42%, rgba(14,13,12,0.82) 76%, rgba(14,13,12,0.95) 100%)",
          pointerEvents: "none",
        }}
      />

      {/* Animated cinematic letterbox mattes (16:9 only) */}
      {letterboxEnabled ? (
        <>
          <div
            data-layer="series-outro-letterbox-top"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: letterboxBarPx,
              backgroundColor: OUTRO_SCRIM_BG,
              pointerEvents: "none",
              zIndex: 3,
            }}
          />
          <div
            data-layer="series-outro-letterbox-bottom"
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              height: letterboxBarPx,
              backgroundColor: OUTRO_SCRIM_BG,
              pointerEvents: "none",
              zIndex: 3,
            }}
          />
        </>
      ) : null}

      {/* High-contrast serif typography block (ZERO YouTube end-card boxes / subscribe buttons) */}
      <div
        data-layer="series-outro-typography"
        style={{
          position: "absolute",
          left: insets.left,
          right: insets.right,
          bottom: isVertical ? insets.bottom + 44 : letterboxBarPx + 64,
          zIndex: 5,
          display: "flex",
          flexDirection: "column",
          alignItems: isVertical ? "flex-start" : "center",
          textAlign: isVertical ? "left" : "center",
          gap: isVertical ? 14 : 16,
          pointerEvents: "none",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 14,
            opacity: eyebrowReveal,
            transform: `translateY(${((1 - eyebrowReveal) * 14).toFixed(1)}px)`,
          }}
        >
          {!isVertical ? (
            <span
              style={{
                width: 44,
                height: 2,
                backgroundColor: eyebrowColor,
                display: "inline-block",
              }}
            />
          ) : null}
          <span
            style={{
              fontFamily: displayFont,
              fontSize: isVertical ? 22 : 24,
              fontWeight: 700,
              letterSpacing: isVertical ? 3.5 : 5,
              textTransform: "uppercase",
              color: eyebrowColor,
              textShadow: "0 2px 10px rgba(14,13,12,0.92)",
            }}
          >
            {spec.eyebrow}
          </span>
          {!isVertical ? (
            <span
              style={{
                width: 44,
                height: 2,
                backgroundColor: eyebrowColor,
                display: "inline-block",
              }}
            />
          ) : null}
        </div>

        <h2
          style={{
            margin: 0,
            maxWidth: isVertical ? insets.innerWidth : 1320,
            fontFamily: displayFont,
            fontSize: isVertical ? 52 : 70,
            fontWeight: 900,
            lineHeight: 1.08,
            letterSpacing: 1.5,
            color: titleColor,
            opacity: titleReveal,
            transform: `translateY(${((1 - titleReveal) * 18).toFixed(1)}px)`,
            textShadow: "0 4px 18px rgba(14,13,12,0.95)",
          }}
        >
          {spec.next_episode_title}
        </h2>

        <p
          style={{
            margin: 0,
            maxWidth: isVertical ? insets.innerWidth : 1040,
            fontFamily: bodyFont,
            fontSize: isVertical ? 28 : 30,
            fontWeight: 500,
            lineHeight: 1.38,
            color: teaserColor,
            opacity: teaserReveal,
            transform: `translateY(${((1 - teaserReveal) * 14).toFixed(1)}px)`,
            textShadow: "0 2px 12px rgba(14,13,12,0.95)",
          }}
        >
          {spec.teaser_line}
        </p>

        {spec.continue_cta ? (
          <div
            style={{
              marginTop: isVertical ? 10 : 12,
              paddingTop: 12,
              borderTop: `2px solid ${eyebrowColor}88`,
              fontFamily: displayFont,
              fontSize: isVertical ? 20 : 22,
              fontWeight: 700,
              letterSpacing: 2.5,
              textTransform: "uppercase",
              color: eyebrowColor,
              opacity: ctaReveal,
              transform: `translateY(${((1 - ctaReveal) * 10).toFixed(1)}px)`,
              textShadow: "0 2px 10px rgba(14,13,12,0.95)",
            }}
          >
            {spec.continue_cta}
          </div>
        ) : null}
      </div>
    </div>
  );
}
