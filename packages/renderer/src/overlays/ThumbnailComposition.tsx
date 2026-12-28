import type { CSSProperties, ReactNode } from "react";
import { Img, Internals } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import type { ShotCharacter, ThumbnailVariant } from "../scene/schema.js";
import { HistoryPuppetSvg } from "../styles/parchmentDoodleAtlas.js";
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

export function isDarkRomanceThumbnailPack(stylePack?: string): boolean {
  return stylePack === "noir_manhwa_cinema" || stylePack === "dark_romance";
}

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
      <HistoryPuppetSvg character={spec} frame={4} fps={24} mouthShape={spec.is_speaking ? "D" : "X"} />
    </div>
  );
}

/**
 * Dedicated cinematic Dark Romance (Midnight Alibi) thumbnail renderer.
 * HARD NEVER-DO: NEVER falls back to HistoryPuppetSvg, circle-head puppets, or placeholder boxes.
 * Fails loudly if required approved character artwork is missing.
 */
function renderDarkRomanceThumbnail(
  props: ThumbnailProps,
  shortTitle: string,
  shortHook: string,
  typo: ReturnType<typeof getGenreTypography>,
): ReactNode {
  const { variant, brand } = props;
  if (!props.primaryCharacterSrc) {
    throw new Error(
      `Dark Romance thumbnail (${variant}) requires an approved primaryCharacterSrc image; refusing cartoon puppet or placeholder fallback.`,
    );
  }
  if (variant === "versus_split" && !props.secondaryCharacterSrc) {
    throw new Error(
      `Dark Romance thumbnail (versus_split) requires both primaryCharacterSrc and secondaryCharacterSrc approved portraits; refusing cartoon puppet or placeholder fallback.`,
    );
  }

  const crimson = brand.primary || "#8B1E2D";
  const obsidian = brand.background || "#070709";
  const silver = brand.secondary || "#C8CCD2";
  const ivory = brand.text || "#F2F4F7";

  return (
    <div
      data-component="thumbnail-still"
      data-thumbnail-theme="dark_romance"
      data-variant={variant}
      style={{
        position: "relative",
        width: THUMBNAIL_WIDTH,
        height: THUMBNAIL_HEIGHT,
        backgroundColor: obsidian,
        overflow: "hidden",
        fontFamily: typo.displayStack,
      }}
    >
      {/* Atmospheric background layer */}
      {props.backgroundSrc ? (
        <SafeThumbImg
          src={resolveAssetUrl(props.backgroundSrc)}
          alt="dark-romance-bg"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "50% 40%",
            filter: "brightness(0.58) contrast(1.12)",
          }}
        />
      ) : (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: `radial-gradient(circle at 72% 35%, ${crimson}55 0%, #140B10 48%, ${obsidian} 100%)`,
          }}
        />
      )}

      {variant === "dramatic_closeup" && (
        <>
          {/* Right-side dramatic portrait crop with crimson rim glow */}
          <div
            data-slot="thumbnail-hero-primary"
            style={{
              position: "absolute",
              right: 0,
              top: 0,
              width: 680,
              height: 720,
              overflow: "hidden",
            }}
          >
            <SafeThumbImg
              src={resolveAssetUrl(props.primaryCharacterSrc)}
              alt={props.primaryCharacterLabel ?? "lead-portrait"}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "50% 16%",
                filter: "contrast(1.08) drop-shadow(-14px 0 28px rgba(139,30,45,0.45))",
              }}
            />
            <div
              style={{
                position: "absolute",
                inset: 0,
                background:
                  `linear-gradient(90deg, ${obsidian} 0%, rgba(7,7,9,0.58) 26%, transparent 62%),` +
                  `linear-gradient(245deg, ${crimson}44 0%, transparent 45%)`,
              }}
            />
          </div>

          {/* Left-side moody gradient & serif display lockup */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: `linear-gradient(90deg, ${obsidian}f2 0%, ${obsidian}cc 44%, transparent 72%)`,
              pointerEvents: "none",
            }}
          />
          <div style={{ position: "absolute", left: 60, top: 152, maxWidth: 640, zIndex: 5 }}>
            <div
              style={{
                display: "inline-block",
                padding: "9px 22px",
                backgroundColor: crimson,
                color: ivory,
                fontFamily: typo.bodyStack,
                fontWeight: 800,
                fontSize: 28,
                letterSpacing: 3.5,
                textTransform: "uppercase",
                borderLeft: `5px solid ${ivory}`,
                boxShadow: "0 10px 28px rgba(0,0,0,0.65)",
              }}
            >
              {shortHook}
            </div>
            <div
              style={{
                marginTop: 28,
                fontFamily: typo.displayStack,
                fontSize: 96,
                fontWeight: 700,
                lineHeight: 1.0,
                letterSpacing: 1.5,
                color: ivory,
                textShadow: `0 10px 30px rgba(0,0,0,0.95), 0 0 24px ${crimson}66`,
              }}
            >
              {shortTitle}
            </div>
            <div
              style={{
                marginTop: 22,
                width: 140,
                height: 4,
                background: `linear-gradient(90deg, ${crimson} 0%, ${silver} 100%)`,
              }}
            />
          </div>
        </>
      )}

      {variant === "versus_split" && (
        <>
          {/* Left lead portrait panel */}
          <div
            data-slot="thumbnail-hero-primary"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: 640,
              height: 720,
              overflow: "hidden",
              borderRight: `6px solid ${crimson}`,
            }}
          >
            <SafeThumbImg
              src={resolveAssetUrl(props.primaryCharacterSrc)}
              alt={props.primaryCharacterLabel ?? "lead-a"}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "50% 16%",
                filter: "contrast(1.06)",
              }}
            />
            <div
              style={{
                position: "absolute",
                inset: 0,
                background: `linear-gradient(180deg, rgba(7,7,9,0.25) 0%, transparent 45%, ${obsidian}eb 100%)`,
              }}
            />
          </div>

          {/* Right lead portrait panel */}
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
                alt="dark-romance-bg-right"
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  filter: "brightness(0.45)",
                }}
              />
            ) : null}
            <SafeThumbImg
              src={resolveAssetUrl(props.secondaryCharacterSrc!)}
              alt={props.secondaryCharacterLabel ?? "lead-b"}
              style={{
                position: "relative",
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "50% 16%",
                filter: "contrast(1.08)",
              }}
            />
            <div
              style={{
                position: "absolute",
                inset: 0,
                background:
                  `linear-gradient(180deg, rgba(139,30,45,0.22) 0%, transparent 45%, ${obsidian}eb 100%)`,
              }}
            />
          </div>

          {/* Center crimson tension crest */}
          <div
            style={{
              position: "absolute",
              left: "50%",
              top: "42%",
              transform: "translate(-50%, -50%)",
              padding: "14px 30px",
              backgroundColor: `${obsidian}eb`,
              border: `3px solid ${crimson}`,
              color: ivory,
              fontFamily: typo.displayStack,
              fontSize: 54,
              fontWeight: 700,
              letterSpacing: 4,
              boxShadow: `0 12px 36px rgba(0,0,0,0.85), 0 0 24px ${crimson}88`,
              zIndex: 6,
            }}
          >
            VS
          </div>

          {/* Bottom serif hook banner */}
          <div
            style={{
              position: "absolute",
              bottom: 32,
              left: 56,
              right: 56,
              textAlign: "center",
              padding: "16px 28px",
              backgroundColor: "rgba(7,7,9,0.88)",
              borderTop: `3px solid ${crimson}`,
              borderBottom: `1px solid ${silver}66`,
              fontFamily: typo.displayStack,
              fontSize: 56,
              fontWeight: 700,
              letterSpacing: 3,
              color: ivory,
              textShadow: "0 6px 22px rgba(0,0,0,0.95)",
              zIndex: 6,
            }}
          >
            {shortHook}
          </div>
        </>
      )}

      {variant === "hook_reaction" && (
        <>
          {/* Left intense upper-body close-up */}
          <div
            data-slot="thumbnail-hero-primary"
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: 640,
              height: 720,
              overflow: "hidden",
            }}
          >
            <SafeThumbImg
              src={resolveAssetUrl(props.primaryCharacterSrc)}
              alt={props.primaryCharacterLabel ?? "reaction-portrait"}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "50% 15%",
                filter: "contrast(1.1) brightness(0.96)",
              }}
            />
            <div
              style={{
                position: "absolute",
                inset: 0,
                background:
                  `linear-gradient(270deg, ${obsidian} 0%, rgba(7,7,9,0.52) 28%, transparent 65%),` +
                  `linear-gradient(125deg, ${crimson}4a 0%, transparent 44%)`,
              }}
            />
          </div>

          {/* Right obsidian glass editorial card (NO cartoon speech bubble) */}
          <div
            style={{
              position: "absolute",
              right: 52,
              top: 146,
              width: 620,
              padding: "42px 44px",
              background: "linear-gradient(155deg, rgba(24,20,26,0.94) 0%, rgba(7,7,9,0.94) 100%)",
              border: `2px solid ${crimson}`,
              borderLeft: `8px solid ${crimson}`,
              boxShadow: `0 22px 54px rgba(0,0,0,0.82), 0 0 32px ${crimson}33`,
              zIndex: 6,
            }}
          >
            <div
              style={{
                fontFamily: typo.displayStack,
                fontSize: 78,
                fontWeight: 700,
                lineHeight: 1.02,
                color: ivory,
                letterSpacing: 1.2,
                textShadow: "0 4px 18px rgba(0,0,0,0.9)",
              }}
            >
              {shortHook}
            </div>
            <div
              style={{
                marginTop: 22,
                paddingTop: 18,
                borderTop: `1px solid ${silver}55`,
                fontFamily: typo.bodyStack,
                fontSize: 30,
                fontWeight: 700,
                letterSpacing: 3,
                color: silver,
                textTransform: "uppercase",
              }}
            >
              {shortTitle}
            </div>
          </div>
        </>
      )}

      {/* Subtle cinema vignette frame */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          pointerEvents: "none",
          background: "radial-gradient(ellipse at center, transparent 54%, rgba(0,0,0,0.68) 100%)",
          zIndex: 8,
        }}
      />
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

  if (isDarkRomanceThumbnailPack(activePack)) {
    return renderDarkRomanceThumbnail(props, shortTitle, shortHook, typo);
  }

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
