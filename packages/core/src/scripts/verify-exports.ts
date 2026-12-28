import { verifyExports } from "../hygiene/verify-exports.js";

const target = process.argv[2];
if (!target) {
  console.error("Usage: npm run verify:exports -- <file-or-dir>");
  process.exit(1);
}

const result = await verifyExports(target);

if (!result.passed) {
  console.error(
    `[FAIL] verify:exports rejected ${target} (${result.findings.length} leak(s) across ${result.failedFiles.length}/${result.scannedFiles.length} file(s)):`,
  );
  for (const f of result.findings) {
    console.error(`  - [${f.layer}] ${f.file}: ${f.detail}`);
  }
  process.exit(1);
}

console.log(
  `[PASS] verify:exports approved ${target} (${result.scannedFiles.length} file(s) scanned, 0 leaks detected).`,
);
