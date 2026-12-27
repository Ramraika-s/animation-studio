import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadStudioConfig } from "@animation-studio/core";
import {
  KaggleQuotaGatekeeper,
  getUtcWeekStartIso,
  promptUserOnQuotaExceeded,
} from "../src/index.js";

describe("Kaggle 80% weekly GPU quota gatekeeper", () => {
  const config = loadStudioConfig(); // limit = 30h = 108000s, guard = 80% (86400s)

  it("allows jobs strictly below 80% and blocks at/above 80% (exact boundary current & projected)", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-quota-"));
    try {
      const statePath = join(dir, "kaggle_quota.json");
      const gatekeeper = new KaggleQuotaGatekeeper({ statePath });

      // Initial 0% + 1h projected -> allowed
      const ok = gatekeeper.evaluateBeforePush(config, 3600);
      assert.equal(ok.allowed, true);
      assert.equal(ok.status, "ALLOWED");
      assert.equal(ok.action, "proceed_kaggle");

      // Record 23h (76.67%) -> projected +1h = EXACTLY 80.0% must block!
      gatekeeper.recordUsage({ job_id: "job_a", kind: "tts", gpu_seconds: 23 * 3600 });
      const blockedProjectedExact = gatekeeper.evaluateBeforePush(config, 3600);
      assert.equal(blockedProjectedExact.allowed, false);
      assert.equal(blockedProjectedExact.projectedPercent, 80);
      assert.equal(blockedProjectedExact.status, "QUOTA_EXCEEDED_USER_CHOICE_REQUIRED");
      assert.equal(blockedProjectedExact.action, "prompt_user");
      assert.deepEqual(blockedProjectedExact.choices, ["colab_fallback", "local"]);

      // Current usage = EXACTLY 80.0% (24h) must block with zero silent auto-fallback
      gatekeeper.recordUsage({ job_id: "job_b", kind: "forge", gpu_seconds: 3600 });
      const blockedCurrentExact = gatekeeper.evaluateBeforePush(config, 0);
      assert.equal(blockedCurrentExact.allowed, false);
      assert.equal(blockedCurrentExact.currentPercent, 80);
      assert.equal(blockedCurrentExact.status, "QUOTA_EXCEEDED_USER_CHOICE_REQUIRED");

      // Reject negative / NaN recordUsage
      assert.throws(() => gatekeeper.recordUsage({ job_id: "bad1", kind: "tts", gpu_seconds: -5 }));
      assert.throws(() => gatekeeper.recordUsage({ job_id: "bad2", kind: "tts", gpu_seconds: NaN }));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails closed on corrupt, negative, NaN, or incomplete quota state and recovers via explicit sync", () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-quota-corrupt-"));
    try {
      const statePath = join(dir, "kaggle_quota.json");
      const gatekeeper = new KaggleQuotaGatekeeper({ statePath });

      const corruptPayloads = [
        "{ broken json",
        JSON.stringify({
          schema_version: "1.0.0",
          week_start_iso: getUtcWeekStartIso(),
          used_gpu_seconds: -100,
          synced_remaining_gpu_seconds: null,
          last_synced_at: null,
          history: [],
        }),
        JSON.stringify({
          schema_version: "1.0.0",
          week_start_iso: getUtcWeekStartIso(),
          used_gpu_seconds: "NaN",
          synced_remaining_gpu_seconds: null,
          last_synced_at: null,
          history: [],
        }),
        JSON.stringify({ schema_version: "1.0.0" }), // missing required fields
      ];

      for (const payload of corruptPayloads) {
        writeFileSync(statePath, payload, "utf8");
        assert.throws(
          () => gatekeeper.evaluateBeforePush(config, 0),
          /fail-closed/i,
          `corrupt state must fail closed: ${payload}`,
        );
      }

      // Explicit authoritative sync from Kaggle recovers cleanly
      const recovered = gatekeeper.syncFromKaggleRemaining({
        remainingGpuSeconds: 20 * 3600,
        weeklyLimitHours: 30,
      });
      assert.equal(recovered.used_gpu_seconds, 10 * 3600);
      assert.equal(gatekeeper.evaluateBeforePush(config, 0).allowed, true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("syncs remaining quota, resets across UTC ISO weeks, and validates interactive prompt choices", async () => {
    const dir = mkdtempSync(join(tmpdir(), "anim-studio-quota-sync-"));
    try {
      let currentNow = new Date("2026-12-23T12:00:00Z"); // Wed
      const gatekeeper = new KaggleQuotaGatekeeper({
        statePath: join(dir, "kaggle_quota.json"),
        nowFn: () => currentNow,
      });

      const synced = gatekeeper.syncFromKaggleRemaining({
        remainingGpuSeconds: 5 * 3600, // 25h used out of 30h = 83.33%
        weeklyLimitHours: 30,
      });
      assert.equal(synced.used_gpu_seconds, 25 * 3600);
      assert.equal(synced.synced_remaining_gpu_seconds, 5 * 3600);

      const evalBlocked = gatekeeper.evaluateBeforePush(config, 0);
      assert.equal(evalBlocked.status, "QUOTA_EXCEEDED_USER_CHOICE_REQUIRED");

      assert.equal(
        await promptUserOnQuotaExceeded(evalBlocked, async () => "colab_fallback"),
        "colab_fallback",
      );
      assert.equal(
        await promptUserOnQuotaExceeded(evalBlocked, async () => "local"),
        "local",
      );
      await assert.rejects(
        () => promptUserOnQuotaExceeded(evalBlocked, async () => "auto_ignore"),
        /Invalid choice/,
      );

      // Advance into next UTC ISO week -> quota resets cleanly
      currentNow = new Date("2026-12-29T12:00:00Z");
      assert.notEqual(
        getUtcWeekStartIso(new Date("2026-12-23T12:00:00Z")),
        getUtcWeekStartIso(currentNow),
      );
      assert.equal(gatekeeper.loadState().used_gpu_seconds, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
