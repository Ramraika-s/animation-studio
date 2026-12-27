import type { ReactNode } from "react";
import { Audio, Img, OffthreadVideo } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import type { AspectRatio } from "../scene/schema.js";
import { getGenreTypography } from "./fonts.js";

export const YOUTUBE_END_SCREEN_SAFE_MARGINS = {
  left: 44,
  right: 44,
  top: 141,
  bottom: 164,
} as const;

export const YOUTUBE_END_SCREEN_VIDEO_BOX = {
  width: 720, // within YouTube 620x349 – 862x485 clickable range
  height: 405,
} as const;

export const YOUTUBE_END_SCREEN_SUBSCRIBE_CIRCLE = {
  diameter: 296,
} as const;

const PLACEHOLDER_NAME_RE = /^(?:placeholder[_\s-]?.*|my channel|tbd|todo|untitled channel|channel name)$/i;

/**
 * Cleans optional `channel_name` and refuses placeholder tokens (`PLACEHOLDER_*`,
 * `"My Channel"`, `"TBD"`), falling back cleanly to the episode or series title.
 */
export function sanitizeBrandLabel(
  channelName: string | undefined,
  fallbackTitle: string | undefined,
): string {
  const trimmedChannel = (channelName ?? "").trim();
  if (trimmedChannel && !PLACEHOLDER_NAME_RE.test(trimmedChannel)) {
    return trimmedChannel;
  }
  const trimmedFallback = (fallbackTitle ?? "").trim();
  if (trimmedFallback && !PLACEHOLDER_NAME_RE.test(trimmedFallback)) {
    return trimmedFallback;
  }
  return "";
}

export interface BrandChromeTimingInput {
  aspect: AspectRatio;
  totalDurationMs: number;
  introStyle?: "none" | "cold_open_then_sting";
  introStingDurationSec?: number;
  coldOpenDefaultSec?: number;
  coldOpenEndMs?: number;
  midVideoCta?: "none" | "subtle_lower_third";
  outroEndScreenSec?: number;
}

export interface BrandChromeTiming {
  showIntroSting: boolean;
  introStartMs: number;
  introEndMs: number;
  showMidVideoCta: boolean;
  ctaStartMs: number;
  ctaEndMs: number;
  outroDurationMs: number;
  outroStartMs: number;
  totalCompositionDurationMs: number;
}

/**
 * Computes retention-safe timing for IntroSting, MidVideoCtaToast, and OutroEndScreen.
 * - On `9:16` Shorts: ALWAYS skips intro sting, mid-video CTA, and outro end screen (`0s`).
 * - On `16:9`: NEVER places a logo/sting at `0:00`; inserts a 1.5–2.5s sting after cold open.
 */
export function computeBrandChromeTiming(input: BrandChromeTimingInput): BrandChromeTiming {
  const episodeMs = Math.max(0, input.totalDurationMs);
  if (input.aspect === "9:16") {
    return {
      showIntroSting: false,
      introStartMs: -1,
      introEndMs: -1,
      showMidVideoCta: false,
      ctaStartMs: -1,
      ctaEndMs: -1,
      outroDurationMs: 0,
      outroStartMs: episodeMs,
      totalCompositionDurationMs: episodeMs,
    };
  }

  const introStyle = input.introStyle ?? "cold_open_then_sting";
  const clampedIntroSec = Math.min(2.5, Math.max(1.5, input.introStingDurationSec ?? 2));
  const introDurMs = Math.round(clampedIntroSec * 1000);
  const canShowIntro = introStyle === "cold_open_then_sting" && episodeMs >= 10_000;
  const preferredColdOpen =
    input.coldOpenEndMs !== undefined
      ? Math.max(5_000, input.coldOpenEndMs)
      : Math.max(5_000, Math.round((input.coldOpenDefaultSec ?? 8) * 1000));
  const introStartMs = canShowIntro
    ? Math.min(preferredColdOpen, Math.max(5_000, episodeMs - introDurMs - 1_000))
    : -1;
  const introEndMs = canShowIntro ? introStartMs + introDurMs : -1;

  const canShowCta =
    (input.midVideoCta ?? "none") === "subtle_lower_third" && episodeMs >= 30_000;
  const ctaStartMs = canShowCta ? Math.round(episodeMs * 0.52) : -1;
  const ctaEndMs = canShowCta ? ctaStartMs + 3_000 : -1;

  const outroSec = Math.max(0, input.outroEndScreenSec ?? 10);
  const outroDurationMs = Math.round(outroSec * 1000);

  return {
    showIntroSting: canShowIntro,
    introStartMs,
    introEndMs,
    showMidVideoCta: canShowCta,
    ctaStartMs,
    ctaEndMs,
    outroDurationMs,
    outroStartMs: episodeMs,
    totalCompositionDurationMs: episodeMs + outroDurationMs,
  };
}

export interface IntroStingProps {
  stylePack: string;
  language?: string;
  channelName?: string;
  title?: string;
  logoSrc?: string;
  introVideoSrc?: string;
  introStingAudioSrc?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor: string;
  backgroundColor?: string;
  textColor?: string;
  progress: number;
}

export function IntroSting(props: IntroStingProps): ReactNode {
  const typo = getGenreTypography(props.stylePack, props.language);
  const label = sanitizeBrandLabel(props.channelName, props.title);
  const p = Math.min(1, Math.max(0, props.progress));
  const fade = p < 0.15 ? p / 0.15 : p > 0.85 ? (1 - p) / 0.15 : 1;

  if (props.introVideoSrc) {
    return (
      <div
        data-overlay="intro-sting"
        data-style-pack={props.stylePack}
        style={{ position: "absolute", inset: 0, zIndex: 45, opacity: fade, pointerEvents: "none" }}
      >
        <OffthreadVideo src={resolveAssetUrl(props.introVideoSrc)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      </div>
    );
  }

  const isComic = props.stylePack === "rg_bucket_comic";
  const isHistory = props.stylePack === "oversimplified_vector";
  const scale = isComic ? 0.85 + Math.min(1, p * 4) * 0.15 : isHistory ? 0.96 + p * 0.04 : 1 + p * 0.03;

  return (
    <div
      data-overlay="intro-sting"
      data-style-pack={props.stylePack}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 45,
        opacity: fade,
        pointerEvents: "none",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        background: isComic
          ? `radial-gradient(circle, ${props.secondaryColor ?? "#FFD166"}ee 0%, ${props.primaryColor ?? "#1E1E24"}f2 100%)`
          : isHistory
            ? `linear-gradient(135deg, ${props.backgroundColor ?? "#F4F1DE"}f5 0%, ${props.secondaryColor ?? "#E9C46A"}ee 100%)`
            : `radial-gradient(ellipse at center, ${props.primaryColor ?? "#1A1025"}dd 0%, ${props.backgroundColor ?? "#0E0814"}fa 100%)`,
        borderTop: `8px solid ${props.accentColor}`,
        borderBottom: `8px solid ${props.accentColor}`,
      }}
    >
      {props.introStingAudioSrc ? <Audio src={resolveAssetUrl(props.introStingAudioSrc)} /> : null}
      <div
        style={{
          transform: `scale(${scale})${isComic ? " rotate(-2deg)" : ""}`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 18,
          padding: isHistory ? "26px 56px" : "20px 44px",
          border: isHistory
            ? `6px double ${props.primaryColor ?? "#264653"}`
            : isComic
              ? `6px solid ${props.primaryColor ?? "#1E1E24"}`
              : `1px solid ${props.accentColor}99`,
          backgroundColor: isComic ? "#FFFFFF" : isHistory ? "rgba(244,241,222,0.92)" : "rgba(14,8,20,0.45)",
          boxShadow: isComic ? `10px 10px 0 ${props.primaryColor ?? "#1E1E24"}` : "0 18px 48px rgba(0,0,0,0.45)",
        }}
      >
        {props.logoSrc ? (
          <Img
            src={resolveAssetUrl(props.logoSrc)}
            alt={label || "Brand"}
            style={{ maxHeight: 120, maxWidth: 320, objectFit: "contain" }}
          />
        ) : null}
        {label ? (
          <div
            style={{
              fontFamily: typo.displayStack,
              fontSize: isComic ? 86 : 72,
              fontWeight: isComic ? 400 : 700,
              letterSpacing: isComic ? 3 : isHistory ? 5 : 4,
              textAlign: "center",
              color: isComic ? (props.primaryColor ?? "#1E1E24") : isHistory ? (props.primaryColor ?? "#264653") : (props.textColor ?? "#F2E9E4"),
              textShadow: isComic ? `4px 4px 0 ${props.accentColor}` : "none",
            }}
          >
            {label}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export interface OutroEndScreenProps {
  stylePack: string;
  language?: string;
  channelName?: string;
  title?: string;
  nextEpisodeTease?: string;
  outroBgmSrc?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor: string;
  backgroundColor?: string;
  textColor?: string;
}

export function OutroEndScreen(props: OutroEndScreenProps): ReactNode {
  const typo = getGenreTypography(props.stylePack, props.language);
  const label = sanitizeBrandLabel(props.channelName, props.title);
  const isLight = props.stylePack === "rg_bucket_comic" || props.stylePack === "oversimplified_vector";
  const fg = isLight ? (props.primaryColor ?? "#1E1E24") : (props.textColor ?? "#F2E9E4");

  return (
    <div
      data-overlay="outro-end-screen"
      data-style-pack={props.stylePack}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 50,
        background: `linear-gradient(135deg, ${props.primaryColor ?? "#1A1025"} 0%, ${props.backgroundColor ?? "#0E0814"} 100%)`,
        color: props.textColor ?? "#F2E9E4",
        fontFamily: typo.bodyStack,
      }}
    >
      {props.outroBgmSrc ? <Audio src={resolveAssetUrl(props.outroBgmSrc)} /> : null}

      {/* Safe-area frame matching YouTube End Screen margins: 44px sides, 141px top, 164px bottom */}
      <div
        data-slot="youtube-end-screen-safe-area"
        style={{
          position: "absolute",
          left: YOUTUBE_END_SCREEN_SAFE_MARGINS.left,
          right: YOUTUBE_END_SCREEN_SAFE_MARGINS.right,
          top: YOUTUBE_END_SCREEN_SAFE_MARGINS.top,
          bottom: YOUTUBE_END_SCREEN_SAFE_MARGINS.bottom,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
        }}
      >
        {/* Heading / Optional Next Episode Tease */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", padding: "0 24px" }}>
          <div>
            <div
              style={{
                fontFamily: typo.displayStack,
                fontSize: 54,
                fontWeight: 700,
                letterSpacing: 2,
                color: props.accentColor,
              }}
            >
              {props.nextEpisodeTease ? "NEXT EPISODE" : "KEEP WATCHING"}
            </div>
            {props.nextEpisodeTease ? (
              <div style={{ fontSize: 30, marginTop: 6, color: props.textColor ?? "#F2E9E4" }}>
                {props.nextEpisodeTease}
              </div>
            ) : null}
          </div>
          {label ? (
            <div
              style={{
                fontFamily: typo.displayStack,
                fontSize: 34,
                color: props.secondaryColor ?? props.accentColor,
                opacity: 0.92,
              }}
            >
              {label}
            </div>
          ) : null}
        </div>

        {/* Clickable YouTube End Screen Element Frames */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-around", width: "100%", flex: 1 }}>
          <div
            data-slot="youtube-next-video-box"
            style={{
              width: YOUTUBE_END_SCREEN_VIDEO_BOX.width,
              height: YOUTUBE_END_SCREEN_VIDEO_BOX.height,
              borderRadius: 18,
              border: `4px dashed ${props.accentColor}`,
              backgroundColor: "rgba(0,0,0,0.28)",
              boxShadow: `0 0 0 2px ${fg}22 inset`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 24,
              letterSpacing: 2,
              color: props.textColor ?? "#F2E9E4",
              opacity: 0.85,
            }}
          >
            {props.nextEpisodeTease ?? "WATCH NEXT"}
          </div>

          <div
            data-slot="youtube-subscribe-circle"
            style={{
              width: YOUTUBE_END_SCREEN_SUBSCRIBE_CIRCLE.diameter,
              height: YOUTUBE_END_SCREEN_SUBSCRIBE_CIRCLE.diameter,
              borderRadius: "50%",
              border: `4px solid ${props.accentColor}`,
              backgroundColor: "rgba(0,0,0,0.28)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
              fontFamily: typo.displayStack,
              fontSize: 28,
              letterSpacing: 2,
              color: props.textColor ?? "#F2E9E4",
              padding: 20,
            }}
          >
            {label ? `FOLLOW` : "SUBSCRIBE"}
          </div>
        </div>
      </div>
    </div>
  );
}

export interface MidVideoCtaToastProps {
  stylePack: string;
  language?: string;
  channelName?: string;
  accentColor: string;
}

export function MidVideoCtaToast(props: MidVideoCtaToastProps): ReactNode {
  const typo = getGenreTypography(props.stylePack, props.language);
  const label = sanitizeBrandLabel(props.channelName, undefined);
  return (
    <div
      data-overlay="mid-video-cta"
      style={{
        position: "absolute",
        left: 56,
        bottom: 64,
        zIndex: 34,
        pointerEvents: "none",
        padding: "10px 22px",
        borderRadius: 10,
        backgroundColor: "rgba(14, 16, 22, 0.82)",
        borderLeft: `6px solid ${props.accentColor}`,
        color: "#FFFFFF",
        fontFamily: typo.bodyStack,
        fontSize: 22,
        fontWeight: 600,
      }}
    >
      {label ? `Enjoying ${label}? Subscribe for the next chapter.` : "Subscribe for the next chapter."}
    </div>
  );
}

export interface BrandChromeProps {
  aspect?: AspectRatio;
  stylePack?: string;
  language?: string;
  channelName?: string;
  title?: string;
  logoSrc?: string;
  watermarkSrc?: string;
  burnWatermark16x9?: boolean;
  burnWatermark9x16?: boolean;
  position: "top_left" | "top_right" | "bottom_left" | "bottom_right";
  opacity: number;
  fontFamily: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor: string;
  backgroundColor?: string;
  textColor?: string;
  isIntro?: boolean;
  introProgress?: number;
  isMidVideoCta?: boolean;
  isOutro?: boolean;
  introVideoSrc?: string;
  introStingAudioSrc?: string;
  outroBgmSrc?: string;
  nextEpisodeTease?: string;
}

function getWatermarkStyle(position: BrandChromeProps["position"], aspect: AspectRatio) {
  if (aspect === "9:16") {
    // Keep anti-reupload watermark safely inside top-left Shorts safe zone
    return { top: 150, left: 60 };
  }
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
  const aspect: AspectRatio = props.aspect ?? "16:9";
  const isShort = aspect === "9:16";
  const stylePack = props.stylePack ?? "oversimplified_vector";
  const typo = getGenreTypography(stylePack, props.language);
  const label = sanitizeBrandLabel(props.channelName, undefined);

  const shouldRenderWatermark = isShort
    ? Boolean(props.burnWatermark9x16)
    : Boolean(props.burnWatermark16x9);
  const hasWatermarkContent = Boolean(props.watermarkSrc || label);

  return (
    <>
      {shouldRenderWatermark && hasWatermarkContent ? (
        <div
          data-overlay="brand-watermark"
          style={{
            position: "absolute",
            ...getWatermarkStyle(props.position, aspect),
            opacity: props.opacity,
            zIndex: 40,
            pointerEvents: "none",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          {props.watermarkSrc ? (
            <Img
              src={resolveAssetUrl(props.watermarkSrc)}
              alt={label || "watermark"}
              style={{ height: 42 }}
            />
          ) : (
            <span
              style={{
                fontFamily: typo.displayStack,
                fontWeight: 700,
                fontSize: 22,
                letterSpacing: 1.5,
                color: "#FFFFFF",
                textShadow: "0 2px 6px rgba(0,0,0,0.75)",
                padding: "4px 10px",
                borderRadius: 6,
                backgroundColor: "rgba(0,0,0,0.35)",
              }}
            >
              {label}
            </span>
          )}
        </div>
      ) : null}

      {!isShort && props.isIntro ? (
        <IntroSting
          stylePack={stylePack}
          {...(props.language ? { language: props.language } : {})}
          {...(props.channelName !== undefined ? { channelName: props.channelName } : {})}
          {...(props.title ? { title: props.title } : {})}
          {...(props.logoSrc ? { logoSrc: props.logoSrc } : {})}
          {...(props.introVideoSrc ? { introVideoSrc: props.introVideoSrc } : {})}
          {...(props.introStingAudioSrc ? { introStingAudioSrc: props.introStingAudioSrc } : {})}
          {...(props.primaryColor ? { primaryColor: props.primaryColor } : {})}
          {...(props.secondaryColor ? { secondaryColor: props.secondaryColor } : {})}
          accentColor={props.accentColor}
          {...(props.backgroundColor ? { backgroundColor: props.backgroundColor } : {})}
          {...(props.textColor ? { textColor: props.textColor } : {})}
          progress={props.introProgress ?? 0.5}
        />
      ) : null}

      {!isShort && props.isMidVideoCta ? (
        <MidVideoCtaToast
          stylePack={stylePack}
          {...(props.language ? { language: props.language } : {})}
          {...(props.channelName !== undefined ? { channelName: props.channelName } : {})}
          accentColor={props.accentColor}
        />
      ) : null}

      {!isShort && props.isOutro ? (
        <OutroEndScreen
          stylePack={stylePack}
          {...(props.language ? { language: props.language } : {})}
          {...(props.channelName !== undefined ? { channelName: props.channelName } : {})}
          {...(props.title ? { title: props.title } : {})}
          {...(props.nextEpisodeTease ? { nextEpisodeTease: props.nextEpisodeTease } : {})}
          {...(props.outroBgmSrc ? { outroBgmSrc: props.outroBgmSrc } : {})}
          {...(props.primaryColor ? { primaryColor: props.primaryColor } : {})}
          {...(props.secondaryColor ? { secondaryColor: props.secondaryColor } : {})}
          accentColor={props.accentColor}
          {...(props.backgroundColor ? { backgroundColor: props.backgroundColor } : {})}
          {...(props.textColor ? { textColor: props.textColor } : {})}
        />
      ) : null}
    </>
  );
}
