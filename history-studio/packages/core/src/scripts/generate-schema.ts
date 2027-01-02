import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { findWorkspaceRoot, generateStudioConfigJsonSchema } from "../index.js";

const workspaceRoot = findWorkspaceRoot();
const outputPath = join(workspaceRoot, "studio_config.schema.json");
const schema = generateStudioConfigJsonSchema();
const serialized = `${JSON.stringify(schema, null, 2)}\n`;

writeFileSync(outputPath, serialized, "utf8");
console.log(
  `Generated ${outputPath} (${Buffer.byteLength(serialized, "utf8")} bytes)`,
);
