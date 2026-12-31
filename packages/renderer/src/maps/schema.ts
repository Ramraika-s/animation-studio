import { z } from "zod";

export const AtlasProjectionTypeSchema = z.enum([
  "natural_earth",
  "mercator",
  "orthographic",
]);
export type AtlasProjectionType = z.infer<typeof AtlasProjectionTypeSchema>;

export const LonLatSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
]);
export type LonLat = z.infer<typeof LonLatSchema>;

export const AtlasViewSchema = z.strictObject({
  center: LonLatSchema,
  zoom: z.number().min(0.5).max(12).default(1),
});
export type AtlasView = z.infer<typeof AtlasViewSchema>;

export const AtlasRouteModeSchema = z.enum(["naval", "land", "air"]);
export type AtlasRouteMode = z.infer<typeof AtlasRouteModeSchema>;

export const AtlasRouteTagSchema = z.enum([
  "portage",
  "canal",
  "landing",
  "amphibious",
  "crossing",
]);
export type AtlasRouteTag = z.infer<typeof AtlasRouteTagSchema>;

export const AtlasRouteSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1).optional(),
  mode: AtlasRouteModeSchema.default("naval"),
  tags: z.array(AtlasRouteTagSchema).default([]),
  waypoints: z.array(LonLatSchema).min(2),
  color: z.string().min(1).default("#B83B3B"),
  stroke_width: z.number().positive().default(4),
  dash_pattern: z.string().min(1).default("12 8"),
  start_progress: z.number().min(0).max(1).default(0),
  end_progress: z.number().min(0).max(1).default(1),
});
export type AtlasRoute = z.infer<typeof AtlasRouteSchema>;

export const AtlasPinKindSchema = z.enum(["city", "port", "battle", "event"]);
export type AtlasPinKind = z.infer<typeof AtlasPinKindSchema>;

export const AtlasPinSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1),
  era_label: z.string().min(1).optional(),
  coordinates: LonLatSchema,
  kind: AtlasPinKindSchema.default("city"),
  color: z.string().min(1).default("#E8B86D"),
  appear_at_progress: z.number().min(0).max(1).default(0),
});
export type AtlasPin = z.infer<typeof AtlasPinSchema>;

export const AtlasTerritoryFillPatternSchema = z.enum([
  "solid",
  "diagonal_hatch",
  "crosshatch",
  "flag_stripes",
  "rising_sun",
]);
export type AtlasTerritoryFillPattern = z.infer<typeof AtlasTerritoryFillPatternSchema>;

export const AtlasTerritoryHighlightSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1).optional(),
  /** ISO 3166-1 numeric string (e.g., "643", "392") or country name matching world-atlas properties.name */
  match: z.string().min(1),
  color: z.string().min(1).default("#E8B86D"),
  secondary_color: z.string().min(1).optional(),
  tertiary_color: z.string().min(1).optional(),
  fill_pattern: AtlasTerritoryFillPatternSchema.default("solid"),
  pulse: z.boolean().default(false),
  reveal_duration: z.number().min(0.01).max(1).default(0.14),
  opacity: z.number().min(0).max(1).default(0.55),
  highlight_at_progress: z.number().min(0).max(1).default(0),
});
export type AtlasTerritoryHighlight = z.infer<typeof AtlasTerritoryHighlightSchema>;

export const AtlasAllianceHighlightSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1).optional(),
  members: z.array(z.string().min(1)).min(1),
  border_color: z.string().min(1).default("#E8B86D"),
  fill_color: z.string().min(1).optional(),
  merge_at_progress: z.number().min(0).max(1).default(0.2),
  stroke_width: z.number().positive().default(3.5),
});
export type AtlasAllianceHighlight = z.infer<typeof AtlasAllianceHighlightSchema>;

export const AtlasFrontlineSweepDirectionSchema = z.enum([
  "west_to_east",
  "east_to_west",
  "north_to_south",
  "south_to_north",
  "radial",
]);
export type AtlasFrontlineSweepDirection = z.infer<typeof AtlasFrontlineSweepDirectionSchema>;

export const AtlasFrontlineSweepSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1).optional(),
  match_countries: z.array(z.string().min(1)).min(1),
  color: z.string().min(1).default("#B83B3B"),
  opacity: z.number().min(0).max(1).default(0.52),
  direction: AtlasFrontlineSweepDirectionSchema.default("west_to_east"),
  origin: LonLatSchema.optional(),
  start_progress: z.number().min(0).max(1).default(0.1),
  end_progress: z.number().min(0).max(1).default(0.78),
  front_line_color: z.string().min(1).default("#F5EAD4"),
});
export type AtlasFrontlineSweep = z.infer<typeof AtlasFrontlineSweepSchema>;

export const AtlasTacticalArrowSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1).optional(),
  mode: AtlasRouteModeSchema.default("naval"),
  tags: z.array(AtlasRouteTagSchema).default([]),
  waypoints: z.array(LonLatSchema).min(2),
  color: z.string().min(1).default("#B83B3B"),
  outline_color: z.string().min(1).default("#1C1815"),
  base_width: z.number().positive().default(20),
  tip_width: z.number().positive().default(7),
  curve_bow: z.number().min(-0.6).max(0.6).default(0.16),
  start_progress: z.number().min(0).max(1).default(0.05),
  end_progress: z.number().min(0).max(1).default(0.85),
});
export type AtlasTacticalArrow = z.infer<typeof AtlasTacticalArrowSchema>;

export const AtlasUnitTokenKindSchema = z.enum([
  "battleship",
  "trawler",
  "fleet_flag",
  "army_column",
  "cannon_battery",
]);
export type AtlasUnitTokenKind = z.infer<typeof AtlasUnitTokenKindSchema>;

export const AtlasUnitTokenSchema = z.strictObject({
  id: z.string().min(1),
  kind: AtlasUnitTokenKindSchema,
  coordinates: LonLatSchema,
  label: z.string().min(1).optional(),
  color: z.string().min(1).default("#E8B86D"),
  appear_at_progress: z.number().min(0).max(1).default(0.15),
  scale: z.number().positive().default(1),
  facing: z.enum(["left", "right"]).default("right"),
});
export type AtlasUnitToken = z.infer<typeof AtlasUnitTokenSchema>;

export const AtlasImpactBurstSchema = z.strictObject({
  id: z.string().min(1),
  coordinates: LonLatSchema,
  kind: z.enum(["explosion", "cannon_flash", "splash_ring"]).default("explosion"),
  color: z.string().min(1).default("#B83B3B"),
  trigger_at_progress: z.number().min(0).max(1).default(0.5),
  duration_progress: z.number().min(0.02).max(1).default(0.28),
  radius: z.number().positive().default(44),
});
export type AtlasImpactBurst = z.infer<typeof AtlasImpactBurstSchema>;

export const AtlasCrosshairTargetSchema = z.strictObject({
  id: z.string().min(1),
  coordinates: LonLatSchema,
  label: z.string().min(1).optional(),
  color: z.string().min(1).default("#B83B3B"),
  lock_at_progress: z.number().min(0).max(1).default(0.45),
  radius: z.number().positive().default(38),
});
export type AtlasCrosshairTarget = z.infer<typeof AtlasCrosshairTargetSchema>;

export const AtlasPerspectiveTiltSchema = z.strictObject({
  enabled: z.boolean().default(false),
  rotate_x_deg: z.number().min(0).max(38).default(20),
  perspective_px: z.number().min(600).max(2400).default(1200),
  scale_compensation: z.number().min(1.0).max(1.4).default(1.15),
});
export type AtlasPerspectiveTilt = z.infer<typeof AtlasPerspectiveTiltSchema>;

export const VintageAtlasMapSpecSchema = z.strictObject({
  projection: AtlasProjectionTypeSchema.default("natural_earth"),
  from_view: AtlasViewSchema,
  to_view: AtlasViewSchema.optional(),
  era_label: z.string().min(1).optional(),
  year_label: z.string().min(1).optional(),
  stat_callout: z.string().min(1).optional(),
  vignette: z.number().min(0).max(1).default(0.32),
  show_graticule: z.boolean().default(true),
  show_compass: z.boolean().default(true),
  territories: z.array(AtlasTerritoryHighlightSchema).default([]),
  routes: z.array(AtlasRouteSchema).default([]),
  pins: z.array(AtlasPinSchema).default([]),
  alliances: z.array(AtlasAllianceHighlightSchema).optional(),
  frontline_sweeps: z.array(AtlasFrontlineSweepSchema).optional(),
  tactical_arrows: z.array(AtlasTacticalArrowSchema).optional(),
  unit_tokens: z.array(AtlasUnitTokenSchema).optional(),
  impact_bursts: z.array(AtlasImpactBurstSchema).optional(),
  crosshair_targets: z.array(AtlasCrosshairTargetSchema).optional(),
  perspective_tilt: AtlasPerspectiveTiltSchema.optional(),
});
export type VintageAtlasMapSpec = z.infer<typeof VintageAtlasMapSpecSchema>;
export type VintageAtlasMapSpecInput = z.input<typeof VintageAtlasMapSpecSchema>;
