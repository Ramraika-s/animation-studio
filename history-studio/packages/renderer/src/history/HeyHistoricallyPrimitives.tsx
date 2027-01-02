import type { ReactNode } from "react";
import { Img, Internals } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import { quantizeAnimFrame } from "../engine/motion.js";
import type {
  ComicQuadMontageSpec,
  EraMiniMapHudSpec,
  FlagFaceSpec,
  MapChibiTokenSpec,
  SoldierCloneFormationSpec,
} from "./schema.js";
import { HISTORY_PALETTE, getHistorySafeInsets } from "./theme.js";

function SafeImg(props: { src: string; alt: string; style: React.CSSProperties }): ReactNode {
  const hasCfg = Boolean(Internals.useUnsafeVideoConfig());
  return hasCfg ? <Img src={props.src} alt={props.alt} style={props.style} /> : <img src={props.src} alt={props.alt} style={props.style} />;
}

/**
 * Flag-face / crest faction Doodle-Chibi head rendered cleanly with sepia-ink outline and eyes.
 */
export function FlagFaceChibi(props: {
  flag: FlagFaceSpec;
  uniformColor?: string;
  size?: number;
  facing?: "left" | "right";
  headBobY?: number;
  uid?: string;
}): ReactNode {
  const size = props.size ?? 140;
  const uid = (props.uid ?? "flag").replace(/[^a-zA-Z0-9_-]/g, "");
  const ink = HISTORY_PALETTE.sepiaInk;
  const colors = props.flag.colors;
  const c0 = colors[0] ?? "#B0413E";
  const c1 = colors[1] ?? "#F6EFE2";
  const c2 = colors[2] ?? "#264653";
  const flip = props.facing === "left" ? -1 : 1;

  return (
    <svg
      data-component="flag-face-chibi"
      data-flag-pattern={props.flag.pattern}
      width={size}
      height={Math.round(size * 1.28)}
      viewBox="-75 -80 150 192"
      style={{ overflow: "visible", transform: `scaleX(${flip}) translateY(${props.headBobY ?? 0}px)` }}
    >
      <defs>
        <clipPath id={`ff-${uid}`}>
          <circle cx={0} cy={-18} r={54} />
        </clipPath>
      </defs>
      {/* Simple uniform torso */}
      <path
        d="M -38 36 Q -44 96 -30 106 L 30 106 Q 44 96 38 36 Q 0 24 -38 36 Z"
        fill={props.uniformColor ?? "#355070"}
        stroke={ink}
        strokeWidth={5}
        strokeLinejoin="round"
      />
      {/* Flag face interior */}
      <g clipPath={`url(#ff-${uid})`}>
        {props.flag.pattern === "tricolor_v" ? (
          <>
            <rect x={-56} y={-74} width={38} height={112} fill={c0} />
            <rect x={-18} y={-74} width={36} height={112} fill={c1} />
            <rect x={18} y={-74} width={38} height={112} fill={c2} />
          </>
        ) : props.flag.pattern === "bicolor_h" ? (
          <>
            <rect x={-56} y={-74} width={112} height={56} fill={c0} />
            <rect x={-56} y={-18} width={112} height={56} fill={c1} />
          </>
        ) : props.flag.pattern === "cross" || props.flag.pattern === "nordic_cross" ? (
          <>
            <rect x={-56} y={-74} width={112} height={112} fill={c0} />
            <rect x={props.flag.pattern === "nordic_cross" ? -24 : -11} y={-74} width={22} height={112} fill={c1} />
            <rect x={-56} y={-29} width={112} height={22} fill={c1} />
          </>
        ) : props.flag.pattern === "solid" ? (
          <rect x={-56} y={-74} width={112} height={112} fill={c0} />
        ) : (
          <>
            <rect x={-56} y={-74} width={112} height={38} fill={c0} />
            <rect x={-56} y={-36} width={112} height={36} fill={c1} />
            <rect x={-56} y={0} width={112} height={38} fill={c2} />
          </>
        )}
        {props.flag.crest_text ? (
          <text x={0} y={-28} textAnchor="middle" fontSize={18} fontWeight={900} fill={ink}>
            {props.flag.crest_text}
          </text>
        ) : null}
      </g>
      <circle cx={0} cy={-18} r={54} fill="none" stroke={ink} strokeWidth={6} />
      {/* Expressive sepia-ink eyes & brows */}
      <circle cx={-18} cy={-14} r={6} fill={ink} stroke="#F6EFE2" strokeWidth={2} />
      <circle cx={18} cy={-14} r={6} fill={ink} stroke="#F6EFE2" strokeWidth={2} />
      {props.flag.expression === "angry" ? (
        <g stroke={ink} strokeWidth={5} strokeLinecap="round">
          <line x1={-32} y1={-34} x2={-8} y2={-24} />
          <line x1={32} y1={-34} x2={8} y2={-24} />
        </g>
      ) : props.flag.expression === "smug" ? (
        <g stroke={ink} strokeWidth={4.5} strokeLinecap="round">
          <line x1={-30} y1={-28} x2={-8} y2={-28} />
          <line x1={8} y1={-24} x2={30} y2={-34} />
        </g>
      ) : props.flag.expression === "shocked" ? (
        <g stroke={ink} strokeWidth={4.5} fill="none">
          <path d="M -30 -32 Q -18 -42 -8 -32" />
          <path d="M 8 -32 Q 18 -42 30 -32" />
        </g>
      ) : null}
    </svg>
  );
}

/**
 * Copy-paste soldier clone formation with 12 fps staggered march bounce & depth scale.
 */
export function SoldierCloneFormation(props: {
  spec: SoldierCloneFormationSpec;
  canvasWidth: number;
  canvasHeight: number;
  frame: number;
  fps: number;
  animFps: number;
}): ReactNode {
  const { spec, canvasWidth, canvasHeight, frame, fps, animFps } = props;
  const q = quantizeAnimFrame(frame, fps, animFps);
  const step = Math.floor(q / Math.max(1, Math.round(fps / animFps)));
  const items: ReactNode[] = [];
  const baseX = spec.x_pct * canvasWidth;
  const baseY = spec.y_pct * canvasHeight;
  const spreadW = spec.spread_x_pct * canvasWidth;

  for (let r = 0; r < spec.rows; r += 1) {
    const depthScale = spec.chibi_scale * (0.78 + (r / Math.max(1, spec.rows)) * 0.28);
    const rowY = baseY - (spec.rows - 1 - r) * spec.row_depth_step_px;
    for (let c = 0; c < spec.cols; c += 1) {
      const frac = spec.cols === 1 ? 0.5 : c / (spec.cols - 1);
      const x = baseX - spreadW / 2 + frac * spreadW + (r % 2 === 1 ? 18 : 0);
      const hop = spec.marching ? -Math.abs(Math.sin((step + c + r * 2) * 0.9)) * 7 : 0;
      const sz = Math.round(110 * depthScale);
      items.push(
        <div
          key={`cl-${r}-${c}`}
          style={{
            position: "absolute",
            left: Math.round(x - sz / 2),
            top: Math.round(rowY - sz + hop),
            width: sz,
            height: Math.round(sz * 1.2),
            zIndex: 5 + r,
            pointerEvents: "none",
          }}
        >
          {spec.sprite_src ? (
            <SafeImg
              src={resolveAssetUrl(spec.sprite_src)}
              alt={`soldier_${r}_${c}`}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "contain",
                objectPosition: "center bottom",
                transform: spec.facing === "left" ? "scaleX(-1)" : undefined,
              }}
            />
          ) : spec.flag_face ? (
            <FlagFaceChibi flag={spec.flag_face} uniformColor={spec.uniform_color} size={sz} facing={spec.facing} uid={`cl-${r}-${c}`} />
          ) : (
            <FlagFaceChibi
              flag={{ pattern: "solid", colors: ["#F6EFE2"], expression: "deadpan" }}
              uniformColor={spec.uniform_color}
              size={sz}
              facing={spec.facing}
              uid={`cl-${r}-${c}`}
            />
          )}
        </div>,
      );
    }
  }

  return (
    <div data-component="soldier-clone-formation" data-rows={spec.rows} data-cols={spec.cols} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      {items}
    </div>
  );
}

/**
 * Renders Doodle-Chibi or Flag-Face Chibi tokens pinned directly onto flat political maps.
 */
export function MapChibiTokenOverlay(props: {
  tokens: ReadonlyArray<MapChibiTokenSpec>;
  canvasWidth: number;
  canvasHeight: number;
  projectLonLat?: (lon: number, lat: number) => [number, number] | null;
  displayFont: string;
}): ReactNode {
  const defaultProject = (lon: number, lat: number): [number, number] => [
    ((lon + 180) / 360) * props.canvasWidth,
    ((90 - lat) / 180) * props.canvasHeight,
  ];
  const project = props.projectLonLat ?? defaultProject;

  return (
    <div data-component="map-chibi-tokens" style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 22 }}>
      {props.tokens.map((tok) => {
        const pt = project(tok.lon, tok.lat);
        if (!pt) return null;
        const sz = Math.round(92 * tok.scale);
        return (
          <div
            key={`mch-${tok.id}`}
            style={{
              position: "absolute",
              left: Math.round(pt[0] - sz / 2),
              top: Math.round(pt[1] - sz),
              width: sz,
              textAlign: "center",
            }}
          >
            {tok.sprite_src ? (
              <SafeImg
                src={resolveAssetUrl(tok.sprite_src)}
                alt={tok.id}
                style={{ width: sz, height: sz, objectFit: "contain", objectPosition: "center bottom", transform: tok.facing === "left" ? "scaleX(-1)" : undefined }}
              />
            ) : (
              <FlagFaceChibi
                flag={tok.flag_face ?? { pattern: "solid", colors: [tok.uniform_color], expression: "neutral" }}
                uniformColor={tok.uniform_color}
                size={sz}
                facing={tok.facing}
                uid={`mc-${tok.id}`}
              />
            )}
            {tok.label ? (
              <div
                style={{
                  marginTop: 2,
                  padding: "2px 8px",
                  display: "inline-block",
                  backgroundColor: HISTORY_PALETTE.maritimeSlate,
                  color: HISTORY_PALETTE.parchmentIvory,
                  border: `2px solid ${HISTORY_PALETTE.brassGold}`,
                  fontFamily: props.displayFont,
                  fontSize: 14,
                  fontWeight: 800,
                  whiteSpace: "nowrap",
                }}
              >
                {tok.label}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/**
 * 2x2 inked comic quad montage with sequential panel reveal.
 */
export function ComicQuadMontage(props: {
  spec: ComicQuadMontageSpec;
  canvasWidth: number;
  canvasHeight: number;
  localMs: number;
  isVertical: boolean;
  displayFont: string;
  bodyFont: string;
}): ReactNode {
  const { spec, canvasWidth, canvasHeight, localMs, isVertical, displayFont, bodyFont } = props;
  const insets = getHistorySafeInsets(canvasWidth, canvasHeight, isVertical);
  const ink = HISTORY_PALETTE.sepiaInk;

  return (
    <div
      data-component="comic-quad-montage"
      style={{
        position: "absolute",
        top: insets.top + 14,
        left: insets.left,
        right: insets.right,
        bottom: insets.bottom + 20,
        zIndex: 24,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      {spec.title ? (
        <div style={{ alignSelf: "center", padding: "6px 24px", backgroundColor: HISTORY_PALETTE.maritimeSlate, border: `4px solid ${HISTORY_PALETTE.brassGold}`, color: HISTORY_PALETTE.parchmentIvory, fontFamily: displayFont, fontSize: 28, fontWeight: 900 }}>
          {spec.title}
        </div>
      ) : null}
      <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 1fr", gridTemplateRows: "1fr 1fr", gap: 16 }}>
        {spec.panels.map((panel, idx) => {
          const visible = localMs >= panel.appear_at_ms;
          return (
            <div
              key={`qp-${idx}`}
              style={{
                position: "relative",
                backgroundColor: panel.bg_color ?? HISTORY_PALETTE.agedParchment,
                border: `5px solid ${ink}`,
                boxShadow: `6px 6px 0 ${ink}`,
                overflow: "hidden",
                opacity: visible ? 1 : 0.14,
                display: "flex",
                flexDirection: "column",
                justifyContent: "flex-end",
              }}
            >
              {panel.image_src ? (
                <SafeImg src={resolveAssetUrl(panel.image_src)} alt={panel.caption} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
              ) : null}
              <div style={{ position: "relative", zIndex: 2, padding: "10px 14px", backgroundColor: "rgba(28, 37, 34, 0.9)", borderTop: `3px solid ${HISTORY_PALETTE.brassGold}`, color: HISTORY_PALETTE.parchmentIvory }}>
                <div style={{ fontFamily: displayFont, fontSize: isVertical ? 20 : 24, fontWeight: 900 }}>{panel.caption}</div>
                {panel.sublabel ? <div style={{ fontFamily: bodyFont, fontSize: 15, color: HISTORY_PALETTE.brassGold, fontWeight: 700 }}>{panel.sublabel}</div> : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Persistent top-left parchment era mini-map HUD (safe-zone aware in 9:16).
 */
export function EraMiniMapHud(props: {
  spec: EraMiniMapHudSpec;
  isVertical: boolean;
  displayFont: string;
  bodyFont: string;
}): ReactNode {
  const { spec, isVertical, displayFont, bodyFont } = props;
  const accent = spec.accent_color ?? HISTORY_PALETTE.crimsonAlert;
  const pinX = Math.max(8, Math.min(112, ((spec.pin_lon + 180) / 360) * 120));
  const pinY = Math.max(8, Math.min(54, ((90 - spec.pin_lat) / 180) * 62));

  return (
    <div
      data-component="era-minimap-hud"
      style={{
        position: "absolute",
        top: isVertical ? 210 : 24,
        left: isVertical ? 60 : 28,
        zIndex: 30,
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "8px 14px",
        backgroundColor: HISTORY_PALETTE.parchmentIvory,
        border: `3.5px solid ${HISTORY_PALETTE.sepiaInk}`,
        boxShadow: `5px 5px 0 ${HISTORY_PALETTE.sepiaInk}`,
        pointerEvents: "none",
      }}
    >
      <svg width={120} height={62} viewBox="0 0 120 62" style={{ backgroundColor: "#2C4957", border: `2px solid ${HISTORY_PALETTE.sepiaInk}` }}>
        <path d="M 10 22 Q 28 10 42 28 L 36 48 Q 20 52 12 36 Z" fill="#C9BA9B" opacity={0.85} />
        <path d="M 48 16 Q 76 10 106 20 L 104 42 Q 74 44 50 38 Z" fill="#D4C5A9" opacity={0.9} />
        <circle cx={pinX} cy={pinY} r={5.5} fill={accent} stroke="#F6EFE2" strokeWidth={2} />
      </svg>
      <div>
        <div style={{ fontFamily: displayFont, fontSize: isVertical ? 20 : 22, fontWeight: 900, color: HISTORY_PALETTE.sepiaInk, lineHeight: 1.05 }}>
          {spec.year_label}
        </div>
        <div style={{ fontFamily: bodyFont, fontSize: isVertical ? 14 : 15, fontWeight: 800, color: accent, letterSpacing: 0.6 }}>
          {spec.theater_label}
        </div>
        {spec.region_name ? (
          <div style={{ fontFamily: bodyFont, fontSize: 12, fontWeight: 700, color: HISTORY_PALETTE.sepiaSoft }}>
            {spec.region_name}
          </div>
        ) : null}
      </div>
    </div>
  );
}
