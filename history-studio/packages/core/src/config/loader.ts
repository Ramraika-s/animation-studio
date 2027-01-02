import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  ComputeModeSchema,
  LanguageCodeSchema,
  StudioConfigSchema,
  type CategoryConfig,
  type ComputeMode,
  type LanguageCode,
  type LanguagePreset,
  type StudioConfig,
} from "./schema.js";

export const DEFAULT_CONFIG_FILENAME = "studio_config.json";

export interface CategoryConfigOverrides {
  language?: LanguageCode;
  computeMode?: ComputeMode;
  burnCaptions?: boolean;
}

export interface ResolvedCategoryConfig {
  categoryId: string;
  category: CategoryConfig;
  activeLanguage: LanguageCode;
  isLanguageOverride: boolean;
  captionPreset: LanguagePreset;
  computeMode: ComputeMode;
}

export function findWorkspaceRoot(startDir: string = process.cwd()): string {
  let current = resolve(startDir);
  while (true) {
    if (existsSync(join(current, DEFAULT_CONFIG_FILENAME))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      throw new Error(
        `Could not locate ${DEFAULT_CONFIG_FILENAME} in ${resolve(startDir)} or any ancestor directory.`,
      );
    }
    current = parent;
  }
}

export function formatZodIssues(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): string {
  return issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.map(String).join(".") : "<root>";
      return `  - ${path}: ${issue.message}`;
    })
    .join("\n");
}

export function loadStudioConfig(configPath?: string): StudioConfig {
  const resolvedPath = configPath
    ? resolve(configPath)
    : join(findWorkspaceRoot(), DEFAULT_CONFIG_FILENAME);

  const rawText = readFileSync(resolvedPath, "utf8");
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (error) {
    throw new Error(
      `Failed to parse JSON in ${resolvedPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const result = StudioConfigSchema.safeParse(parsedJson);
  if (!result.success) {
    throw new Error(
      `Invalid studio config at ${resolvedPath}:\n${formatZodIssues(result.error.issues)}`,
    );
  }

  return result.data;
}

export function resolveCategoryConfig(
  config: StudioConfig,
  categoryId: string,
  overrides?: CategoryConfigOverrides,
): ResolvedCategoryConfig {
  if (!Object.hasOwn(config.categories, categoryId)) {
    const known = Object.keys(config.categories).join(", ");
    throw new Error(`Unknown category "${categoryId}". Configured categories: ${known}`);
  }
  const category = (config.categories as Record<string, CategoryConfig>)[categoryId]!;

  let activeLanguage: LanguageCode = category.active_language;
  if (overrides?.language !== undefined) {
    const langResult = LanguageCodeSchema.safeParse(overrides.language);
    if (!langResult.success) {
      throw new Error(
        `Invalid language override "${String(overrides.language)}". Allowed languages: ${LanguageCodeSchema.options.join(", ")}`,
      );
    }
    activeLanguage = langResult.data;
  }

  let computeMode: ComputeMode = config.global.compute_mode;
  if (overrides?.computeMode !== undefined) {
    const computeResult = ComputeModeSchema.safeParse(overrides.computeMode);
    if (!computeResult.success) {
      throw new Error(
        `Invalid compute mode override "${String(overrides.computeMode)}". Allowed modes: ${ComputeModeSchema.options.join(", ")}`,
      );
    }
    computeMode = computeResult.data;
  }

  const rawPreset = category.language_presets[activeLanguage];
  const clonedCategory = structuredClone(category);
  const captionPreset: LanguagePreset =
    overrides?.burnCaptions !== undefined
      ? {
          burn_captions_16x9: overrides.burnCaptions,
          burn_captions_9x16: overrides.burnCaptions,
          export_srt: rawPreset.export_srt,
        }
      : {
          burn_captions_16x9:
            rawPreset.burn_captions_16x9 && category.brand_profile.burn_captions_16x9,
          burn_captions_9x16:
            rawPreset.burn_captions_9x16 && category.brand_profile.burn_captions_9x16,
          export_srt: rawPreset.export_srt,
        };

  if (overrides?.burnCaptions !== undefined) {
    clonedCategory.brand_profile.burn_captions_16x9 = overrides.burnCaptions;
    clonedCategory.brand_profile.burn_captions_9x16 = overrides.burnCaptions;
  }

  return {
    categoryId,
    category: clonedCategory,
    activeLanguage,
    isLanguageOverride: activeLanguage !== category.active_language,
    captionPreset,
    computeMode,
  };
}
