import { loadFont } from "@remotion/fonts";
import { useEffect } from "react";
import { continueRender, delayRender, staticFile } from "remotion";

export interface OfflineFontFileSpec {
  packageName: string;
  filename: string;
  family: string;
  weight: string;
  style?: "normal" | "italic";
  publicPath: string;
}

export interface GenreTypographyTokens {
  displayFont: string;
  bodyFont: string;
  devanagariDisplayFont: string;
  devanagariBodyFont: string;
  displayStack: string;
  bodyStack: string;
  captionStack: string;
}

export const FONT_LICENSE_SIL_OFL = "SIL-OFL-1.1" as const;

const FONT_FILE_SPECS: Record<string, readonly OfflineFontFileSpec[]> = {
  snappy_flat_toon: [
    { packageName: "@fontsource/bangers", filename: "bangers-latin-400-normal.woff2", family: "Bangers", weight: "400", publicPath: "fonts/bangers-latin-400-normal.woff2" },
    { packageName: "@fontsource/fredoka", filename: "fredoka-latin-400-normal.woff2", family: "Fredoka", weight: "400", publicPath: "fonts/fredoka-latin-400-normal.woff2" },
    { packageName: "@fontsource/fredoka", filename: "fredoka-latin-600-normal.woff2", family: "Fredoka", weight: "600", publicPath: "fonts/fredoka-latin-600-normal.woff2" },
    { packageName: "@fontsource/fredoka", filename: "fredoka-latin-700-normal.woff2", family: "Fredoka", weight: "700", publicPath: "fonts/fredoka-latin-700-normal.woff2" },
    { packageName: "@fontsource/baloo-2", filename: "baloo-2-latin-400-normal.woff2", family: "Baloo 2", weight: "400", publicPath: "fonts/baloo-2-latin-400-normal.woff2" },
    { packageName: "@fontsource/baloo-2", filename: "baloo-2-latin-700-normal.woff2", family: "Baloo 2", weight: "700", publicPath: "fonts/baloo-2-latin-700-normal.woff2" },
    { packageName: "@fontsource/baloo-2", filename: "baloo-2-devanagari-400-normal.woff2", family: "Baloo 2", weight: "400", publicPath: "fonts/baloo-2-devanagari-400-normal.woff2" },
    { packageName: "@fontsource/baloo-2", filename: "baloo-2-devanagari-700-normal.woff2", family: "Baloo 2", weight: "700", publicPath: "fonts/baloo-2-devanagari-700-normal.woff2" },
  ],
};

const GENRE_TYPOGRAPHY: Record<string, Omit<GenreTypographyTokens, "displayStack" | "bodyStack" | "captionStack">> = {
  snappy_flat_toon: {
    displayFont: "Bangers",
    bodyFont: "Fredoka",
    devanagariDisplayFont: "Baloo 2",
    devanagariBodyFont: "Baloo 2",
  },
};

export function getGenreFontSpecs(stylePack: string = "snappy_flat_toon"): readonly OfflineFontFileSpec[] {
  return FONT_FILE_SPECS[stylePack] ?? FONT_FILE_SPECS.snappy_flat_toon!;
}

export function getGenreTypography(stylePack: string = "snappy_flat_toon", language?: string): GenreTypographyTokens {
  const tokens = GENRE_TYPOGRAPHY[stylePack] ?? GENRE_TYPOGRAPHY.snappy_flat_toon!;
  const isIndic = language === "hi" || language === "hinglish";
  const displayStack = isIndic
    ? `"${tokens.devanagariDisplayFont}", "${tokens.displayFont}", sans-serif`
    : `"${tokens.displayFont}", "${tokens.devanagariDisplayFont}", sans-serif`;
  const bodyStack = isIndic
    ? `"${tokens.devanagariBodyFont}", "${tokens.bodyFont}", sans-serif`
    : `"${tokens.bodyFont}", "${tokens.devanagariBodyFont}", sans-serif`;
  return { ...tokens, displayStack, bodyStack, captionStack: bodyStack };
}

const loadedFontCache = new Set<string>();

export async function loadGenreFonts(stylePack: string = "snappy_flat_toon"): Promise<void> {
  if (typeof window === "undefined") return;
  await Promise.all(
    getGenreFontSpecs(stylePack).map(async (spec) => {
      const key = `${spec.family}:${spec.weight}:${spec.style ?? "normal"}:${spec.filename}`;
      if (loadedFontCache.has(key)) return;
      await loadFont({
        family: spec.family,
        url: staticFile(spec.publicPath),
        weight: spec.weight,
        ...(spec.style ? { style: spec.style } : {}),
        format: "woff2",
      });
      loadedFontCache.add(key);
    }),
  );
}

export function useGenreFonts(stylePack: string = "snappy_flat_toon"): void {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handle = delayRender(`Loading offline SIL-OFL fonts for ${stylePack}`);
    loadGenreFonts(stylePack).then(() => continueRender(handle)).catch(() => continueRender(handle));
  }, [stylePack]);
}

export interface FontLicenseEntry {
  asset_id: string;
  kind: "font";
  name: string;
  provider_or_author: string;
  license: typeof FONT_LICENSE_SIL_OFL;
  usage_stage: "final";
  attribution_required: false;
  verified_at: string;
  notes: string;
}

export function buildFontLicenseEntries(stylePack: string = "snappy_flat_toon", verifiedAt: string = new Date().toISOString()): FontLicenseEntry[] {
  const seen = new Set<string>();
  const entries: FontLicenseEntry[] = [];
  for (const spec of getGenreFontSpecs(stylePack)) {
    if (seen.has(spec.family)) continue;
    seen.add(spec.family);
    const slug = spec.family.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    entries.push({
      asset_id: `font_${slug}`,
      kind: "font",
      name: spec.family,
      provider_or_author: `Fontsource (${spec.packageName})`,
      license: FONT_LICENSE_SIL_OFL,
      usage_stage: "final",
      attribution_required: false,
      verified_at: verifiedAt,
      notes: "Bundled offline as local .woff2 via @remotion/fonts.",
    });
  }
  return entries;
}
