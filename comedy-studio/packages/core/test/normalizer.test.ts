import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { normalizeCharacterOrPropPng, normalizeWithRetry } from "../src/library/normalizer.js";
import { runPromptBatchWithResume } from "../src/library/prompts-manifest.js";

function makePng(path: string, mode: "valid" | "rgb" | "fake_alpha" | "clipped_top"): void {
  const py = [
    "from PIL import Image, ImageDraw",
    `mode = ${JSON.stringify(mode)}`,
    `path = ${JSON.stringify(path)}`,
    'if mode == "rgb": im = Image.new("RGB", (400, 400), (200, 100, 100))',
    'elif mode == "fake_alpha": im = Image.new("RGBA", (400, 400), (200, 100, 100, 255))',
    'elif mode == "clipped_top":',
    '    im = Image.new("RGBA", (400, 500), (0, 0, 0, 0))',
    '    ImageDraw.Draw(im).rectangle([120, 0, 280, 420], fill=(220, 180, 140, 255))',
    'else:',
    '    im = Image.new("RGBA", (400, 500), (0, 0, 0, 0))',
    '    ImageDraw.Draw(im).rectangle([120, 60, 280, 440], fill=(220, 180, 140, 255))',
    'im.save(path, "PNG")',
  ].join("\n");
  execFileSync("python3", ["-c", py]);
}

test("Alpha-BBox normalizer scales valid RGBA cutout to 1000px height anchored at y=1000", async () => {
  const dir = mkdtempSync(join(tmpdir(), "norm-ok-"));
  try {
    const src = join(dir, "raw.png");
    const out = join(dir, "norm.png");
    makePng(src, "valid");
    const res = await normalizeCharacterOrPropPng(src, out);
    assert.equal(res.ok, true);
    assert.equal(res.hasTrueAlpha, true);
    assert.equal(res.needsRetry, false);
    assert.equal(res.normalizedSize?.height, 1000);
    assert.equal(res.baseAnchorY, 1000);
    assert.equal(res.normalizedBbox?.bottom, 999);
    assert.deepEqual(res.clippedBorders, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Alpha-BBox normalizer rejects flat RGB, fake alpha, and clipped borders", async () => {
  const dir = mkdtempSync(join(tmpdir(), "norm-fail-"));
  try {
    for (const kind of ["rgb", "fake_alpha", "clipped_top"] as const) {
      const p = join(dir, `${kind}.png`);
      makePng(p, kind);
      const res = await normalizeCharacterOrPropPng(p, join(dir, `${kind}_out.png`));
      assert.equal(res.ok, false, `Expected ${kind} to fail`);
      assert.equal(res.needsRetry, true, `Expected ${kind} to set needsRetry`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("normalizeWithRetry recovers automatically when regenerateFn returns clean cutout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "norm-retry-"));
  try {
    const bad = join(dir, "bad.png");
    const good = join(dir, "good.png");
    const out = join(dir, "final.png");
    makePng(bad, "clipped_top");
    makePng(good, "valid");
    let calls = 0;
    const { result, attempts, succeeded } = await normalizeWithRetry({
      inputPath: bad,
      outputPath: out,
      maxRetries: 2,
      regenerateFn: async () => { calls += 1; return good; },
    });
    assert.equal(succeeded, true);
    assert.equal(calls, 1);
    assert.equal(attempts, 2);
    assert.equal(result.baseAnchorY, 1000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Nano Banana 3 prompts manifest caps concurrency at 3 and fails fast on 429", async () => {
  const dir = mkdtempSync(join(tmpdir(), "prompts-429-"));
  try {
    const manifestPath = join(dir, "prompts.json");
    const now = new Date().toISOString();
    const res = await runPromptBatchWithResume({
      manifestPath,
      concurrency: 10,
      manifest: {
        schema_version: "3.0.0",
        episode_id: "ep01",
        engine: "nano_banana_3",
        max_concurrent_calls: 3,
        created_at: now,
        updated_at: now,
        items: [
          { item_id: "p1", kind: "hero_character", prompt: "hero", output_path: "p1.png", status: "pending", attempts: 0 },
          { item_id: "p2", kind: "key_prop", prompt: "prop", output_path: "p2.png", status: "pending", attempts: 0 },
          { item_id: "p3", kind: "key_prop", prompt: "prop2", output_path: "p3.png", status: "pending", attempts: 0 },
          { item_id: "p4", kind: "key_prop", prompt: "prop3", output_path: "p4.png", status: "pending", attempts: 0 },
        ],
      },
      generatorFn: async (item) => {
        if (item.item_id === "p2") throw new Error("HTTP 429 Too Many Requests");
      },
    });
    assert.equal(res.abortedDueTo429, true);
    assert.equal(res.manifest.items.find((i) => i.item_id === "p2")?.status, "failed_429");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
