import type { ReactNode } from "react";
import { Audio, Img, Internals, OffthreadVideo } from "remotion";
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

export interface CircularChannelAvatarProps {
  src: string;
  alt: string;
  size: number;
  borderColor?: string;
  borderWidth?: number;
}

/**
 * Renders any channel PFP/logo inside a strictly circular frame using
 * `objectFit: "cover"` + `objectPosition: "center"` so non-square portraits
 * (e.g., `midnight-alibi.png`) never stretch or distort.
 */
export function CircularChannelAvatar(props: CircularChannelAvatarProps): ReactNode {
  const borderWidth = props.borderWidth ?? 2;
  const hasVideoConfig = Boolean(Internals.useUnsafeVideoConfig());
  const imgProps = {
    src: resolveAssetUrl(props.src),
    alt: props.alt,
    style: {
      width: "100%",
      height: "100%",
      objectFit: "cover" as const,
      objectPosition: "center",
      display: "block",
    },
  };
  return (
    <div
      data-slot="channel-pfp"
      style={{
        width: props.size,
        height: props.size,
        borderRadius: "50%",
        overflow: "hidden",
        flexShrink: 0,
        border: props.borderColor ? `${borderWidth}px solid ${props.borderColor}` : undefined,
        boxSizing: "border-box",
      }}
    >
      {hasVideoConfig ? <Img {...imgProps} /> : <img {...imgProps} />}
    </div>
  );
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
  handle?: string;
  title?: string;
  logoSrc?: string;
  introVideoSrc?: string;
  introStingAudioSrc?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor: string;
  backgroundColor?: string;
  mutedColor?: string;
  surfaceColor?: string;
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
        <OffthreadVideo
          src={resolveAssetUrl(props.introVideoSrc)}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      </div>
    );
  }

  const isComic = props.stylePack === "snappy_flat_toon";
  const isHistory = props.stylePack === "parchment_doodle_atlas";
  const bg = props.backgroundColor ?? (isComic ? "#221D1D" : isHistory ? "#1C2522" : "#070709");
  const primary = props.primaryColor ?? props.accentColor;
  const secondary = props.secondaryColor ?? (isComic ? "#EFE3E3" : isHistory ? "#F5EAD4" : "#C8CCD2");
  const surface = props.surfaceColor ?? props.mutedColor ?? bg;
  const textCol = props.textColor ?? secondary;
  const scale = isComic
    ? 0.85 + Math.min(1, p * 4) * 0.15
    : isHistory
      ? 0.96 + p * 0.04
      : 1 + p * 0.03;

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
        background: `radial-gradient(ellipse at center, ${surface}ee 0%, ${bg}fa 100%)`,
        borderTop: `8px solid ${primary}`,
        borderBottom: `8px solid ${primary}`,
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
          padding: isHistory ? "28px 58px" : "24px 48px",
          border: isHistory
            ? `6px double ${primary}`
            : isComic
              ? `6px solid ${secondary}`
              : `1px solid ${primary}cc`,
          backgroundColor: isComic ? `${bg}f0` : isHistory ? `${bg}ee` : `${surface}cc`,
          boxShadow: isComic ? `10px 10px 0 ${primary}` : "0 20px 54px rgba(0,0,0,0.55)",
        }}
      >
        {props.logoSrc ? (
          <CircularChannelAvatar
            src={props.logoSrc}
            alt={label || "Brand"}
            size={136}
            borderColor={primary}
            borderWidth={isComic ? 5 : 3}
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
              color: textCol,
              textShadow: isComic ? `4px 4px 0 ${primary}` : "0 4px 20px rgba(0,0,0,0.5)",
            }}
          >
            {label}
          </div>
        ) : null}
        {props.handle?.trim() ? (
          <div
            style={{
              fontFamily: typo.bodyStack,
              fontSize: 24,
              letterSpacing: 1.5,
              color: secondary,
              opacity: 0.85,
            }}
          >
            {props.handle.trim()}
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
  handle?: string;
  logoSrc?: string;
  title?: string;
  nextEpisodeTease?: string;
  outroBgmSrc?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor: string;
  backgroundColor?: string;
  mutedColor?: string;
  surfaceColor?: string;
  textColor?: string;
}

export function OutroEndScreen(props: OutroEndScreenProps): ReactNode {
  const typo = getGenreTypography(props.stylePack, props.language);
  const label = sanitizeBrandLabel(props.channelName, props.title);
  const bg = props.backgroundColor ?? "#070709";
  const surface = props.surfaceColor ?? props.mutedColor ?? "#1C1E22";
  const primary = props.primaryColor ?? props.accentColor;
  const secondary = props.secondaryColor ?? "#C8CCD2";
  const textCol = props.textColor ?? "#F2F4F7";

  return (
    <div
      data-overlay="outro-end-screen"
      data-style-pack={props.stylePack}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 50,
        background: `radial-gradient(ellipse at top right, ${surface} 0%, ${bg} 72%)`,
        color: textCol,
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
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "0 24px",
          }}
        >
          <div>
            <div
              style={{
                fontFamily: typo.displayStack,
                fontSize: 54,
                fontWeight: 700,
                letterSpacing: 2,
                color: primary,
              }}
            >
              {props.nextEpisodeTease ? "NEXT EPISODE" : "KEEP WATCHING"}
            </div>
            {props.nextEpisodeTease ? (
              <div style={{ fontSize: 30, marginTop: 6, color: textCol }}>
                {props.nextEpisodeTease}
              </div>
            ) : null}
          </div>
          {label || props.logoSrc ? (
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              {props.logoSrc ? (
                <CircularChannelAvatar
                  src={props.logoSrc}
                  alt={label || "Brand"}
                  size={64}
                  borderColor={primary}
                  borderWidth={2}
                />
              ) : null}
              {label ? (
                <div style={{ fontFamily: typo.displayStack, fontSize: 34, color: secondary }}>
                  {label}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Clickable YouTube End Screen Element Frames */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-around",
            width: "100%",
            flex: 1,
          }}
        >
          <div
            data-slot="youtube-next-video-box"
            style={{
              width: YOUTUBE_END_SCREEN_VIDEO_BOX.width,
              height: YOUTUBE_END_SCREEN_VIDEO_BOX.height,
              borderRadius: 18,
              border: `4px dashed ${primary}`,
              backgroundColor: `${surface}99`,
              boxShadow: `0 0 0 2px ${secondary}22 inset`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 24,
              letterSpacing: 2,
              color: textCol,
              opacity: 0.9,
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
              border: `4px solid ${primary}`,
              backgroundColor: `${surface}99`,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
              gap: 10,
              fontFamily: typo.displayStack,
              fontSize: 28,
              letterSpacing: 2,
              color: textCol,
              padding: 20,
              overflow: "hidden",
            }}
          >
            {props.logoSrc ? (
              <CircularChannelAvatar
                src={props.logoSrc}
                alt={label || "Subscribe"}
                size={120}
                borderColor={secondary}
                borderWidth={2}
              />
            ) : null}
            <span>{label ? "SUBSCRIBE" : "SUBSCRIBE"}</span>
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

export interface AdaptiveWatermarkPalette {
  pillBg: string;
  borderColor: string;
  textColor: string;
  theme: "dark_pill_for_light_bg" | "glass_pill_for_dark_bg";
}

function hexRelativeLuminance(hex?: string): number | null {
  if (!hex) return null;
  const m = hex.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return null;
  const h = m[1]!;
  const channels = [h.slice(0, 2), h.slice(2, 4), h.slice(4, 6)].map((part) => {
    const s = parseInt(part, 16) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/**
 * Computes luminance-aware watermark pill backing so `@handle` maintains
 * crisp readability over both bright parchment maps and dark noir frames.
 */
export function computeAdaptiveWatermarkPalette(
  backgroundHex?: string,
  preferredTextColor?: string,
): AdaptiveWatermarkPalette {
  const lum = hexRelativeLuminance(backgroundHex);
  const isLightBackdrop = lum !== null && lum >= 0.42;
  if (isLightBackdrop) {
    return {
      pillBg: "rgba(20, 24, 22, 0.88)",
      borderColor: "rgba(232, 184, 109, 0.75)",
      textColor: "#F5EAD4",
      theme: "dark_pill_for_light_bg",
    };
  }
  return {
    pillBg: "rgba(16, 20, 18, 0.72)",
    borderColor: "rgba(245, 234, 212, 0.35)",
    textColor: preferredTextColor ?? "#FFFFFF",
    theme: "glass_pill_for_dark_bg",
  };
}

export interface BrandChromeProps {
  aspect?: AspectRatio;
  stylePack?: string;
  language?: string;
  channelName?: string;
  handle?: string;
  title?: string;
  logoSrc?: string;
  watermarkSrc?: string;
  burnWatermark16x9?: boolean;
  burnWatermark9x16?: boolean;
  watermarkOpacity?: number;
  position: "top_left" | "top_right" | "bottom_left" | "bottom_right";
  opacity: number;
  fontFamily: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor: string;
  backgroundColor?: string;
  mutedColor?: string;
  surfaceColor?: string;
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
    // Strictly inside top-left YouTube Shorts / Instagram Reels safe zone
    // (clear of top status bars and right-side engagement buttons)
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
  const stylePack = props.stylePack ?? "parchment_doodle_atlas";
  const typo = getGenreTypography(stylePack, props.language);
  const label = sanitizeBrandLabel(props.channelName, undefined);
  const handleText = (props.handle ?? "").trim();
  const watermarkText = handleText || label;
  const avatarSrc = props.logoSrc || props.watermarkSrc;
  const effectiveOpacity = props.watermarkOpacity ?? props.opacity ?? 0.3;

  const shouldRenderWatermark = isShort
    ? Boolean(props.burnWatermark9x16)
    : Boolean(props.burnWatermark16x9);
  const hasWatermarkContent = Boolean(avatarSrc || watermarkText);
  const adaptiveWm = computeAdaptiveWatermarkPalette(props.backgroundColor, props.textColor);

  return (
    <>
      {shouldRenderWatermark && hasWatermarkContent ? (
        <div
          data-overlay="brand-watermark"
          data-aspect={aspect}
          data-watermark-theme={adaptiveWm.theme}
          style={{
            position: "absolute",
            ...getWatermarkStyle(props.position, aspect),
            opacity: effectiveOpacity,
            zIndex: 40,
            pointerEvents: "none",
            display: "flex",
            alignItems: "center",
            gap: 10,
            padding: isShort ? "5px 12px 5px 6px" : "4px 10px 4px 5px",
            borderRadius: 999,
            backgroundColor: adaptiveWm.pillBg,
            border: `1px solid ${adaptiveWm.borderColor}`,
          }}
        >
          {avatarSrc ? (
            <CircularChannelAvatar
              src={avatarSrc}
              alt={watermarkText || "watermark"}
              size={isShort ? 36 : 38}
              borderColor={props.secondaryColor ?? "#FFFFFF"}
              borderWidth={1.5}
            />
          ) : null}
          {watermarkText ? (
            <span
              style={{
                fontFamily: typo.bodyStack,
                fontWeight: 700,
                fontSize: isShort ? 20 : 22,
                letterSpacing: 0.4,
                color: adaptiveWm.textColor,
                textShadow: "0 1px 4px rgba(0,0,0,0.8)",
                whiteSpace: "nowrap",
              }}
            >
              {watermarkText}
            </span>
          ) : null}
        </div>
      ) : null}

      {!isShort && props.isIntro ? (
        <IntroSting
          stylePack={stylePack}
          {...(props.language ? { language: props.language } : {})}
          {...(props.channelName !== undefined ? { channelName: props.channelName } : {})}
          {...(props.handle ? { handle: props.handle } : {})}
          {...(props.title ? { title: props.title } : {})}
          {...(props.logoSrc ? { logoSrc: props.logoSrc } : {})}
          {...(props.introVideoSrc ? { introVideoSrc: props.introVideoSrc } : {})}
          {...(props.introStingAudioSrc ? { introStingAudioSrc: props.introStingAudioSrc } : {})}
          {...(props.primaryColor ? { primaryColor: props.primaryColor } : {})}
          {...(props.secondaryColor ? { secondaryColor: props.secondaryColor } : {})}
          accentColor={props.accentColor}
          {...(props.backgroundColor ? { backgroundColor: props.backgroundColor } : {})}
          {...(props.mutedColor ? { mutedColor: props.mutedColor } : {})}
          {...(props.surfaceColor ? { surfaceColor: props.surfaceColor } : {})}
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
          {...(props.handle ? { handle: props.handle } : {})}
          {...(props.logoSrc ? { logoSrc: props.logoSrc } : {})}
          {...(props.title ? { title: props.title } : {})}
          {...(props.nextEpisodeTease ? { nextEpisodeTease: props.nextEpisodeTease } : {})}
          {...(props.outroBgmSrc ? { outroBgmSrc: props.outroBgmSrc } : {})}
          {...(props.primaryColor ? { primaryColor: props.primaryColor } : {})}
          {...(props.secondaryColor ? { secondaryColor: props.secondaryColor } : {})}
          accentColor={props.accentColor}
          {...(props.backgroundColor ? { backgroundColor: props.backgroundColor } : {})}
          {...(props.mutedColor ? { mutedColor: props.mutedColor } : {})}
          {...(props.surfaceColor ? { surfaceColor: props.surfaceColor } : {})}
          {...(props.textColor ? { textColor: props.textColor } : {})}
        />
      ) : null}
    </>
  );
}
