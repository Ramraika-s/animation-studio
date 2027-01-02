import type { CSSProperties, ReactNode } from "react";
import { Img, Internals } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import type { ShotCharacter, ThumbnailVariant } from "../scene/schema.js";
import type { StylePackBrandColors } from "../styles/registry.js";
import { getGenreTypography, useGenreFonts } from "./fonts.js";

export interface ThumbnailProps {
  variant: ThumbnailVariant;
  title: string;
  hookText: string;
  brand: StylePackBrandColors;
  stylePack?: string;
  language?: string;
  primaryCharacterSrc?: string;
  secondaryCharacterSrc?: string;
  primaryCharacterLabel?: string;
  secondaryCharacterLabel?: string;
  primaryCharacterSpec?: ShotCharacter;
  secondaryCharacterSpec?: ShotCharacter;
  backgroundSrc?: string;
  secondaryBackgroundSrc?: string;
}

export const THUMBNAIL_WIDTH = 1280;
export const THUMBNAIL_HEIGHT = 720;

/**
 * Clamps any headline to a punchy 3–5 word thumbnail hook (stripping parentheticals
 * so long YouTube episode titles never overflow or clip inside thumbnail cards).
 */
export function clampThumbnailHeadline(text: string, maxWords: number = 5): string {
  const withoutParens = text
    .replace(/\([^)]*\)/g, " ")
    .replace(/[—–]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = withoutParens.split(/\s+/).filter(Boolean);
  return words.slice(0, Math.max(1, maxWords)).join(" ");
}

function SafeThumbImg(props: {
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

const DEFAULT_PRIMARY_HERO: ShotCharacter = {
  character_id: "rozhestvensky",
  slot: "center",
  facing: "right",
  pose: "idle",
  expression: "furious",
  is_speaking: false,
  props: ["binoculars"],
  rig_overrides: { hat: "bicorne", outfit_color: "#1D3557", ink_color: "#111A24" },
};

const DEFAULT_SECONDARY_HERO: ShotCharacter = {
  character_id: "british_skipper",
  slot: "center",
  facing: "left",
  pose: "idle",
  expression: "shocked",
  is_speaking: false,
  props: ["codfish", "lantern"],
  rig_overrides: { hat: "top_hat", outfit_color: "#8D6E48", ink_color: "#1C2522" },
};

function renderVectorHeroSlot(
  imgSrc: string | undefined,
  spec: ShotCharacter,
  alt: string,
): ReactNode {
  if (imgSrc) {
    return (
      <SafeThumbImg
        src={resolveAssetUrl(imgSrc)}
        alt={alt}
        style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }}
      />
    );
  }
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div style={{ width: "68%", height: "84%", borderRadius: "24px", border: "4px solid #E8B86D", backgroundColor: "#1C2522", color: "#F5EAD4", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: 36 }}>{alt}</div>
    </div>
  );
}

export function ThumbnailComposition(props: ThumbnailProps): ReactNode {
  const { variant, title, hookText, brand } = props;
  const activePack = props.stylePack ?? "parchment_doodle_atlas";
  useGenreFonts(activePack);
  const typo = getGenreTypography(activePack, props.language);

  const shortTitle = clampThumbnailHeadline(title, 4).toUpperCase();
  const shortHook = clampThumbnailHeadline(hookText, 4).toUpperCase();

  const primarySpec = props.primaryCharacterSpec ?? DEFAULT_PRIMARY_HERO;
  const secondarySpec = props.secondaryCharacterSpec ?? DEFAULT_SECONDARY_HERO;

  return (
    <div
      data-component="thumbnail-still"
      data-variant={variant}
      style={{
        position: "relative",
        width: THUMBNAIL_WIDTH,
        height: THUMBNAIL_HEIGHT,
        backgroundColor: brand.background,
        overflow: "hidden",
        fontFamily: typo.displayStack,
      }}
    >
      {/* Background artwork layer */}
      {props.backgroundSrc ? (
        <SafeThumbImg
          src={resolveAssetUrl(props.backgroundSrc)}
          alt="thumbnail-bg"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: `radial-gradient(circle at 70% 45%, ${brand.muted ?? brand.primary} 0%, ${brand.background} 75%)`,
          }}
        />
      )}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(90deg, rgba(16,22,20,0.88) 0%, rgba(16,22,20,0.45) 55%, rgba(16,22,20,0.35) 100%)",
        }}
      />

      {variant === "dramatic_closeup" && (
        <>
          <div
            data-slot="thumbnail-hero-primary"
            style={{
              position: "absolute",
              right: 28,
              bottom: -24,
              width: 520,
              height: 670,
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center",
            }}
          >
            {renderVectorHeroSlot(props.primaryCharacterSrc, primarySpec, "lead")}
          </div>
          <div style={{ position: "absolute", left: 56, top: 156, maxWidth: 680 }}>
            <div
              style={{
                display: "inline-block",
                padding: "10px 22px",
                backgroundColor: brand.accent,
                color: "#1C2522",
                fontWeight: 900,
                fontSize: 34,
                letterSpacing: 1.5,
                border: "3px solid #1C2522",
                boxShadow: "0 8px 24px rgba(0,0,0,0.55)",
              }}
            >
              {shortHook}
            </div>
            <div
              style={{
                marginTop: 28,
                fontSize: 102,
                fontWeight: 900,
                lineHeight: 0.98,
                color: "#F5EAD4",
                textShadow: "0 8px 26px rgba(0,0,0,0.95), 0 0 2px #1C2522",
              }}
            >
              {shortTitle}
            </div>
          </div>
        </>
      )}

      {variant === "versus_split" && (
        <>
          {/* Left panel with optional second artwork */}
          <div
            data-slot="thumbnail-hero-primary"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: 640,
              height: 720,
              overflow: "hidden",
              borderRight: `8px solid ${brand.accent}`,
            }}
          >
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(29,53,87,0.38) 0%, rgba(16,22,20,0.68) 100%)" }} />
            <div style={{ position: "relative", width: 470, height: 610, margin: "52px auto 0" }}>
              {renderVectorHeroSlot(props.primaryCharacterSrc, primarySpec, props.primaryCharacterLabel ?? "A")}
            </div>
          </div>

          {/* Right panel */}
          <div
            data-slot="thumbnail-hero-secondary"
            style={{
              position: "absolute",
              right: 0,
              top: 0,
              width: 640,
              height: 720,
              overflow: "hidden",
            }}
          >
            {props.secondaryBackgroundSrc ? (
              <SafeThumbImg
                src={resolveAssetUrl(props.secondaryBackgroundSrc)}
                alt="thumbnail-bg-right"
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : null}
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(141,110,72,0.32) 0%, rgba(16,22,20,0.72) 100%)" }} />
            <div style={{ position: "relative", width: 470, height: 610, margin: "52px auto 0", transform: "scaleX(-1)" }}>
              {renderVectorHeroSlot(props.secondaryCharacterSrc, secondarySpec, props.secondaryCharacterLabel ?? "B")}
            </div>
          </div>

          <div
            style={{
              position: "absolute",
              left: "50%",
              top: "44%",
              transform: "translate(-50%, -50%) rotate(-6deg)",
              padding: "16px 36px",
              backgroundColor: brand.accent,
              color: "#1C2522",
              fontSize: 78,
              fontWeight: 900,
              border: "6px solid #F5EAD4",
              boxShadow: "0 12px 30px rgba(0,0,0,0.75)",
            }}
          >
            VS
          </div>
          <div
            style={{
              position: "absolute",
              bottom: 30,
              left: 48,
              right: 48,
              textAlign: "center",
              padding: "12px 24px",
              backgroundColor: "rgba(28,37,34,0.92)",
              border: `4px solid ${brand.accent}`,
              fontSize: 54,
              fontWeight: 900,
              letterSpacing: 1.5,
              color: "#F5EAD4",
              textShadow: "0 4px 16px rgba(0,0,0,0.95)",
            }}
          >
            {shortHook}
          </div>
        </>
      )}

      {variant === "hook_reaction" && (
        <>
          <div
            data-slot="thumbnail-hero-primary"
            style={{
              position: "absolute",
              left: 38,
              bottom: -24,
              width: 500,
              height: 660,
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center",
            }}
          >
            {renderVectorHeroSlot(
              props.primaryCharacterSrc,
              {
                ...primarySpec,
                expression: "shocked",
                props: primarySpec.props.length > 0 ? primarySpec.props : ["telegram"],
              },
              "reaction",
            )}
          </div>
          <div
            style={{
              position: "absolute",
              right: 52,
              top: 150,
              width: 650,
              padding: "36px 40px",
              backgroundColor: "#F5EAD4",
              color: "#1C2522",
              borderRadius: 24,
              border: `8px solid ${brand.accent}`,
              transform: "rotate(-2deg)",
              boxShadow: "0 18px 46px rgba(0,0,0,0.68)",
            }}
          >
            <div style={{ fontSize: 82, fontWeight: 900, lineHeight: 0.98 }}>{shortHook}</div>
            <div style={{ marginTop: 22, fontSize: 38, fontWeight: 900, color: "#9E2A2B", letterSpacing: 1 }}>
              {shortTitle}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
