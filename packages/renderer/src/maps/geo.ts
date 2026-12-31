import {
  geoContains,
  geoInterpolate,
  geoMercator,
  geoNaturalEarth1,
  geoOrthographic,
  type GeoPermissibleObjects,
  type GeoProjection,
} from "d3-geo";
import type { Feature, FeatureCollection, Geometry, MultiPolygon } from "geojson";
import { feature, merge } from "topojson-client";
import type { GeometryCollection, GeometryObject, Topology } from "topojson-specification";
import worldCountries110m from "world-atlas/countries-110m.json" with { type: "json" };
import type {
  AtlasProjectionType,
  AtlasRoute,
  AtlasTacticalArrow,
  AtlasView,
  LonLat,
} from "./schema.js";

export interface CountryProperties {
  name?: string;
}

type WorldTopology = Topology<{
  countries: GeometryCollection<CountryProperties>;
  land: GeometryCollection<Record<string, never>>;
}>;

const WORLD_TOPO = worldCountries110m as unknown as WorldTopology;

let cachedCountries: FeatureCollection<Geometry, CountryProperties> | null = null;
let cachedLand: FeatureCollection<Geometry, Record<string, never>> | null = null;

export function getWorldCountriesCollection(): FeatureCollection<Geometry, CountryProperties> {
  if (!cachedCountries) {
    cachedCountries = feature(
      WORLD_TOPO,
      WORLD_TOPO.objects.countries,
    ) as unknown as FeatureCollection<Geometry, CountryProperties>;
  }
  return cachedCountries;
}

export function getWorldLandGeometry(): FeatureCollection<Geometry, Record<string, never>> {
  if (!cachedLand) {
    cachedLand = feature(
      WORLD_TOPO,
      WORLD_TOPO.objects.land,
    ) as unknown as FeatureCollection<Geometry, Record<string, never>>;
  }
  return cachedLand;
}

/**
 * Deterministic check backed by bundled Natural Earth TopoJSON + `d3.geoContains`.
 * Zero runtime network calls.
 */
export function isPointOnLand(lonLat: LonLat): boolean {
  const land = getWorldLandGeometry() as unknown as GeoPermissibleObjects;
  return geoContains(land, lonLat);
}

/**
 * Samples great-circle points along consecutive route waypoints via `d3.geoInterpolate`.
 */
export function sampleRouteGeoPoints(
  waypoints: ReadonlyArray<LonLat>,
  samplesPerSegment = 16,
): Array<{ lonLat: LonLat; segmentIndex: number; t: number }> {
  const out: Array<{ lonLat: LonLat; segmentIndex: number; t: number }> = [];
  const steps = Math.max(2, Math.floor(samplesPerSegment));
  for (let i = 0; i < waypoints.length - 1; i += 1) {
    const a = waypoints[i]!;
    const b = waypoints[i + 1]!;
    const interp = geoInterpolate(a, b);
    for (let s = 0; s <= steps; s += 1) {
      if (i > 0 && s === 0) continue;
      const t = s / steps;
      const pt = interp(t);
      out.push({ lonLat: [pt[0], pt[1]], segmentIndex: i, t });
    }
  }
  return out;
}

export interface RoutePhysicsViolation {
  routeId: string;
  mode: AtlasRoute["mode"];
  point: LonLat;
  segmentIndex: number;
  message: string;
}

export interface RoutePhysicsResult {
  valid: boolean;
  checkedSamples: number;
  violations: RoutePhysicsViolation[];
}

const NAVAL_EXEMPT_TAGS = new Set(["portage", "canal", "landing"]);
const LAND_EXEMPT_TAGS = new Set(["amphibious", "crossing"]);

/**
 * Validates route domain physics against Natural Earth land polygons:
 * - `naval` routes stay off dry land (unless tagged `portage` / `canal` / `landing`).
 * - `land` routes stay on land (unless tagged `amphibious` / `crossing`).
 * - `air` routes are unconstrained.
 * Coastal endpoints (`t <= 0.12` on first segment, `t >= 0.88` on last segment) are
 * ignored to avoid false positives on port cities.
 */
export function validateAtlasRoutePhysics(
  route: AtlasRoute,
  samplesPerSegment = 16,
): RoutePhysicsResult {
  if (route.mode === "air") {
    return { valid: true, checkedSamples: 0, violations: [] };
  }
  if (route.mode === "naval" && route.tags.some((t) => NAVAL_EXEMPT_TAGS.has(t))) {
    return { valid: true, checkedSamples: 0, violations: [] };
  }
  if (route.mode === "land" && route.tags.some((t) => LAND_EXEMPT_TAGS.has(t))) {
    return { valid: true, checkedSamples: 0, violations: [] };
  }

  const samples = sampleRouteGeoPoints(route.waypoints, samplesPerSegment);
  const lastSegIdx = Math.max(0, route.waypoints.length - 2);
  const violations: RoutePhysicsViolation[] = [];
  let checkedSamples = 0;

  for (const sample of samples) {
    const isStartDock = sample.segmentIndex === 0 && sample.t <= 0.12;
    const isEndDock = sample.segmentIndex === lastSegIdx && sample.t >= 0.88;
    if (isStartDock || isEndDock) continue;

    checkedSamples += 1;
    const onLand = isPointOnLand(sample.lonLat);
    if (route.mode === "naval" && onLand) {
      violations.push({
        routeId: route.id,
        mode: route.mode,
        point: sample.lonLat,
        segmentIndex: sample.segmentIndex,
        message: `Naval route "${route.id}" crosses dry land at [${sample.lonLat[0].toFixed(2)}, ${sample.lonLat[1].toFixed(2)}] (segment ${sample.segmentIndex}). Tag "portage", "canal", or "landing" if intentional.`,
      });
    } else if (route.mode === "land" && !onLand) {
      violations.push({
        routeId: route.id,
        mode: route.mode,
        point: sample.lonLat,
        segmentIndex: sample.segmentIndex,
        message: `Land route "${route.id}" crosses open water at [${sample.lonLat[0].toFixed(2)}, ${sample.lonLat[1].toFixed(2)}] (segment ${sample.segmentIndex}). Tag "amphibious" or "crossing" if intentional.`,
      });
    }
  }

  return {
    valid: violations.length === 0,
    checkedSamples,
    violations,
  };
}

export function matchCountryFeature(
  countryFeature: Feature<Geometry, CountryProperties>,
  matchKey: string,
): boolean {
  const needle = matchKey.trim().toLowerCase();
  const idStr = String(countryFeature.id ?? "").trim().toLowerCase();
  const nameStr = String(countryFeature.properties?.name ?? "").trim().toLowerCase();
  return (idStr !== "" && idStr === needle) || (nameStr !== "" && nameStr === needle);
}

function easeInOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * Deterministically interpolates camera center (great-circle) and zoom (log-space)
 * between `fromView` and `toView` at `progress` in `[0, 1]`.
 */
export function interpolateAtlasView(
  fromView: AtlasView,
  toView: AtlasView | undefined,
  progress: number,
): AtlasView {
  if (!toView) {
    return {
      center: [fromView.center[0], fromView.center[1]],
      zoom: fromView.zoom,
    };
  }
  const eased = easeInOutCubic(progress);
  const centerInterp = geoInterpolate(fromView.center, toView.center);
  const center = centerInterp(eased);
  const z0 = Math.max(0.5, fromView.zoom);
  const z1 = Math.max(0.5, toView.zoom);
  const zoom = Math.exp(Math.log(z0) + (Math.log(z1) - Math.log(z0)) * eased);
  return {
    center: [Number(center[0].toFixed(4)), Number(center[1].toFixed(4))],
    zoom: Number(zoom.toFixed(4)),
  };
}

export interface CreateAtlasProjectionOptions {
  projection: AtlasProjectionType;
  width: number;
  height: number;
  view: AtlasView;
  isVertical?: boolean;
}

/**
 * Creates a configured `d3-geo` projection centered cleanly at `[width/2, height/2]`.
 * Uses rotation for longitude (and latitude on orthographic) to avoid antimeridian splits.
 */
export function createAtlasProjection(options: CreateAtlasProjectionOptions): GeoProjection {
  const { projection, width, height, view } = options;
  const isVertical = options.isVertical ?? height > width;
  const [lon, lat] = view.center;
  const zoom = Math.max(0.5, view.zoom);
  const minDim = Math.min(width, height);

  if (projection === "mercator") {
    const baseScale = (isVertical ? width / 2.6 : width / 5.2) * zoom;
    return geoMercator()
      .rotate([-lon, 0, 0])
      .center([0, Math.max(-75, Math.min(75, lat))])
      .scale(baseScale)
      .translate([width / 2, height / 2]);
  }

  if (projection === "orthographic") {
    const baseScale = minDim * 0.44 * zoom;
    return geoOrthographic()
      .clipAngle(90)
      .rotate([-lon, -lat, 0])
      .scale(baseScale)
      .translate([width / 2, height / 2]);
  }

  const baseScale = (isVertical ? width / 2.4 : width / 5.1) * zoom;
  return geoNaturalEarth1()
    .rotate([-lon, 0, 0])
    .center([0, Math.max(-75, Math.min(75, lat))])
    .scale(baseScale)
    .translate([width / 2, height / 2]);
}

export interface ProjectedPoint {
  x: number;
  y: number;
}

export function projectRoutePoints(
  waypoints: ReadonlyArray<LonLat>,
  projection: GeoProjection,
  samplesPerSegment = 18,
): ProjectedPoint[] {
  const sampled = sampleRouteGeoPoints(waypoints, samplesPerSegment);
  const pts: ProjectedPoint[] = [];
  for (const s of sampled) {
    const projected = projection(s.lonLat);
    if (projected && Number.isFinite(projected[0]) && Number.isFinite(projected[1])) {
      pts.push({ x: projected[0], y: projected[1] });
    }
  }
  return pts;
}

export function computePolylineLength(points: ReadonlyArray<ProjectedPoint>): number {
  let len = 0;
  for (let i = 1; i < points.length; i += 1) {
    len += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  }
  return len;
}

export function buildSvgPath(points: ReadonlyArray<ProjectedPoint>): string {
  if (points.length === 0) return "";
  return points
    .map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
}

/**
 * Returns the exact traveled prefix of a projected polyline up to `fraction` in `[0, 1]`.
 * Eliminates SVG clipPath dash-bleed artifacts ahead of the animated route head.
 */
export function slicePolylineToFraction(
  points: ReadonlyArray<ProjectedPoint>,
  fraction: number,
): ProjectedPoint[] {
  if (points.length === 0) return [];
  if (points.length === 1) return [points[0]!];
  const clamped = Math.min(1, Math.max(0, fraction));
  if (clamped <= 0) return [points[0]!];
  if (clamped >= 1) return [...points];

  const totalLen = computePolylineLength(points);
  if (totalLen <= 0.001) return [points[0]!];

  const targetDist = clamped * totalLen;
  const out: ProjectedPoint[] = [points[0]!];
  let acc = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + segLen >= targetDist && segLen > 0.001) {
      const localT = (targetDist - acc) / segLen;
      out.push({
        x: a.x + (b.x - a.x) * localT,
        y: a.y + (b.y - a.y) * localT,
      });
      return out;
    }
    out.push(b);
    acc += segLen;
  }
  return out;
}

export function pointAndAngleAtFraction(
  points: ReadonlyArray<ProjectedPoint>,
  fraction: number,
): { x: number; y: number; angleDeg: number } | null {
  if (points.length === 0) return null;
  if (points.length === 1) return { x: points[0]!.x, y: points[0]!.y, angleDeg: 0 };
  const clamped = Math.min(1, Math.max(0, fraction));
  const totalLen = computePolylineLength(points);
  if (totalLen <= 0.001) return { x: points[0]!.x, y: points[0]!.y, angleDeg: 0 };

  const targetDist = clamped * totalLen;
  let acc = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + segLen >= targetDist && segLen > 0.001) {
      const localT = (targetDist - acc) / segLen;
      return {
        x: a.x + (b.x - a.x) * localT,
        y: a.y + (b.y - a.y) * localT,
        angleDeg: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
      };
    }
    acc += segLen;
  }
  const prev = points[points.length - 2]!;
  const last = points[points.length - 1]!;
  return {
    x: last.x,
    y: last.y,
    angleDeg: (Math.atan2(last.y - prev.y, last.x - prev.x) * 180) / Math.PI,
  };
}

export interface AtlasLabelCandidate {
  id: string;
  anchorX: number;
  anchorY: number;
  text: string;
  subtext?: string;
  color: string;
  fontSize: number;
}

export interface AtlasPlacedLabel {
  id: string;
  anchorX: number;
  anchorY: number;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  subtext?: string;
  color: string;
  fontSize: number;
  moved: boolean;
}

export interface AtlasBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function boxesOverlap(a: AtlasBox, b: AtlasBox, pad = 8): boolean {
  return !(
    a.x + a.width / 2 + pad <= b.x - b.width / 2 ||
    a.x - a.width / 2 - pad >= b.x + b.width / 2 ||
    a.y + a.height / 2 + pad <= b.y - b.height / 2 ||
    a.y - a.height / 2 - pad >= b.y + b.height / 2
  );
}

/**
 * Deterministic AABB collision resolver keeping map pin labels inside safe bounds
 * and clear of pins, headers, compass roses, and each other.
 */
export function resolveAtlasLabels(
  candidates: ReadonlyArray<AtlasLabelCandidate>,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  reservedBoxes: ReadonlyArray<AtlasBox> = [],
): { placed: AtlasPlacedLabel[]; unresolvedOverlaps: number } {
  const occupied: AtlasBox[] = [...reservedBoxes];
  const placed: AtlasPlacedLabel[] = [];
  let unresolvedOverlaps = 0;

  const offsets: Array<[number, number]> = [[0, -34]];
  for (const r of [42, 68, 96, 128, 164, 200]) {
    offsets.push(
      [0, -r],
      [0, r],
      [r * 1.35, 0],
      [-r * 1.35, 0],
      [r, -r * 0.7],
      [-r, -r * 0.7],
      [r, r * 0.7],
      [-r, r * 0.7],
    );
  }

  for (const c of candidates) {
    const mainLen = c.text.length;
    const subLen = c.subtext?.length ?? 0;
    const width = Math.max(96, Math.max(mainLen, subLen * 0.85) * (c.fontSize * 0.62) + 28);
    const height = c.subtext ? Math.round(c.fontSize * 2.25 + 14) : Math.round(c.fontSize + 18);

    const clampX = (x: number) =>
      Math.max(bounds.minX + width / 2, Math.min(bounds.maxX - width / 2, x));
    const clampY = (y: number) =>
      Math.max(bounds.minY + height / 2, Math.min(bounds.maxY - height / 2, y));

    let chosenX = clampX(c.anchorX);
    let chosenY = clampY(c.anchorY - 34);
    let found = false;

    for (const [dx, dy] of offsets) {
      const cx = clampX(c.anchorX + dx);
      const cy = clampY(c.anchorY + dy);
      const box: AtlasBox = { x: cx, y: cy, width, height };
      if (!occupied.some((o) => boxesOverlap(box, o, 8))) {
        chosenX = cx;
        chosenY = cy;
        found = true;
        break;
      }
    }

    if (!found) {
      unresolvedOverlaps += 1;
    }

    const box: AtlasBox = { x: chosenX, y: chosenY, width, height };
    occupied.push(box);
    placed.push({
      id: c.id,
      anchorX: c.anchorX,
      anchorY: c.anchorY,
      x: chosenX,
      y: chosenY,
      width,
      height,
      text: c.text,
      ...(c.subtext ? { subtext: c.subtext } : {}),
      color: c.color,
      fontSize: c.fontSize,
      moved: Math.hypot(chosenX - c.anchorX, chosenY - c.anchorY) > 48,
    });
  }

  return { placed, unresolvedOverlaps };
}

/**
 * Merges matching TopoJSON country geometries into a single seamless GeoJSON MultiPolygon
 * so alliance/empire borders draw cleanly with zero internal shared-border strokes.
 */
export function getMergedAllianceGeometry(
  memberKeys: ReadonlyArray<string>,
): MultiPolygon | null {
  const needles = memberKeys.map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (needles.length === 0) return null;
  const geomList = WORLD_TOPO.objects.countries.geometries as Array<
    GeometryObject<CountryProperties> & { id?: string | number }
  >;
  const matched = geomList.filter((g) => {
    const idStr = String(g.id ?? "").trim().toLowerCase();
    const props = g.properties as CountryProperties | undefined;
    const nameStr = String(props?.name ?? "").trim().toLowerCase();
    return needles.includes(idStr) || (nameStr !== "" && needles.includes(nameStr));
  });
  if (matched.length === 0) return null;
  return merge(WORLD_TOPO, matched as never) as unknown as MultiPolygon;
}

/**
 * Validates curved/tapered tactical arrows against Natural Earth landmass physics
 * using the same `d3.geoContains` engine as dashed routes.
 */
export function validateTacticalArrowPhysics(
  arrow: AtlasTacticalArrow,
  samplesPerSegment = 16,
): RoutePhysicsResult {
  return validateAtlasRoutePhysics(
    {
      id: arrow.id,
      ...(arrow.label ? { label: arrow.label } : {}),
      mode: arrow.mode,
      tags: arrow.tags,
      waypoints: arrow.waypoints,
      color: arrow.color,
      stroke_width: arrow.base_width,
      dash_pattern: "12 8",
      start_progress: arrow.start_progress,
      end_progress: arrow.end_progress,
    },
    samplesPerSegment,
  );
}

/**
 * Applies a deterministic perpendicular sine bow to a projected polyline spine
 * so invasion/fleet arrows sweep gracefully across the map.
 */
export function buildCurvedSpinePoints(
  points: ReadonlyArray<ProjectedPoint>,
  curveBow: number = 0.16,
): ProjectedPoint[] {
  if (points.length < 2 || Math.abs(curveBow) < 0.001) {
    return [...points];
  }
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const chordLen = Math.hypot(dx, dy);
  if (chordLen < 1) return [...points];
  const nx = -dy / chordLen;
  const ny = dx / chordLen;
  const maxOffset = chordLen * curveBow;
  const totalLen = Math.max(1, computePolylineLength(points));

  const out: ProjectedPoint[] = [];
  let acc = 0;
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i]!;
    if (i > 0) {
      const prev = points[i - 1]!;
      acc += Math.hypot(p.x - prev.x, p.y - prev.y);
    }
    const u = Math.min(1, Math.max(0, acc / totalLen));
    const bow = Math.sin(u * Math.PI) * maxOffset;
    out.push({ x: p.x + nx * bow, y: p.y + ny * bow });
  }
  return out;
}

export interface TaperedArrowGeometry {
  bodyPath: string;
  headPoints: string;
  tip: { x: number; y: number; angleDeg: number } | null;
}

/**
 * Builds a bold OverSimplified-style curved tapered arrow polygon (SVG path body +
 * oversized triangular arrowhead) trimmed cleanly to `fraction` in `[0, 1]`.
 */
export function buildTaperedArrowPolygon(
  points: ReadonlyArray<ProjectedPoint>,
  fraction: number,
  baseWidth: number = 20,
  tipWidth: number = 7,
  curveBow: number = 0.16,
): TaperedArrowGeometry {
  if (points.length < 2 || fraction <= 0.01) {
    return { bodyPath: "", headPoints: "", tip: null };
  }
  const curved = buildCurvedSpinePoints(points, curveBow);
  const sliced = slicePolylineToFraction(curved, Math.min(1, Math.max(0, fraction)));
  if (sliced.length < 2) {
    return { bodyPath: "", headPoints: "", tip: null };
  }
  const totalLen = Math.max(1, computePolylineLength(sliced));
  const leftEdge: ProjectedPoint[] = [];
  const rightEdge: ProjectedPoint[] = [];
  let acc = 0;

  for (let i = 0; i < sliced.length; i += 1) {
    const curr = sliced[i]!;
    const prev = sliced[Math.max(0, i - 1)]!;
    const next = sliced[Math.min(sliced.length - 1, i + 1)]!;
    if (i > 0) {
      acc += Math.hypot(curr.x - prev.x, curr.y - prev.y);
    }
    const t = Math.min(1, Math.max(0, acc / totalLen));
    const halfW = (baseWidth + (tipWidth - baseWidth) * t) / 2;
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const len = Math.max(0.001, Math.hypot(tx, ty));
    const nx = -ty / len;
    const ny = tx / len;
    leftEdge.push({ x: curr.x + nx * halfW, y: curr.y + ny * halfW });
    rightEdge.push({ x: curr.x - nx * halfW, y: curr.y - ny * halfW });
  }

  const poly = [...leftEdge, ...rightEdge.reverse()];
  const bodyPath =
    poly.map((p, idx) => `${idx === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ") +
    " Z";

  const endPt = sliced[sliced.length - 1]!;
  const prevPt = sliced[sliced.length - 2]!;
  const dx = endPt.x - prevPt.x;
  const dy = endPt.y - prevPt.y;
  const len = Math.max(0.001, Math.hypot(dx, dy));
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const headLen = Math.max(18, baseWidth * 1.15);
  const headHalf = Math.max(12, baseWidth * 0.78);
  const tipX = endPt.x + ux * (headLen * 0.55);
  const tipY = endPt.y + uy * (headLen * 0.55);
  const wingBaseX = endPt.x - ux * (headLen * 0.45);
  const wingBaseY = endPt.y - uy * (headLen * 0.45);
  const headPoints = [
    `${tipX.toFixed(1)},${tipY.toFixed(1)}`,
    `${(wingBaseX + px * headHalf).toFixed(1)},${(wingBaseY + py * headHalf).toFixed(1)}`,
    `${(wingBaseX - px * headHalf).toFixed(1)},${(wingBaseY - py * headHalf).toFixed(1)}`,
  ].join(" ");

  return {
    bodyPath,
    headPoints,
    tip: { x: endPt.x, y: endPt.y, angleDeg: (Math.atan2(dy, dx) * 180) / Math.PI },
  };
}

/**
 * Deterministic `12 fps` quantized spring pop-in scale for map unit tokens & flags:
 * hidden -> anticipation (0.72) -> overshoot (1.22) -> settle (0.96) -> rest (1.0).
 */
export function computeUnitPopScale(
  frame: number,
  appearFrame: number,
  fps: number = 24,
  animFps: number = 12,
): number {
  const safeFps = Math.max(1, fps);
  const safeAnim = Math.max(1, Math.min(safeFps, animFps));
  const step = Math.max(1, Math.round(safeFps / safeAnim));
  const rel = frame - appearFrame;
  if (rel < 0) return 0;
  const q = Math.floor(rel / step) * step;
  if (q < 2) return 0.72;
  if (q < 4) return 1.22;
  if (q < 6) return 0.96;
  return 1.0;
}
