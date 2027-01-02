import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadStudioConfig } from "@dark-romance-studio/core";
import { KaggleQueueStallError, buildKaggleAuthHeader, buildKernelMetadata, runKaggleJob } from "../src/kaggle/index.js";
import { KaggleQuotaGatekeeper } from "../src/quota/guard.js";

test("10-minute Kaggle queue stall watchdog cancels stalled kernel and submits a fresh run", async () => {
  const dir = mkdtempSync(join(tmpdir(), "k-watchdog-"));
  try {
    const cfg = loadStudioConfig();
    const gk = new KaggleQuotaGatekeeper({ statePath: join(dir, "quota.json") });
    let fakeNow = 0;
    let pushes = 0;
    const cancels: string[] = [];
    const statuses = [
      "KernelWorkerStatus.QUEUED",
      "KernelWorkerStatus.QUEUED",
      "KernelWorkerStatus.QUEUED",
      "KernelWorkerStatus.RUNNING",
      "KernelWorkerStatus.COMPLETE",
    ];
    let pollIdx = 0;
    const res = await runKaggleJob({
      config: cfg,
      gatekeeper: gk,
      projectedGpuSeconds: 600,
      kernelDir: dir,
      kernelSlug: "shivamramraika/test-job",
      outputDir: join(dir, "out"),
      queueStallTimeoutMs: 600_000,
      maxStallRestarts: 2,
      pollIntervalMs: 350_000,
      nowFn: () => fakeNow,
      sleepFn: async (ms) => { fakeNow += ms; },
      cancelKernelFn: async (slug) => { cancels.push(slug); },
      logFn: () => {},
      execFileFn: async (_bin, args) => {
        if (args[0] === "kernels" && args[1] === "push") { pushes += 1; return { stdout: "pushed", stderr: "" }; }
        if (args[0] === "kernels" && args[1] === "status") return { stdout: statuses[Math.min(pollIdx++, statuses.length - 1)]!, stderr: "" };
        return { stdout: "downloaded", stderr: "" };
      },
    });
    assert.equal(res.pushed, true);
    if (res.pushed) {
      assert.equal(res.stallRestarts, 1);
      assert.equal(pushes, 2);
      assert.deepEqual(cancels, ["shivamramraika/test-job"]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Kaggle queue stall watchdog throws KaggleQueueStallError when maxStallRestarts exceeded", async () => {
  const dir = mkdtempSync(join(tmpdir(), "k-stall-err-"));
  try {
    const cfg = loadStudioConfig();
    const gk = new KaggleQuotaGatekeeper({ statePath: join(dir, "quota.json") });
    let fakeNow = 0;
    await assert.rejects(
      () =>
        runKaggleJob({
          config: cfg,
          gatekeeper: gk,
          projectedGpuSeconds: 600,
          kernelDir: dir,
          kernelSlug: "shivamramraika/stuck-job",
          outputDir: join(dir, "out"),
          queueStallTimeoutMs: 600_000,
          maxStallRestarts: 1,
          pollIntervalMs: 700_000,
          nowFn: () => fakeNow,
          sleepFn: async (ms) => { fakeNow += ms; },
          cancelKernelFn: async () => {},
          logFn: () => {},
          execFileFn: async (_bin, args) => ({ stdout: args[1] === "status" ? "KernelWorkerStatus.QUEUED" : "ok", stderr: "" }),
        }),
      KaggleQueueStallError,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("80% weekly Kaggle quota guard still blocks push and KAGGLE_API_TOKEN header works", async () => {
  const dir = mkdtempSync(join(tmpdir(), "k-quota-"));
  try {
    const cfg = loadStudioConfig();
    const gk = new KaggleQuotaGatekeeper({ statePath: join(dir, "quota.json") });
    gk.recordUsage({ job_id: "prior", kind: "tts", gpu_seconds: 25 * 3600 });
    const res = await runKaggleJob({
      config: cfg,
      gatekeeper: gk,
      projectedGpuSeconds: 60,
      kernelDir: dir,
      kernelSlug: "shivamramraika/blocked-job",
      outputDir: join(dir, "out"),
      execFileFn: async () => { throw new Error("Should not invoke Kaggle CLI"); },
    });
    assert.equal(res.pushed, false);
    assert.equal(res.quotaGate.status, "QUOTA_EXCEEDED_STOPPED");
    assert.equal(buildKaggleAuthHeader({ env: { KAGGLE_API_TOKEN: "KGAT_demo_token" }, homeDir: dir }), "Bearer KGAT_demo_token");
    const meta = buildKernelMetadata({ kernelSlug: "shivamramraika/demo-forge", title: "Demo Forge", codeFile: "worker.py", weightDatasets: ["shivamramraika/animagine-xl-4-weights"] });
    assert.ok(meta.dataset_sources.includes("shivamramraika/animagine-xl-4-weights"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
