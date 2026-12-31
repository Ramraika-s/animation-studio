import type { ReactNode } from "react";
import { Img, Internals, OffthreadVideo } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import { ArchivalFrameOverlay, RunningGagCounter } from "./HistoryCinematography.js";
import { quantizeFlf2vTimeSec } from "./motion.js";
import type {
  BattleStatCalloutSpec,
  DeadpanBeatOverlaySpec,
  EraTimelineHeaderSpec,
  HistoricalPortraitCardSpec,
  HistoricalQuoteCardSpec,
  HistoryFlf2vClip,
  HistorySplitCompareSpec,
  HistoryStoryOverlay,
  TacticalInkMarkersSpec,
} from "./schema.js";
import { HISTORY_PALETTE, getHistorySafeInsets } from "./theme.js";

interface CommonOverlayProps {
  width: number;
  height: number;
  localMs: number;
  shotDurationMs: number;
  frame: number;
  fps: number;
  isVertical: boolean;
  displayFont: string;
  bodyFont: string;
}

function SafeOverlayImg(props: {
  src: string;
  alt: string;
  style: React.CSSProperties;
}): ReactNode {
  const hasVideoConfig = Boolean(Internals.useUnsafeVideoConfig());
  return hasVideoConfig ? (
    <Img src={props.src} alt={props.alt} style={props.style} />
  ) : (
    <img src={props.src} alt={props.alt} style={props.style} />
  );
}

/**
 * OverSimplified-Grade Primitive 1 — Animated Era / Timeline Header & Year Ticker
 */
export function EraTimelineHeader(props: CommonOverlayProps & { spec: EraTimelineHeaderSpec }): ReactNode {
  const { spec, width, height, localMs, shotDurationMs, isVertical, displayFont, bodyFont } = props;
  const insets = getHistorySafeInsets(width, height, isVertical);
  const p = Math.min(1, Math.max(0, localMs / Math.max(1, shotDurationMs * 0.75)));
  const currentYear =
    spec.end_year !== undefined
      ? Math.round(spec.start_year + (spec.end_year - spec.start_year) * p)
      : spec.start_year;
  const yearLabel =
    spec.end_year !== undefined ? `${spec.start_year} – ${spec.end_year}` : `${spec.start_year}`;
  const isBottom = spec.position === "bottom";

  return (
    <div
      data-component="era-timeline-header"
      style={{
        position: "absolute",
        top: isBottom ? undefined : insets.top,
        bottom: isBottom ? insets.bottom : undefined,
        left: insets.left,
        right: insets.right,
        zIndex: 25,
        display: "flex",
        flexDirection: isVertical ? "column" : "row",
        alignItems: isVertical ? "flex-start" : "center",
        justifyContent: "space-between",
        gap: 14,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 18,
          padding: isVertical ? "12px 20px" : "12px 28px",
          backgroundColor: HISTORY_PALETTE.maritimeSlate,
          border: `4px solid ${HISTORY_PALETTE.brassGold}`,
          boxShadow: `8px 8px 0 ${HISTORY_PALETTE.sepiaInk}`,
          color: HISTORY_PALETTE.agedParchment,
        }}
      >
        <div
          style={{
            fontFamily: displayFont,
            fontSize: isVertical ? 34 : 38,
            fontWeight: 900,
            color: HISTORY_PALETTE.brassGold,
            fontVariantNumeric: "tabular-nums",
            letterSpacing: 1.5,
            whiteSpace: "nowrap",
          }}
        >
          {yearLabel}
        </div>
        <div style={{ width: 3, height: 34, backgroundColor: HISTORY_PALETTE.brassGold, opacity: 0.7 }} />
        <div>
          <div
            style={{
              fontFamily: displayFont,
              fontSize: isVertical ? 24 : 28,
              fontWeight: 900,
              letterSpacing: 1.2,
              whiteSpace: "nowrap",
            }}
          >
            {spec.era_title}
          </div>
          {spec.end_year !== undefined ? (
            <div style={{ fontFamily: bodyFont, fontSize: 14, color: HISTORY_PALETTE.parchmentMid, fontWeight: 700, letterSpacing: 1 }}>
              ACTIVE YEAR: {currentYear}
            </div>
          ) : null}
        </div>
      </div>

      {spec.milestone_labels && spec.milestone_labels.length > 0 && !isVertical ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: "10px 18px",
            backgroundColor: HISTORY_PALETTE.parchmentIvory,
            border: `3.5px solid ${HISTORY_PALETTE.sepiaInk}`,
            boxShadow: `5px 5px 0 ${HISTORY_PALETTE.sepiaInk}`,
            fontFamily: bodyFont,
            fontSize: 16,
            fontWeight: 800,
            color: HISTORY_PALETTE.sepiaInk,
          }}
        >
          {spec.milestone_labels.map((m, idx) => (
            <span key={`ms-${idx}`} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              {idx > 0 ? <span style={{ color: HISTORY_PALETTE.crimsonAlert }}>▸</span> : null}
              {m}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * OverSimplified-Grade Primitive 2 — Historical Figure / Portrait Cutout Card
 * with brass nameplate, rank badge, and dates.
 */
export function HistoricalPortraitCard(
  props: CommonOverlayProps & { spec: HistoricalPortraitCardSpec },
): ReactNode {
  const { spec, width, height, isVertical, displayFont, bodyFont } = props;
  const insets = getHistorySafeInsets(width, height, isVertical);
  const ink = HISTORY_PALETTE.sepiaInk;
  const faction = spec.faction_color ?? HISTORY_PALETTE.crimsonAlert;
  const side = spec.side ?? "left";
  const initial = (spec.name.trim()[0] ?? "?").toUpperCase();

  const alignStyle: React.CSSProperties =
    side === "right"
      ? { right: insets.right }
      : side === "center"
        ? { left: "50%", transform: "translateX(-50%)" }
        : { left: insets.left };

  return (
    <div
      data-component="historical-portrait-card"
      style={{
        position: "absolute",
        bottom: insets.bottom + 36,
        ...alignStyle,
        width: isVertical ? Math.min(insets.innerWidth, 480) : 410,
        zIndex: 25,
        backgroundColor: HISTORY_PALETTE.parchmentIvory,
        border: `5px solid ${ink}`,
        boxShadow: `10px 10px 0 ${ink}`,
        overflow: "hidden",
        pointerEvents: "none",
      }}
    >
      {/* Top faction rank ribbon */}
      <div
        style={{
          backgroundColor: faction,
          color: HISTORY_PALETTE.parchmentIvory,
          borderBottom: `4px solid ${ink}`,
          padding: "7px 16px",
          fontFamily: bodyFont,
          fontSize: 15,
          fontWeight: 900,
          letterSpacing: 1.6,
          textTransform: "uppercase",
          display: "flex",
          justifyContent: "space-between",
        }}
      >
        <span>{spec.rank_badge}</span>
        {spec.dates ? <span>{spec.dates}</span> : null}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "14px 18px" }}>
        <div
          style={{
            width: 80,
            height: 80,
            borderRadius: 10,
            border: `4px solid ${ink}`,
            backgroundColor: HISTORY_PALETTE.agedParchment,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
            flexShrink: 0,
          }}
        >
          {spec.image_src ? (
            <SafeOverlayImg
              src={resolveAssetUrl(spec.image_src)}
              alt={spec.name}
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
          ) : (
            <span style={{ fontFamily: displayFont, fontSize: 42, fontWeight: 900, color: ink }}>
              {initial}
            </span>
          )}
        </div>

        <div style={{ minWidth: 0 }}>
          <div style={{ fontFamily: displayFont, fontSize: 26, fontWeight: 900, color: ink, lineHeight: 1.1 }}>
            {spec.name}
          </div>
          {spec.title ? (
            <div style={{ fontFamily: bodyFont, fontSize: 17, fontWeight: 700, color: HISTORY_PALETTE.sepiaSoft, marginTop: 4 }}>
              {spec.title}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * OverSimplified-Grade Primitive 3 — Split-Screen Comparison Panel
 */
export function HistorySplitCompare(
  props: CommonOverlayProps & { spec: HistorySplitCompareSpec },
): ReactNode {
  const { spec, width, height, isVertical, displayFont, bodyFont } = props;
  const insets = getHistorySafeInsets(width, height, isVertical);
  const ink = HISTORY_PALETTE.sepiaInk;
  const leftAccent = spec.left_accent ?? HISTORY_PALETTE.brassGold;
  const rightAccent = spec.right_accent ?? HISTORY_PALETTE.crimsonAlert;

  return (
    <div
      data-component="history-split-compare"
      style={{
        position: "absolute",
        top: insets.top + (isVertical ? 140 : 120),
        left: insets.left,
        right: insets.right,
        zIndex: 25,
        display: "flex",
        flexDirection: "column",
        gap: 16,
        pointerEvents: "none",
      }}
    >
      {spec.header ? (
        <div
          style={{
            alignSelf: "center",
            padding: "8px 24px",
            backgroundColor: HISTORY_PALETTE.maritimeSlate,
            border: `4px solid ${HISTORY_PALETTE.brassGold}`,
            color: HISTORY_PALETTE.agedParchment,
            fontFamily: displayFont,
            fontSize: 26,
            fontWeight: 900,
            letterSpacing: 1.8,
          }}
        >
          {spec.header}
        </div>
      ) : null}

      <div
        style={{
          display: "flex",
          flexDirection: isVertical ? "column" : "row",
          border: `5px solid ${ink}`,
          boxShadow: `10px 10px 0 ${ink}`,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            flex: 1,
            backgroundColor: HISTORY_PALETTE.parchmentIvory,
            padding: isVertical ? "22px 24px" : "28px 34px",
            borderBottom: isVertical ? `5px solid ${ink}` : undefined,
            borderRight: !isVertical ? `5px solid ${ink}` : undefined,
            borderTop: `10px solid ${leftAccent}`,
          }}
        >
          <div style={{ fontFamily: bodyFont, fontSize: 18, fontWeight: 900, color: HISTORY_PALETTE.sepiaSoft, letterSpacing: 1.4 }}>
            {spec.left_label}
          </div>
          <div style={{ fontFamily: displayFont, fontSize: isVertical ? 40 : 48, fontWeight: 900, color: ink, marginTop: 6 }}>
            {spec.left_value}
          </div>
          {spec.left_detail ? (
            <div style={{ fontFamily: bodyFont, fontSize: 20, fontWeight: 600, color: HISTORY_PALETTE.sepiaSoft, marginTop: 6 }}>
              {spec.left_detail}
            </div>
          ) : null}
        </div>

        <div
          style={{
            flex: 1,
            backgroundColor: HISTORY_PALETTE.maritimeSlate,
            color: HISTORY_PALETTE.agedParchment,
            padding: isVertical ? "22px 24px" : "28px 34px",
            borderTop: `10px solid ${rightAccent}`,
          }}
        >
          <div style={{ fontFamily: bodyFont, fontSize: 18, fontWeight: 900, color: HISTORY_PALETTE.brassGold, letterSpacing: 1.4 }}>
            {spec.right_label}
          </div>
          <div style={{ fontFamily: displayFont, fontSize: isVertical ? 40 : 48, fontWeight: 900, color: HISTORY_PALETTE.agedParchment, marginTop: 6 }}>
            {spec.right_value}
          </div>
          {spec.right_detail ? (
            <div style={{ fontFamily: bodyFont, fontSize: 20, fontWeight: 600, color: HISTORY_PALETTE.parchmentMid, marginTop: 6 }}>
              {spec.right_detail}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * OverSimplified-Grade Primitive 4 — Battle / Casualty / Stat Counter Callout
 */
export function BattleStatCallout(
  props: CommonOverlayProps & { spec: BattleStatCalloutSpec },
): ReactNode {
  const { spec, width, height, localMs, shotDurationMs, isVertical, displayFont, bodyFont } = props;
  const insets = getHistorySafeInsets(width, height, isVertical);
  const ink = HISTORY_PALETTE.sepiaInk;
  const p = Math.min(1, Math.max(0.25, localMs / Math.max(1, shotDurationMs * 0.65)));
  const eased = 1 - Math.pow(1 - p, 3);

  return (
    <div
      data-component="battle-stat-callout"
      style={{
        position: "absolute",
        top: insets.top + (isVertical ? 140 : 112),
        right: insets.right,
        left: isVertical ? insets.left : undefined,
        width: isVertical ? undefined : 520,
        zIndex: 25,
        backgroundColor: HISTORY_PALETTE.maritimeSlate,
        border: `5px solid ${HISTORY_PALETTE.brassGold}`,
        boxShadow: `10px 10px 0 ${ink}`,
        padding: "20px 26px",
        color: HISTORY_PALETTE.agedParchment,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          fontFamily: displayFont,
          fontSize: 26,
          fontWeight: 900,
          color: HISTORY_PALETTE.brassGold,
          letterSpacing: 1.5,
          borderBottom: `2.5px solid ${HISTORY_PALETTE.brassGold}`,
          paddingBottom: 8,
          marginBottom: 14,
        }}
      >
        {spec.title}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {spec.rows.map((row, idx) => {
          const val = Math.round(row.from_value + (row.to_value - row.from_value) * eased);
          return (
            <div key={`stat-${idx}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
              <span style={{ fontFamily: bodyFont, fontSize: 19, fontWeight: 700, color: HISTORY_PALETTE.parchmentMid }}>
                {row.label}
              </span>
              <span
                style={{
                  fontFamily: displayFont,
                  fontSize: 32,
                  fontWeight: 900,
                  fontVariantNumeric: "tabular-nums",
                  color: row.accent_color ?? HISTORY_PALETTE.agedParchment,
                }}
              >
                {val.toLocaleString("en-US")}
                {row.unit ? ` ${row.unit}` : ""}
              </span>
            </div>
          );
        })}
      </div>

      {spec.verdict_stamp ? (
        <div
          style={{
            marginTop: 14,
            display: "inline-block",
            padding: "6px 16px",
            backgroundColor: HISTORY_PALETTE.crimsonAlert,
            color: HISTORY_PALETTE.parchmentIvory,
            border: `3px solid ${HISTORY_PALETTE.parchmentIvory}`,
            fontFamily: displayFont,
            fontSize: 20,
            fontWeight: 900,
            letterSpacing: 1.6,
            transform: "rotate(-3deg)",
          }}
        >
          {spec.verdict_stamp}
        </div>
      ) : null}
    </div>
  );
}

/**
 * OverSimplified-Grade Primitive 5 — Red-Ink Tactical Arrows & X-Markers
 */
export function TacticalInkMarkers(
  props: CommonOverlayProps & { spec: TacticalInkMarkersSpec },
): ReactNode {
  const { spec, width, height, localMs, shotDurationMs, displayFont } = props;
  const drawFrac = Math.min(1, Math.max(0.25, localMs / Math.max(1, shotDurationMs * 0.6)));
  const ink = HISTORY_PALETTE.sepiaInk;

  return (
    <svg
      data-component="tactical-ink-markers"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 21 }}
    >
      {spec.arrows.map((arrow, idx) => {
        const x1 = arrow.from[0] * width;
        const y1 = arrow.from[1] * height;
        const x2 = arrow.to[0] * width;
        const y2 = arrow.to[1] * height;
        const ex = x1 + (x2 - x1) * drawFrac;
        const ey = y1 + (y2 - y1) * drawFrac;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.max(1, Math.hypot(dx, dy));
        const ux = dx / len;
        const uy = dy / len;
        const px = -uy * 11;
        const py = ux * 11;
        const color = arrow.color ?? HISTORY_PALETTE.crimsonAlert;
        return (
          <g key={`tarr-${idx}`}>
            <line x1={x1} y1={y1} x2={ex} y2={ey} stroke={ink} strokeWidth={10} strokeLinecap="round" opacity={0.35} />
            <line x1={x1} y1={y1} x2={ex} y2={ey} stroke={color} strokeWidth={6} strokeLinecap="round" strokeDasharray="16 9" />
            <polygon
              points={`${ex},${ey} ${ex - ux * 24 + px},${ey - uy * 24 + py} ${ex - ux * 24 - px},${ey - uy * 24 - py}`}
              fill={color}
              stroke={ink}
              strokeWidth={2.5}
            />
            {arrow.label ? (
              <text
                x={(x1 + ex) / 2}
                y={(y1 + ey) / 2 - 16}
                fill={HISTORY_PALETTE.parchmentIvory}
                stroke={ink}
                strokeWidth={5}
                paintOrder="stroke"
                fontFamily={displayFont}
                fontSize={22}
                fontWeight={900}
                textAnchor="middle"
              >
                {arrow.label}
              </text>
            ) : null}
          </g>
        );
      })}

      {spec.x_markers.map((xm, idx) => {
        if (xm.appear_at_ms !== undefined && localMs < xm.appear_at_ms) return null;
        const cx = xm.x * width;
        const cy = xm.y * height;
        return (
          <g key={`txm-${idx}`} transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)})`}>
            <circle cx={0} cy={0} r={26} fill={HISTORY_PALETTE.parchmentIvory} fillOpacity={0.9} stroke={ink} strokeWidth={3.5} />
            <line x1={-14} y1={-14} x2={14} y2={14} stroke={HISTORY_PALETTE.crimsonAlert} strokeWidth={7} strokeLinecap="round" />
            <line x1={14} y1={-14} x2={-14} y2={14} stroke={HISTORY_PALETTE.crimsonAlert} strokeWidth={7} strokeLinecap="round" />
            {xm.label ? (
              <text
                x={0}
                y={50}
                fill={HISTORY_PALETTE.parchmentIvory}
                stroke={ink}
                strokeWidth={5}
                paintOrder="stroke"
                fontFamily={displayFont}
                fontSize={19}
                fontWeight={900}
                textAnchor="middle"
              >
                {xm.label}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * OverSimplified-Grade Primitive 6 — Quote Card paired cleanly with voice archetypes:
 * - `authority_elder`: warm aged parchment scroll (`#F6EFE2`), crimson wax seal, double brass border
 * - `narrator_prime`: maritime slate (`#1C2522`) editorial box with `#E8B86D` brass bar
 */
export function HistoricalQuoteCard(
  props: CommonOverlayProps & { spec: HistoricalQuoteCardSpec },
): ReactNode {
  const { spec, width, height, isVertical, displayFont, bodyFont } = props;
  const insets = getHistorySafeInsets(width, height, isVertical);
  const isElder = spec.speaker_voice === "authority_elder";
  const ink = HISTORY_PALETTE.sepiaInk;

  return (
    <div
      data-component="historical-quote-card"
      data-speaker-voice={spec.speaker_voice}
      style={{
        position: "absolute",
        bottom: insets.bottom + (isVertical ? 14 : 44),
        left: isVertical ? insets.left : undefined,
        right: insets.right,
        width: isVertical ? undefined : 620,
        zIndex: 25,
        backgroundColor: isElder ? HISTORY_PALETTE.parchmentIvory : HISTORY_PALETTE.maritimeSlate,
        color: isElder ? ink : HISTORY_PALETTE.agedParchment,
        border: isElder
          ? `5px double ${HISTORY_PALETTE.brassDark}`
          : `4px solid ${HISTORY_PALETTE.brassGold}`,
        borderLeft: isElder
          ? `8px solid ${HISTORY_PALETTE.crimsonAlert}`
          : `10px solid ${HISTORY_PALETTE.brassGold}`,
        boxShadow: `10px 10px 0 ${ink}`,
        padding: isVertical ? "18px 22px" : "22px 28px",
        pointerEvents: "none",
      }}
    >
      {/* Wax seal / editorial badge */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <span
          style={{
            display: "inline-block",
            padding: "3px 12px",
            borderRadius: isElder ? 999 : 4,
            backgroundColor: isElder ? HISTORY_PALETTE.crimsonAlert : HISTORY_PALETTE.brassGold,
            color: isElder ? HISTORY_PALETTE.parchmentIvory : ink,
            fontFamily: bodyFont,
            fontSize: 13,
            fontWeight: 900,
            letterSpacing: 1.4,
            textTransform: "uppercase",
          }}
        >
          {spec.role_badge ?? (isElder ? "ARCHIVAL DISPATCH" : "NARRATOR NOTE")}
        </span>
        {spec.year_tag ? (
          <span
            style={{
              fontFamily: displayFont,
              fontSize: 18,
              fontWeight: 900,
              color: isElder ? HISTORY_PALETTE.crimsonDark : HISTORY_PALETTE.brassGold,
            }}
          >
            {spec.year_tag}
          </span>
        ) : null}
      </div>

      <div
        style={{
          fontFamily: displayFont,
          fontSize: isVertical ? 24 : 26,
          fontWeight: 700,
          lineHeight: 1.25,
        }}
      >
        “{spec.quote}”
      </div>
      <div
        style={{
          fontFamily: bodyFont,
          fontSize: 17,
          fontWeight: 800,
          color: isElder ? HISTORY_PALETTE.sepiaSoft : HISTORY_PALETTE.brassGold,
          marginTop: 10,
          letterSpacing: 0.8,
        }}
      >
        — {spec.attribution}
      </div>
    </div>
  );
}

/**
 * OverSimplified-Grade Primitive 7 — Comedic Deadpan Freeze / Beat Overlay
 */
export function DeadpanBeatOverlay(
  props: CommonOverlayProps & { spec: DeadpanBeatOverlaySpec },
): ReactNode {
  const { spec, width, height, isVertical, displayFont, bodyFont } = props;
  const insets = getHistorySafeInsets(width, height, isVertical);
  const ink = HISTORY_PALETTE.sepiaInk;

  return (
    <div
      data-component="deadpan-beat-overlay"
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        zIndex: 27,
      }}
    >
      {spec.freeze_tint !== false ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "radial-gradient(ellipse at center, rgba(28,24,21,0) 48%, rgba(28,24,21,0.34) 100%)",
          }}
        />
      ) : null}

      <div
        style={{
          position: "absolute",
          bottom: insets.bottom + (isVertical ? 14 : 38),
          left: isVertical ? insets.left : undefined,
          right: insets.right,
          maxWidth: isVertical ? undefined : 640,
          backgroundColor: HISTORY_PALETTE.maritimeSlate,
          border: `5px solid ${HISTORY_PALETTE.brassGold}`,
          boxShadow: `10px 10px 0 ${ink}`,
          padding: isVertical ? "14px 20px" : "18px 28px",
        }}
      >
        <div
          style={{
            fontFamily: displayFont,
            fontSize: isVertical ? 28 : 34,
            fontWeight: 900,
            color: HISTORY_PALETTE.agedParchment,
            letterSpacing: 1.4,
            lineHeight: 1.15,
          }}
        >
          {spec.headline}
        </div>
        {spec.punchline ? (
          <div
            style={{
              fontFamily: bodyFont,
              fontSize: isVertical ? 20 : 22,
              fontWeight: 700,
              color: HISTORY_PALETTE.brassGold,
              marginTop: 6,
            }}
          >
            {spec.punchline}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Layer 4 — Selective `12 fps`-Quantized FLF2V Hero Shot Layer (Doc #1).
 * Downsamples AI-bridged `Pose A -> Pose B` clips strictly to `12 fps` ("on twos")
 * with warm sepia ink-matching overlay so they blend seamlessly beside hand-drawn cuts.
 */
export function QuantizedFlf2vLayer(props: {
  clip: HistoryFlf2vClip;
  localFrame: number;
  shotDurationFrames: number;
  fps: number;
}): ReactNode {
  const { clip, localFrame, shotDurationFrames, fps } = props;
  const targetFps = clip.quantized_fps;
  const quantizedTimeSec = quantizeFlf2vTimeSec(localFrame, fps, targetFps);
  const totalSec = Math.max(0.08, shotDurationFrames / Math.max(1, fps));
  const stepFrac = Math.min(1, Math.max(0, quantizedTimeSec / totalSec));
  const hasVideoConfig = Boolean(Internals.useUnsafeVideoConfig());

  return (
    <div
      data-layer="flf2v-quantized"
      data-flf2v-fps={targetFps}
      data-flf2v-time-sec={quantizedTimeSec}
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        zIndex: 4,
      }}
    >
      {clip.video_src && hasVideoConfig ? (
        <OffthreadVideo
          src={resolveAssetUrl(clip.video_src)}
          playbackRate={1}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : clip.start_frame_src || clip.end_frame_src ? (
        <>
          {clip.start_frame_src ? (
            <SafeOverlayImg
              src={resolveAssetUrl(clip.start_frame_src)}
              alt="FLF2V Start Pose"
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: "cover",
                opacity: 1 - stepFrac,
              }}
            />
          ) : null}
          {clip.end_frame_src ? (
            <SafeOverlayImg
              src={resolveAssetUrl(clip.end_frame_src)}
              alt="FLF2V End Pose"
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: "cover",
                opacity: stepFrac,
              }}
            />
          ) : null}
        </>
      ) : null}

      {/* Warm sepia ink-match wash so FLF2V matches #F6EFE2 / #1C1815 hand-inked shots */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: HISTORY_PALETTE.parchmentMid,
          opacity: clip.ink_match_opacity,
          pointerEvents: "none",
        }}
      />
    </div>
  );
}

/**
 * Dispatcher for all OverSimplified-grade Phase 5 History Storytelling Overlays.
 */
export function HistoryStoryOverlayRenderer(
  props: CommonOverlayProps & { overlay: HistoryStoryOverlay },
): ReactNode {
  switch (props.overlay.kind) {
    case "era_header":
      return <EraTimelineHeader {...props} spec={props.overlay} />;
    case "portrait_card":
      return <HistoricalPortraitCard {...props} spec={props.overlay} />;
    case "split_compare":
      return <HistorySplitCompare {...props} spec={props.overlay} />;
    case "battle_stat":
      return <BattleStatCallout {...props} spec={props.overlay} />;
    case "tactical_markers":
      return <TacticalInkMarkers {...props} spec={props.overlay} />;
    case "quote_card":
      return <HistoricalQuoteCard {...props} spec={props.overlay} />;
    case "deadpan_beat":
      return <DeadpanBeatOverlay {...props} spec={props.overlay} />;
    case "archival_frame":
      return (
        <ArchivalFrameOverlay
          spec={props.overlay}
          width={props.width}
          height={props.height}
          isVertical={props.isVertical}
          displayFont={props.displayFont}
          bodyFont={props.bodyFont}
        />
      );
    case "running_gag_counter":
      return (
        <RunningGagCounter
          spec={props.overlay}
          width={props.width}
          height={props.height}
          localMs={props.localMs}
          frame={props.frame}
          fps={props.fps}
          isVertical={props.isVertical}
          displayFont={props.displayFont}
          bodyFont={props.bodyFont}
        />
      );
  }
}
