import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { CharacterVoiceLock } from "@dark-romance-studio/audio";
import type { FramingMode } from "@dark-romance-studio/core";
import {
  APPROVED_FORGE_DATASET,
  APPROVED_FORGE_GUIDANCE,
  APPROVED_FORGE_MODEL,
  APPROVED_FORGE_REPO_ID,
  APPROVED_FORGE_STEPS,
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
} from "./schema.js";

export function defaultPreserveInvariants(entityKind: "character" | "location"): string {
  return entityKind === "character"
    ? "preserve exact character silhouette, palette, clothing, accessories, and dark-romance-studio art style"
    : "preserve exact environment layout, perspective, lighting mood, and dark-romance-studio art style";
}

export function createCharacterBible(options: {
  characterId: string;
  seriesId: string;
  worldTag?: string;
  name: string;
  stylePrompt: string;
  masterSeed: number;
  voiceLock?: CharacterVoiceLock;
  framingMode?: FramingMode;
  customExpressions?: string[];
  poses?: Record<string, string>;
  outputPath?: string;
}): CharacterBible {
  const inv = defaultPreserveInvariants("character");
  const slotNames = options.customExpressions ?? [...DEFAULT_CHARACTER_EXPRESSION_SLOTS];
  const expressions: Record<string, ForgeSlot> = {};
  let slotNum = 1;
  for (const name of slotNames) {
    expressions[name] = {
      slot_number: slotNum++,
      status: "pending",
      slot_kind: "expression",
      ...(options.framingMode ? { framing_mode: options.framingMode } : {}),
      prompt_hint: `${name} expression`,
      preserve_invariants: inv,
      image_path: null,
      seed: null,
      revision: 0,
    };
  }
  let poses: Record<string, ForgeSlot> | undefined;
  if (options.poses && Object.keys(options.poses).length > 0) {
    poses = {};
    for (const [k, hint] of Object.entries(options.poses)) {
      poses[k] = {
        slot_number: slotNum++,
        status: "pending",
        slot_kind: "pose",
        ...(options.framingMode ? { framing_mode: options.framingMode } : {}),
        prompt_hint: hint,
        preserve_invariants: inv,
        image_path: null,
        seed: null,
        revision: 0,
      };
    }
  }
  const bible = CharacterBibleSchema.parse({
    schema_version: "3.0.0",
    entity_kind: "character",
    category: "dark_romance",
    character_id: options.characterId,
    series_id: options.seriesId,
    ...(options.worldTag ? { world_tag: options.worldTag } : {}),
    name: options.name,
    style_prompt: options.stylePrompt,
    master_seed: options.masterSeed,
    master_image_path: null,
    ...(options.voiceLock ? { voice_lock: options.voiceLock } : {}),
    expressions,
    ...(poses ? { poses } : {}),
    contact_sheet_path: "contact_sheet.png",
    licenses: [],
  });
  if (options.outputPath) saveForgeBible(options.outputPath, bible);
  return bible;
}

export function createLocationBible(options: {
  locationId: string;
  seriesId: string;
  worldTag?: string;
  name: string;
  stylePrompt: string;
  masterSeed: number;
  variants?: string[];
  outputPath?: string;
}): LocationBible {
  const inv = defaultPreserveInvariants("location");
  const variantNames = options.variants ?? [...DEFAULT_LOCATION_VARIANT_SLOTS];
  const variants: Record<string, ForgeSlot> = {};
  variantNames.forEach((name, idx) => {
    variants[name] = {
      slot_number: idx + 1,
      status: "pending",
      framing_mode: "full_bleed_cg",
      prompt_hint: `${name} lighting and atmosphere`,
      preserve_invariants: inv,
      image_path: null,
      seed: null,
      revision: 0,
    };
  });
  const bible = LocationBibleSchema.parse({
    schema_version: "3.0.0",
    entity_kind: "location",
    category: "dark_romance",
    location_id: options.locationId,
    series_id: options.seriesId,
    ...(options.worldTag ? { world_tag: options.worldTag } : {}),
    name: options.name,
    style_prompt: options.stylePrompt,
    master_seed: options.masterSeed,
    master_image_path: null,
    variants,
    contact_sheet_path: "contact_sheet.png",
    licenses: [],
  });
  if (options.outputPath) saveForgeBible(options.outputPath, bible);
  return bible;
}

export function loadForgeBible(path: string): ForgeBible {
  const raw = JSON.parse(readFileSync(resolve(path), "utf8")) as { entity_kind?: string };
  return raw.entity_kind === "location" ? LocationBibleSchema.parse(raw) : CharacterBibleSchema.parse(raw);
}

export function saveForgeBible(path: string, bible: ForgeBible): void {
  const validated = bible.entity_kind === "location" ? LocationBibleSchema.parse(bible) : CharacterBibleSchema.parse(bible);
  const full = resolve(path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
}

export type SlotGroupName = "expressions" | "poses" | "cg_plates" | "variants";

export function collectAllBibleSlots(bible: ForgeBible): Array<{ group: SlotGroupName; name: string; slot: ForgeSlot }> {
  if (bible.entity_kind === "location") {
    return Object.entries(bible.variants).map(([name, slot]) => ({ group: "variants" as const, name, slot }));
  }
  const all: Array<{ group: SlotGroupName; name: string; slot: ForgeSlot }> = [];
  for (const [name, slot] of Object.entries(bible.expressions)) all.push({ group: "expressions", name, slot });
  for (const [name, slot] of Object.entries(bible.poses ?? {})) all.push({ group: "poses", name, slot });
  for (const [name, slot] of Object.entries(bible.cg_plates ?? {})) all.push({ group: "cg_plates", name, slot });
  return all.sort((a, b) => a.slot.slot_number - b.slot.slot_number);
}

export function approveBibleSlots(biblePath: string, selectors: ReadonlyArray<string | number>): ForgeBible {
  const bible = loadForgeBible(biblePath);
  const all = collectAllBibleSlots(bible);
  for (const sel of selectors) {
    const num = typeof sel === "number" ? sel : /^#?\d+$/.test(sel.trim()) ? Number(sel.replace(/^#/, "")) : null;
    const match = num !== null ? all.find((e) => e.slot.slot_number === num) : all.find((e) => e.name === String(sel).trim());
    if (!match) throw new Error(`Unknown slot "${sel}"`);
    match.slot.status = "approved";
  }
  saveForgeBible(biblePath, bible);
  return bible;
}

export function createInitialForgeJob(
  biblePath: string,
  options?: { jobId?: string; outputPath?: string; rembgModel?: ApprovedRembgModel },
): ForgeJob {
  const bible = loadForgeBible(biblePath);
  const entityId = bible.entity_kind === "character" ? bible.character_id : bible.location_id;
  const inv = defaultPreserveInvariants(bible.entity_kind);
  const targetSlots = collectAllBibleSlots(bible)
    .filter(({ slot }) => slot.status !== "approved")
    .map(({ group, name, slot }) => ({
      slot_number: slot.slot_number,
      slot_name: name,
      ...(slot.slot_kind ? { slot_kind: slot.slot_kind } : {}),
      slot_group: group,
      ...(slot.framing_mode ? { framing_mode: slot.framing_mode } : {}),
      prompt_hint: slot.prompt_hint,
      ...(slot.negative_prompt ? { negative_prompt: slot.negative_prompt } : {}),
      preserve_invariants: slot.preserve_invariants ?? inv,
      ...(slot.seed !== null ? { seed: slot.seed } : {}),
    }));
  const job = ForgeJobSchema.parse({
    schema_version: "3.0.0",
    job_id: options?.jobId ?? `forge_${entityId}_init`,
    category: "dark_romance",
    entity_kind: bible.entity_kind,
    entity_id: entityId,
    series_id: bible.series_id,
    style_prompt: bible.style_prompt,
    model: APPROVED_FORGE_MODEL,
    repo_id: APPROVED_FORGE_REPO_ID,
    dataset_ref: APPROVED_FORGE_DATASET,
    num_inference_steps: APPROVED_FORGE_STEPS,
    guidance_scale: APPROVED_FORGE_GUIDANCE,
    rembg_model: options?.rembgModel ?? DEFAULT_REMBG_MODEL,
    master_seed: bible.master_seed,
    canvas_width: bible.canvas_width,
    canvas_height: bible.canvas_height,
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
