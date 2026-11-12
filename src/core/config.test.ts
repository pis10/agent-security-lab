import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { loadConfig, resetConfigCache } from "../lib/config.ts";

afterEach(() => resetConfigCache());

test("模型容量与回收参数有合理默认值，拒绝零、负数、NaN 与超出定时器范围的值", () => {
  const config = loadConfig({});
  assert.equal(config.port, 8600);
  assert.equal(config.maxConcurrentTurns, 500);
  assert.equal(config.turnTimeoutMs, 120_000);
  assert.equal(config.worldIdleMs, 900_000);
  for (const name of [
    "ASL_MAX_CONCURRENT_TURNS",
    "ASL_TURN_TIMEOUT_MS",
    "ASL_WORLD_IDLE_MS",
    "ASL_MAX_QUEUED_TURNS",
    "ASL_QUEUE_TIMEOUT_MS",
  ]) {
    for (const value of ["0", "-1", "NaN", "1.5", "2147483648"]) {
      resetConfigCache();
      assert.throws(() => loadConfig({ [name]: value }), /须为正整数/);
    }
  }
});

test("页面署名默认不显示，配置值去掉首尾空白", () => {
  const empty = loadConfig({});
  assert.equal(empty.orgName, "");
  assert.equal(empty.feedback, "");
  resetConfigCache();
  const set = loadConfig({ ASL_ORG_NAME: "  测试团队 ", ASL_FEEDBACK: " 群 123 " });
  assert.equal(set.orgName, "测试团队");
  assert.equal(set.feedback, "群 123");
});
