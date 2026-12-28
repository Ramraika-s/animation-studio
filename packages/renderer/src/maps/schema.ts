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

export const AtlasTerritoryHighlightSchema = z.strictObject({
  id: z.string().min(1),
  label: z.string().min(1).optional(),
  /** ISO 3166-1 numeric string (e.g., "643", "392") or country name matching world-atlas properties.name */
  match: z.string().min(1),
  color: z.string().min(1).default("#E8B86D"),
  opacity: z.number().min(0).max(1).default(0.55),
  highlight_at_progress: z.number().min(0).max(1).default(0),
});
export type AtlasTerritoryHighlight = z.infer<typeof AtlasTerritoryHighlightSchema>;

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
});
export type VintageAtlasMapSpec = z.infer<typeof VintageAtlasMapSpecSchema>;
export type VintageAtlasMapSpecInput = z.input<typeof VintageAtlasMapSpecSchema>;
