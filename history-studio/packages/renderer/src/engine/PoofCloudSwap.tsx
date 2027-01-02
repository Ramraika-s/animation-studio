import type { ReactNode } from "react";

export interface PoofCloudSwapProps {
  framesSinceSwap: number;
  durationFrames?: number;
  fillColor?: string;
  strokeColor?: string;
  accentColor?: string;
  label?: string;
}

export function PoofCloudSwap(props: PoofCloudSwapProps): ReactNode {
  const dur = Math.max(4, props.durationFrames ?? 8);
  const rel = props.framesSinceSwap;
  if (rel < 0 || rel >= dur) return null;

  const p = rel / dur;
  const opacity = p < 0.2 ? p / 0.2 : Math.max(0, 1 - (p - 0.2) / 0.8);
  const scale = 0.72 + Math.sin(p * Math.PI * 0.85) * 0.52;
  const fill = props.fillColor ?? "#F6EFE2";
  const stroke = props.strokeColor ?? "#1C1815";
  const accent = props.accentColor ?? "#E8B86D";

  return (
    <div
      data-component="poof-cloud-swap"
      data-poof-progress={p.toFixed(2)}
      style={{
        position: "absolute",
        inset: "-8%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        pointerEvents: "none",
        opacity: Number(opacity.toFixed(3)),
        transform: `scale(${scale.toFixed(3)})`,
        zIndex: 12,
      }}
    >
      <svg viewBox="-120 -100 240 200" width="100%" height="100%" style={{ overflow: "visible" }}>
        <g fill={fill} stroke={stroke} strokeWidth={5} strokeLinejoin="round">
          <circle cx={-56} cy={8} r={34} />
          <circle cx={-28} cy={-32} r={42} />
          <circle cx={26} cy={-28} r={40} />
          <circle cx={58} cy={10} r={34} />
          <circle cx={22} cy={36} r={38} />
          <circle cx={-26} cy={34} r={36} />
          <circle cx={0} cy={2} r={48} stroke="none" />
        </g>
        {props.label !== "" ? (
          <text x={0} y={12} fill={accent} stroke={stroke} strokeWidth={5} paintOrder="stroke" fontSize={36} fontWeight={900} textAnchor="middle" letterSpacing={2}>
            {props.label ?? "POOF!"}
          </text>
        ) : null}
      </svg>
    </div>
  );
}
