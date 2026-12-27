import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { CharacterVoiceLock } from "@animation-studio/audio";
import {
  APPROVED_FORGE_EDIT_MODEL,
  APPROVED_FORGE_EDIT_REPO_ID,
  APPROVED_FORGE_MASTER_MODEL,
  APPROVED_FORGE_MASTER_REPO_ID,
  CharacterBibleSchema,
  DEFAULT_CHARACTER_EXPRESSION_SLOTS,
  DEFAULT_LOCATION_VARIANT_SLOTS,
  DEFAULT_REMBG_MODEL,
  ForgeJobSchema,
  LocationBibleSchema,
  type ApprovedRembgModel,
  type CharacterBible,
  type ForgeBible,
  type ForgeJob,
  type ForgeSlot,
  type LocationBible,
  type MouthAnchor,
} from "./schema.js";

const DEFAULT_EXPRESSION_HINTS: Record<string, string> = {
  neutral: "calm neutral expression, steady gaze",
  cold_smirk: "subtle cold smirk, raised eyebrow, confident aura",
  intense_glare: "sharp intense glare, narrowed eyes, dramatic rim shadow",
  vulnerable: "soft vulnerable eyes, quiet sorrow, gentle downward tilt",
  shocked: "wide-eyed shock, parted lips, sudden tension",
  furious: "controlled fury, furrowed brows, clenched jaw",
  soft_smile: "rare soft guarded smile, warm highlight on eyes",
  guarded: "distant guarded expression, eyes averted sideways",
};

const DEFAULT_VARIANT_HINTS: Record<string, string> = {
  day: "moody overcast daylight, crisp architectural shadows, cool highlights",
  night: "midnight lighting, deep indigo shadows, warm practical lamps, moonlight rim",
  rain: "heavy night rain, wet reflective surfaces, falling rain streaks, dramatic mist",
};

export function createCharacterBible(options: {
  characterId: string;
  seriesId: string;
  name: string;
  stylePrompt: string;
  masterSeed: number;
  voiceLock?: CharacterVoiceLock;
  mouthAnchor?: MouthAnchor;
  customExpressions?: string[];
  outputPath?: string;
}): CharacterBible {
  const slotNames = options.customExpressions ?? [...DEFAULT_CHARACTER_EXPRESSION_SLOTS];
  const expressions: Record<string, ForgeSlot> = {};
  slotNames.forEach((slotName, idx) => {
    expressions[slotName] = {
      slot_number: idx + 1,
      status: "pending",
      prompt_hint: DEFAULT_EXPRESSION_HINTS[slotName] ?? `${slotName} expression`,
      image_path: null,
      seed: null,
      revision: 0,
    };
  });

  const bible = CharacterBibleSchema.parse({
    schema_version: "1.0.0",
    entity_kind: "character",
    character_id: options.characterId,
    series_id: options.seriesId,
    name: options.name,
    style_prompt: options.stylePrompt,
    master_seed: options.masterSeed,
    master_image_path: null,
    ...(options.voiceLock ? { voice_lock: options.voiceLock } : {}),
    ...(options.mouthAnchor ? { mouth_anchor: options.mouthAnchor } : {}),
    expressions,
    contact_sheet_path: "contact_sheet.png",
    licenses: [],
  });

  if (options.outputPath) {
    saveForgeBible(options.outputPath, bible);
  }
  return bible;
}

export function createLocationBible(options: {
  locationId: string;
  seriesId: string;
  name: string;
  stylePrompt: string;
  masterSeed: number;
  variants?: string[];
  parallaxLayers?: string[];
  outputPath?: string;
}): LocationBible {
  const variantNames = options.variants ?? [...DEFAULT_LOCATION_VARIANT_SLOTS];
  const variants: Record<string, ForgeSlot> = {};
  variantNames.forEach((variantName, idx) => {
    variants[variantName] = {
      slot_number: idx + 1,
      status: "pending",
      prompt_hint: DEFAULT_VARIANT_HINTS[variantName] ?? `${variantName} lighting and atmosphere`,
      image_path: null,
      seed: null,
      revision: 0,
    };
  });

  const bible = LocationBibleSchema.parse({
    schema_version: "1.0.0",
    entity_kind: "location",
    location_id: options.locationId,
    series_id: options.seriesId,
    name: options.name,
    style_prompt: options.stylePrompt,
    master_seed: options.masterSeed,
    master_image_path: null,
    ...(options.parallaxLayers ? { parallax_layers: options.parallaxLayers } : {}),
    variants,
    contact_sheet_path: "contact_sheet.png",
    licenses: [],
  });

  if (options.outputPath) {
    saveForgeBible(options.outputPath, bible);
  }
  return bible;
}

export function loadCharacterBible(path: string): CharacterBible {
  const raw = JSON.parse(readFileSync(resolve(path), "utf8")) as unknown;
  return CharacterBibleSchema.parse(raw);
}

export function loadLocationBible(path: string): LocationBible {
  const raw = JSON.parse(readFileSync(resolve(path), "utf8")) as unknown;
  return LocationBibleSchema.parse(raw);
}

export function loadForgeBible(path: string): ForgeBible {
  const raw = JSON.parse(readFileSync(resolve(path), "utf8")) as { entity_kind?: string };
  if (raw.entity_kind === "location") {
    return LocationBibleSchema.parse(raw);
  }
  return CharacterBibleSchema.parse(raw);
}

export function saveForgeBible(path: string, bible: ForgeBible): void {
  const validated =
    bible.entity_kind === "location"
      ? LocationBibleSchema.parse(bible)
      : CharacterBibleSchema.parse(bible);
  const full = resolve(path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
}

function resolveSlotName(
  slotMap: Record<string, ForgeSlot>,
  selector: string | number,
): string {
  if (typeof selector === "number") {
    const match = Object.entries(slotMap).find(([, s]) => s.slot_number === selector);
    if (!match) throw new Error(`Unknown slot number #${selector}`);
    return match[0];
  }
  const trimmed = selector.trim();
  if (/^#?\d+$/.test(trimmed)) {
    const num = Number(trimmed.replace(/^#/, ""));
    return resolveSlotName(slotMap, num);
  }
  if (Object.hasOwn(slotMap, trimmed)) {
    return trimmed;
  }
  throw new Error(
    `Unknown slot "${selector}". Available slots: ${Object.keys(slotMap).join(", ")}`,
  );
}

export function approveBibleSlots(
  biblePath: string,
  selectors: ReadonlyArray<string | number>,
): ForgeBible {
  const bible = loadForgeBible(biblePath);
  const slotMap = bible.entity_kind === "character" ? bible.expressions : bible.variants;
  for (const sel of selectors) {
    const name = resolveSlotName(slotMap, sel);
    slotMap[name]!.status = "approved";
  }
  saveForgeBible(biblePath, bible);
  return bible;
}

export function createInitialForgeJob(
  biblePath: string,
  options?: { jobId?: string; outputPath?: string; rembgModel?: ApprovedRembgModel },
): ForgeJob {
  const bible = loadForgeBible(biblePath);
  const slotMap = bible.entity_kind === "character" ? bible.expressions : bible.variants;
  const entityId = bible.entity_kind === "character" ? bible.character_id : bible.location_id;

  const targetSlots = Object.entries(slotMap)
    .filter(([, s]) => s.status !== "approved")
    .sort(([, a], [, b]) => a.slot_number - b.slot_number)
    .map(([slotName, slot]) => ({
      slot_number: slot.slot_number,
      slot_name: slotName,
      prompt_hint: slot.prompt_hint,
      ...(slot.prompt_adjustment ? { prompt_adjustment: slot.prompt_adjustment } : {}),
      ...(slot.seed !== null ? { seed: slot.seed } : {}),
    }));

  const job = ForgeJobSchema.parse({
    schema_version: "1.0.0",
    job_id: options?.jobId ?? `forge_${entityId}_init`,
    entity_kind: bible.entity_kind,
    entity_id: entityId,
    series_id: bible.series_id,
    style_prompt: bible.style_prompt,
    master_model: APPROVED_FORGE_MASTER_MODEL,
    master_repo_id: APPROVED_FORGE_MASTER_REPO_ID,
    edit_model: APPROVED_FORGE_EDIT_MODEL,
    edit_repo_id: APPROVED_FORGE_EDIT_REPO_ID,
    rembg_model: options?.rembgModel ?? DEFAULT_REMBG_MODEL,
    master_seed: bible.master_seed,
    master_image_path: bible.master_image_path,
    canvas_width: bible.canvas_width,
    canvas_height: bible.canvas_height,
    is_surgical_regen: false,
    created_at: new Date().toISOString(),
    target_slots: targetSlots,
  });

  if (options?.outputPath) {
    const full = resolve(options.outputPath);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, `${JSON.stringify(job, null, 2)}\n`, "utf8");
  }
  return job;
}

/**
 * Surgical regeneration helper: marks ONLY the specified slots (`#4` or `"vulnerable"`)
 * as `"needs_regen"`, leaves `"approved"` slots untouched, and emits a targeted
 * `forge_job.json` containing only those `target_slots`.
 */
export function createSurgicalRegenJob(
  biblePath: string,
  slotOverrides: Record<string, string>,
  options?: { jobId?: string; outputPath?: string; rembgModel?: ApprovedRembgModel },
): { job: ForgeJob; updatedBible: ForgeBible } {
  const entries = Object.entries(slotOverrides);
  if (entries.length === 0) {
    throw new Error("createSurgicalRegenJob requires at least one slot override");
  }

  const bible = loadForgeBible(biblePath);
  const slotMap = bible.entity_kind === "character" ? bible.expressions : bible.variants;
  const entityId = bible.entity_kind === "character" ? bible.character_id : bible.location_id;

  const targetSlots = entries.map(([selector, adjustment]) => {
    const slotName = resolveSlotName(slotMap, selector);
    const slot = slotMap[slotName]!;
    slot.status = "needs_regen";
    slot.prompt_adjustment = adjustment;
    return {
      slot_number: slot.slot_number,
      slot_name: slotName,
      prompt_hint: slot.prompt_hint,
      prompt_adjustment: adjustment,
    };
  });

  targetSlots.sort((a, b) => a.slot_number - b.slot_number);
  saveForgeBible(biblePath, bible);

  const job = ForgeJobSchema.parse({
    schema_version: "1.0.0",
    job_id: options?.jobId ?? `forge_${entityId}_regen_${Date.now()}`,
    entity_kind: bible.entity_kind,
    entity_id: entityId,
    series_id: bible.series_id,
    style_prompt: bible.style_prompt,
    master_model: APPROVED_FORGE_MASTER_MODEL,
    master_repo_id: APPROVED_FORGE_MASTER_REPO_ID,
    edit_model: APPROVED_FORGE_EDIT_MODEL,
    edit_repo_id: APPROVED_FORGE_EDIT_REPO_ID,
    rembg_model: options?.rembgModel ?? DEFAULT_REMBG_MODEL,
    master_seed: bible.master_seed,
    master_image_path: bible.master_image_path,
    canvas_width: bible.canvas_width,
    canvas_height: bible.canvas_height,
    is_surgical_regen: true,
    created_at: new Date().toISOString(),
    target_slots: targetSlots,
  });

  if (options?.outputPath) {
    const full = resolve(options.outputPath);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, `${JSON.stringify(job, null, 2)}\n`, "utf8");
  }
  return { job, updatedBible: bible };
}
