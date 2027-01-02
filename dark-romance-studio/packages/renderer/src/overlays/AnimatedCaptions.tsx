import type { ReactNode } from "react";
import { stylizeCaptionProfanity } from "@dark-romance-studio/audio/captions/profanity";
import type { BoxRegion } from "../engine/layout.js";
import type { AspectRatio } from "../scene/schema.js";

export { stylizeCaptionProfanity };

export interface CaptionPageToken {
  text: string;
  fromMs: number;
  toMs: number;
}

export interface CaptionPageItem {
  text: string;
  startMs: number;
  durationMs: number;
  tokens: CaptionPageToken[];
}

export interface CaptionBurnFlags {
  burn_16x9: boolean;
  burn_9x16: boolean;
}

export function shouldBurnCaptions(aspect: AspectRatio, flags: CaptionBurnFlags): boolean {
  return aspect === "16:9" ? flags.burn_16x9 : flags.burn_9x16;
}

export interface AnimatedCaptionsProps {
  aspect: AspectRatio;
  flags: CaptionBurnFlags;
  pages: ReadonlyArray<CaptionPageItem>;
  timeMs: number;
  region: BoxRegion;
  fontFamily: string;
  accentColor: string;
}

/**
 * Config-driven animated word-highlight captions.
 * Strictly renders `null` when burn_captions_16x9 / burn_captions_9x16 is `false`
 * (e.g., Hindi & Hinglish defaults in `studio_config.json`), keeping video clean for `.srt`.
 */
export function AnimatedCaptions(props: AnimatedCaptionsProps): ReactNode {
  if (!shouldBurnCaptions(props.aspect, props.flags)) {
    return null;
  }

  const activePage = props.pages.find(
    (p) => props.timeMs >= p.startMs && props.timeMs < p.startMs + p.durationMs,
  );
  if (!activePage) {
    return null;
  }

  const isVertical = props.aspect === "9:16";
  return (
    <div
      data-overlay="animated-captions"
      data-aspect={props.aspect}
      style={{
        position: "absolute",
        left: props.region.x,
        top: props.region.y,
        width: props.region.width,
        height: props.region.height,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        pointerEvents: "none",
        zIndex: 30,
      }}
    >
      <div
        style={{
          display: "inline-flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "baseline",
          columnGap: isVertical ? 14 : 12,
          rowGap: 4,
          padding: isVertical ? "14px 26px" : "10px 26px",
          borderRadius: 14,
          backgroundColor: "rgba(18, 24, 22, 0.86)",
          border: isVertical ? `2px solid ${props.accentColor}88` : undefined,
          fontFamily: props.fontFamily,
          fontWeight: 900,
          fontSize: isVertical ? 52 : 46,
          lineHeight: 1.22,
          color: "#FFFFFF",
          textShadow: "0 3px 10px rgba(0,0,0,0.85)",
          maxWidth: "100%",
        }}
      >
        {activePage.tokens.map((tok, idx) => {
          const isActive = props.timeMs >= tok.fromMs && props.timeMs < tok.toMs;
          return (
            <span
              key={`${activePage.startMs}-${idx}`}
              style={{
                display: "inline-block",
                color: isActive ? props.accentColor : "#FFFFFF",
                transform: isActive ? "scale(1.07)" : "scale(1)",
              }}
            >
              {stylizeCaptionProfanity(tok.text)}
            </span>
          );
        })}
      </div>
    </div>
  );
}
