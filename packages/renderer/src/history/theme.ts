/**
 * Buried Timeline (`history` / `parchment_doodle_atlas`) unified visual palette
 * and responsive safe-margin helpers.
 *
 * Brand Signature (Doc #1):
 * - Warm parchment-ivory skin tone (#F6EFE2), never clinical stark white.
 * - Thick dark sepia-ink outlines (#1C1815) across characters, props, rooms, maps & gags.
 * - Brass gold (#E8B86D), maritime slate (#1C2522), crimson alert (#B83B3B), aged parchment (#F5EAD4).
 */
export const HISTORY_PALETTE = {
  parchmentIvory: "#F6EFE2",
  agedParchment: "#F5EAD4",
  parchmentMid: "#E6D5B8",
  parchmentDark: "#CBB58E",
  sepiaInk: "#1C1815",
  sepiaSoft: "#3A3128",
  brassGold: "#E8B86D",
  brassDark: "#B58336",
  maritimeSlate: "#1C2522",
  slateSurface: "#263330",
  slateMuted: "#4A5C59",
  crimsonAlert: "#B83B3B",
  crimsonDark: "#7D2323",
  celShadowWarm: "rgba(92, 68, 44, 0.24)",
  celShadowSlate: "rgba(28, 37, 34, 0.22)",
  contactShadow: "rgba(28, 24, 21, 0.30)",
} as const;

export interface HistorySafeInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
  innerWidth: number;
  innerHeight: number;
}

/**
 * Returns deterministic safe insets for History overlays, gag cards, and HUD widgets.
 * - On 16:9 (1920x1080): balanced >= 5% studio safe margin.
 * - On 9:16 (1080x1920): strictly inside YouTube Shorts UI chrome AND cleanly below
 *   the top-left `@buriedtimeline_zero` adaptive watermark pill (y=150..196).
 */
export function getHistorySafeInsets(
  width: number,
  height: number,
  isVertical: boolean = height > width,
): HistorySafeInsets {
  if (isVertical) {
    const left = 64;
    const right = 164;
    const top = 224;
    const bottom = 396;
    return {
      left,
      right,
      top,
      bottom,
      innerWidth: Math.max(120, width - left - right),
      innerHeight: Math.max(120, height - top - bottom),
    };
  }
  const left = 96;
  const right = 96;
  const top = 58;
  const bottom = 60;
  return {
    left,
    right,
    top,
    bottom,
    innerWidth: Math.max(240, width - left - right),
    innerHeight: Math.max(160, height - top - bottom),
  };
}
