import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { findWorkspaceRoot, formatZodIssues } from "./loader.js";
import {
  CategoryConfigSchema,
  CategoryIdSchema,
  LanguageCodeSchema,
  StudioConfigSchema,
  StylePackSchema,
  type CategoryConfig,
  type LanguageCode,
  type StudioConfig,
} from "./schema.js";

export interface ScaffoldCategoryOptions {
  categoryId: string;
  displayName?: string;
  stylePack?: string;
  activeLanguage?: LanguageCode;
  workspaceRoot?: string;
  dryRun?: boolean;
}

export interface ScaffoldCategoryResult {
  categoryId: string;
  displayName: string;
  stylePack: string;
  activeLanguage: LanguageCode;
  dryRun: boolean;
  categoryConfig: CategoryConfig;
  configPath: string;
  rulePath: string;
  stylePackPath: string;
  ruleContent: string;
  stylePackContent: string;
  createdStylePack: boolean;
  createdRule: boolean;
}

function toTitleCase(slug: string): string {
  return slug
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function toCamelCase(slug: string): string {
  const parts = slug.split(/[_-]+/).filter(Boolean);
  const raw = parts
    .map((part, idx) =>
      idx === 0 ? part.toLowerCase() : part.charAt(0).toUpperCase() + part.slice(1).toLowerCase(),
    )
    .join("");
  return /^[0-9]/.test(raw) ? `pack${raw}` : raw;
}

function buildRuleMarkdown(categoryId: string, displayName: string, stylePack: string): string {
  return `---
trigger: model_decision
description: Apply ONLY when working on the ${categoryId} category (${stylePack} style pack) for scripting, visuals, pacing, thumbnails, or episode/Short review. Do NOT load for unrelated categories.
---

# ${displayName} Quality Bar (\`${stylePack}\`)

**Scope:** \`${categoryId}\` ONLY. Read \`brand_profile\`, \`active_language\`, caption burn-in flags, and \`voice_routing\` from \`studio_config.json\`.

## Target Outcomes
- **Cohesive Visual Craft:** Deliver intentional, human-directed 2D animation distinct to **${displayName}** at \`24 fps\` master / \`12 fps\` character cadence with continuous visual life and \`>= 3–5\` purposeful framing shifts/min.
- **Kinetic Storytelling & Shorts:** Open with an immediate \`0–2s\` hook, escalate across acts/chapters with natural 1s mid-roll breathers, and cut \`2–4\` standalone full-bleed \`9:16\` Shorts (\`45–58s\` default, up to \`120s\` / \`2:00\` max, \`<= 3.5s\` visual beat refresh) plus clamped \`3–5\` word thumbnails with real hero art.
- **Audio, Subtitles & Commercial Safety:** Master to \`-14 LUFS\`, default to zero burned-in dialogue captions (\`burn_captions_*: false\`, exporting script-locked master + per-Short rebased \`.srt\`), run Clean-Export scrubbing + \`npm run verify:exports\`, and ship a validated \`licenses.json\` using only the 9 allowlisted commercial licenses.

## Hard Never-Dos
- **NEVER** ship solid-color background voids, empty thumbnail frames, overflowing thumbnail text, or static holds past \`5.0s\` (\`16:9\`) or \`3.5s\` (\`9:16\`).
- **NEVER** bypass Checkpoint 1/2/3 visual QA contact-sheet review, \`verify:exports\`, use banned models, or load unrelated genre rules/skills.
`;
}

function buildStylePackStub(
  categoryId: string,
  displayName: string,
  stylePack: string,
  varBase: string,
): string {
  const componentName = `${varBase.charAt(0).toUpperCase() + varBase.slice(1)}ShotView`;
  const headingText = `${displayName} (${stylePack})`;
  const registryDisplayName = `${displayName} (${categoryId})`;
  return `import { AbsoluteFill } from "remotion";
import { registerStylePack, type StylePackDefinition, type StylePackRendererProps } from "./registry.js";

function ${componentName}({
  shot,
  brand,
  layout,
}: StylePackRendererProps) {
  return (
    <AbsoluteFill
      style={{
        backgroundColor: brand.background,
        color: brand.text,
        fontFamily: brand.font_family,
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <div
        style={{
          border: \`4px solid \${brand.accent}\`,
          borderRadius: 16,
          padding: "24px 36px",
          backgroundColor: brand.primary,
          color: brand.text,
          maxWidth: layout.canvasWidth * 0.8,
          textAlign: "center",
        }}
      >
        <div style={{ fontSize: 32, fontWeight: 700 }}>{${JSON.stringify(headingText)}}</div>
        <div style={{ fontSize: 20, opacity: 0.85, marginTop: 8 }}>
          Shot {shot.shot_id} · {shot.camera.shot_type} · {shot.location_id} ({shot.location_variant})
        </div>
      </div>
    </AbsoluteFill>
  );
}

export const ${varBase}StylePack: StylePackDefinition = {
  id: ${JSON.stringify(stylePack)},
  displayName: ${JSON.stringify(registryDisplayName)},
  renderShot: (props) => <${componentName} {...props} />,
};

registerStylePack(${varBase}StylePack);
`;
}

export function scaffoldNewCategory(options: ScaffoldCategoryOptions): ScaffoldCategoryResult {
  const catParsed = CategoryIdSchema.safeParse(options.categoryId);
  if (!catParsed.success) {
    throw new Error(
      `Invalid category ID "${options.categoryId}": ${catParsed.error.issues[0]?.message ?? "must be lowercase snake_case"}`,
    );
  }
  const categoryId = catParsed.data;

  const stylePackRaw = options.stylePack ?? `${categoryId}_style`;
  const styleParsed = StylePackSchema.safeParse(stylePackRaw);
  if (!styleParsed.success) {
    throw new Error(
      `Invalid style_pack "${stylePackRaw}": ${styleParsed.error.issues[0]?.message ?? "must be lowercase snake_case"}`,
    );
  }
  const stylePack = styleParsed.data;

  const langParsed = LanguageCodeSchema.safeParse(options.activeLanguage ?? "en");
  if (!langParsed.success) {
    throw new Error(
      `Invalid active_language "${String(options.activeLanguage)}". Allowed: en, hi, hinglish`,
    );
  }
  const activeLanguage = langParsed.data;
  const displayName = options.displayName?.trim() || toTitleCase(categoryId);
  const dryRun = options.dryRun === true;

  const workspaceRoot = resolve(options.workspaceRoot ?? findWorkspaceRoot());
  const configPath = join(workspaceRoot, "studio_config.json");
  if (!existsSync(configPath)) {
    throw new Error(`Could not find studio_config.json at ${configPath}`);
  }

  const rawConfig = JSON.parse(readFileSync(configPath, "utf8")) as StudioConfig;
  const parsedCurrent = StudioConfigSchema.safeParse(rawConfig);
  if (!parsedCurrent.success) {
    throw new Error(
      `Existing studio_config.json is invalid:\n${formatZodIssues(parsedCurrent.error.issues)}`,
    );
  }

  if (Object.hasOwn(parsedCurrent.data.categories, categoryId)) {
    throw new Error(`Category "${categoryId}" already exists in studio_config.json.`);
  }

  const categoryConfig = CategoryConfigSchema.parse({
    display_name: displayName,
    brand_profile: {
      channel_name: "",
      handle: "",
      logo_path: "",
      watermark: {
        path: `assets/shared/${categoryId}/watermark.png`,
        position: "top_left",
        opacity: 0.3,
      },
      watermark_opacity: 0.3,
      burn_watermark_16x9: false,
      burn_watermark_9x16: true,
      burn_captions_16x9: false,
      burn_captions_9x16: false,
      intro_style: "cold_open_then_sting",
      intro_sting_duration_sec: 2,
      cold_open_default_sec: 8,
      mid_video_cta: "none",
      outro_end_screen_sec: 10,
      intro_sting_path: `assets/shared/${categoryId}/intro_sting.wav`,
      outro_sting_path: `assets/shared/${categoryId}/outro_sting.wav`,
      font_family: "Cinzel",
      color_palette: {
        primary: "#1E222A",
        secondary: "#4A5568",
        accent: "#E05A47",
        background: "#111318",
        text: "#F4F6F8",
      },
    },
    style_pack: stylePack,
    lip_sync_mode: "rhubarb_mouth_flaps",
    active_language: activeLanguage,
    language_presets: {
      en: {
        burn_captions_16x9: false,
        burn_captions_9x16: false,
        export_srt: true,
      },
      hi: {
        burn_captions_16x9: false,
        burn_captions_9x16: false,
        export_srt: true,
      },
      hinglish: {
        burn_captions_16x9: false,
        burn_captions_9x16: false,
        export_srt: true,
      },
    },
    format_presets: {
      structure: "standalone_or_episodic",
      long_form: {
        aspect_ratio: "16:9",
        min_duration_minutes: 9,
        max_duration_minutes: 15,
        auto_recap_previously_on: false,
        cliffhanger_endings: false,
      },
      shorts: {
        aspect_ratio: "9:16",
        min_count_per_episode: 2,
        max_count_per_episode: 4,
        min_duration_seconds: 30,
        max_duration_seconds: 120,
      },
    },
  });

  const nextConfig: StudioConfig = {
    ...parsedCurrent.data,
    categories: {
      ...parsedCurrent.data.categories,
      [categoryId]: categoryConfig,
    },
  };

  // Validate full updated config before touching disk
  const validatedNext = StudioConfigSchema.safeParse(nextConfig);
  if (!validatedNext.success) {
    throw new Error(
      `Generated studio_config.json failed validation:\n${formatZodIssues(validatedNext.error.issues)}`,
    );
  }

  const ruleFilename = `${categoryId.replace(/_/g, "-")}-quality-bar.md`;
  const rulePath = join(workspaceRoot, ".agents", "rules", ruleFilename);
  const varBase = toCamelCase(stylePack);
  const stylePackPath = join(workspaceRoot, "packages", "renderer", "src", "styles", `${varBase}.tsx`);
  const ruleContent = buildRuleMarkdown(categoryId, displayName, stylePack);
  const stylePackContent = buildStylePackStub(categoryId, displayName, stylePack, varBase);

  const createdRule = !existsSync(rulePath);
  const createdStylePack = !existsSync(stylePackPath);

  if (!dryRun) {
    // 1. Atomic write of studio_config.json
    const tmpConfig = `${configPath}.tmp-${process.pid}-${Date.now()}`;
    writeFileSync(tmpConfig, `${JSON.stringify(validatedNext.data, null, 2)}\n`, "utf8");
    renameSync(tmpConfig, configPath);

    // 2. Write flat rule file if missing
    if (createdRule) {
      mkdirSync(dirname(rulePath), { recursive: true });
      writeFileSync(rulePath, ruleContent, "utf8");
    }

    // 3. Write style pack stub if missing
    if (createdStylePack) {
      mkdirSync(dirname(stylePackPath), { recursive: true });
      writeFileSync(stylePackPath, stylePackContent, "utf8");
    }
  }

  return {
    categoryId,
    displayName,
    stylePack,
    activeLanguage,
    dryRun,
    categoryConfig,
    configPath,
    rulePath,
    stylePackPath,
    ruleContent,
    stylePackContent,
    createdStylePack,
    createdRule,
  };
}
