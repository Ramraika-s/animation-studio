import { scaffoldNewCategory } from "../config/scaffolder.js";
import type { LanguageCode } from "../config/schema.js";

function parseArgs(argv: string[]): {
  categoryId: string;
  stylePack?: string;
  activeLanguage?: LanguageCode;
  displayName?: string;
  dryRun: boolean;
} {
  let categoryId = "";
  let stylePack: string | undefined;
  let activeLanguage: LanguageCode | undefined;
  let displayName: string | undefined;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--style" && argv[i + 1] && !argv[i + 1]!.startsWith("-")) {
      stylePack = argv[++i]!;
    } else if (arg === "--lang" && argv[i + 1] && !argv[i + 1]!.startsWith("-")) {
      activeLanguage = argv[++i] as LanguageCode;
    } else if (arg === "--name" && argv[i + 1] && !argv[i + 1]!.startsWith("-")) {
      displayName = argv[++i]!;
    } else if (!arg.startsWith("-") && !categoryId) {
      categoryId = arg;
    } else {
      throw new Error(`Unknown or incomplete flag: "${arg}"`);
    }
  }

  if (!categoryId) {
    throw new Error(
      "Usage: npm run add:category -- <category_id> [--style <style_pack>] [--lang en|hi|hinglish] [--name \"Display Name\"] [--dry-run]",
    );
  }

  return { categoryId, stylePack, activeLanguage, displayName, dryRun };
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  const result = scaffoldNewCategory(args);
  const mode = result.dryRun ? "DRY-RUN" : "CREATED";
  console.log(`[add:category] ${mode} category "${result.categoryId}" (${result.displayName})`);
  console.log(`  style_pack:      ${result.stylePack}`);
  console.log(`  active_language: ${result.activeLanguage}`);
  console.log(`  config:          ${result.configPath}`);
  console.log(`  rule:            ${result.rulePath}${result.createdRule ? "" : " (already exists, kept)"}`);
  console.log(
    `  style pack stub: ${result.stylePackPath}${result.createdStylePack ? "" : " (already exists, kept)"}`,
  );
  if (!result.dryRun) {
    console.log(
      `Next: register "${result.stylePack}" in packages/renderer/src/styles/index.ts, then run npm run generate:schema && npm run verify:config`,
    );
  }
}

try {
  main();
} catch (error) {
  console.error(`[add:category] FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
