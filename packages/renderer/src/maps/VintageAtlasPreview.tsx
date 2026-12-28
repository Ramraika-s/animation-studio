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
      opacity: 0.45,
      highlight_at_progress: 0,
    },
    {
      id: "japan",
      label: "Japan",
      match: "Japan",
      color: "#B83B3B",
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
