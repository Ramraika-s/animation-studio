import { z } from "zod";
import { formatZodIssues } from "../config/loader.js";
import {
  AllowedCommercialLicenseSchema,
  EpisodeLicenseManifestSchema,
  type AllowedCommercialLicense,
  type EpisodeLicenseManifest,
  type EpisodeLicenseManifestInput,
} from "./schema.js";

export function isCommercialSafeLicense(value: string): value is AllowedCommercialLicense {
  return AllowedCommercialLicenseSchema.safeParse(value).success;
}

export function validateEpisodeLicenseManifest(input: unknown): EpisodeLicenseManifest {
  const result = EpisodeLicenseManifestSchema.safeParse(input);
  if (!result.success) {
    throw new Error(
      `Invalid episode license manifest:\n${formatZodIssues(result.error.issues)}`,
    );
  }
  return result.data;
}

export function createEpisodeLicenseManifest(
  input: Omit<EpisodeLicenseManifestInput, "schema_version" | "commercial_safe" | "generated_at"> & {
    generated_at?: string;
  },
): EpisodeLicenseManifest {
  return validateEpisodeLicenseManifest({
    schema_version: "1.0.0",
    commercial_safe: true,
    generated_at: input.generated_at ?? new Date().toISOString(),
    ...input,
  });
}

export function generateLicenseLedgerJsonSchema(): Record<string, unknown> {
  const raw = z.toJSONSchema(EpisodeLicenseManifestSchema, {
    target: "draft-2020-12",
    unrepresentable: "any",
  }) as Record<string, unknown>;

  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "Episode Commercial License Ledger",
    description:
      "Per-episode licenses.json manifest enforcing strictly commercial-safe licenses and excluding banned models.",
    ...raw,
  };
}
