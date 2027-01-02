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
  parchment_doodle_atlas: [
    { packageName: "@fontsource/cinzel", filename: "cinzel-latin-400-normal.woff2", family: "Cinzel", weight: "400", publicPath: "fonts/cinzel-latin-400-normal.woff2" },
    { packageName: "@fontsource/cinzel", filename: "cinzel-latin-700-normal.woff2", family: "Cinzel", weight: "700", publicPath: "fonts/cinzel-latin-700-normal.woff2" },
    { packageName: "@fontsource/oswald", filename: "oswald-latin-400-normal.woff2", family: "Oswald", weight: "400", publicPath: "fonts/oswald-latin-400-normal.woff2" },
    { packageName: "@fontsource/oswald", filename: "oswald-latin-700-normal.woff2", family: "Oswald", weight: "700", publicPath: "fonts/oswald-latin-700-normal.woff2" },
    { packageName: "@fontsource/yatra-one", filename: "yatra-one-latin-400-normal.woff2", family: "Yatra One", weight: "400", publicPath: "fonts/yatra-one-latin-400-normal.woff2" },
    { packageName: "@fontsource/yatra-one", filename: "yatra-one-devanagari-400-normal.woff2", family: "Yatra One", weight: "400", publicPath: "fonts/yatra-one-devanagari-400-normal.woff2" },
    { packageName: "@fontsource/noto-sans-devanagari", filename: "noto-sans-devanagari-devanagari-400-normal.woff2", family: "Noto Sans Devanagari", weight: "400", publicPath: "fonts/noto-sans-devanagari-devanagari-400-normal.woff2" },
    { packageName: "@fontsource/noto-sans-devanagari", filename: "noto-sans-devanagari-devanagari-700-normal.woff2", family: "Noto Sans Devanagari", weight: "700", publicPath: "fonts/noto-sans-devanagari-devanagari-700-normal.woff2" },
  ],
};

const GENRE_TYPOGRAPHY: Record<string, Omit<GenreTypographyTokens, "displayStack" | "bodyStack" | "captionStack">> = {
  parchment_doodle_atlas: {
    displayFont: "Cinzel",
    bodyFont: "Oswald",
    devanagariDisplayFont: "Yatra One",
    devanagariBodyFont: "Noto Sans Devanagari",
  },
};

export function getGenreFontSpecs(stylePack: string = "parchment_doodle_atlas"): readonly OfflineFontFileSpec[] {
  return FONT_FILE_SPECS[stylePack] ?? FONT_FILE_SPECS.parchment_doodle_atlas!;
}

export function getGenreTypography(stylePack: string = "parchment_doodle_atlas", language?: string): GenreTypographyTokens {
  const tokens = GENRE_TYPOGRAPHY[stylePack] ?? GENRE_TYPOGRAPHY.parchment_doodle_atlas!;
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

export async function loadGenreFonts(stylePack: string = "parchment_doodle_atlas"): Promise<void> {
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

export function useGenreFonts(stylePack: string = "parchment_doodle_atlas"): void {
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

export function buildFontLicenseEntries(stylePack: string = "parchment_doodle_atlas", verifiedAt: string = new Date().toISOString()): FontLicenseEntry[] {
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
