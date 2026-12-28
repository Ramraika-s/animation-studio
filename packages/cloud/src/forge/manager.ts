import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { CharacterVoiceLock } from "@animation-studio/audio";
import type { CategoryId, FramingMode } from "@animation-studio/core";
import {
  APPROVED_FORGE_EDIT_BASE_PIPELINE_REPO_ID,
  APPROVED_FORGE_EDIT_GGUF_FILENAME,
  APPROVED_FORGE_EDIT_MODEL,
  APPROVED_FORGE_EDIT_REPO_ID,
  APPROVED_FORGE_LIGHTNING_REPO_ID,
  APPROVED_FORGE_MASTER_MODEL,
  APPROVED_FORGE_MASTER_REPO_ID,
  CharacterBibleSchema,
  DEFAULT_CHARACTER_EXPRESSION_SLOTS,
  DEFAULT_LOCATION_VARIANT_SLOTS,
  DEFAULT_REMBG_MODEL,
  ForgeJobSchema,
  LocationBibleSchema,
  ULTRA_DETAIL_DEFAULT_STEPS,
  type ApprovedRembgModel,
  type CharacterBible,
  type ForgeBible,
  type ForgeJob,
  type ForgeQualityTier,
  type ForgeSlot,
  type LocationBible,
  type MouthAnchor,
  type UltraDetailTrigger,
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

export const DEFAULT_CHARACTER_PRESERVE_INVARIANTS =
  "preserve exact facial bone structure, hairstyle, eye color, skin tone, clothing folds, accessories, posture, framing, camera angle, and 2.5D webtoon art style";

export const DEFAULT_LOCATION_PRESERVE_INVARIANTS =
  "preserve exact architectural layout, furniture placement, camera framing, perspective lines, props, textures, and 2.5D painted webtoon art style";

export function defaultPreserveInvariantsForGenre(
  entityKind: "character" | "location",
  category: CategoryId = "dark_romance",
): string {
  if (category === "history") {
    return entityKind === "character"
      ? "preserve exact Doodle-Chibi proportions, warm parchment-ivory face (#F6EFE2), dark sepia-ink outline (#1C1815), historical uniform/hat silhouette, posture, and inner cel-shading"
      : "preserve exact 2D hand-inked architectural layout, muted historical palette, camera framing, perspective lines, props, and parchment linework";
  }
  if (category === "comedy") {
    return entityKind === "character"
      ? "preserve exact bold flat-cartoon proportions, off-white flat body fill (#FBF9F6), thick charcoal outlines (#1E1B1B), hoodie/hair silhouette, glasses/accessories, and zero cross-hatching"
      : "preserve exact soft flat-cartoon room layout, lower-contrast pastel/warm walls, props, furniture placement, and camera framing";
  }
  return entityKind === "character"
    ? DEFAULT_CHARACTER_PRESERVE_INVARIANTS
    : DEFAULT_LOCATION_PRESERVE_INVARIANTS;
}

export function defaultQualityTierForSlot(
  entityKind: "character" | "location",
  slotName: string,
): ForgeQualityTier {
  const key = slotName.toLowerCase();
  if (entityKind === "character" && (key === "vulnerable" || key.includes("tear") || key.includes("blush"))) {
    return "high";
  }
  if (entityKind === "location" && (key === "rain" || key.includes("storm") || key.includes("fog"))) {
    return "high";
  }
  return "standard";
}

export function createCharacterBible(options: {
  characterId: string;
  seriesId: string;
  category?: CategoryId;
  worldTag?: string;
  name: string;
  stylePrompt: string;
  masterSeed: number;
  voiceLock?: CharacterVoiceLock;
  mouthAnchor?: MouthAnchor;
  framingMode?: FramingMode;
  customExpressions?: string[];
  poses?: Record<string, string>;
  cgPlates?: Record<string, string>;
  outputPath?: string;
}): CharacterBible {
  const category: CategoryId = options.category ?? "dark_romance";
  const charInvariants = defaultPreserveInvariantsForGenre("character", category);
  const slotNames = options.customExpressions ?? [...DEFAULT_CHARACTER_EXPRESSION_SLOTS];
  const expressions: Record<string, ForgeSlot> = {};
  let nextSlotNumber = 1;
  slotNames.forEach((slotName) => {
    expressions[slotName] = {
      slot_number: nextSlotNumber++,
      status: "pending",
      slot_kind: "expression",
      ...(options.framingMode ? { framing_mode: options.framingMode } : {}),
      prompt_hint: DEFAULT_EXPRESSION_HINTS[slotName] ?? `${slotName} expression`,
      preserve_invariants: charInvariants,
      quality_tier: defaultQualityTierForSlot("character", slotName),
      image_path: null,
      seed: null,
      revision: 0,
    };
  });

  let poses: Record<string, ForgeSlot> | undefined;
  if (options.poses && Object.keys(options.poses).length > 0) {
    poses = {};
    for (const [poseName, hint] of Object.entries(options.poses)) {
      poses[poseName] = {
        slot_number: nextSlotNumber++,
        status: "pending",
        slot_kind: poseName.toLowerCase().includes("bust") || poseName.toLowerCase().includes("closeup")
          ? "bust_closeup"
          : "pose",
        ...(options.framingMode ? { framing_mode: options.framingMode } : {}),
        prompt_hint: hint,
        preserve_invariants: charInvariants,
        quality_tier: "high",
        image_path: null,
        seed: null,
        revision: 0,
      };
    }
  }

  let cgPlates: Record<string, ForgeSlot> | undefined;
  if (options.cgPlates && Object.keys(options.cgPlates).length > 0) {
    cgPlates = {};
    for (const [plateName, hint] of Object.entries(options.cgPlates)) {
      cgPlates[plateName] = {
        slot_number: nextSlotNumber++,
        status: "pending",
        slot_kind: "cg_plate",
        framing_mode: "full_bleed_cg",
        prompt_hint: hint,
        preserve_invariants: charInvariants,
        quality_tier: "high",
        image_path: null,
        seed: null,
        revision: 0,
      };
    }
  }

  const bible = CharacterBibleSchema.parse({
    schema_version: "1.0.0",
    entity_kind: "character",
    category,
    character_id: options.characterId,
    series_id: options.seriesId,
    ...(options.worldTag ? { world_tag: options.worldTag } : {}),
    name: options.name,
    style_prompt: options.stylePrompt,
    master_seed: options.masterSeed,
    master_image_path: null,
    ...(options.voiceLock ? { voice_lock: options.voiceLock } : {}),
    ...(options.mouthAnchor ? { mouth_anchor: options.mouthAnchor } : {}),
    expressions,
    ...(poses ? { poses } : {}),
    ...(cgPlates ? { cg_plates: cgPlates } : {}),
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
  category?: CategoryId;
  worldTag?: string;
  name: string;
  stylePrompt: string;
  masterSeed: number;
  variants?: string[];
  parallaxLayers?: string[];
  outputPath?: string;
}): LocationBible {
  const category: CategoryId = options.category ?? "dark_romance";
  const locInvariants = defaultPreserveInvariantsForGenre("location", category);
  const variantNames = options.variants ?? [...DEFAULT_LOCATION_VARIANT_SLOTS];
  const variants: Record<string, ForgeSlot> = {};
  variantNames.forEach((variantName, idx) => {
    variants[variantName] = {
      slot_number: idx + 1,
      status: "pending",
      framing_mode: "full_bleed_cg",
      prompt_hint: DEFAULT_VARIANT_HINTS[variantName] ?? `${variantName} lighting and atmosphere`,
      preserve_invariants: locInvariants,
      quality_tier: defaultQualityTierForSlot("location", variantName),
      image_path: null,
      seed: null,
      revision: 0,
    };
  });

  const bible = LocationBibleSchema.parse({
    schema_version: "1.0.0",
    entity_kind: "location",
    category,
    location_id: options.locationId,
    series_id: options.seriesId,
    ...(options.worldTag ? { world_tag: options.worldTag } : {}),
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

type SlotGroupName = "expressions" | "poses" | "cg_plates" | "variants";

interface IndexedBibleSlot {
  group: SlotGroupName;
  name: string;
  slot: ForgeSlot;
}

export function collectAllBibleSlots(bible: ForgeBible): IndexedBibleSlot[] {
  if (bible.entity_kind === "location") {
    return Object.entries(bible.variants).map(([name, slot]) => ({
      group: "variants" as const,
      name,
      slot,
    }));
  }
  const all: IndexedBibleSlot[] = [];
  for (const [name, slot] of Object.entries(bible.expressions)) {
    all.push({ group: "expressions", name, slot });
  }
  for (const [name, slot] of Object.entries(bible.poses ?? {})) {
    all.push({ group: "poses", name, slot });
  }
  for (const [name, slot] of Object.entries(bible.cg_plates ?? {})) {
    all.push({ group: "cg_plates", name, slot });
  }
  return all.sort((a, b) => a.slot.slot_number - b.slot.slot_number);
}

function resolveBibleSlot(
  bible: ForgeBible,
  selector: string | number,
): IndexedBibleSlot {
  const all = collectAllBibleSlots(bible);
  if (typeof selector === "number") {
    const match = all.find((entry) => entry.slot.slot_number === selector);
    if (!match) throw new Error(`Unknown slot number #${selector}`);
    return match;
  }
  const trimmed = selector.trim();
  if (/^#?\d+$/.test(trimmed)) {
    const num = Number(trimmed.replace(/^#/, ""));
    return resolveBibleSlot(bible, num);
  }
  const byName = all.find((entry) => entry.name === trimmed);
  if (byName) return byName;
  throw new Error(
    `Unknown slot "${selector}". Available slots: ${all.map((e) => e.name).join(", ")}`,
  );
}

export function approveBibleSlots(
  biblePath: string,
  selectors: ReadonlyArray<string | number>,
): ForgeBible {
  const bible = loadForgeBible(biblePath);
  for (const sel of selectors) {
    const resolved = resolveBibleSlot(bible, sel);
    resolved.slot.status = "approved";
  }
  saveForgeBible(biblePath, bible);
  return bible;
}

export interface ForgeSlotJobOverride {
  promptAdjustment?: string;
  preserveInvariants?: string;
  qualityTier?: ForgeQualityTier;
  detailTrigger?: UltraDetailTrigger;
  detailReason?: string;
  numInferenceSteps?: number;
}

function resolveEditModelPair(editEngine?: "qwen_gguf" | "flux2_klein_4b") {
  if (editEngine === "flux2_klein_4b") {
    return {
      edit_model: APPROVED_FORGE_MASTER_MODEL,
      edit_repo_id: APPROVED_FORGE_MASTER_REPO_ID,
    };
  }
  return {
    edit_model: APPROVED_FORGE_EDIT_MODEL,
    edit_repo_id: APPROVED_FORGE_EDIT_REPO_ID,
  };
}

export function createInitialForgeJob(
  biblePath: string,
  options?: {
    jobId?: string;
    outputPath?: string;
    rembgModel?: ApprovedRembgModel;
    editEngine?: "qwen_gguf" | "flux2_klein_4b";
    allowUltraDetailCapOverride?: boolean;
    slotOverrides?: Record<string, ForgeSlotJobOverride>;
  },
): ForgeJob {
  const bible = loadForgeBible(biblePath);
  const entityId = bible.entity_kind === "character" ? bible.character_id : bible.location_id;
  const defaultInvariants = defaultPreserveInvariantsForGenre(bible.entity_kind, bible.category);

  const targetSlots = collectAllBibleSlots(bible)
    .filter(({ slot }) => slot.status !== "approved")
    .map(({ group, name: slotName, slot }) => {
      const ov = options?.slotOverrides?.[slotName] ?? options?.slotOverrides?.[`#${slot.slot_number}`];
      const tier = ov?.qualityTier ?? slot.quality_tier ?? defaultQualityTierForSlot(bible.entity_kind, slotName);
      const preserveInvariants = ov?.preserveInvariants ?? slot.preserve_invariants ?? defaultInvariants;
      const promptAdjustment = ov?.promptAdjustment ?? slot.prompt_adjustment;
      const detailTrigger = ov?.detailTrigger ?? slot.detail_trigger;
      const detailReason = ov?.detailReason ?? slot.detail_reason;
      const numSteps = ov?.numInferenceSteps ?? (tier === "ultra_detail" ? ULTRA_DETAIL_DEFAULT_STEPS : undefined);
      return {
        slot_number: slot.slot_number,
        slot_name: slotName,
        ...(slot.slot_kind ? { slot_kind: slot.slot_kind } : {}),
        slot_group: group,
        ...(slot.framing_mode ? { framing_mode: slot.framing_mode } : {}),
        prompt_hint: slot.prompt_hint,
        ...(promptAdjustment ? { prompt_adjustment: promptAdjustment } : {}),
        preserve_invariants: preserveInvariants,
        quality_tier: tier,
        ...(detailTrigger ? { detail_trigger: detailTrigger } : {}),
        ...(detailReason ? { detail_reason: detailReason } : {}),
        ...(numSteps !== undefined ? { num_inference_steps: numSteps } : {}),
        ...(slot.seed !== null ? { seed: slot.seed } : {}),
      };
    });

  const editPair = resolveEditModelPair(options?.editEngine);

  const job = ForgeJobSchema.parse({
    schema_version: "1.0.0",
    job_id: options?.jobId ?? `forge_${entityId}_init`,
    category: bible.category,
    entity_kind: bible.entity_kind,
    entity_id: entityId,
    series_id: bible.series_id,
    style_prompt: bible.style_prompt,
    master_model: APPROVED_FORGE_MASTER_MODEL,
    master_repo_id: APPROVED_FORGE_MASTER_REPO_ID,
    ...editPair,
    edit_gguf_filename: APPROVED_FORGE_EDIT_GGUF_FILENAME,
    edit_base_pipeline_repo_id: APPROVED_FORGE_EDIT_BASE_PIPELINE_REPO_ID,
    lightning_repo_id: APPROVED_FORGE_LIGHTNING_REPO_ID,
    rembg_model: options?.rembgModel ?? DEFAULT_REMBG_MODEL,
    master_seed: bible.master_seed,
    master_image_path: bible.master_image_path,
    canvas_width: bible.canvas_width,
    canvas_height: bible.canvas_height,
    is_surgical_regen: false,
    allow_ultra_detail_cap_override: options?.allowUltraDetailCapOverride === true,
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
 * as `"needs_regen"`, leaves `"approved"` slots untouched, auto-escalates rejected
 * Checkpoint 2 slots to `quality_tier: "ultra_detail"` (`checkpoint2_regen_escalation`)
 * by default (overridable if user explicitly requests `"standard"` or `"high"`), and
 * emits a targeted `forge_job.json`.
 */
export function createSurgicalRegenJob(
  biblePath: string,
  slotOverrides: Record<string, string | ForgeSlotJobOverride>,
  options?: {
    jobId?: string;
    outputPath?: string;
    rembgModel?: ApprovedRembgModel;
    editEngine?: "qwen_gguf" | "flux2_klein_4b";
    defaultQualityTier?: ForgeQualityTier;
  },
): { job: ForgeJob; updatedBible: ForgeBible } {
  const entries = Object.entries(slotOverrides);
  if (entries.length === 0) {
    throw new Error("createSurgicalRegenJob requires at least one slot override");
  }

  const bible = loadForgeBible(biblePath);
  const entityId = bible.entity_kind === "character" ? bible.character_id : bible.location_id;
  const defaultInvariants = defaultPreserveInvariantsForGenre(bible.entity_kind, bible.category);

  const targetSlots = entries.map(([selector, rawOverride]) => {
    const { group, name: slotName, slot } = resolveBibleSlot(bible, selector);
    const ov: ForgeSlotJobOverride =
      typeof rawOverride === "string" ? { promptAdjustment: rawOverride } : rawOverride;
    const adjustment = ov.promptAdjustment ?? slot.prompt_adjustment ?? "refine detail";
    const preserveInvariants =
      ov.preserveInvariants ?? slot.preserve_invariants ?? defaultInvariants;
    const qualityTier: ForgeQualityTier =
      ov.qualityTier ?? options?.defaultQualityTier ?? "ultra_detail";
    const isUltra = qualityTier === "ultra_detail";
    const detailTrigger: UltraDetailTrigger | undefined = isUltra
      ? (ov.detailTrigger ?? "checkpoint2_regen_escalation")
      : undefined;
    const detailReason: string | undefined = isUltra
      ? (ov.detailReason ?? `Checkpoint 2 surgical regen escalation for slot "${slotName}": ${adjustment}`)
      : undefined;
    const numSteps =
      ov.numInferenceSteps ?? (isUltra ? ULTRA_DETAIL_DEFAULT_STEPS : undefined);

    slot.status = "needs_regen";
    slot.prompt_adjustment = adjustment;
    slot.preserve_invariants = preserveInvariants;
    slot.quality_tier = qualityTier;
    if (detailTrigger) slot.detail_trigger = detailTrigger;
    else delete slot.detail_trigger;
    if (detailReason) slot.detail_reason = detailReason;
    else delete slot.detail_reason;

    return {
      slot_number: slot.slot_number,
      slot_name: slotName,
      ...(slot.slot_kind ? { slot_kind: slot.slot_kind } : {}),
      slot_group: group,
      ...(slot.framing_mode ? { framing_mode: slot.framing_mode } : {}),
      prompt_hint: slot.prompt_hint,
      prompt_adjustment: adjustment,
      preserve_invariants: preserveInvariants,
      quality_tier: qualityTier,
      ...(detailTrigger ? { detail_trigger: detailTrigger } : {}),
      ...(detailReason ? { detail_reason: detailReason } : {}),
      ...(numSteps !== undefined ? { num_inference_steps: numSteps } : {}),
    };
  });

  targetSlots.sort((a, b) => a.slot_number - b.slot_number);
  saveForgeBible(biblePath, bible);

  const editPair = resolveEditModelPair(options?.editEngine);

  const job = ForgeJobSchema.parse({
    schema_version: "1.0.0",
    job_id: options?.jobId ?? `forge_${entityId}_regen_${Date.now()}`,
    category: bible.category,
    entity_kind: bible.entity_kind,
    entity_id: entityId,
    series_id: bible.series_id,
    style_prompt: bible.style_prompt,
    master_model: APPROVED_FORGE_MASTER_MODEL,
    master_repo_id: APPROVED_FORGE_MASTER_REPO_ID,
    ...editPair,
    edit_gguf_filename: APPROVED_FORGE_EDIT_GGUF_FILENAME,
    edit_base_pipeline_repo_id: APPROVED_FORGE_EDIT_BASE_PIPELINE_REPO_ID,
    lightning_repo_id: APPROVED_FORGE_LIGHTNING_REPO_ID,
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
