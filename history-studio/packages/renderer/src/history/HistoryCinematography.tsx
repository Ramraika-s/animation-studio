import type { CSSProperties, ReactNode } from "react";
import { Img, Internals, interpolate, spring } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import type {
  ArchivalFrameOverlaySpec,
  HistoryRackFocusSpec,
  RunningGagCounterSpec,
} from "./schema.js";
import { HISTORY_PALETTE, getHistorySafeInsets } from "./theme.js";

function SafeCinemaImg(props: {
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
 * Computes deterministic Rack-Focus Depth-of-Field blur radii driven strictly
 * by `shotProgress` (`interpolate()`, zero CSS transitions).
 */
export function computeRackFocusBlurs(
  spec: HistoryRackFocusSpec | undefined,
  shotProgress: number,
): { bgBlurPx: number; fgBlurPx: number } {
  if (!spec) {
    return { bgBlurPx: 0, fgBlurPx: 0 };
  }
  const p = Math.min(1, Math.max(0, shotProgress));
  const endP = Math.max(spec.shift_start_progress + 0.01, spec.shift_end_progress);
  const bgBlurPx = interpolate(
    p,
    [spec.shift_start_progress, endP],
    [spec.from_bg_blur_px, spec.to_bg_blur_px],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  const fgBlurPx = interpolate(
    p,
    [spec.shift_start_progress, endP],
    [spec.from_fg_blur_px, spec.to_fg_blur_px],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  );
  return {
    bgBlurPx: Number(bgBlurPx.toFixed(2)),
    fgBlurPx: Number(fgBlurPx.toFixed(2)),
  };
}

/**
 * Dark foreground silhouette framing layer (council chairs, ship railing, war-room arch)
 * for cinematic depth-of-field rack-focus shots.
 */
export function ForegroundSilhouetteFrame(props: {
  kind: HistoryRackFocusSpec["silhouette_frame"];
  width: number;
  height: number;
  blurPx: number;
}): ReactNode {
  if (props.kind === "none") return null;
  const { width, height, blurPx } = props;
  const sil = "#14100E";

  return (
    <div
      data-layer="rack-focus-silhouette"
      data-silhouette-kind={props.kind}
      data-fg-blur-px={blurPx}
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        zIndex: 17,
        filter: blurPx > 0.05 ? `blur(${blurPx}px)` : undefined,
      }}
    >
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: "block" }}>
        {props.kind === "council_chairs" ? (
          <g fill={sil} opacity={0.9}>
            <path d={`M ${width * 0.02} ${height} L ${width * 0.04} ${height * 0.72} Q ${width * 0.11} ${height * 0.66} ${width * 0.18} ${height * 0.74} L ${width * 0.19} ${height} Z`} />
            <path d={`M ${width * 0.81} ${height} L ${width * 0.82} ${height * 0.74} Q ${width * 0.89} ${height * 0.66} ${width * 0.96} ${height * 0.72} L ${width * 0.98} ${height} Z`} />
            <rect x={0} y={height * 0.9} width={width} height={height * 0.12} />
          </g>
        ) : props.kind === "ship_railing" ? (
          <g fill={sil} opacity={0.86}>
            <rect x={0} y={height * 0.8} width={width} height={height * 0.03} />
            {Array.from({ length: 8 }, (_, i) => (
              <rect key={`sr-${i}`} x={Math.round((width / 7) * i) - 14} y={height * 0.82} width={28} height={height * 0.2} />
            ))}
          </g>
        ) : (
          <g fill={sil} opacity={0.88}>
            <path
              d={`M 0 0 H ${width} V ${height} H ${width - width * 0.08} V ${height * 0.22} Q ${width * 0.5} ${height * 0.02} ${width * 0.08} ${height * 0.22} V ${height} H 0 Z`}
            />
          </g>
        )}
      </svg>
    </div>
  );
}

/**
 * Vintage brass-bordered photo mat, CRT TV screen, or film projector frame overlay
 * for archival photographs and historical dossiers.
 */
export function ArchivalFrameOverlay(props: {
  spec: ArchivalFrameOverlaySpec;
  width: number;
  height: number;
  isVertical: boolean;
  displayFont: string;
  bodyFont: string;
}): ReactNode {
  const { spec, width, height, isVertical, displayFont, bodyFont } = props;
  const insets = getHistorySafeInsets(width, height, isVertical);
  const ink = HISTORY_PALETTE.sepiaInk;
  const isCrt = spec.frame_style === "vintage_crt";
  const isFilm = spec.frame_style === "film_projector";
  const frameW = isVertical ? Math.min(insets.innerWidth - 16, 760) : 920;
  const mediaH = spec.aspect_ratio === "4:3" ? Math.round(frameW * 0.6) : Math.round(frameW * 0.48);

  return (
    <div
      data-component="archival-frame-overlay"
      data-frame-style={spec.frame_style}
      style={{
        position: "absolute",
        left: "50%",
        top: isVertical ? insets.top + 88 : Math.round(height * 0.14),
        transform: "translateX(-50%)",
        width: frameW,
        zIndex: 25,
        backgroundColor: isCrt ? "#2A241E" : isFilm ? "#1C1815" : HISTORY_PALETTE.agedParchment,
        border: isCrt
          ? `8px solid ${HISTORY_PALETTE.sepiaInk}`
          : `6px solid ${HISTORY_PALETTE.brassGold}`,
        borderRadius: isCrt ? 26 : 6,
        boxShadow: `12px 12px 0 ${ink}`,
        padding: isCrt ? "22px 24px 18px" : "18px 20px 16px",
      }}
    >
      {/* Film sprocket holes for film_projector style */}
      {isFilm ? (
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
          {Array.from({ length: 10 }, (_, i) => (
            <div
              key={`sp-${i}`}
              style={{
                width: 24,
                height: 14,
                borderRadius: 3,
                backgroundColor: HISTORY_PALETTE.parchmentMid,
              }}
            />
          ))}
        </div>
      ) : null}

      <div
        style={{
          position: "relative",
          width: "100%",
          height: mediaH,
          overflow: "hidden",
          border: `4px solid ${ink}`,
          borderRadius: isCrt ? 18 : 2,
          backgroundColor: "#D8C6A8",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {spec.image_src ? (
          <SafeCinemaImg
            src={resolveAssetUrl(spec.image_src)}
            alt={spec.caption}
            style={{ width: "100%", height: "100%", objectFit: "cover", filter: "sepia(0.28)" }}
          />
        ) : (
          <div
            style={{
              textAlign: "center",
              padding: 24,
              color: HISTORY_PALETTE.sepiaInk,
              fontFamily: displayFont,
              fontSize: 28,
              fontWeight: 900,
              letterSpacing: 1.5,
            }}
          >
            {spec.date_tag ?? "ARCHIVAL PLATE"}
          </div>
        )}

        {isCrt ? (
          <div
            style={{
              position: "absolute",
              inset: 0,
              backgroundImage:
                "repeating-linear-gradient(0deg, rgba(28,24,21,0.14) 0px, rgba(28,24,21,0.14) 2px, transparent 2px, transparent 5px)",
              pointerEvents: "none",
            }}
          />
        ) : null}
      </div>

      {/* Caption & source credit bar */}
      <div
        style={{
          marginTop: 12,
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          gap: 14,
          padding: "8px 14px",
          backgroundColor: HISTORY_PALETTE.maritimeSlate,
          border: `2.5px solid ${HISTORY_PALETTE.brassGold}`,
          color: HISTORY_PALETTE.agedParchment,
        }}
      >
        <div style={{ fontFamily: displayFont, fontSize: isVertical ? 20 : 22, fontWeight: 800 }}>
          {spec.caption}
        </div>
        {(spec.date_tag || spec.source_credit) ? (
          <div style={{ fontFamily: bodyFont, fontSize: 14, fontWeight: 700, color: HISTORY_PALETTE.brassGold, whiteSpace: "nowrap" }}>
            {[spec.date_tag, spec.source_credit].filter(Boolean).join(" · ")}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Multi-box recurring episode gag tracker (e.g. `FLEET MISHAP COUNTER: [X] [X] [ ]`)
 * with spring-slammed crimson ink stamps.
 */
export function RunningGagCounter(props: {
  spec: RunningGagCounterSpec;
  width: number;
  height: number;
  localMs: number;
  frame: number;
  fps: number;
  isVertical: boolean;
  displayFont: string;
  bodyFont: string;
}): ReactNode {
  const { spec, width, height, localMs, frame, fps, isVertical, displayFont, bodyFont } = props;
  const insets = getHistorySafeInsets(width, height, isVertical);
  const ink = HISTORY_PALETTE.sepiaInk;
  const pos = spec.position ?? "top_right";
  const filled = Math.min(spec.total_boxes, Math.max(0, spec.filled_count));
  const slamMs = spec.slam_latest_at_ms ?? 0;
  const slamFrame = Math.max(0, frame - Math.round((slamMs / 1000) * fps));
  const slamScale =
    localMs >= slamMs
      ? interpolate(
          spring({ frame: slamFrame, fps, config: { damping: 11, stiffness: 240, mass: 0.65 } }),
          [0, 1],
          [1.65, 1.0],
        )
      : 0;
  const glyph = spec.stamp_glyph === "CHECK" ? "✓" : spec.stamp_glyph === "SKULL" ? "☠" : "X";

  const posStyle: CSSProperties =
    pos === "bottom_left"
      ? { left: insets.left, bottom: insets.bottom + 24 }
      : pos === "bottom_right"
        ? { right: insets.right, bottom: insets.bottom + 24 }
        : isVertical
          ? { left: insets.left, top: insets.top + 12 }
          : { right: insets.right, top: insets.top + 12 };

  return (
    <div
      data-component="running-gag-counter"
      data-filled-count={filled}
      data-total-boxes={spec.total_boxes}
      style={{
        position: "absolute",
        ...posStyle,
        zIndex: 28,
        backgroundColor: HISTORY_PALETTE.parchmentIvory,
        border: `4px solid ${ink}`,
        boxShadow: `8px 8px 0 ${ink}`,
        padding: isVertical ? "12px 18px" : "14px 22px",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          fontFamily: displayFont,
          fontSize: isVertical ? 18 : 20,
          fontWeight: 900,
          color: ink,
          letterSpacing: 1.4,
          marginBottom: 8,
        }}
      >
        {spec.title}
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        {Array.from({ length: spec.total_boxes }, (_, idx) => {
          const isOldFilled = idx < filled - 1;
          const isLatestFilled = idx === filled - 1;
          const showStamp = isOldFilled || (isLatestFilled && localMs >= slamMs);
          const sc = isLatestFilled ? slamScale : 1;
          return (
            <div
              key={`rgc-${idx}`}
              style={{
                width: isVertical ? 38 : 44,
                height: isVertical ? 38 : 44,
                backgroundColor: HISTORY_PALETTE.agedParchment,
                border: `3.5px solid ${ink}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "visible",
              }}
            >
              {showStamp ? (
                <span
                  style={{
                    fontFamily: displayFont,
                    fontSize: isVertical ? 28 : 32,
                    fontWeight: 900,
                    color: HISTORY_PALETTE.crimsonAlert,
                    transform: `scale(${sc.toFixed(3)}) rotate(-6deg)`,
                    display: "inline-block",
                    lineHeight: 1,
                  }}
                >
                  {glyph}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      {spec.subtext ? (
        <div
          style={{
            fontFamily: bodyFont,
            fontSize: 14,
            fontWeight: 800,
            color: HISTORY_PALETTE.sepiaSoft,
            marginTop: 6,
          }}
        >
          {spec.subtext}
        </div>
      ) : null}
    </div>
  );
}
