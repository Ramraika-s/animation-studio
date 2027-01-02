import type { ReactNode } from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { BrandChrome } from "../overlays/BrandChrome.js";
import { VintageAtlasMap } from "./VintageAtlasMap.js";
import type { VintageAtlasMapSpec } from "./schema.js";

/**
 * Default preview spec: 1904–1905 Baltic Fleet voyage (strictly open-water naval route
 * verified with `d3.geoContains` against bundled Natural Earth 110m landmasses).
 */
export const DEFAULT_VINTAGE_ATLAS_SPEC: VintageAtlasMapSpec = {
  projection: "natural_earth",
  from_view: { center: [28, 16], zoom: 1.05 },
  to_view: { center: [62, 6], zoom: 1.32 },
  year_label: "1904 – 1905",
  era_label: "Voyage of the Baltic Fleet",
  stat_callout: "18,000 Miles",
  vignette: 0.34,
  show_graticule: true,
  show_compass: true,
  territories: [
    {
      id: "russia",
      label: "Russian Empire",
      match: "Russia",
      color: "#C9A243",
      fill_pattern: "solid",
      pulse: false,
      reveal_duration: 0.14,
      opacity: 0.45,
      highlight_at_progress: 0,
    },
    {
      id: "japan",
      label: "Japan",
      match: "Japan",
      color: "#B83B3B",
      fill_pattern: "solid",
      pulse: false,
      reveal_duration: 0.14,
      opacity: 0.55,
      highlight_at_progress: 0.35,
    },
  ],
  routes: [
    {
      id: "baltic_fleet_sea_route",
      label: "Baltic Fleet",
      mode: "naval",
      tags: [],
      waypoints: [
        [3.0, 56.0],
        [2.6, 52.0],
        [1.6, 51.0],
        [-1.5, 50.1],
        [-6.0, 49.6],
        [-11.0, 44.0],
        [-18.0, 28.0],
        [-20.0, 8.0],
        [-10.0, -14.0],
        [4.0, -34.0],
        [20.0, -38.0],
        [44.0, -31.0],
        [66.0, -16.0],
        [82.0, -6.0],
        [95.0, 7.0],
        [98.8, 5.2],
        [101.0, 3.0],
        [103.8, 0.8],
        [105.0, 1.2],
        [107.0, 4.0],
        [114.0, 14.0],
        [118.0, 20.0],
        [124.5, 24.0],
        [126.5, 29.0],
        [129.6, 34.4],
      ],
      color: "#B83B3B",
      stroke_width: 4.5,
      dash_pattern: "12 8",
      start_progress: 0.02,
      end_progress: 0.96,
    },
  ],
  pins: [
    {
      id: "dogger_bank",
      label: "Dogger Bank",
      era_label: "Oct 1904",
      coordinates: [2.5, 55.0],
      kind: "event",
      color: "#E8B86D",
      appear_at_progress: 0.0,
    },
    {
      id: "cape_good_hope",
      label: "Cape Colony",
      era_label: "Dec 1904",
      coordinates: [18.4, -34.4],
      kind: "port",
      color: "#E8B86D",
      appear_at_progress: 0.35,
    },
    {
      id: "tsushima",
      label: "Tsushima Strait",
      era_label: "May 1905",
      coordinates: [129.6, 34.4],
      kind: "battle",
      color: "#B83B3B",
      appear_at_progress: 0.65,
    },
  ],
};

export interface VintageAtlasPreviewProps {
  spec?: VintageAtlasMapSpec;
  progress?: number;
}

/**
 * Upgraded Living Vintage Atlas showcase spec demonstrating:
 * - Animated flag-stripe & rising-sun country highlights with pulse
 * - Merged alliance border (`topojson.merge`)
 * - Animated frontline territory sweep
 * - Bold curved tapered naval fleet arrow (`d3.geoContains`-validated open-water!)
 * - Popping `12 fps` battleship, trawler & fleet flag tokens
 * - Dogger Bank impact burst + Tsushima Strait crosshair lock-on reticle
 * - Subtle `2.5D` perspective tilt with un-tilted safe-zone HUD
 */
export const LIVING_VINTAGE_ATLAS_SPEC: VintageAtlasMapSpec = {
  projection: "natural_earth",
  from_view: { center: [42, 12], zoom: 1.02 },
  to_view: { center: [62, 6], zoom: 1.1 },
  year_label: "1904 – 1905",
  era_label: "Baltic Fleet Offensive",
  stat_callout: "18,000 Miles",
  vignette: 0.34,
  show_graticule: true,
  show_compass: true,
  territories: [
    {
      id: "russia",
      label: "Russian Empire",
      match: "Russia",
      color: "#B83B3B",
      secondary_color: "#F5EAD4",
      tertiary_color: "#1D3557",
      fill_pattern: "flag_stripes",
      pulse: true,
      reveal_duration: 0.12,
      opacity: 0.56,
      highlight_at_progress: 0,
    },
    {
      id: "japan",
      label: "Japan",
      match: "Japan",
      color: "#B83B3B",
      secondary_color: "#F5EAD4",
      fill_pattern: "solid",
      pulse: true,
      reveal_duration: 0.14,
      opacity: 0.68,
      highlight_at_progress: 0.08,
    },
  ],
  alliances: [
    {
      id: "entente_watch",
      label: "North Sea Watch",
      members: ["United Kingdom", "France"],
      border_color: "#E8B86D",
      fill_color: "#E8B86D",
      merge_at_progress: 0.05,
      stroke_width: 3.5,
    },
  ],
  frontline_sweeps: [
    {
      id: "manchuria_sweep",
      label: "Eastern Front",
      match_countries: ["Russia"],
      color: "#B83B3B",
      opacity: 0.28,
      direction: "east_to_west",
      start_progress: 0.05,
      end_progress: 0.88,
      front_line_color: "#F5EAD4",
    },
  ],
  routes: DEFAULT_VINTAGE_ATLAS_SPEC.routes,
  tactical_arrows: [
    {
      id: "atlantic_fleet_sweep",
      label: "Atlantic Advance",
      mode: "naval",
      tags: [],
      waypoints: [
        [-11.0, 44.0],
        [-22.0, 22.0],
        [-16.0, -4.0],
        [-2.0, -28.0],
      ],
      color: "#E8B86D",
      outline_color: "#1C1815",
      base_width: 24,
      tip_width: 8,
      curve_bow: 0.18,
      start_progress: 0.0,
      end_progress: 0.82,
    },
    {
      id: "indian_ocean_push",
      label: "Final Approach",
      mode: "naval",
      tags: [],
      waypoints: [
        [44.0, -31.0],
        [68.0, -18.0],
        [86.0, -6.0],
      ],
      color: "#B83B3B",
      outline_color: "#1C1815",
      base_width: 22,
      tip_width: 7,
      curve_bow: -0.14,
      start_progress: 0.18,
      end_progress: 0.92,
    },
  ],
  unit_tokens: [
    {
      id: "russian_flagship",
      kind: "battleship",
      coordinates: [-16.0, 12.0],
      color: "#E8B86D",
      appear_at_progress: 0.0,
      scale: 1.15,
      facing: "right",
    },
    {
      id: "north_sea_trawler",
      kind: "trawler",
      coordinates: [2.5, 55.0],
      color: "#E8B86D",
      appear_at_progress: 0.0,
      scale: 1.05,
      facing: "left",
    },
    {
      id: "togo_fleet_flag",
      kind: "fleet_flag",
      coordinates: [134.0, 31.0],
      color: "#B83B3B",
      appear_at_progress: 0.15,
      scale: 1.1,
      facing: "right",
    },
  ],
  impact_bursts: [
    {
      id: "dogger_bank_burst",
      coordinates: [2.5, 55.0],
      kind: "explosion",
      color: "#B83B3B",
      trigger_at_progress: 0.0,
      duration_progress: 0.55,
      radius: 42,
    },
    {
      id: "tsushima_flash",
      coordinates: [129.6, 34.4],
      kind: "cannon_flash",
      color: "#E8B86D",
      trigger_at_progress: 0.42,
      duration_progress: 0.55,
      radius: 48,
    },
  ],
  crosshair_targets: [
    {
      id: "tsushima_lock",
      coordinates: [129.6, 34.4],
      label: "TSUSHIMA",
      color: "#B83B3B",
      lock_at_progress: 0.0,
      radius: 36,
    },
  ],
  perspective_tilt: {
    enabled: true,
    rotate_x_deg: 14,
    perspective_px: 1400,
    scale_compensation: 1.12,
  },
  pins: DEFAULT_VINTAGE_ATLAS_SPEC.pins,
};

export function LivingVintageAtlasPreview(props: VintageAtlasPreviewProps): ReactNode {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const isVertical = height > width;
  return (
    <AbsoluteFill>
      <VintageAtlasMap
        spec={props.spec ?? LIVING_VINTAGE_ATLAS_SPEC}
        width={width}
        height={height}
        frame={frame}
        fps={fps}
        {...(props.progress !== undefined ? { progress: props.progress } : {})}
        isVertical={isVertical}
        fontFamily="Cinzel, Georgia, serif"
        accentColor="#E8B86D"
        uid={`living-atlas-preview-${width}x${height}`}
      />
      {isVertical ? (
        <BrandChrome
          aspect="9:16"
          stylePack="parchment_doodle_atlas"
          language="en"
          channelName="Buried Timeline"
          handle="@buriedtimeline_zero"
          burnWatermark9x16
          watermarkOpacity={0.3}
          position="top_left"
          opacity={0.3}
          fontFamily="Cinzel, Georgia, serif"
          primaryColor="#E8B86D"
          secondaryColor="#F5EAD4"
          accentColor="#E8B86D"
          backgroundColor="#EFE4CC"
          textColor="#F5EAD4"
        />
      ) : null}
    </AbsoluteFill>
  );
}

export function VintageAtlasPreview(props: VintageAtlasPreviewProps): ReactNode {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  return (
    <AbsoluteFill>
      <VintageAtlasMap
        spec={props.spec ?? DEFAULT_VINTAGE_ATLAS_SPEC}
        width={width}
        height={height}
        frame={frame}
        fps={fps}
        {...(props.progress !== undefined ? { progress: props.progress } : {})}
        isVertical={height > width}
        fontFamily="Cinzel, Georgia, serif"
        accentColor="#E8B86D"
        uid={`atlas-preview-${width}x${height}`}
      />
    </AbsoluteFill>
  );
}

/**
 * Stage 4B native 9:16 Shorts verification composition combining the tall
 * re-projected `d3-geo` Vintage Atlas map with adaptive luminance `@handle`
 * watermark backing strictly inside YouTube Shorts safe margins.
 */
export function Stage4bShortsAtlasPreview(props: VintageAtlasPreviewProps): ReactNode {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  return (
    <AbsoluteFill>
      <VintageAtlasMap
        spec={
          props.spec ?? {
            ...DEFAULT_VINTAGE_ATLAS_SPEC,
            from_view: { center: [22, 12], zoom: 1.1 },
            to_view: { center: [82, 10], zoom: 1.45 },
          }
        }
        width={width}
        height={height}
        frame={frame}
        fps={fps}
        {...(props.progress !== undefined ? { progress: props.progress } : {})}
        isVertical
        fontFamily="Cinzel, Georgia, serif"
        accentColor="#E8B86D"
        uid={`stage4b-shorts-atlas-${width}x${height}`}
      />
      <BrandChrome
        aspect="9:16"
        stylePack="parchment_doodle_atlas"
        language="en"
        channelName="Buried Timeline"
        handle="@buriedtimeline_zero"
        burnWatermark9x16
        watermarkOpacity={0.3}
        position="top_left"
        opacity={0.3}
        fontFamily="Cinzel, Georgia, serif"
        primaryColor="#E8B86D"
        secondaryColor="#F5EAD4"
        accentColor="#E8B86D"
        backgroundColor="#EFE4CC"
        textColor="#F5EAD4"
      />
    </AbsoluteFill>
  );
}
