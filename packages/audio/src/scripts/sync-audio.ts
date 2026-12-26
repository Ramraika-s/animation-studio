import { syncAudioLibrary } from "../library/sync.js";

const result = await syncAudioLibrary();
console.log(
  `Audio library synced: ${result.libraryPath}\n` +
    `  Added:   ${result.added}\n` +
    `  Updated: ${result.updated}\n` +
    `  Skipped: ${result.skipped}\n` +
    `  Removed: ${result.removed}\n` +
    `  Total:   ${result.library.tracks.length}`,
);
