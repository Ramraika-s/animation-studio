import { searchLibraryAssets } from "../library/manager.js";
import type { LibraryApprovalStatus, LibraryAssetType } from "../library/schema.js";

const args = process.argv.slice(2);
const readFlag = (name: string): string | undefined => {
  const idx = args.indexOf(name);
  return idx !== -1 && args[idx + 1] && !args[idx + 1]!.startsWith("--") ? args[idx + 1] : undefined;
};

const category = readFlag("--category") ?? "history";
const assetType = readFlag("--type") as LibraryAssetType | undefined;
const worldTag = readFlag("--world-tag");
const era = readFlag("--era");
const tagsRaw = readFlag("--tags");
const tags = tagsRaw ? tagsRaw.split(",").map((t) => t.trim()).filter(Boolean) : undefined;
const approvalStatus = readFlag("--status") as LibraryApprovalStatus | undefined;
const reusableAsCameo = args.includes("--cameo") ? true : undefined;
const query = readFlag("--query");

try {
  const matches = searchLibraryAssets({
    category,
    ...(assetType ? { assetType } : {}),
    ...(worldTag ? { worldTag } : {}),
    ...(era ? { era } : {}),
    ...(tags && tags.length > 0 ? { tags } : {}),
    ...(approvalStatus ? { approvalStatus } : {}),
    ...(reusableAsCameo !== undefined ? { reusableAsCameo } : {}),
    ...(query ? { query } : {}),
  });
  console.log(JSON.stringify({ category, count: matches.length, matches }, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
