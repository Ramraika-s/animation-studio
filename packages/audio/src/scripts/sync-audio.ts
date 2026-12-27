import { AudioLibraryLicenseSchema } from "../library/schema.js";
import { syncAudioLibrary } from "../library/sync.js";

const args = process.argv.slice(2);
let defaultLicenseRaw: string | undefined;
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "--default-license" && args[i + 1]) {
    defaultLicenseRaw = args[i + 1];
    i += 1;
  } else if (args[i]?.startsWith("--default-license=")) {
    defaultLicenseRaw = args[i]!.slice("--default-license=".length);
  }
}

const defaultLicense = defaultLicenseRaw
  ? AudioLibraryLicenseSchema.parse(defaultLicenseRaw)
  : undefined;

const result = await syncAudioLibrary(defaultLicense ? { defaultLicense } : undefined);
console.log(
  `Audio library synced: ${result.libraryPath}\n` +
    `  Added:   ${result.added}\n` +
    `  Updated: ${result.updated}\n` +
    `  Skipped: ${result.skipped}\n` +
    `  Removed: ${result.removed}\n` +
    `  Total:   ${result.library.tracks.length}`,
);
