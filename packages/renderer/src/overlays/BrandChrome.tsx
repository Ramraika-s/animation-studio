import type { ReactNode } from "react";
import { Img } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";

export interface BrandChromeProps {
  channelName: string;
  watermarkSrc?: string;
  position: "top_left" | "top_right" | "bottom_left" | "bottom_right";
  opacity: number;
  fontFamily: string;
  accentColor: string;
  isIntro?: boolean;
  isOutro?: boolean;
}

function getWatermarkStyle(position: BrandChromeProps["position"]) {
  const pad = 28;
  switch (position) {
    case "top_left":
      return { top: pad, left: pad };
    case "top_right":
      return { top: pad, right: pad };
    case "bottom_left":
      return { bottom: pad, left: pad };
    case "bottom_right":
      return { bottom: pad, right: pad };
  }
}

export function BrandChrome(props: BrandChromeProps): ReactNode {
  return (
    <>
      <div
        data-overlay="brand-watermark"
        style={{
          position: "absolute",
          ...getWatermarkStyle(props.position),
          opacity: props.opacity,
          zIndex: 40,
          pointerEvents: "none",
          display: "flex",
          alignItems: "center",
          gap: 10,
        }}
      >
        {props.watermarkSrc ? (
          <Img src={resolveAssetUrl(props.watermarkSrc)} alt={props.channelName} style={{ height: 42 }} />
        ) : (
          <span
            style={{
              fontFamily: props.fontFamily,
              fontWeight: 800,
              fontSize: 22,
              letterSpacing: 1.5,
              color: "#FFFFFF",
              textShadow: "0 2px 6px rgba(0,0,0,0.75)",
              padding: "4px 10px",
              borderRadius: 6,
              backgroundColor: "rgba(0,0,0,0.35)",
            }}
          >
            {props.channelName}
          </span>
        )}
      </div>

      {props.isIntro && (
        <div
          data-overlay="intro-sting"
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: "rgba(10, 10, 14, 0.3)",
            borderTop: `8px solid ${props.accentColor}`,
            pointerEvents: "none",
            zIndex: 35,
          }}
        />
      )}

      {props.isOutro && (
        <div
          data-overlay="outro-sting"
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: "rgba(10, 10, 14, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#FFFFFF",
            fontFamily: props.fontFamily,
            fontSize: 56,
            fontWeight: 900,
            zIndex: 35,
          }}
        >
          SUBSCRIBE — {props.channelName}
        </div>
      )}
    </>
  );
}
