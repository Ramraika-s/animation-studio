import { runStudioDoctor } from "../doctor/doctor.js";

function main(): void {
  const args = new Set(process.argv.slice(2));
  const ensureBrowser = args.has("--ensure-browser");
  const jsonOutput = args.has("--json");

  const report = runStudioDoctor({ ensureBrowser });

  if (jsonOutput) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Animation Studio Doctor — ${report.workspace_root}\n`);
    for (const check of report.checks) {
      const badge = `[${check.status}]`;
      console.log(`${badge.padEnd(6)} (${check.section}) ${check.summary}`);
      if (check.hint) {
        console.log(`       -> ${check.hint}`);
      }
    }
    console.log(
      `\nSummary: ${report.pass_count} PASS, ${report.warn_count} WARN, ${report.fail_count} FAIL`,
    );
  }

  if (!report.ok) {
    process.exit(1);
  }
}

try {
  main();
} catch (error) {
  console.error(`[doctor] FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
