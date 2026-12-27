import type { ReactNode } from "react";
import { Img } from "remotion";
import { resolveAssetUrl } from "../engine/assets.js";
import { getGenreTypography, useGenreFonts } from "./fonts.js";
import type { ThumbnailVariant } from "../scene/schema.js";
import type { StylePackBrandColors } from "../styles/registry.js";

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
  backgroundSrc?: string;
}

export const THUMBNAIL_WIDTH = 1280;
export const THUMBNAIL_HEIGHT = 720;

export function ThumbnailComposition(props: ThumbnailProps): ReactNode {
  const { variant, title, hookText, brand } = props;
  const activePack = props.stylePack ?? "oversimplified_vector";
  useGenreFonts(activePack);
  const typo = getGenreTypography(activePack, props.language);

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
      {/* Background layer */}
      {props.backgroundSrc ? (
        <Img
          src={resolveAssetUrl(props.backgroundSrc)}
          alt="thumbnail-bg"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: 0.7 }}
        />
      ) : (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: `linear-gradient(135deg, ${brand.surface ?? brand.primary} 0%, ${brand.background} 65%, ${brand.accent}55 100%)`,
          }}
        />
      )}

      {variant === "dramatic_closeup" && (
        <>
          <div
            style={{
              position: "absolute",
              right: 24,
              bottom: -20,
              width: 580,
              height: 700,
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center",
            }}
          >
            {props.primaryCharacterSrc ? (
              <Img src={resolveAssetUrl(props.primaryCharacterSrc)} alt="lead" style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
            ) : (
              <div style={{ width: 420, height: 560, borderRadius: 24, border: `6px solid ${brand.accent}`, backgroundColor: "rgba(0,0,0,0.4)" }} />
            )}
          </div>
          <div style={{ position: "absolute", left: 54, top: 140, maxWidth: 660 }}>
            <div style={{ display: "inline-block", padding: "8px 18px", backgroundColor: brand.accent, color: brand.text, fontWeight: 900, fontSize: 30 }}>
              {hookText.toUpperCase()}
            </div>
            <div style={{ marginTop: 24, fontSize: 82, fontWeight: 900, lineHeight: 1.02, color: "#FFFFFF", textShadow: "0 6px 18px rgba(0,0,0,0.9)" }}>
              {title}
            </div>
          </div>
        </>
      )}

      {variant === "versus_split" && (
        <>
          <div style={{ position: "absolute", left: 0, top: 0, width: 640, height: 720, borderRight: `8px solid ${brand.accent}`, backgroundColor: "rgba(0,0,0,0.25)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            {props.primaryCharacterSrc ? (
              <Img src={resolveAssetUrl(props.primaryCharacterSrc)} alt={props.primaryCharacterLabel ?? "A"} style={{ maxHeight: "90%", objectFit: "contain" }} />
            ) : (
              <div style={{ width: 320, height: 480, borderRadius: 16, backgroundColor: brand.primary, border: `4px solid ${brand.secondary}` }} />
            )}
          </div>
          <div style={{ position: "absolute", right: 0, top: 0, width: 640, height: 720, backgroundColor: "rgba(0,0,0,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            {props.secondaryCharacterSrc ? (
              <Img src={resolveAssetUrl(props.secondaryCharacterSrc)} alt={props.secondaryCharacterLabel ?? "B"} style={{ maxHeight: "90%", objectFit: "contain" }} />
            ) : (
              <div style={{ width: 320, height: 480, borderRadius: 16, backgroundColor: brand.secondary, border: `4px solid ${brand.accent}` }} />
            )}
          </div>
          <div
            style={{
              position: "absolute",
              left: "50%",
              top: "50%",
              transform: "translate(-50%, -50%) rotate(-6deg)",
              padding: "16px 34px",
              backgroundColor: brand.accent,
              color: "#111111",
              fontSize: 72,
              fontWeight: 900,
              border: "6px solid #FFFFFF",
            }}
          >
            VS
          </div>
          <div style={{ position: "absolute", bottom: 32, left: 0, right: 0, textAlign: "center", fontSize: 54, fontWeight: 900, color: "#FFFFFF", textShadow: "0 4px 16px rgba(0,0,0,0.95)" }}>
            {hookText}
          </div>
        </>
      )}

      {variant === "hook_reaction" && (
        <>
          <div style={{ position: "absolute", left: 48, bottom: 0, width: 520, height: 680, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            {props.primaryCharacterSrc ? (
              <Img src={resolveAssetUrl(props.primaryCharacterSrc)} alt="reaction" style={{ maxHeight: "100%", maxWidth: "100%", objectFit: "contain" }} />
            ) : (
              <div style={{ width: 380, height: 520, borderRadius: 24, border: `6px solid ${brand.secondary}`, backgroundColor: "rgba(0,0,0,0.4)" }} />
            )}
          </div>
          <div
            style={{
              position: "absolute",
              right: 54,
              top: 120,
              width: 640,
              padding: "30px 34px",
              backgroundColor: "#FFFFFF",
              color: "#111111",
              borderRadius: 28,
              border: `8px solid ${brand.primary}`,
              transform: "rotate(-2deg)",
            }}
          >
            <div style={{ fontSize: 64, fontWeight: 900, lineHeight: 1.05 }}>{hookText}</div>
            <div style={{ marginTop: 18, fontSize: 32, fontWeight: 800, color: brand.accent }}>{title}</div>
          </div>
        </>
      )}
    </div>
  );
}
